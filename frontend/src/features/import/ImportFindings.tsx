/**
 * "What the import found": one panel on the preview for everything the dry run noticed, in the
 * order a person acts on it. Rows waiting for a fix in the sheet, rows read differently from their
 * Type column, moves recorded twice (once from each account), what the import will create, and
 * notes. It replaces the separate boxes the preview stacked before (invalid values, notes, rows
 * imported with changes, rows already in the app, new categories, new accounts).
 *
 * Every choice here changes only the preview and the import that follows it.
 */
import { createSignal, For, Match, Show, Switch } from 'solid-js'
import { willWaitAtCheckLine } from '../../../../shared/checkedPeriod'
import { formatDate } from '../../../../shared/dateFormat'
import { formatNumber } from '../../../../shared/i18n/format'
import InfoTip from '../../components/InfoTip'
import styles from '../Import.module.css'
import { amountText } from './changeText'
import { sourceRowNumber } from './importFlow'
import { JoinPairs } from './JoinPairs'
import { RowEdits } from './RowEdits'
import type { ImportIssue, ImportMirrorPair } from '../../../../shared/importPlan'
import type { ImportFlow } from './importFlow'

/** Rows named in one finding before the rest go behind "and N more". */
const CHIPS_SHOWN = 6
/** Lines of a list shown before "Show all". */
const LINES_SHOWN = 8

/** The pair's move: its dates, amount and accounts. */
function moveText(pair: ImportMirrorPair): string {
  const [first, second] = [pair.keptDate, pair.otherDate].sort()
  const dates =
    first === second ? formatDate(first!) : `${formatDate(first!)} and ${formatDate(second!)}`
  return `${dates}, ${amountText(pair.amount, pair.currency)} from ${pair.from} to ${pair.to}`
}

/** One pair, as the panel lists it while both rows import. */
export function pairLine(pair: ImportMirrorPair): string {
  if (pair.kept === null) {
    return `Row ${sourceRowNumber(pair.other)}: ${moveText(pair)}. The same move is already in the app.`
  }
  const [a, b] = [pair.kept, pair.other].sort((x, y) => x - y)
  return `Rows ${sourceRowNumber(a!)} and ${sourceRowNumber(b!)}: ${moveText(pair)}.`
}

/** One pair, as the panel lists it while each pair links into one transfer. */
export function linkedLine(pair: ImportMirrorPair): string {
  if (pair.kept === null) {
    return `Row ${sourceRowNumber(pair.other)} (${moveText(pair)}) joins the same move already in the app.`
  }
  const [a, b] = [pair.kept, pair.other].sort((x, y) => x - y)
  return `Rows ${sourceRowNumber(a!)} and ${sourceRowNumber(b!)} (${moveText(pair)}) import as one transfer.`
}

function RowChips(props: { rows: readonly number[] }) {
  const shown = () => props.rows.slice(0, CHIPS_SHOWN)
  const more = () => props.rows.length - shown().length
  return (
    <ul class={styles.rowChips}>
      <For each={shown()}>
        {(index) => <li class={styles.rowChip}>Row {sourceRowNumber(index)}</li>}
      </For>
      <Show when={more() > 0}>
        <li class={styles.rowChip}>+{more()} more</li>
      </Show>
    </ul>
  )
}

