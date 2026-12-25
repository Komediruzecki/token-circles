/**
 * Import Component - EARS Specification
 *
 * GIVEN: A user is on the Import page
 * WHEN: The page loads
 * THEN: File Upload and Google Sheets sections are displayed stacked vertically
 *
 * GIVEN: A user wants to import from a CSV/Excel file
 * WHEN: They drag-and-drop or browse for a file
 * THEN: The file content is processed and column mapping UI appears
 *
 * GIVEN: A user uploads a file with headers matching expected fields
 * WHEN: They proceed to mapping
 * THEN: Column select dropdowns auto-populate based on header matches
 *
 * GIVEN: A user maps columns
 * WHEN: They select which columns represent date, description, and amount
 * THEN: The preview table displays rows with mapped data
 *
 * GIVEN: A user uploads a file with duplicate rows
 * WHEN: They preview the data
 * THEN: Duplicate rows are flagged with a visual indicator
 *
 * GIVEN: A user maps category columns
 * WHEN: They select categories and select expense/income
 * THEN: Category type labels (expense/income) are shown next to each category
 *
 * GIVEN: A user wants to import data
 * WHEN: They click "Import N new rows", which imports the ticked rows (every new row by default)
 * THEN: Data is submitted to the backend and success message displays
 */

/**
 * Import page — a thin composition of the shared import flow (state machine in
 * features/import/importFlow.ts) and its step components, plus the page-only
 * chrome: header, recent-imports history, and the keep-alive accounts reload.
 * The onboarding wizard embeds the same flow + components.
 */

import { createEffect, createSignal, For, on, onCleanup, onMount, Show, untrack } from 'solid-js'
import { formatMoment } from '../../../shared/dateFormat'
import { importTabFromHash } from '../../../shared/importRoute'
import { workBackTypedBalances } from '../components/onboarding/setupBalances'
import { OrbitSpinner } from '../components/OrbitSpinner'
import { SubscriptionScanModal } from '../components/SubscriptionScan'
import { useAppState } from '../core/appStore'
import { storedAccounts } from '../core/balanceToday'
import { showConfirm } from '../core/confirmStore'
import { entityVersion } from '../core/dataVersions'
import { DELETE_LINES } from '../core/deleteDisclosure.messages'
import { takeHashParam } from '../core/hashRoute'
import { mappingToHeaderNames } from '../core/importMapping'
import { noteImportWhileSetupWaits, setupWaiting } from '../core/onboardingStore'
import { refetchOnActive, usePageActive } from '../core/pageVisibility'
import { addToast } from '../core/toastStore'
import { listTransferReviews } from '../core/transferReviews'
import { createViewChoice } from '../core/viewChoice'
import styles from './Import.module.css'
import { BankImportSummary } from './import/BankImportSummary'
import { summarises } from './import/bankSummary'
import { ConnectedSources } from './import/ConnectedSources'
import { DeletedRows } from './import/DeletedRows'
import { ImportAfter } from './import/ImportAfter'
import { balancesById, touchedSince } from './import/ImportBalances'
import { ImportDataEntry } from './import/ImportDataEntry'
import { createImportFlow } from './import/importFlow'
import { handedImportFile, takeHandedImportFile } from './import/importHandoff'
import { ImportMappingStep } from './import/ImportMappingStep'
import noticeStyles from './import/ImportNotices.module.css'
import { ImportPreviewStep } from './import/ImportPreviewStep'
import { SetupStrip } from './import/SetupStrip'
import type { LoggedSkippedRow } from '../../../shared/importLogDetails'
import type { StoredAccount } from '../core/balanceToday'
import type { TypedBalance } from '../core/setupTypedBalances'
import type { AfterImport } from './import/ImportAfter'
import type { ImportSummary, ImportTab } from './import/importFlow'
import type { SheetToKeep } from './import/keepSheet'

/**
 * The upload step's two parts. With a sheet saved, its Sync is what the person came for most days,
 * so it stands first; without one the methods do.
 */
