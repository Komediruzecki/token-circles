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
import { formatList, formatNumber } from '../../../../shared/i18n/format'
import InfoTip from '../../components/InfoTip'
import styles from '../Import.module.css'
import { amountText } from './changeText'
import { sourceRowNumber } from './importFlow'
import { IMPORT_PREVIEW } from './importPreview.messages'
import { JoinPairs } from './JoinPairs'
import { RowEdits } from './RowEdits'
import { rowLine } from './rowLine'
import type { ImportIssue, ImportMirrorPair } from '../../../../shared/importPlan'
import type { ImportFlow } from './importFlow'

/** Rows named in one finding before the rest go behind "and N more". */
const CHIPS_SHOWN = 6
/** Lines of a list shown before "Show all". */
const LINES_SHOWN = 8

/** The pair's move: its dates, amount and accounts. */
function moveOf(pair: ImportMirrorPair) {
  const days = [...new Set([pair.keptDate, pair.otherDate].sort())]
  return {
    dates: formatList(days.map((day) => formatDate(day))),
    amount: amountText(pair.amount, pair.currency),
    from: pair.from,
    to: pair.to,
  }
}

/** Its two rows by their numbers, the first one first. */
function rowsOf(kept: number, other: number) {
  const [first, second] = [kept, other].sort((a, b) => a - b)
  return { row: sourceRowNumber(first!), other: sourceRowNumber(second!) }
}

/** One pair, as the panel lists it while both rows import. */
export function pairLine(pair: ImportMirrorPair): string {
  return pair.kept === null
    ? IMPORT_PREVIEW.pairHere({ ...moveOf(pair), row: sourceRowNumber(pair.other) })
    : IMPORT_PREVIEW.pair({ ...moveOf(pair), ...rowsOf(pair.kept, pair.other) })
}

/** One pair, as the panel lists it while each pair links into one transfer. */
export function linkedLine(pair: ImportMirrorPair): string {
  return pair.kept === null
    ? IMPORT_PREVIEW.linkedHere({ ...moveOf(pair), row: sourceRowNumber(pair.other) })
    : IMPORT_PREVIEW.linked({ ...moveOf(pair), ...rowsOf(pair.kept, pair.other) })
}

