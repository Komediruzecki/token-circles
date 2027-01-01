/**
 * Data-entry step of the import flow: the method tabs (Google Sheets, Bank
 * Imports, File upload, Paste CSV) and each tab's ingestion UI. Shared by the
 * Import page and the onboarding wizard — pass `compact` to drop the page-sized
 * explainer table.
 */
import {
  batch,
  createEffect,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  onMount,
  Show,
} from 'solid-js'
import { AccountSelect } from '../../components/AccountSelect'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import InfoTip from '../../components/InfoTip'
import { OrbitSpinner } from '../../components/OrbitSpinner'
import { Pill } from '../../components/Pill'
import { listAdapters } from '../../core/bankImport'
import styles from '../Import.module.css'
import { BankRulesEditor } from './BankRulesEditor'
import { ExpectedColumns } from './ExpectedColumns'
import { IMPORT_ENTRY } from './importDataEntry.messages'
import { namesItsAccounts } from './importFlow'
import { createPasteForm } from './pasteForm'
import { downloadSampleTemplate } from './sampleTemplate'
import { createSheetLinkForm } from './sheetLinkForm'
import { StepMessage } from './StepMessage'
import { createUploadForm } from './uploadForm'
import type { BankId } from '../../core/bankImport'
import type { ImportFlow, ImportTab } from './importFlow'

/** The sources people come back to every month first. */
const TABS: { id: ImportTab }[] = [
  { id: 'google-sheets' },
  { id: 'bank-imports' },
  { id: 'file-upload' },
  { id: 'paste-csv' },
]

/** Rows as they are pasted: the names of the columns are ones the import knows. */
const PASTE_EXAMPLE = [
  'date,description,amount',
  '2024-01-15,Grocery Store,-45.99',
  '2024-01-16,Salary,3200.00',
].join('\n')

function ImportTabIcon(props: { id: ImportTab }) {
  if (props.id === 'google-sheets') {
    return (
      <svg
        class={styles.tabIcon}
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M3 9h18M9 21V9" />
      </svg>
    )
  }
  if (props.id === 'file-upload') {
    return (
      <svg
        class={styles.tabIcon}
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
      </svg>
    )
  }
  if (props.id === 'paste-csv') {
    return (
      <svg
        class={styles.tabIcon}
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <rect x="8" y="2" width="8" height="4" rx="1" />
        <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      </svg>
    )
  }
  return (
    <svg
      class={styles.tabIcon}
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      aria-hidden="true"
    >
      <path d="M3 21h18M5 21V9l7-4 7 4v12M9 21v-6h6v6" />
    </svg>
  )
}

/**
 * `onProcessBank`: what Process & continue does on Bank imports, when the page has its own way on
 * (the Import page's summary for a bank the app knows, review M4). The columns step without it.
 */
