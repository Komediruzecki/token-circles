/**
 * Preview step of the import flow: selection table with duplicate flags,
 * new-category confirmation, budget backfill opt-in, and the execute actions.
 * Shared by the Import page and the onboarding wizard.
 */
import { For, Show } from 'solid-js'
import InfoTip from '../../components/InfoTip'
import styles from '../Import.module.css'
import shell from '../redesignShell/RedesignShell.module.css'
import { BankRulesEditor } from './BankRulesEditor'
import { ImportFindings } from './ImportFindings'
import { sourceRowNumber } from './importFlow'
import { PreviewCategories } from './PreviewCategories'
import { StepMessage } from './StepMessage'
import type { ImportFlow } from './importFlow'
import type { PreviewFilter } from './previewFilter'

/**
 * `embedded`: rendered inside Connected sources' preview, whose footer carries the import's
 * button, so the in-body one is hidden and there is a single visible action. The standalone
 * Import page omits it.
 */
export function ImportPreviewStep(props: { flow: ImportFlow; embedded?: boolean }) {
  const flow = props.flow
  const headers = () => flow.currentHeaders()
  // Getters so the stats stay reactive — e.g. after Recalculate, which refreshes
  // rows/selection/duplicates without remounting the preview.
  const total = () => flow.currentRows().length
  const selected = () => flow.selectedRows().size
  const invalidRows = () => flow.invalidRowSet().size
  const selectableTotal = () => total() - invalidRows()
  const linked = () => new Set(flow.linkedRows())
  // Every stat is its filter's count, so a number above the table is the rows its filter lists.
  const counts = () => flow.filterCounts()
  // The table's filter: the rows the import adds, then one button for each group of "What the
  // import found" with rows behind it. The active one stays when its count drops to 0 (unticking
  // the last new row), so the way back to All stays on screen.
  const filters = (): Array<{ id: PreviewFilter; label: string }> =>
    (
      [
        { id: 'new', label: 'New' },
        { id: 'waiting', label: 'Waiting for you' },
        { id: 'read-differently', label: 'Read differently' },
        {
          id: 'mirrored',
          label: flow.mirroredMoves() === 'keep-both' ? 'Recorded twice' : 'Linked moves',
        },
        { id: 'existing', label: 'Already in the app' },
        { id: 'duplicates', label: 'Repeats' },
      ] as Array<{ id: PreviewFilter; label: string }>
    ).filter((filter) => counts()[filter.id] > 0 || flow.previewFilter() === filter.id)

  return (
    <>
      {/* Command panel: stats + actions on the first row, compact options below,
          then any informational blocks (duplicates, new categories). */}
      <div class={styles.actionBar}>
        <div class={styles.commandRow}>
          <div class={styles.previewStats}>
            <div class={styles.statItem}>
              <span class={styles.statLabel}>Total rows</span>
              <span class={styles.statValue} data-test-id="import-preview-total">
                {counts().all}
              </span>
            </div>
            <div class={styles.statItem}>
              <span class={styles.statLabel}>New</span>
              <span class={styles.statValue} data-test-id="import-preview-new">
                {flow.newRowCount() === null ? '…' : counts().new}
              </span>
            </div>
            {counts().existing > 0 && (
              <div class={styles.statItem}>
                <span class={styles.statLabel}>Already in the app</span>
                <span class={styles.statValue} data-test-id="import-preview-existing">
                  {counts().existing}
                </span>
              </div>
            )}
            {counts().waiting > 0 && (
              <div class={styles.statItem}>
                <span class={styles.statLabel}>Waiting for you</span>
                <span
                  class={`${styles.statValue} ${styles.invalid}`}
                  data-test-id="import-preview-waiting"
                >
                  {counts().waiting}
                </span>
              </div>
            )}
          </div>
          <Show when={!props.embedded}>
            {/* One action: the ticked rows, which by default are every new row. Its count is
                what a dry run of those rows adds (importAction.ts). */}
            <div class={styles.importButtons}>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="import-execute"
                onClick={() => void flow.handleImport('selected')}
                disabled={flow.importAction().disabled}
              >
                {flow.importAction().label}
              </button>
              <button type="button" class={shell.ctrlBtn} onClick={flow.resetForm}>
                Cancel
              </button>
            </div>
          </Show>
        </div>
        <Show when={!props.embedded}>
          <StepMessage flow={flow} />
        </Show>

        <div class={styles.optionsRow}>
          <label class={styles.optionLabel}>
            <input
              type="checkbox"
              checked={flow.setBudgetsFromSpending()}
              onChange={(e) => flow.setSetBudgetsFromSpending(e.currentTarget.checked)}
            />
            <span>Backfill budgets from spending</span>
            <InfoTip text="Sets each month's budget to what was spent that month, so the budget-vs-spent charts aren't empty for imported history. Overwrites any budgets you already set for those months." />
          </label>
        </div>
        {/* Date-range filter: only import transactions within the chosen period. */}
        <div
          style={{
            margin: '4px 0 14px',
            padding: '10px 12px',
            border: '1px solid var(--border)',
            'border-radius': '8px',
          }}
        >
          <div style={{ display: 'flex', 'align-items': 'center' }}>
            <p class={styles.mappingLabel} style={{ margin: '0' }}>
              Date range <span style={{ 'font-weight': '400', opacity: '0.65' }}>(optional)</span>
            </p>
            <InfoTip
              label="About the date range"
              testId="import-date-range-info"
              text="Rows outside this period are skipped. Leave a side blank for no bound."
            />
          </div>
          <div
            style={{
              display: 'flex',
              'flex-wrap': 'wrap',
              'align-items': 'center',
              gap: '8px 14px',
            }}
          >
            <label
              style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'font-size': '13px' }}
            >
              <span style={{ opacity: '0.8' }}>From</span>
              <input
                type="date"
                value={flow.importStartDate()}
                onInput={(e) => flow.setImportStartDate(e.currentTarget.value)}
                style={{
                  padding: '6px 8px',
                  border: '1px solid var(--border)',
                  'border-radius': '6px',
                  background: 'var(--bg)',
                  color: 'var(--text)',
                  'font-size': '13px',
                }}
              />
            </label>
            <label
              style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'font-size': '13px' }}
            >
              <span style={{ opacity: '0.8' }}>To</span>
              <input
                type="date"
                value={flow.importEndDate()}
                onInput={(e) => flow.setImportEndDate(e.currentTarget.value)}
                style={{
                  padding: '6px 8px',
                  border: '1px solid var(--border)',
                  'border-radius': '6px',
                  background: 'var(--bg)',
                  color: 'var(--text)',
                  'font-size': '13px',
                }}
              />
            </label>
            <Show when={flow.importStartDate() || flow.importEndDate()}>
              <button
                type="button"
                onClick={() => {
                  flow.setImportStartDate('')
                  flow.setImportEndDate('')
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--accent, #6366f1)',
                  cursor: 'pointer',
                  'font-size': '13px',
                  padding: '0',
                }}
              >
                Clear
              </button>
            </Show>
            <Show when={flow.dateSkippedCount() > 0}>
              <span style={{ 'font-size': '13px', color: 'var(--warning-text)' }}>
                {flow.dateSkippedCount()} of {total()} rows outside this range will be skipped
              </span>
            </Show>
          </div>
        </div>
      </div>

      <ImportFindings flow={flow} />

      <PreviewCategories flow={flow} />

      {/* Bank-statement rules: tweak categorization/transfers and recalculate in place.
          Spaced so the collapsible control isn't glued to the action bar or the table. */}
      <Show when={flow.bankFiles().length > 0}>
        <div style={{ margin: '20px 0' }}>
          <BankRulesEditor flow={flow} onRecalculate={() => void flow.recalculateBankPreview()} />
        </div>
      </Show>

      {/* The table's filter: the rows behind one group of "What the import found". View-only:
          which rows are selected and imported does not change. */}
      <Show when={filters().length > 0}>
        <div class={styles.filterBar} data-test-id="import-preview-filter">
          <span class={styles.filterBarLabel}>Show:</span>
          {/* The redesign's pills, on a track that wraps: on a phone they go to a second line
              instead of running off the screen. */}
          <div class={styles.filterPills}>
            <For each={[{ id: 'all' as PreviewFilter, label: 'All' }, ...filters()]}>
              {(filter) => (
                <button
                  type="button"
                  class={`${shell.tabPill} ${
                    flow.previewFilter() === filter.id ? shell.tabPillActive : ''
                  }`}
                  aria-pressed={flow.previewFilter() === filter.id ? 'true' : 'false'}
                  data-test-id={`import-filter-${filter.id}`}
                  onClick={() => {
                    flow.applyPreviewFilter(filter.id)
                  }}
                >
                  {filter.label} ({counts()[filter.id].toLocaleString('en-GB')})
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>

      {/* Table */}
      <div class={styles.tableWrapper}>
        <table class={styles.previewTable}>
          <thead>
            <tr>
              <th class={styles.selectCol}>
                <label class={styles.selectHit}>
                  <input
                    type="checkbox"
                    aria-label="Select all rows"
                    checked={selectableTotal() > 0 && selected() === selectableTotal()}
                    onChange={(e) => {
                      flow.toggleAll(e.currentTarget.checked)
                    }}
                  />
                </label>
              </th>
              <For each={headers()}>{(h) => <th>{h}</th>}</For>
            </tr>
          </thead>
          <tbody>
            <For each={flow.visibleRowIndices().slice(flow.startRow(), flow.endRow())}>
              {(actualIndex) => {
                const row = () => flow.currentRows()[actualIndex]
                const isDuplicate = () => flow.duplicateSet().has(actualIndex)
                const validationIssue = () =>
                  flow.previewValidationIssues().find((issue) => issue.index === actualIndex)
                // The earlier row this one duplicates, summarised (date · description · amount)
                // from the mapped columns, so the user can see WHY it's flagged.
                const summarise = (index: number) => {
                  const r = flow.currentRows()[index]
                  const m = flow.columnMapping()
                  return [m.date, m.description, m.amount]
                    .map((ci) => (ci !== undefined ? r?.[ci] : undefined))
                    .filter((v): v is string => v !== undefined && v.trim() !== '')
                    .join(' · ')
                }
                const counterpart = () => {
                  const mi = flow.duplicateMatches().get(actualIndex) ?? -1
                  if (mi < 0) return null
                  return { rowNo: sourceRowNumber(mi), summary: summarise(mi) }
                }
                // A screen reader hears which row the box imports: its row number in the file
                // and the same date, description and amount summary the duplicate hint uses.
                const rowName = () => {
                  const summary = summarise(actualIndex)
                  return `Import row ${sourceRowNumber(actualIndex)}${summary ? `: ${summary}` : ''}`
                }
                const dupTitle = () => {
                  if (!isDuplicate()) return undefined
                  const c = counterpart()
                  const base = c
                    ? `Potential duplicate of row ${c.rowNo}${c.summary ? `: ${c.summary}` : ''}`
                    : 'Potential duplicate of an earlier row in this import'
                  return `${base}. Imported by default; deselect if it is actually a duplicate.`
                }
                return (
                  <tr
                    classList={{
                      [styles.duplicate]: isDuplicate(),
                      [styles.invalidRow]: Boolean(validationIssue()),
                    }}
                    title={validationIssue()?.reason || dupTitle()}
                  >
                    <td class={styles.selectCol}>
                      <label class={styles.selectHit}>
                        <input
                          type="checkbox"
                          aria-label={rowName()}
                          checked={flow.selectedRows().has(actualIndex)}
                          disabled={Boolean(validationIssue())}
                          onChange={() => {
                            flow.toggleRow(actualIndex)
                          }}
                        />
                      </label>
                      <Show when={isDuplicate()}>
                        <span class={styles.dupBadge}>dup</span>
                        <Show when={counterpart()}>
                          <span
                            style={{
                              'font-size': '10px',
                              color: 'var(--text-secondary)',
                              'margin-left': '4px',
                              'white-space': 'nowrap',
                            }}
                          >
                            = row {counterpart()!.rowNo}
                          </span>
                        </Show>
                      </Show>
                      <Show when={validationIssue()}>
                        <span class={styles.errorBadge}>err</span>
                      </Show>
                      <Show when={linked().has(actualIndex)}>
                        <span
                          class={styles.dupBadge}
                          title="Linked: the same move as another row, recorded from the other account. It joins that row's transfer instead of coming in on its own."
                        >
                          link
                        </span>
                      </Show>
                    </td>
                    <For each={row()}>
                      {(cell, column) => (
                        <td>
                          {(column() === flow.columnMapping().category
                            ? flow.categoryCell(actualIndex)
                            : null) ??
                            cell ??
                            ''}
                        </td>
                      )}
                    </For>
                  </tr>
                )
              }}
            </For>
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {flow.visibleRowIndices().length > flow.rowsPerPage() && (
        <div class={styles.pagination}>
          <button
            type="button"
            class={shell.ctrlBtn}
            disabled={flow.currentPage() === 1}
            onClick={() => flow.setCurrentPage((p) => p - 1)}
          >
            Previous
          </button>
          <span class={styles.pageInfo}>
            Page {flow.currentPage()} of {flow.totalPages()}
          </span>
          <button
            type="button"
            class={shell.ctrlBtn}
            disabled={flow.currentPage() === flow.totalPages()}
            onClick={() => flow.setCurrentPage((p) => p + 1)}
          >
            Next
          </button>
          <select
            class={styles.pageSize}
            value={flow.rowsPerPage()}
            onChange={(e) => {
              flow.setRowsPerPage(Number(e.target.value))
              flow.setCurrentPage(1)
            }}
          >
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </div>
      )}
    </>
  )
}