const SHEETS_FIRST = ['sheets', 'methods'] as const
const METHODS_FIRST = ['methods', 'sheets'] as const
/** The methods show first when the saved sheets take longer than this to read. */
const ORDER_WAIT_MS = 400

export default function Import() {
  // The last import, for the card at the top of the page (ImportAfter.tsx): its result, the
  // balances it changed and the subscription scan. Replaced when another import lands, gone on
  // dismiss, with its import deleted, and on a profile change.
  const [after, setAfter] = createSignal<AfterImport | null>(null)
  const [showScan, setShowScan] = createSignal(false)
  const [openReviewCount, setOpenReviewCount] = createSignal(0)

  // The accounts an import touched, each with its balance today (review M2): read what they held
  // just before it ran, and again once it is in.
  let heldBefore: Map<number, number> | null = null
  // The balances typed in setup, for the import of the file it handed over (importHandoff.ts).
  let handedTyped: readonly TypedBalance[] = []
  const [touched, setTouched] = createSignal<StoredAccount[]>([])

  // A statement whose every file is from a bank the app knows opens on a summary with one button,
  // as setup's does (review M4): read, then dry-run straight away, with the columns step behind
  // Check the columns. While that runs the columns step stays out of sight, so it does not flash
  // between the two. Off again whenever the flow leaves the preview: Check the columns, Cancel, a
  // finished import.
  const [summary, setSummary] = createSignal(false)
  const [preparing, setPreparing] = createSignal(false)
  const [summaryImported, setSummaryImported] = createSignal(false)

  /**
   * Before any import on the page, this one's or a Sync's: the balances are read. The card stays
   * until an import lands (round 4): taken down here, a failed import, a Sync of another sheet
   * say, left no card at all, and an unsaved Save sheet offer went with it.
   */
  const beforeAnImport = async () => {
    heldBefore = null
    heldBefore = await balancesById()
  }

  /**
   * An import landed, from the page's own steps or from Connected sources (Sync, Fetch & preview):
   * it takes the card, so the card never describes an older one (review of 19 Nov). `typed` are
   * the balances setup typed for a statement it handed over, worked back once it is in.
   */
  const landed = (
    summary: ImportSummary,
    sheet: SheetToKeep | null,
    typed: readonly TypedBalance[]
  ) => {
    // While setup waits for this statement, its next step is the subscription scan: the page
    // leaves the offer to it, and the way back opens setup there.
    const waiting = setupWaiting()
    // Setup's own, as the wizard's are: what it counts and where its next statements go.
    if (waiting) {
      noteImportWhileSetupWaits({
        imported: summary.imported,
        createdAccounts: summary.createdAccounts,
        statements: summary.statements,
      })
    }
    setTouched([])
    setAfter({
      get text() {
        return summary.text
      },
      imported: summary.imported,
      scan: !waiting && summary.imported > 0,
      sheet,
      importId: summary.importId,
      leftOut: summary.leftOut,
      get mirrored() {
        return summary.mirrored ?? ''
      },
      lookAlike: summary.lookAlike ?? '',
      keptEdits: summary.keptEdits ?? [],
      toCheck: summary.toCheck ?? 0,
      withoutCategory: summary.withoutCategory ?? 0,
      taught: summary.taught ?? null,
      teachFailed: summary.teachFailed ?? null,
      excluded: summary.excluded ?? [],
      unnamedLoanRows: summary.unnamedLoanRows,
      get unnamedLoanMessage() {
        return summary.unnamedLoanMessage
      },
      waiting: summary.waiting ?? null,
    })
    const before = heldBefore
    heldBefore = null
    const workedBack =
      summary.imported > 0 && typed.length > 0
        ? workBackTypedBalances(typed).catch((err: unknown) => {
            console.error('Could not set the balance today after the statement:', err)
            addToast("Couldn't set your account's balance today. Accounts can set it.", 'warning')
          })
        : Promise.resolve()
    // An amount or an account put right in the sheet moves a balance with no row of its own.
    if (summary.imported + (summary.edited ?? 0) > 0 && before !== null) {
      workedBack
        .then(() => storedAccounts())
        .then((after) => setTouched(touchedSince(before, after)))
        .catch((err: unknown) => {
          console.error('Reading the balances after the import:', err)
        })
    }
  }

  // Which part stands first, decided when the profile's saved sheets are first read and left alone
  // after: adding a sheet or removing the last one moves nothing under the person's finger. Decided
  // again on another profile, and when the step comes back after an import.
  const [order, setOrder] = createSignal<'sheets' | 'methods' | null>(null)
  let orderOf: number | null = null
  let uploadParts: HTMLDivElement | undefined
  const sheetsRead = (count: number) => {
    const profileId = untrack(() => state.currentProfile?.id ?? 0)
    if (orderOf === profileId) return
    orderOf = profileId
    // Read late, with the person already at work in the methods: they stay where they are.
    if (order() !== null && uploadParts?.contains(document.activeElement)) return
    setOrder(count > 0 ? 'sheets' : 'methods')
  }
  onMount(() => {
    const wait = setTimeout(() => {
      if (order() === null) setOrder('methods')
    }, ORDER_WAIT_MS)
    onCleanup(() => {
      clearTimeout(wait)
    })
  })

  // Another profile's import starts over, on the tab this one was on and with its rules in view.
  const [tabKept, keepTab] = createViewChoice<ImportTab>('import.tab', 'google-sheets')
  const [rulesKept, keepRules] = createViewChoice<boolean>('import.rules', false)
  const flow = createImportFlow({
    initialTab: untrack(tabKept),
    beforeImport: beforeAnImport,
    onImported: (summary) => {
      setSummaryImported(true)
      // A file setup handed over is worked back from the balances typed there (review M2), once,
      // before the balances are read.
      const typed = handedTyped
      handedTyped = []
      landed(summary, sheetToKeep(), typed)
    },
  })
  flow.setShowBankRules(untrack(rulesKept))
  createEffect(() => {
    keepTab(flow.activeImportTab())
    keepRules(flow.showBankRules())
  })

  createEffect(
    on(flow.activeStep, (step) => {
      if (step !== 'preview') setSummary(false)
      if (step !== 'upload') orderOf = null
    })
  )

  // A Google Sheet the import read, as the card offers to keep it (keepSheet.ts): the link, its
  // tab, and the columns and category types as this import matched them. Read as the import ends,
  // before the flow starts over and forgets them.
  const sheetToKeep = (): SheetToKeep | null => {
    const url = flow.sheetUrl().trim()
    if (flow.activeImportTab() !== 'google-sheets' || !url) return null
    return {
      url,
      sheetName: flow.selectedSheet(),
      mapping: mappingToHeaderNames(flow.columnMapping(), flow.currentHeaders()),
      categoryTypes: { ...flow.categoryTypes() },
    }
  }
  const processBank = async () => {
    setSummary(false)
    setSummaryImported(false)
    if (!summarises(flow.bankFiles())) {
      await flow.processBankFiles()
      return
    }
    setPreparing(true)
    try {
      await flow.processBankFiles()
      if (flow.activeStep() !== 'mapping') return
      await flow.goToPreview()
      if (flow.activeStep() === 'preview') setSummary(true)
    } finally {
      setPreparing(false)
    }
  }

  const state = useAppState()
  // Keep-alive: the page mounts once per session, so each list on it follows the writes that
  // change it — made here, on another page, or by the flow Connected sources drives — and the
  // profile, and resume. The history and the category suggestions used to load once, in onMount,
  // and the account pickers on every visit, whether anything had changed or not.
  refetchOnActive(
    'import',
    () => [state.profileVersion, entityVersion('accounts')],
    () => {
      void flow.loadBankAccounts()
    }
  )
  refetchOnActive(
    'import',
    () => [state.profileVersion, entityVersion('categories')],
    () => {
      void flow.loadBankCategories()
    }
  )
  refetchOnActive(
    'import',
    () => [state.profileVersion, entityVersion('import-logs')],
    () => {
      void flow.loadImportLogs()
    }
  )
  let openReviewsAsked = 0
  let openReviewsShownFor: number | null = null
  refetchOnActive(
    'import',
    () => [state.profileVersion, entityVersion('transfer-reviews'), entityVersion('transactions')],
    () => {
      const asked = ++openReviewsAsked
      const profileVer = state.profileVersion
      void listTransferReviews()
        .then((res) => {
          if (asked !== openReviewsAsked || profileVer !== state.profileVersion) return
          openReviewsShownFor = profileVer
          setOpenReviewCount(res.items.length)
        })
        .catch(() => {
          if (asked !== openReviewsAsked) return
          if (openReviewsShownFor !== profileVer) setOpenReviewCount(0)
        })
    }
  )

  onMount(() => {
    flow.loadBankRules()
  })

  // A statement the setup wizard could not import by itself opens here, on the tab that reads it
  // (importHandoff.ts): a bank the app knows on Bank Imports, any other table on File Upload,
  // which goes on to matching its columns.
  const pageActive = usePageActive('import')
  createEffect(() => {
    if (!pageActive() || !handedImportFile()) return
    untrack(() => {
      const handed = takeHandedImportFile()
      if (!handed) return
      flow.resetForm()
      handedTyped = handed.typed
      flow.setActiveImportTab(handed.tab)
      if (handed.tab === 'bank-imports') void flow.addBankFiles([handed.file])
      else void flow.readFile(handed.file)
    })
  })

  // `#import/bank` opens the Bank Imports tab (shared/importRoute.ts): the day-2 mail and Getting
  // started link there. The page mounts once per session, so the address is read each time the
  // page is shown and on every change of it while shown. A statement handed over by setup picks
  // its own tab above, and a file being matched or previewed keeps its step.
  const openNamedTab = () => {
    if (!pageActive() || handedImportFile() || flow.activeStep() !== 'upload') return
    const tab = importTabFromHash(window.location.hash)
    if (tab) flow.setActiveImportTab(tab)
    // `#import/bank?rules=open`: the rule editor open, as Remembered on Categories links to it.
    if (tab && takeHashParam('import/bank', 'rules') === 'open') flow.setShowBankRules(true)
  }
  createEffect(() => {
    if (pageActive()) untrack(openNamedTab)
  })
  onMount(() => {
    window.addEventListener('hashchange', openNamedTab)
    onCleanup(() => {
      window.removeEventListener('hashchange', openNamedTab)
    })
  })

  // The rule drafts are the active profile's, and the page outlives a profile switch. Checked on
  // every profile notice, reloaded only when the profile really changed: a quick-add bumps
  // profileVersion too (App.tsx), and reloading then would throw away unsaved rule edits.
  // currentProfile is followed as well, because creating a profile makes it the active one
  // without bumping profileVersion. The card goes with the profile it was about, and stays
  // through a quick-add (review of 19 Nov: it took an unsaved Save sheet offer with it), with its
  // balances read again, as the entry may have moved one.
  let cardProfile = state.currentProfile?.id
  createEffect(
    on(
      [() => state.profileVersion, () => state.currentProfile?.id],
      ([, profileId]) => {
        flow.reloadBankRulesIfProfileChanged()
        if (profileId !== cardProfile) {
          cardProfile = profileId
          setTouched([])
          setAfter(null)
          return
        }
        const shown = untrack(touched)
        if (shown.length === 0) return
        storedAccounts()
          .then((all) => {
            setTouched(shown.map((account) => all.find((one) => one.id === account.id) ?? account))
          })
          .catch((err: unknown) => {
            console.error('Reading the balances again:', err)
          })
      },
      { defer: true }
    )
  )

  return (
    <div class={`${styles.container} ${styles.pageImport}`}>
      <header class={styles.redesignPageHeader}>
        <h1 data-test-id="import-header" data-tour="import-header">
          Import
        </h1>
      </header>

      {/* Setup waiting for the statement it handed over, and the way back to it */}
      <SetupStrip />

      {/* Subtle link to Transfers to check whenever open transfer review items exist */}
      <Show when={openReviewCount() > 0 && flow.activeStep() === 'upload'}>
        <div class={noticeStyles.notice} role="status" data-test-id="import-open-reviews-banner">
          <div class={noticeStyles.text}>
            <p class={noticeStyles.title}>Transfers to check</p>
            <p class={noticeStyles.sub}>
              {openReviewCount() === 1
                ? '1 transfer item is waiting for your review.'
                : `${openReviewCount()} transfer items are waiting for your review.`}
            </p>
          </div>
          <a
            href="#transfers-to-check"
            class={`${styles.btn} ${styles.btnSecondary} ${noticeStyles.action} ${noticeStyles.fingertip}`}
            data-test-id="import-open-reviews-link"
          >
            Review transfers
          </a>
        </div>
      </Show>

      {/*
        The last import: its result, the balances it changed and the subscription scan, one row
        each. The flow's errors and notices are on the step they are about (StepMessage.tsx), not
        up here, a screen away from the form on a phone.
      */}
      <Show when={after()} keyed>
        {(last) => (
          <ImportAfter
            after={last}
            touched={touched()}
            onScan={() => setShowScan(true)}
            onDismiss={() => {
              setAfter(null)
              setTouched([])
            }}
          />
        )}
      </Show>

      {/* Loading overlay. dropProcessing has its own inline spinner in the
          dropzone — don't stack the page-sized overlay on top of it. */}
      <Show when={(flow.loading() || preparing()) && !flow.dropProcessing()}>
        <div class={styles.loadingOverlay} data-test-id="import-loading">
          <OrbitSpinner label="Processing your data…" />
        </div>
      </Show>

      {/* Form content */}
      <Show when={flow.activeStep() === 'upload'}>
        <div
          ref={(el) => (uploadParts = el)}
          classList={{ [styles.methodsSettling]: order() === null }}
        >
          {/* Keyed by name, so a change of order moves the parts and keeps what is typed in them. */}
          <For each={order() === 'sheets' ? SHEETS_FIRST : METHODS_FIRST}>
            {(part) =>
              part === 'sheets' ? (
                <ConnectedSources
                  beforeImport={beforeAnImport}
                  onImported={(summary) => {
                    landed(summary, null, [])
                  }}
                  onRead={sheetsRead}
                />
              ) : (
                <ImportDataEntry flow={flow} onProcessBank={processBank} />
              )
            }
          </For>
        </div>
      </Show>
      <Show when={flow.activeStep() === 'mapping' && !preparing()}>
        <ImportMappingStep flow={flow} />
      </Show>
      <Show when={flow.activeStep() === 'preview' && !summary() && !preparing()}>
        <ImportPreviewStep flow={flow} />
      </Show>
      <Show when={flow.activeStep() === 'preview' && summary()}>
        <BankImportSummary
          flow={flow}
          imported={summaryImported}
          onOtherAccount={() => {
            flow.takeOtherAccount()
            void processBank()
          }}
          onCheckColumns={() => {
            setSummary(false)
            flow.setActiveStep('mapping')
          }}
          onCancel={() => {
            flow.resetForm()
          }}
        />
      </Show>

      {/* Done state */}
      <Show when={flow.activeStep() === 'done'}>
        <div class={styles.settingsCard}>
          <h2 class={styles.settingsCardTitle}>Import Complete!</h2>
          <p>Transactions have been successfully imported.</p>
          <button
            class={`${styles.btn} ${styles.btnPrimary} ${styles.settingsCardActions}`}
            onClick={flow.resetForm}
          >
            Import More
          </button>
        </div>
      </Show>

      {/* Import history */}
      <Show when={flow.importLogs().length > 0 && flow.activeStep() === 'upload'}>
        <div class={styles.settingsCard} style={{ 'margin-top': '24px' }}>
          <h2 class={styles.settingsCardTitle}>Recent Imports</h2>
          <div style={{ display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
            <For each={flow.importLogs()}>
              {(log) => {
                const details = (() => {
                  try {
                    return log.details
                      ? (JSON.parse(log.details) as {
                          created_accounts?: string[]
                          created_categories?: string[]
                          rows_skipped_invalid?: number
                          skipped_rows?: LoggedSkippedRow[]
                          rows_left_out_mirrored?: number
                          rows_linked?: number
                          rows_joined?: number
                          rows_edited?: number
                          transfers_to_check?: number
                          rows_without_category?: number
                          issues?: string[]
                          rows_with_warnings?: number
                        })
                      : null
                  } catch {
                    return null
                  }
                })()
                return (
                  <details
                    data-test-id="import-log"
                    style={{
                      border: '1px solid var(--border)',
                      'border-radius': '8px',
                      padding: '10px 14px',
                    }}
                  >
                    {/* The arrow is its own column, so a line that wraps on a phone goes on
                        under the name, not under the arrow at the row's edge. */}
                    <summary class={styles.logSummary}>
                      <svg
                        class={styles.logArrow}
                        width="12"
                        viewBox="0 0 12 12"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M4.5 2.5 8 6l-3.5 3.5"
                          stroke="currentColor"
                          stroke-width="1.6"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                      <span>
                        <strong>{log.source || 'Import'}</strong>
                        <span class={styles.logMeta}>
                          <span style={{ 'white-space': 'nowrap' }}>
                            {formatMoment(log.created_at)}
                          </span>{' '}
                          {/* A count keeps its word on its line: "(6" and "imported)" broke apart. */}
                          ({log.imported}
                          {'\u00a0'}imported
                          {(details?.rows_edited ?? 0) > 0 &&
                            `, ${details!.rows_edited}\u00a0updated`}
                          {(details?.rows_joined ?? 0) > 0 &&
                            `, ${details!.rows_joined}\u00a0joined`}
                          {log.duplicates_skipped > 0 &&
                            `, ${log.duplicates_skipped}\u00a0duplicates skipped`}
                          )
                        </span>
                      </span>
                    </summary>
                    <div
                      style={{
                        'font-size': '13px',
                        color: 'var(--text-secondary)',
                        'margin-top': '8px',
                        display: 'flex',
                        'flex-direction': 'column',
                        gap: '4px',
                      }}
                    >
                      <span>Transactions imported: {log.imported}</span>
                      <Show when={(details?.rows_edited ?? 0) > 0}>
                        <span data-test-id="import-log-edited">
                          Transactions updated from your sheet: {details!.rows_edited}
                        </span>
                      </Show>
                      <Show when={(details?.rows_joined ?? 0) > 0}>
                        <span data-test-id="import-log-joined">
                          Joined payments you added: {details!.rows_joined}
                        </span>
                      </Show>
                      <span>Duplicates skipped: {log.duplicates_skipped}</span>
                      <span>
                        Accounts created: {log.accounts_created}
                        {details?.created_accounts?.length
                          ? ` (${details.created_accounts.join(', ')})`
                          : ''}
                      </span>
                      <span>
                        Categories created: {log.categories_created}
                        {details?.created_categories?.length
                          ? ` (${details.created_categories.join(', ')})`
                          : ''}
                      </span>
                      {(details?.rows_skipped_invalid ?? 0) > 0 && (
                        <span>Rows skipped as invalid: {details!.rows_skipped_invalid}</span>
                      )}
                      {/* Which rows, by their row in the source, so they can be fixed there. */}
                      <Show when={(details?.skipped_rows?.length ?? 0) > 0}>
                        <ul class={styles.logRows} data-test-id="import-log-skipped-rows">
                          <For each={details!.skipped_rows}>
                            {(skippedRow) => (
                              <li>
                                Row {skippedRow.row}
                                {skippedRow.label ? ` (${skippedRow.label})` : ''}:{' '}
                                {skippedRow.reason}
                              </li>
                            )}
                          </For>
                        </ul>
                        <Show
                          when={
                            (details!.rows_skipped_invalid ?? 0) > details!.skipped_rows!.length
                          }
                        >
                          <span>
                            And {details!.rows_skipped_invalid! - details!.skipped_rows!.length}{' '}
                            more.
                          </span>
                        </Show>
                      </Show>
                      {(details?.rows_left_out_mirrored ?? 0) > 0 && (
                        <span>
                          Rows left out as the second record of a move between your accounts:{' '}
                          {details!.rows_left_out_mirrored}
                        </span>
                      )}
                      {(details?.rows_linked ?? 0) > 0 && (
                        <span>
                          Rows linked into a transfer as the other account's record of the move:{' '}
                          {details!.rows_linked}
                        </span>
                      )}
                      {(details?.transfers_to_check ?? 0) > 0 && (
                        <span>
                          Pairs of rows left in the transfers to check:{' '}
                          {details!.transfers_to_check}{' '}
                          <a
                            href="#transfers-to-check"
                            style={{
                              color: 'var(--primary-text)',
                              'font-weight': '600',
                              'text-decoration': 'none',
                            }}
                            data-test-id="import-log-review-transfers"
                          >
                            Review transfers
                          </a>
                        </span>
                      )}
                      {(details?.rows_without_category ?? 0) > 0 && (
                        <span>Rows without a category: {details!.rows_without_category}</span>
                      )}
                      <For each={details?.issues ?? []}>{(message) => <span>{message}</span>}</For>
                      {(details?.rows_with_warnings ?? 0) > 0 && (
                        <span>
                          Rows imported with a warning: {details!.rows_with_warnings} (a missing
                          date filled in as today, or an amount rounded to cents)
                        </span>
                      )}
                    </div>
                    <div style={{ 'margin-top': '10px', 'text-align': 'right' }}>
                      <button
                        type="button"
                        style={{
                          'font-size': '12px',
                          padding: '4px 10px',
                          border: '1px solid var(--danger, #ef4444)',
                          color: 'var(--danger-text)',
                          background: 'transparent',
                          'border-radius': '6px',
                          cursor: 'pointer',
                        }}
                        onClick={async () => {
                          const ok = await showConfirm(
                            [
                              `This removes the ${log.imported} transaction${log.imported === 1 ? '' : 's'} it created and recomputes balances.`,
                              ...((details?.rows_edited ?? 0) > 0
                                ? [
                                    details!.rows_edited === 1
                                      ? 'The one it updated from your sheet keeps the change.'
                                      : `The ${details!.rows_edited} it updated from your sheet keep their changes.`,
                                  ]
                                : []),
                              DELETE_LINES.undoImport,
                            ],
                            {
                              title: `Delete this import: "${log.source || 'Import'}"?`,
                              danger: true,
                              confirmText: 'Delete import',
                            }
                          )
                          if (!ok) return
                          const deleted = await flow.deleteImportLog(log.id)
                          // The card about this import goes with it.
                          const shown = after()
                          if (deleted !== null && shown && log.import_id === shown.importId) {
                            setAfter(null)
                            setTouched([])
                          }
                          if (deleted === null) addToast('Could not delete import', 'error')
                          else if (deleted === -1)
                            addToast(
                              'Deleted this import and the transactions it brought in.',
                              'success'
                            )
                          else if (deleted === 0)
                            addToast(
                              'No linked transactions to remove (older import); log entry cleared',
                              'info'
                            )
                          else
                            addToast(
                              `Removed ${deleted} transaction${deleted === 1 ? '' : 's'} from this import`,
                              'success'
                            )
                        }}
                      >
                        Delete import
                      </button>
                    </div>
                  </details>
                )
              }}
            </For>
          </div>
        </div>
      </Show>

      {/* Imported rows the person deleted, which every import leaves out, and Import again */}
      <Show when={flow.activeStep() === 'upload'}>
        <DeletedRows />
      </Show>

      <SubscriptionScanModal isOpen={showScan} onClose={() => setShowScan(false)} />
    </div>
  )
}