export function ImportDataEntry(props: {
  flow: ImportFlow
  compact?: boolean
  onProcessBank?: () => Promise<void>
}) {
  const flow = props.flow
  const usePillTabs = true
  // Inputs are targeted by <label for>; ids must be unique because the Import
  // page (keep-alive) and the onboarding wizard can be in the DOM at once.
  // The file upload's input takes its id from its form field.
  const uid = createUniqueId()
  const bankInputId = `bank-file-input-${uid}`
  let bankRows: HTMLDivElement | undefined
  /**
   * Remove takes one statement away and leaves the keyboard on the one now in its place (or the one
   * before it): on the row itself, never on another Remove a second Enter would press, nor on its bank,
   * whose list an iPhone opens with the focus. With none left it goes to the file picker, or to the
   * tab while a file is being read and the picker is off; not to the page's body.
   */
  const removeBankRow = (index: number) => {
    flow.removeBankFile(index)
    const rows = bankRows?.isConnected
      ? bankRows.querySelectorAll<HTMLElement>('[data-test-id="bank-file-row"]')
      : []
    const next = rows[Math.min(index, rows.length - 1)]
    const picker = document.getElementById(bankInputId) as HTMLInputElement | null
    const target = next ?? (picker?.disabled ? tabRefs[flow.activeImportTab()] : picker)
    target?.focus()
  }
  const tabRefs: Partial<Record<ImportTab, HTMLButtonElement>> = {}

  const handleTabKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    let nextIndex = index
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length
    else if (e.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length
    else if (e.key === 'Home') nextIndex = 0
    else if (e.key === 'End') nextIndex = TABS.length - 1

    const nextTab = TABS[nextIndex]!.id
    flow.chooseImportTab(nextTab)
    const el = tabRefs[nextTab]
    el?.focus()
    if (typeof el?.scrollIntoView === 'function') {
      el.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    }
  }

  createEffect(() => {
    const activeTab = flow.activeImportTab()
    const el = tabRefs[activeTab]
    if (typeof el?.scrollIntoView === 'function') {
      el.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    }
  })

  // The Google Sheets link, on the form kit: a bad link is marked at the field (sheetLinkForm.ts).
  const sheetForm = createSheetLinkForm(flow)
  // Paste CSV, on the form kit: a paste with no row of data is marked at the box (pasteForm.ts).
  const pasteForm = createPasteForm(flow)
  // File upload, on the form kit: a file that is not read is marked under the drop area.
  const uploadForm = createUploadForm(flow)
  const pasteDelimiterId = `paste-delimiter-${createUniqueId()}`

  const bankLabel = (bankId: BankId | null) =>
    listAdapters().find((a) => a.id === bankId)?.label ?? ''

  // Marking the field red only helps if the user can see it. On a phone the row that needs
  // fixing is usually below the fold — the whole reason the summary at the top of the page went
  // unnoticed — so the first offending row is brought into view when the errors appear.
  createEffect(() => {
    if (flow.bankFilesMissingAccount().length === 0) return
    queueMicrotask(() => {
      document
        .querySelector('[data-test-id="bank-file-row"][data-invalid="true"]')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  })

  // Drag-over highlight per dropzone. dragenter/dragleave fire for every child
  // the cursor crosses, so track depth and only clear at zero. Only file drags
  // count — dragging selected text across the zone shouldn't light it up.
  const createDragState = () => {
    const [active, setActive] = createSignal(false)
    let depth = 0
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types?.includes('Files') ?? false
    return {
      active,
      reset: () => {
        depth = 0
        setActive(false)
      },
      handlers: {
        onDragEnter: (e: DragEvent) => {
          if (!hasFiles(e)) return
          e.preventDefault()
          depth += 1
          setActive(true)
        },
        onDragOver: (e: DragEvent) => {
          e.preventDefault()
        },
        onDragLeave: (e: DragEvent) => {
          if (!hasFiles(e)) return
          depth = Math.max(0, depth - 1)
          if (depth === 0) setActive(false)
        },
      },
    }
  }
  const uploadDrag = createDragState()
  const bankDrag = createDragState()

  // Belt and braces: if a browser quirk swallows the final dragleave (the drag
  // is cancelled outside the window, etc.), the end of the drag operation or a
  // window blur still clears the highlight.
  onMount(() => {
    const resetAll = () => {
      uploadDrag.reset()
      bankDrag.reset()
    }
    window.addEventListener('dragend', resetAll)
    window.addEventListener('blur', resetAll)
    onCleanup(() => {
      window.removeEventListener('dragend', resetAll)
      window.removeEventListener('blur', resetAll)
    })
  })

  return (
    <div class={styles.uploadArea}>
      {/* Import method tabs */}
      <Show
        when={usePillTabs}
        fallback={
          <div
            class={styles.tabBar}
            role="tablist"
            aria-label={IMPORT_ENTRY.methods}
            data-tour="import-methods"
          >
            <For each={TABS}>
              {(tab, index) => {
                const active = () => flow.activeImportTab() === tab.id
                return (
                  <button
                    ref={(el) => {
                      tabRefs[tab.id] = el
                    }}
                    type="button"
                    role="tab"
                    aria-selected={active()}
                    tabIndex={active() ? 0 : -1}
                    class={`${styles.tab} ${active() ? styles.active : ''}`}
                    data-test-id={`import-tab-${tab.id}`}
                    onClick={() => {
                      flow.chooseImportTab(tab.id)
                    }}
                    on:keydown={(e) => {
                      handleTabKeyDown(e, index())
                    }}
                  >
                    {IMPORT_ENTRY.method(tab.id)}
                  </button>
                )
              }}
            </For>
          </div>
        }
      >
        <div class={styles.tabPillsWrap}>
          <div
            class={styles.pillTabBar}
            role="tablist"
            aria-label={IMPORT_ENTRY.methods}
            data-tour="import-methods"
          >
            <For each={TABS}>
              {(tab, index) => {
                const active = () => flow.activeImportTab() === tab.id
                return (
                  <button
                    ref={(el) => {
                      tabRefs[tab.id] = el
                    }}
                    type="button"
                    role="tab"
                    aria-selected={active()}
                    tabIndex={active() ? 0 : -1}
                    class={`${styles.pillTab} ${active() ? styles.pillTabActive : ''}`}
                    data-test-id={`import-tab-${tab.id}`}
                    onClick={() => {
                      flow.chooseImportTab(tab.id)
                    }}
                    on:keydown={(e) => {
                      handleTabKeyDown(e, index())
                    }}
                  >
                    <ImportTabIcon id={tab.id} />
                    <span>{IMPORT_ENTRY.method(tab.id)}</span>
                  </button>
                )
              }}
            </For>
          </div>
        </div>
      </Show>

      {/* Google Sheets Tab */}
      {flow.activeImportTab() === 'google-sheets' && (
        <>
          <form {...sheetForm.attrs} data-test-id="import-sheet-form">
            <FormNotice form={sheetForm} />
            <div class={styles.sheetsUrlRow}>
              <Field
                form={sheetForm}
                name="url"
                label={IMPORT_ENTRY.sheetLink}
                class={styles.sheetsUrlField}
                labelClass={styles.visuallyHidden}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    inputmode="url"
                    class={styles.sheetsUrlInput}
                    placeholder={IMPORT_ENTRY.pasteLink}
                    required
                    data-test-id="import-sheet-url"
                    value={sheetForm.values.url}
                    onInput={(e) => {
                      sheetForm.set('url', e.currentTarget.value)
                      flow.setSheetUrl(e.currentTarget.value)
                    }}
                  />
                )}
              </Field>
              <SubmitButton
                class={`${styles.btn} ${styles.btnPrimary} ${styles.sheetsFetch}`}
                busy={sheetForm.submitting()}
                busyLabel={IMPORT_ENTRY.fetching}
                data-test-id="import-sheet-fetch"
              >
                {IMPORT_ENTRY.fetch}
              </SubmitButton>
              {/*
                Both runtimes read one tab, the one the link opens on (its #gid), and answer only its
                name: a list of tabs to choose from here only ever held that one, and choosing it
                read the same tab again. So the tip says how to pick a tab instead. It no longer
                offers "or publish it": neither runtime can fetch a published link. It sits in the
                link's row, after Fetch, rather than as a line under the field.
              */}
              <InfoTip
                label={IMPORT_ENTRY.linkAbout}
                testId="import-sheet-help"
                text={IMPORT_ENTRY.linkInfo}
              />
            </div>
          </form>
          <StepMessage flow={flow} />

          {flow.sheetResult() && (
            <button
              class={`${styles.btn} ${styles.btnPrimary}`}
              data-test-id="import-continue-mapping"
              onClick={flow.goToMapping}
              style={{ 'margin-top': '16px' }}
            >
              {IMPORT_ENTRY.toMapping}
            </button>
          )}
          <Show when={!props.compact}>
            <div class={styles.settingsCard}>
              {/* Shut until it is wanted: it stood between the link and the rest of a phone's page. */}
              <details>
                <summary
                  class={`${styles.logSummary} ${styles.expectedSummary}`}
                  data-test-id="import-expected-toggle"
                >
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
                  <h3 class={styles.expectedTitle}>{IMPORT_ENTRY.expected}</h3>
                </summary>
                <div
                  class={`${styles.tableWrapper} ${styles.expectedWrap}`}
                  style={{ 'margin-bottom': 0 }}
                >
                  <ExpectedColumns />
                </div>
              </details>
              {/* The template's button sat on File upload only, so "the downloadable template
                  below" pointed at nothing from this tab. */}
              <button
                type="button"
                class={`${styles.btn} ${styles.btnOutline} ${styles.btnSm} ${styles.sheetsTemplate}`}
                data-test-id="import-sheet-template"
                onClick={downloadSampleTemplate}
              >
                {IMPORT_ENTRY.template}
              </button>
            </div>
          </Show>
        </>
      )}

      {/* File upload Tab */}
      {flow.activeImportTab() === 'file-upload' && (
        <>
          <form {...uploadForm.attrs} data-test-id="import-upload-form">
            <FormNotice form={uploadForm} />
            <Field
              form={uploadForm}
              name="file"
              label={IMPORT_ENTRY.file}
              labelClass={styles.visuallyHidden}
            >
              {(control) => (
                <div
                  class={`${styles.dropzone} ${uploadDrag.active() ? styles.dragOver : ''} ${flow.loading() ? styles.disabled : ''}`}
                  {...uploadDrag.handlers}
                  onDrop={(e) => {
                    e.preventDefault()
                    uploadDrag.reset()
                    uploadForm.pick(e.dataTransfer?.files[0])
                  }}
                >
                  <input
                    {...control}
                    type="file"
                    accept=".csv,.xlsx,.xls,text/csv,text/comma-separated-values,application/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    class={styles.fileInput}
                    data-test-id="import-file-input"
                    disabled={flow.loading()}
                    onChange={(e) => {
                      const input = e.currentTarget
                      uploadForm.pick(input.files?.[0])
                      // The same file can be chosen again once it is put right.
                      input.value = ''
                    }}
                  />
                  <label for={control.id} class={styles.uploadLabel}>
                    <Show
                      when={!flow.dropProcessing()}
                      fallback={<OrbitSpinner size={44} label={IMPORT_ENTRY.readingFile} />}
                    >
                      <svg
                        class={styles.dropzoneIcon}
                        width="48"
                        height="48"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                      </svg>
                      <p class={styles.dropzoneTitle}>
                        {uploadDrag.active() ? IMPORT_ENTRY.dropFile : IMPORT_ENTRY.chooseFile}
                      </p>
                      <div class={styles.formatPills}>
                        <Pill>CSV</Pill>
                        <Pill>XLSX</Pill>
                        <Pill>XLS</Pill>
                      </div>
                    </Show>
                  </label>
                </div>
              )}
            </Field>
          </form>
          <StepMessage flow={flow} />

          {flow.uploadResult() && (
            <button
              class={`${styles.btn} ${styles.btnPrimary}`}
              data-test-id="import-continue-mapping"
              onClick={flow.goToMapping}
            >
              {IMPORT_ENTRY.toMapping}
            </button>
          )}

          <div class={styles.templateSection}>
            <button class={`${styles.btn} ${styles.btnOutline}`} onClick={downloadSampleTemplate}>
              {IMPORT_ENTRY.template}
            </button>
          </div>
        </>
      )}

      {/* Paste CSV Tab */}
      {flow.activeImportTab() === 'paste-csv' && (
        <>
          <form {...pasteForm.attrs} data-test-id="import-paste-form">
            <FormNotice form={pasteForm} />
            <div
              style={{
                'margin-bottom': '8px',
                display: 'flex',
                gap: '8px',
                'align-items': 'center',
              }}
            >
              <label class={styles.visuallyHidden} for={pasteDelimiterId}>
                {IMPORT_ENTRY.separatedBy}
              </label>
              <select
                id={pasteDelimiterId}
                class={styles.formControl}
                value={flow.pasteDelimiter()}
                onchange={(e) =>
                  flow.setPasteDelimiter(e.currentTarget.value as 'auto' | 'comma' | 'tab')
                }
                style={{ 'max-width': '140px' }}
              >
                <option value="auto">{IMPORT_ENTRY.autoDetect}</option>
                <option value="comma">{IMPORT_ENTRY.comma}</option>
                <option value="tab">{IMPORT_ENTRY.tab}</option>
              </select>
              <SubmitButton
                class={`${styles.btn} ${styles.btnPrimary}`}
                busy={pasteForm.submitting()}
                busyLabel={IMPORT_ENTRY.parsing}
                data-test-id="import-paste-parse"
              >
                {IMPORT_ENTRY.parse}
              </SubmitButton>
            </div>
            <Field
              form={pasteForm}
              name="text"
              label={IMPORT_ENTRY.pastedRows}
              labelClass={styles.visuallyHidden}
            >
              {(control) => (
                <textarea
                  {...control}
                  required
                  class={styles.formControl}
                  placeholder={IMPORT_ENTRY.pasteHere({ example: PASTE_EXAMPLE })}
                  data-test-id="import-paste-textarea"
                  value={pasteForm.values.text}
                  oninput={(e) => {
                    const text = e.currentTarget.value
                    batch(() => {
                      pasteForm.set('text', text)
                      flow.setPastedText(text)
                    })
                  }}
                  rows={8}
                  style={{ resize: 'vertical', 'font-family': 'monospace', 'font-size': '12px' }}
                />
              )}
            </Field>
          </form>
          <StepMessage flow={flow} />
          {flow.uploadResult() && flow.activeImportTab() === 'paste-csv' && (
            <button
              class={`${styles.btn} ${styles.btnPrimary}`}
              data-test-id="import-continue-mapping"
              onClick={flow.goToMapping}
              style={{ 'margin-top': '12px' }}
            >
              {IMPORT_ENTRY.toMapping}
            </button>
          )}
        </>
      )}

      {/* Bank imports Tab */}
      {flow.activeImportTab() === 'bank-imports' && (
        <>
          <div
            class={`${styles.dropzone} ${bankDrag.active() ? styles.dragOver : ''} ${flow.loading() ? styles.disabled : ''}`}
            {...bankDrag.handlers}
            onDrop={(e) => {
              bankDrag.reset()
              flow.handleBankDrop(e)
            }}
          >
            <input
              type="file"
              id={bankInputId}
              accept=".csv,.tsv,.xlsx,.xls,text/csv,text/tab-separated-values,text/comma-separated-values,application/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              multiple
              class={styles.fileInput}
              data-test-id="bank-file-input"
              disabled={flow.loading()}
              onChange={flow.handleBankFileSelect}
            />
            <label for={bankInputId} class={styles.uploadLabel}>
              <Show
                when={!flow.dropProcessing()}
                fallback={<OrbitSpinner size={44} label={IMPORT_ENTRY.readingStatements} />}
              >
                <svg
                  class={styles.dropzoneIcon}
                  width="48"
                  height="48"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path d="M3 21h18M5 21V9l7-4 7 4v12M9 21v-6h6v6M8 12h.01M16 12h.01" />
                </svg>
                <p class={styles.dropzoneTitle}>
                  {bankDrag.active() ? IMPORT_ENTRY.dropStatements : IMPORT_ENTRY.chooseStatements}
                </p>
                <div class={styles.formatPills}>
                  <For each={listAdapters()}>
                    {(a) => (
                      <Pill>{`${a.label} (${a.accept.map((f) => f.toUpperCase()).join('/')})`}</Pill>
                    )}
                  </For>
                </div>
              </Show>
            </label>
          </div>

          {flow.bankAccounts().length === 0 && (
            <p
              style={{
                'margin-top': '8px',
                'font-size': '13px',
                color: 'var(--text-secondary)',
              }}
            >
              {IMPORT_ENTRY.noAccounts}
            </p>
          )}

          <Show when={flow.bankFiles().length > 0}>
            <div
              ref={bankRows}
              style={{
                'margin-top': '12px',
                display: 'flex',
                'flex-direction': 'column',
                gap: '8px',
              }}
            >
              <For each={flow.bankFiles()}>
                {(row, i) => {
                  const missingAccount = () => flow.bankFilesMissingAccount().includes(i())
                  return (
                    <div
                      data-test-id="bank-file-row"
                      role="group"
                      aria-label={row.file.name}
                      tabindex={-1}
                      data-invalid={missingAccount() ? 'true' : undefined}
                      style={{
                        display: 'flex',
                        'align-items': 'flex-start',
                        gap: '8px',
                        'flex-wrap': 'wrap',
                        border: `1px solid ${missingAccount() ? 'var(--expense)' : 'var(--border)'}`,
                        'border-radius': '8px',
                        padding: '8px 10px',
                      }}
                    >
                      <span
                        style={{
                          flex: '1 1 180px',
                          'font-size': '13px',
                          'overflow-wrap': 'anywhere',
                          'padding-top': '6px',
                        }}
                      >
                        {row.file.name}
                        {row.meta.iban ? (
                          <span style="color: var(--text-secondary);"> · {row.meta.iban}</span>
                        ) : null}
                      </span>
                      <select
                        class={styles.mappingSelect}
                        style={{ 'max-width': '130px' }}
                        value={row.bankId ?? ''}
                        onChange={(e) => {
                          flow.updateBankFile(i(), {
                            bankId: (e.currentTarget.value || null) as BankId | null,
                          })
                        }}
                      >
                        <option value="">{IMPORT_ENTRY.unknownBank}</option>
                        <For each={listAdapters()}>
                          {(a) => (
                            <option value={a.id} selected={a.id === row.bankId}>
                              {a.label}
                            </option>
                          )}
                        </For>
                      </select>
                      <Show
                        when={!namesItsAccounts(row)}
                        fallback={
                          <span
                            data-test-id="bank-file-accounts"
                            style={{
                              flex: '1 1 180px',
                              'font-size': '13px',
                              color: 'var(--text-secondary)',
                              'overflow-wrap': 'anywhere',
                              'padding-top': '6px',
                            }}
                          >
                            {IMPORT_ENTRY.accountsFromFile({
                              accounts: (row.meta.accounts ?? []).join(', '),
                            })}
                          </span>
                        }
                      >
                        <AccountSelect
                          accounts={flow.bankAccounts}
                          takenNames={flow.takenAccountNames}
                          value={() => row.targetAccount}
                          onChange={(name) => {
                            flow.updateBankFile(i(), { targetAccount: name })
                          }}
                          onCreated={(account) => {
                            flow.addBankAccount(account)
                          }}
                          suggestedName={() =>
                            [bankLabel(row.bankId), row.meta.currency].filter(Boolean).join(' ')
                          }
                          invalid={missingAccount}
                          invalidMessage={() => IMPORT_ENTRY.chooseAccount}
                          testId="bank-target-account"
                        />
                      </Show>
                      <button
                        type="button"
                        class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                        style={{ 'margin-top': '2px' }}
                        onClick={() => {
                          removeBankRow(i())
                        }}
                      >
                        {IMPORT_ENTRY.remove}
                      </button>
                    </div>
                  )
                }}
              </For>
            </div>

            <button
              class={`${styles.btn} ${styles.btnPrimary}`}
              style={{ 'margin-top': '12px' }}
              data-test-id="bank-process-btn"
              onClick={() => void (props.onProcessBank ?? flow.processBankFiles)()}
              disabled={flow.loading()}
            >
              {IMPORT_ENTRY.process}
            </button>
          </Show>
          <StepMessage flow={flow} />

          <Show when={flow.bankWarnings().length > 0}>
            <ul
              style={{ 'margin-top': '10px', color: 'var(--text-secondary)', 'font-size': '12px' }}
            >
              <For each={flow.bankWarnings()}>{(w) => <li>{w}</li>}</For>
            </ul>
          </Show>

          <BankRulesEditor flow={flow} />
        </>
      )}
    </div>
  )
}