export function ImportFindings(props: { flow: ImportFlow }) {
  const flow = props.flow
  const [showAllPairs, setShowAllPairs] = createSignal(false)
  const [switching, setSwitching] = createSignal(false)
  // The finding whose action runs (Turn it on), by its message: one at a time.
  const [acting, setActing] = createSignal<string | null>(null)

  const waiting = () => flow.previewValidationIssues()
  const issues = () => flow.previewIssues()
  const readDifferently = () => issues().filter((issue) => issue.group === 'read_differently')
  const issueNotes = () => issues().filter((issue) => issue.group === 'notes')
  const mirrored = (): ImportIssue | undefined =>
    issues().find((issue) => issue.kind === 'mirrored_move')
  const pairs = () => mirrored()?.pairs ?? []
  const linking = () => flow.mirroredMoves() !== 'keep-both'
  const shownPairs = () => (showAllPairs() ? pairs() : pairs().slice(0, LINES_SHOWN))
  // A warning with a row index is about that row; one without is about the import as a whole.
  const rowWarnings = () => flow.previewWarnings().filter((w) => typeof w.index === 'number')
  const importNotes = () => flow.previewWarnings().filter((w) => typeof w.index !== 'number')
  const total = () => flow.currentRows().length
  const existing = () => flow.existingDuplicates() ?? 0
  const repeats = () => flow.duplicateIndices().length
  // The rows' own, and the ones picked for the open rows.
  const newCategoryCount = () => flow.newCategories().length + flow.pickedCategories().length
  const toCreate = () => newCategoryCount() + flow.newAccounts().length

  const readDifferentlyRows = () => new Set(readDifferently().flatMap((issue) => issue.rows)).size
  // The rows the import will leave at a balance check: its count of new rows leaves them out.
  const willWait = () => flow.rowsThatWait()?.checks ?? []
  const noteCount = () =>
    (existing() > 0 ? 1 : 0) +
    willWait().length +
    (repeats() > 0 ? 1 : 0) +
    issueNotes().length +
    importNotes().length +
    rowWarnings().length

  const summary = () => {
    const parts: string[] = []
    const n = (count: number, one: string, many: string) =>
      `${formatNumber(count)} ${count === 1 ? one : many}`
    if (waiting().length > 0)
      parts.push(n(waiting().length, 'row waiting for you', 'rows waiting for you'))
    if (readDifferentlyRows() > 0)
      parts.push(n(readDifferentlyRows(), 'row read differently', 'rows read differently'))
    if (pairs().length > 0)
      parts.push(
        linking()
          ? n(pairs().length, 'linked move', 'linked moves')
          : n(pairs().length, 'move recorded twice', 'moves recorded twice')
      )
    if (newCategoryCount() > 0) parts.push(n(newCategoryCount(), 'new category', 'new categories'))
    if (flow.newAccounts().length > 0)
      parts.push(n(flow.newAccounts().length, 'new account', 'new accounts'))
    if (noteCount() > 0) parts.push(n(noteCount(), 'note', 'notes'))
    return parts
  }

  const act = async (issue: ImportIssue) => {
    setActing(issue.message)
    try {
      await flow.runPreviewAction(issue)
    } finally {
      setActing(null)
    }
  }

  const switchMirrored = async () => {
    setSwitching(true)
    try {
      await flow.setMirroredMovesAndPreview(linking() ? 'keep-both' : 'link')
    } finally {
      setSwitching(false)
    }
  }

  return (
    <Show when={summary().length > 0}>
      <section
        class={styles.findings}
        aria-labelledby="import-findings-title"
        data-test-id="import-findings"
      >
        <header class={styles.findingsHead}>
          <h3 id="import-findings-title" class={styles.findingsTitle}>
            What the import found
          </h3>
          <p class={styles.findingsSummary}>{summary().join(' · ')}</p>
        </header>

        <Show when={waiting().length > 0}>
          <div class={styles.findingsGroup} data-test-id="import-validation-errors">
            <div class={styles.findingsGroupHead}>
              <h4 class={styles.findingsGroupTitle}>Waiting for you</h4>
              <InfoTip
                overhang
                label="About rows waiting for you"
                testId="import-waiting-info"
                text="These rows stay out until they are fixed in the sheet."
              />
            </div>
            <div class={`${styles.finding} ${styles.findingHold}`}>
              <For each={waiting().slice(0, LINES_SHOWN)}>
                {(issue) => (
                  <p class={styles.findingText}>
                    {/* The row's own date and description beside its number: the number alone means
                        counting through a multi-thousand-line sheet. */}
                    {typeof issue.index === 'number'
                      ? `Row ${sourceRowNumber(issue.index)}${issue.label ? ` (${issue.label})` : ''}: `
                      : issue.field
                        ? `${issue.field}: `
                        : ''}
                    {issue.reason}
                  </p>
                )}
              </For>
              <Show when={waiting().length > LINES_SHOWN}>
                <p class={styles.findingText}>And {waiting().length - LINES_SHOWN} more.</p>
              </Show>
            </div>
          </div>
        </Show>

        <Show when={readDifferently().length > 0}>
          <div class={styles.findingsGroup} data-test-id="import-read-differently">
            <h4 class={styles.findingsGroupTitle}>Read differently from the Type column</h4>
            <For each={readDifferently()}>
              {(issue) => (
                <div class={styles.finding}>
                  <p class={styles.findingText}>{issue.message}</p>
                  <RowChips rows={issue.rows} />
                </div>
              )}
            </For>
          </div>
        </Show>

        <Show when={mirrored()}>
          {(issue) => (
            <div class={styles.findingsGroup} data-test-id="import-mirrored">
              <h4 class={styles.findingsGroupTitle}>
                {linking() ? 'Linked moves' : 'Moves recorded twice'}
                <small>once from each account</small>
              </h4>
              <div class={`${styles.finding} ${styles.findingWarn}`}>
                <p class={styles.findingText}>{issue().message}</p>
                <ul class={styles.pairList} data-test-id="import-mirrored-rows">
                  <For each={shownPairs()}>
                    {(pair) => <li>{linking() ? linkedLine(pair) : pairLine(pair)}</li>}
                  </For>
                </ul>
                <div class={styles.findingActions}>
                  <Show when={pairs().length > LINES_SHOWN}>
                    <button
                      type="button"
                      class={`${styles.btn} ${styles.btnSm} ${styles.btnGhost}`}
                      onClick={() => setShowAllPairs(!showAllPairs())}
                    >
                      {showAllPairs() ? 'Show fewer' : `Show all ${pairs().length}`}
                    </button>
                  </Show>
                  <button
                    type="button"
                    class={`${styles.btn} ${styles.btnSm} ${linking() ? styles.btnGhost : styles.btnSecondary}`}
                    data-test-id={linking() ? 'import-mirrored-keep-both' : 'import-mirrored-link'}
                    disabled={switching()}
                    onClick={() => void switchMirrored()}
                  >
                    {linking()
                      ? 'Import both rows of each pair'
                      : 'Link each pair into one transfer'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </Show>

        <Show when={toCreate() > 0}>
          <div class={styles.findingsGroup} data-test-id="import-will-create">
            <h4 class={styles.findingsGroupTitle}>Will be created</h4>
            <Show when={newCategoryCount() > 0}>
              <div class={styles.finding} data-test-id="import-new-categories">
                <div class={styles.findingHead}>
                  <p class={styles.findingText}>New categories</p>
                  <InfoTip
                    label="About new categories"
                    testId="import-new-categories-info"
                    text="A row whose category you untick imports without one."
                  />
                </div>
                <div class={styles.createList}>
                  <For each={flow.newCategories()}>
                    {(name) => (
                      <label class={styles.createItem}>
                        <input
                          type="checkbox"
                          checked={flow.approvedCategories().has(name)}
                          onChange={(e) => {
                            flow.toggleApprovedCategory(name, e.currentTarget.checked)
                          }}
                        />
                        <span>{name}</span>
                      </label>
                    )}
                  </For>
                </div>
                <Show when={flow.pickedCategories().length > 0}>
                  <ul class={styles.rowChips} data-test-id="import-picked-categories">
                    <For each={flow.pickedCategories()}>
                      {({ name }) => <li class={styles.rowChip}>{name}</li>}
                    </For>
                  </ul>
                </Show>
              </div>
            </Show>
            <Show when={flow.newAccounts().length > 0}>
              <div class={styles.finding} data-test-id="import-new-accounts">
                <p class={styles.findingText}>New accounts</p>
                <ul class={styles.rowChips}>
                  <For each={flow.newAccounts()}>
                    {(name) => <li class={styles.rowChip}>{name}</li>}
                  </For>
                </ul>
              </div>
            </Show>
          </div>
        </Show>

        <Show when={noteCount() > 0}>
          <div class={styles.findingsGroup} data-test-id="import-findings-notes">
            <h4 class={styles.findingsGroupTitle}>Notes</h4>
            <Show when={existing() > 0}>
              <div class={styles.finding} data-test-id="import-existing-dups">
                <p class={styles.findingText}>
                  <Show
                    when={existing() < total()}
                    fallback={`Everything here was already imported: all ${total()} rows match transactions in the app, so importing again adds nothing.`}
                  >
                    {existing()} of {total()} rows are already in the app, so they are skipped.
                    Importing again never adds a second copy.
                  </Show>
                </p>
              </div>
            </Show>
            <For each={willWait()}>
              {(check) => (
                <div class={styles.finding} data-test-id="import-will-wait">
                  <p class={styles.findingText}>{willWaitAtCheckLine(check)}</p>
                </div>
              )}
            </For>
            <Show when={repeats() > 0}>
              <div class={styles.finding} data-test-id="import-repeats">
                <p class={styles.findingText}>
                  {repeats()} {repeats() === 1 ? 'row repeats' : 'rows repeat'} an earlier row of
                  this import exactly.{' '}
                  {flow.repeatsAreCopies()
                    ? 'They are unticked, since overlapping statements repeat rows.'
                    : 'They all import, because a sheet lists real repeats this way, like two card fees on one day.'}
                </p>
              </div>
            </Show>
            <For each={issueNotes()}>
              {(issue) => (
                <div class={styles.finding} data-test-id="import-issue-notes">
                  {/* The rows that look like a payment the person added are the pairs themselves,
                      each with its choice (JoinPairs), in place of a note about them. So are the
                      rows changed in the sheet, each with what it said and what it says. */}
                  <Switch
                    fallback={
                      <>
                        <p class={styles.findingText}>{issue.message}</p>
                        <RowChips rows={issue.rows} />
                      </>
                    }
                  >
                    <Match when={issue.kind === 'look_alike'}>
                      <JoinPairs flow={flow} />
                    </Match>
                    <Match when={issue.kind === 'row_edited' && flow.changedRows().size > 0}>
                      <RowEdits flow={flow} />
                    </Match>
                  </Switch>
                  {/* A category the rows file under as Excluded from totals still counts: the
                      switch is one tap away, and the preview reads again after it. */}
                  <Show when={issue.action}>
                    {(action) => (
                      <div class={styles.findingActions}>
                        <button
                          type="button"
                          class={`${styles.btn} ${styles.btnSm} ${styles.btnSecondary}`}
                          data-test-id="import-issue-action"
                          disabled={acting() !== null}
                          onClick={() => void act(issue)}
                        >
                          {action().label}
                        </button>
                      </div>
                    )}
                  </Show>
                </div>
              )}
            </For>
            <Show when={importNotes().length > 0}>
              <div class={styles.finding} data-test-id="import-notes">
                <strong class={styles.findingText}>About this import</strong>
                <For each={importNotes().slice(0, LINES_SHOWN)}>
                  {(note) => <p class={styles.findingText}>{note.reason}</p>}
                </For>
                <Show when={importNotes().length > LINES_SHOWN}>
                  <p class={styles.findingText}>And {importNotes().length - LINES_SHOWN} more.</p>
                </Show>
              </div>
            </Show>
            {/* Imported anyway, but worth a look: a rounded amount, a date the sheet did not give.
                These rows stay selected. */}
            <Show when={rowWarnings().length > 0}>
              <div class={styles.finding} data-test-id="import-warnings">
                <strong class={styles.findingText}>Imported with changes: check these rows</strong>
                <For each={rowWarnings().slice(0, LINES_SHOWN)}>
                  {(warning) => (
                    <p class={styles.findingText}>
                      {typeof warning.index === 'number'
                        ? `Row ${sourceRowNumber(warning.index)}${warning.label ? ` (${warning.label})` : ''}: `
                        : ''}
                      {warning.reason}
                    </p>
                  )}
                </For>
                <Show when={rowWarnings().length > LINES_SHOWN}>
                  <p class={styles.findingText}>And {rowWarnings().length - LINES_SHOWN} more.</p>
                </Show>
              </div>
            </Show>
          </div>
        </Show>
      </section>
    </Show>
  )
}