function RowChips(props: { rows: readonly number[] }) {
  const shown = () => props.rows.slice(0, CHIPS_SHOWN)
  const more = () => props.rows.length - shown().length
  return (
    <ul class={styles.rowChips}>
      <For each={shown()}>
        {(index) => (
          <li class={styles.rowChip}>{IMPORT_PREVIEW.row({ n: sourceRowNumber(index) })}</li>
        )}
      </For>
      <Show when={more() > 0}>
        <li class={styles.rowChip}>{IMPORT_PREVIEW.moreRows({ n: more() })}</li>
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
    const counts = [
      [waiting().length, IMPORT_PREVIEW.waitingRows],
      [readDifferentlyRows(), IMPORT_PREVIEW.differentRows],
      [pairs().length, linking() ? IMPORT_PREVIEW.linkedMoves : IMPORT_PREVIEW.movesTwice],
      [newCategoryCount(), IMPORT_PREVIEW.newCategoryCount],
      [flow.newAccounts().length, IMPORT_PREVIEW.newAccountCount],
      [noteCount(), IMPORT_PREVIEW.noteCount],
    ] as const
    return counts
      .filter(([count]) => count > 0)
      .map(([count, text]) => text(count, { n: formatNumber(count) }))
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
            {IMPORT_PREVIEW.found}
          </h3>
          <p class={styles.findingsSummary}>{summary().join(' · ')}</p>
        </header>

        <Show when={waiting().length > 0}>
          <div class={styles.findingsGroup} data-test-id="import-validation-errors">
            <div class={styles.findingsGroupHead}>
              <h4 class={styles.findingsGroupTitle}>{IMPORT_PREVIEW.waiting}</h4>
              <InfoTip
                overhang
                label={IMPORT_PREVIEW.waitingAbout}
                testId="import-waiting-info"
                text={IMPORT_PREVIEW.waitingInfo}
              />
            </div>
            <div class={`${styles.finding} ${styles.findingHold}`}>
              <For each={waiting().slice(0, LINES_SHOWN)}>
                {(issue) => (
                  <p class={styles.findingText}>
                    {/* The row's own date and description beside its number: the number alone means
                        counting through a multi-thousand-line sheet. */}
                    {typeof issue.index === 'number'
                      ? rowLine(sourceRowNumber(issue.index), issue.label, issue.reason)
                      : issue.field
                        ? `${issue.field}: ${issue.reason}`
                        : issue.reason}
                  </p>
                )}
              </For>
              <Show when={waiting().length > LINES_SHOWN}>
                <p class={styles.findingText}>
                  {IMPORT_PREVIEW.andMore(waiting().length - LINES_SHOWN)}
                </p>
              </Show>
            </div>
          </div>
        </Show>

        <Show when={readDifferently().length > 0}>
          <div class={styles.findingsGroup} data-test-id="import-read-differently">
            <h4 class={styles.findingsGroupTitle}>{IMPORT_PREVIEW.readDifferently}</h4>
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
                {linking() ? IMPORT_PREVIEW.linkedTitle : IMPORT_PREVIEW.twiceTitle}
                <small>{IMPORT_PREVIEW.onceEach}</small>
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
                      {showAllPairs()
                        ? IMPORT_PREVIEW.showFewer
                        : IMPORT_PREVIEW.showAll({ n: pairs().length })}
                    </button>
                  </Show>
                  <button
                    type="button"
                    class={`${styles.btn} ${styles.btnSm} ${linking() ? styles.btnGhost : styles.btnSecondary}`}
                    data-test-id={linking() ? 'import-mirrored-keep-both' : 'import-mirrored-link'}
                    disabled={switching()}
                    onClick={() => void switchMirrored()}
                  >
                    {linking() ? IMPORT_PREVIEW.importBoth : IMPORT_PREVIEW.linkEach}
                  </button>
                </div>
              </div>
            </div>
          )}
        </Show>

        <Show when={toCreate() > 0}>
          <div class={styles.findingsGroup} data-test-id="import-will-create">
            <h4 class={styles.findingsGroupTitle}>{IMPORT_PREVIEW.willCreate}</h4>
            <Show when={newCategoryCount() > 0}>
              <div class={styles.finding} data-test-id="import-new-categories">
                <div class={styles.findingHead}>
                  <p class={styles.findingText}>{IMPORT_PREVIEW.newCategories}</p>
                  <InfoTip
                    label={IMPORT_PREVIEW.newCategoriesAbout}
                    testId="import-new-categories-info"
                    text={IMPORT_PREVIEW.newCategoriesInfo}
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
                <p class={styles.findingText}>{IMPORT_PREVIEW.newAccounts}</p>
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
            <h4 class={styles.findingsGroupTitle}>{IMPORT_PREVIEW.notes}</h4>
            <Show when={existing() > 0}>
              <div class={styles.finding} data-test-id="import-existing-dups">
                <p class={styles.findingText}>
                  {existing() < total()
                    ? IMPORT_PREVIEW.someHere(existing(), { total: total() })
                    : IMPORT_PREVIEW.allHere(total())}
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
                  {IMPORT_PREVIEW.repeatRows(repeats())}{' '}
                  {flow.repeatsAreCopies()
                    ? IMPORT_PREVIEW.repeatsUnticked
                    : IMPORT_PREVIEW.repeatsImport}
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
                <strong class={styles.findingText}>{IMPORT_PREVIEW.aboutThis}</strong>
                <For each={importNotes().slice(0, LINES_SHOWN)}>
                  {(note) => <p class={styles.findingText}>{note.reason}</p>}
                </For>
                <Show when={importNotes().length > LINES_SHOWN}>
                  <p class={styles.findingText}>
                    {IMPORT_PREVIEW.andMore(importNotes().length - LINES_SHOWN)}
                  </p>
                </Show>
              </div>
            </Show>
            {/* Imported anyway, but worth a look: a rounded amount, a date the sheet did not give.
                These rows stay selected. */}
            <Show when={rowWarnings().length > 0}>
              <div class={styles.finding} data-test-id="import-warnings">
                <strong class={styles.findingText}>{IMPORT_PREVIEW.withChanges}</strong>
                <For each={rowWarnings().slice(0, LINES_SHOWN)}>
                  {(warning) => (
                    <p class={styles.findingText}>
                      {rowLine(sourceRowNumber(warning.index!), warning.label, warning.reason)}
                    </p>
                  )}
                </For>
                <Show when={rowWarnings().length > LINES_SHOWN}>
                  <p class={styles.findingText}>
                    {IMPORT_PREVIEW.andMore(rowWarnings().length - LINES_SHOWN)}
                  </p>
                </Show>
              </div>
            </Show>
          </div>
        </Show>
      </section>
    </Show>
  )
}
