/**
 * What an import on this page leaves at its top (maff, 19 Nov): one card, headed by the result,
 * with a row for each thing to do next: the balances of the accounts it changed, and the
 * subscription scan. They were a banner, a card of balances one line an account, and an offer
 * card, stacked above the import methods: after a sheet with twelve accounts the methods began a
 * screen down, and the link field further still.
 *
 * Each row is one line until it is opened. The balances list opens by itself for one or two
 * accounts, the case of a bank statement; for more it waits behind Show balances. After a Google
 * Sheet, a last row says whether the sheet is in Connected sources, where Sync reads it again, and
 * offers to save it there when it is not (keepSheet.ts).
 */
import { createMemo, createResource, createSignal, createUniqueId, For, Show } from 'solid-js'
import { formatNumber } from '../../../../shared/i18n/format'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import InfoTip from '../../components/InfoTip'
import { answered } from '../../core/answered'
import { toast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { listWaiting, onlyRows, waitingBlocks } from '../../core/checkedPeriod'
import { listImportSources } from '../../core/importSources'
import pageStyles from '../Import.module.css'
import { unnamedHref } from '../people/peopleRoute'
import { WaitingRows } from '../WaitingRows'
import { ImportBalances } from './ImportBalances'
import { runFindingAction } from './importFlow'
import styles from './ImportNotices.module.css'
import { createKeepSheetForm, sourceForSheet } from './keepSheet'
import { TaughtRows } from './TaughtRows'
import type { CheckedPeriodList } from '../../../../shared/checkedPeriod'
import type { ImportIssue } from '../../../../shared/importPlan'
import type { Taught, TeachBody } from '../../../../shared/rememberedSchema'
import type { StoredAccount } from '../../core/balanceToday'
import type { SheetToKeep } from './keepSheet'

/** An import as the card shows it, from the flow's onImported. */
export interface AfterImport {
  /** The result line, as the flow words it: "Imported 12 transactions". */
  text: string
  /** How many transactions came in. */
  imported: number
  /** Offer the subscription scan: something came in, and setup is not waiting to run it. */
  scan: boolean
  /** The Google Sheet it read, to keep in Connected sources; null for any other import. */
  sheet: SheetToKeep | null
  /** The id its transactions and its Recent Imports entry carry: deleting that entry clears it. */
  importId: string
  /** Rows of the source it left out that a Sync of the sheet brings in (importFlow.ts). */
  leftOut: number
  /** Moves between accounts it linked, or found recorded twice, and pairs to check (importFlow.ts). */
  mirrored?: string
  /** After a Sync, the rows that look like a transaction already here (importFlow.ts). */
  lookAlike?: string
  /** What it said of transactions that kept what they say though their rows changed. */
  keptEdits?: string[]
  /** Number of transfer pairs left to review after this import (L4b). */
  toCheck?: number
  /** Rows it brought in without a category. */
  withoutCategory?: number
  /** What the preview's review taught, written after the rows (TaughtRows). */
  taught?: Taught | null
  /** What it taught when writing that failed: Try again sends it. */
  teachFailed?: TeachBody | null
  /** Categories set to Excluded from totals or Money lent or borrowed whose switch is still off. */
  excluded?: ImportIssue[]
  /** Unnamed loan rows imported without a person name. */
  unnamedLoanRows?: number
  unnamedLoanMessage?: string
  /** Rows it left out because they are dated inside a checked period, by check (L4a, importFlow.ts). */
  waiting?: CheckedPeriodList | null
}

/** Balances open by themselves up to this many accounts: one or two lines. */
export const BALANCES_OPEN_UP_TO = 2

export function ImportAfter(props: {
  after: AfterImport
  /** The accounts the import changed, once read (Import.tsx): none until then. */
  touched: readonly StoredAccount[]
  onScan: () => void
  onDismiss: () => void
}) {
  const id = createUniqueId()
  const [opened, setOpened] = createSignal<boolean | null>(null)
  const balancesOpen = () => opened() ?? props.touched.length <= BALANCES_OPEN_UP_TO
  const count = () => props.touched.length

  return (
    <section class={styles.after} aria-labelledby={`${id}-title`} data-test-id="import-after">
      <div class={styles.afterHead}>
        <svg
          class={`${styles.afterIcon} ${props.after.imported > 0 ? '' : styles.nothingNew}`}
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <Show when={props.after.imported > 0} fallback={<path d="M12 11v5M12 8h.01" />}>
            <path d="M8 12.5l2.5 2.5L16 9.5" />
          </Show>
        </svg>
        <h2 id={`${id}-title`} class={styles.afterTitle} data-test-id="import-result">
          {props.after.text}
        </h2>
        <button
          type="button"
          class={styles.dismiss}
          aria-label="Dismiss"
          data-test-id="import-after-dismiss"
          onClick={() => {
            props.onDismiss()
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <Show when={props.after.mirrored || (props.after.toCheck ?? 0) > 0}>
        <div class={styles.afterRow} data-test-id="import-after-mirrored">
          <div class={styles.text}>
            <h3 class={styles.rowLabel}>Moves between your accounts</h3>
            <Show when={props.after.mirrored}>{(text) => <p class={styles.sub}>{text()}</p>}</Show>
          </div>
          <Show when={(props.after.toCheck ?? 0) > 0}>
            <a
              href="#transfers-to-check"
              class={`${pageStyles.btn} ${pageStyles.btnPrimary} ${styles.action} ${styles.fingertip}`}
              data-test-id="import-after-review-transfers"
            >
              Review {props.after.toCheck} {props.after.toCheck === 1 ? 'transfer' : 'transfers'}
            </a>
          </Show>
        </div>
      </Show>

      <Show when={props.after.keptEdits?.length}>
        <div class={styles.afterRow} data-test-id="import-after-kept-edits">
          <div class={styles.text}>
            <h3 class={styles.rowLabel}>Changed in your sheet, not here</h3>
            <For each={props.after.keptEdits}>
              {(message) => <p class={styles.sub}>{message}</p>}
            </For>
          </div>
        </div>
      </Show>

      <Show when={props.after.lookAlike}>
        {(text) => (
          <div class={styles.afterRow} data-test-id="import-after-look-alike">
            <div class={styles.text}>
              <h3 class={styles.rowLabel}>Possible duplicates</h3>
              <p class={styles.sub}>{text()}</p>
            </div>
          </div>
        )}
      </Show>

      <Show when={props.after.withoutCategory}>
        {(rows) => (
          <div class={styles.afterRow} data-test-id="import-after-uncategorised">
            <div class={styles.text}>
              <h3 class={styles.rowLabel}>Needs a category</h3>
              <p class={styles.sub}>
                {rows() === 1
                  ? '1 row came in without one.'
                  : `${formatNumber(rows())} rows came in without one.`}
              </p>
            </div>
            <a
              href="#transactions?uncategorised=1"
              class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.action} ${styles.fingertip}`}
              data-test-id="import-after-open-uncategorised"
            >
              Show in Transactions
            </a>
          </div>
        )}
      </Show>

      <Show when={props.after.taught || props.after.teachFailed}>
        <TaughtRows taught={props.after.taught ?? null} failed={props.after.teachFailed ?? null} />
      </Show>

      <For each={props.after.excluded ?? []}>{(issue) => <ExcludedRow issue={issue} />}</For>

      <Show when={(props.after.unnamedLoanRows ?? 0) > 0}>
        <div class={styles.afterRow} data-test-id="import-after-unnamed-loans">
          <div class={styles.text}>
            <h3 class={styles.rowLabel}>Not named yet</h3>
            <p class={styles.sub}>
              {props.after.unnamedLoanMessage ||
                `${props.after.unnamedLoanRows} loan rows have no name yet. Name them in Who owes whom.`}
            </p>
          </div>
          {/* People, with "Not named yet" open on those rows. */}
          <a
            href={unnamedHref()}
            class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.action} ${styles.fingertip}`}
            data-test-id="import-after-open-unnamed"
          >
            Open Who owes whom
          </a>
        </div>
      </Show>

      <Show when={(props.after.waiting?.total ?? 0) > 0 ? props.after.waiting : null} keyed>
        {(waiting) => <WaitingRow waiting={waiting} />}
      </Show>

      <Show when={count() > 0}>
        <div class={styles.afterRow} data-test-id="import-after-balances">
          <div class={styles.text}>
            <h3 class={styles.rowLabel}>Balances today</h3>
            <p class={styles.sub}>
              {count() === 1 ? '1 account changed.' : `${count()} accounts changed.`}
            </p>
          </div>
          <button
            type="button"
            class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.action}`}
            aria-expanded={balancesOpen() ? 'true' : 'false'}
            aria-controls={`${id}-balances`}
            data-test-id="import-after-balances-toggle"
            onClick={() => setOpened(!balancesOpen())}
          >
            {balancesOpen() ? 'Hide balances' : 'Show balances'}
          </button>
          <div id={`${id}-balances`} class={styles.rowBody} hidden={!balancesOpen()}>
            <Show when={balancesOpen() ? props.touched : null} keyed>
              {(accounts) => <ImportBalances accounts={accounts} plain />}
            </Show>
          </div>
        </div>
      </Show>

      <Show when={props.after.scan}>
        <div class={styles.afterRow} data-test-id="import-scan-offer">
          <div class={styles.text}>
            <h3 class={styles.rowLabel}>Subscriptions</h3>
          </div>
          <button
            type="button"
            class={`${pageStyles.btn} ${pageStyles.btnPrimary} ${styles.action}`}
            data-test-id="import-scan-open"
            onClick={() => {
              props.onScan()
            }}
          >
            Scan for subscriptions
          </button>
        </div>
      </Show>

      <Show when={props.after.sheet} keyed>
        {(sheet) => <SheetRow sheet={sheet} leftOut={props.after.leftOut} />}
      </Show>
    </section>
  )
}

/** What the waiting row's info says: why the rows are out, what the figures do, where they wait. */
export const WAITING_AFTER_IMPORT =
  "Importing them would change the check, so they stay out until you choose. Pick what your bank shows now: one figure keeps the check, the other moves it with the rows. Same payment skips a row the app has already. Skip keeps a row out of later imports as well. They also wait in the account's Balance check on Accounts."

/**
 * Rows this import left out because each is dated inside a checked period (L4a): one block per
 * account (WaitingRows.tsx), with its lines, its rows and its question. A row decided here leaves
 * its block at once, and the list is read again for the balances and checks the next figures
 * start from. When it can't be read, the rows keep their own buttons and show no figure.
 */
function WaitingRow(props: { waiting: CheckedPeriodList }) {
  const own = new Set(props.waiting.items.map((item) => item.id))
  const [list, setList] = createSignal(props.waiting)
  const [decided, setDecided] = createSignal<ReadonlySet<number>>(new Set())
  const items = () => list().items.filter((item) => !decided().has(item.id))
  const blocks = createMemo(() => waitingBlocks(list(), decided()))
  const acted = async (ids: number[]) => {
    setDecided(new Set([...decided(), ...ids]))
    const now = await listWaiting().catch(() => null)
    setList(now ? onlyRows(now, own) : { ...list(), accounts: [] })
  }
  // By account id, so a block keeps what was picked in it while its rows change.
  const accountIds = createMemo(() => blocks().map((block) => block.account_id))
  return (
    <div class={styles.afterRow} data-test-id="import-after-waiting" data-waiting-host>
      <div class={styles.text}>
        <div class={styles.labelRow}>
          <h3 class={styles.rowLabel}>Waiting at a balance check</h3>
          <InfoTip
            label="About rows waiting at a check"
            testId="import-after-waiting-info"
            text={WAITING_AFTER_IMPORT}
          />
        </div>
        <Show when={items().length === 0}>
          <p class={styles.sub} data-test-id="import-after-waiting-done" data-waiting-focus>
            Nothing from this import waits at a check now.
          </p>
        </Show>
      </div>
      <Show when={items().length > 0}>
        <div class={styles.rowBody}>
          <For each={accountIds()}>
            {(accountId) => (
              <Show when={blocks().find((block) => block.account_id === accountId)}>
                {(block) => (
                  <WaitingRows
                    lines={block().lines}
                    items={block().items}
                    account={block().account}
                    all={{ ids: block().items.map((item) => item.id) }}
                    onActed={acted}
                    testId="import-after-waiting-rows"
                  />
                )}
              </Show>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}

/**
 * A category the rows were filed under as Excluded from totals that still counts in totals: what
 * the import found, and Turn it on, which saves the category's switch. The import itself never
 * changes a category.
 */
function ExcludedRow(props: { issue: ImportIssue }) {
  const [busy, setBusy] = createSignal(false)
  const [done, setDone] = createSignal(false)
  const name = () => props.issue.category?.name ?? props.issue.names[0] ?? ''
  const turnOn = async () => {
    const action = props.issue.action
    if (!action) return
    setBusy(true)
    try {
      await runFindingAction(action)
      setDone(true)
    } catch (err) {
      toast(plainMessage(err, 'The category was not changed. Try again.'), 'error')
    } finally {
      setBusy(false)
    }
  }
  const isLoan = () => props.issue.kind === 'loan_not_marked'
  return (
    <div class={styles.afterRow} data-test-id="import-after-excluded">
      <div class={styles.text}>
        <h3 class={styles.rowLabel}>
          {isLoan() ? 'Money lent or borrowed' : 'Excluded from totals'}
        </h3>
        <Show when={done()} fallback={<p class={styles.sub}>{props.issue.message}</p>}>
          <p class={styles.sub} data-test-id="import-after-excluded-on">
            {isLoan()
              ? `Holds money lent or borrowed is on for ${name()}. Its rows stay out of your totals and charts and appear in Who owes whom.`
              : `Exclude from totals & charts is on for ${name()}. Its rows are out of your totals and charts.`}
          </p>
        </Show>
      </div>
      <Show when={!done() && props.issue.action}>
        {(action) => (
          <button
            type="button"
            class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.action} ${styles.fingertip}`}
            disabled={busy()}
            data-test-id="import-after-turn-on"
            onClick={() => void turnOn()}
          >
            {action().label}
          </button>
        )}
      </Show>
    </div>
  )
}

/** What Sync does: it sends every row, and the import skips the ones in already. In the row's info. */
const SYNC_BRINGS = "Sync brings in every row of the sheet that isn't in Token Circles yet."

/**
 * The rows this import left out, which the first Sync brings in (review of 19 Nov). A count the
 * card shows nowhere else, so it stays in the line while what Sync does moved to the info.
 */
const leftOutLine = (count: number): string =>
  count === 0
    ? ''
    : count === 1
      ? ' Its first Sync brings in the one row this import left out.'
      : ` Its first Sync brings in the ${formatNumber(count)} rows this import left out.`

/**
 * The sheet's row: in Connected sources already, or Save sheet. Nothing until the saved sources
 * are read, so the row does not change its mind in front of the person.
 */
function SheetRow(props: { sheet: SheetToKeep; leftOut: number }) {
  const [savedNow, setSavedNow] = createSignal<string | null>(null)
  const [stored] = createResource(async () => {
    try {
      const source = sourceForSheet(await listImportSources(), props.sheet.url)
      // A source saved with no name is still saved: Save sheet would make a second one.
      return source ? source.label || 'Google Sheet' : null
    } catch {
      // Not read: Save sheet is offered, and a second copy of a saved sheet is the worst of it.
      return null
    }
  })
  const savedAs = () => savedNow() ?? answered(stored)
  const form = createKeepSheetForm({
    sheet: props.sheet,
    onSaved: (source) => setSavedNow(source.label),
  })

  return (
    <Show when={!stored.loading}>
      <div class={styles.afterRow} data-test-id="import-after-sheet">
        <div class={styles.text}>
          <div class={styles.labelRow}>
            <h3 class={styles.rowLabel}>Google Sheet</h3>
            <InfoTip label="About Sync" testId="import-after-sheet-info" text={SYNC_BRINGS} />
          </div>
          <Show
            when={savedAs()}
            fallback={
              <p class={styles.sub}>
                Keep it in Connected sources.
                {leftOutLine(props.leftOut)}
              </p>
            }
          >
            {(label) => (
              <p class={styles.sub} data-test-id="import-after-saved">
                "{label()}" is in Connected sources below.
                {leftOutLine(props.leftOut)}
              </p>
            )}
          </Show>
        </div>
        <Show when={!savedAs()}>
          <form class={styles.keep} {...form.attrs} data-test-id="import-after-sheet-form">
            <FormNotice form={form} />
            {/* The name and Save sheet share a line, on a phone too: the card stays short. */}
            <div class={styles.keepRow}>
              <Field
                form={form}
                name="label"
                label="Name for the sheet"
                class={styles.keepField}
                labelClass={pageStyles.visuallyHidden}
              >
                {(control) => (
                  <input
                    {...control}
                    class={styles.keepInput}
                    placeholder="Name (optional)"
                    autocomplete="off"
                    data-test-id="import-after-sheet-name"
                    value={form.values.label}
                    onInput={(e) => form.set('label', e.currentTarget.value)}
                  />
                )}
              </Field>
              <SubmitButton
                class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.keepSave}`}
                busy={form.submitting()}
                savingLabel="Saving…"
                data-test-id="import-after-save-sheet"
              >
                Save sheet
              </SubmitButton>
            </div>
          </form>
        </Show>
      </div>
    </Show>
  )
}
