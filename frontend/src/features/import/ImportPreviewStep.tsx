/**
 * Preview step of the import flow: selection table with duplicate flags,
 * new-category confirmation, budget backfill opt-in, and the execute actions.
 * Shared by the Import page and the onboarding wizard.
 */
import { For, Show } from 'solid-js'
import { formatNumber } from '../../../../shared/i18n/format'
import { FloatingInput } from '../../components/form'
import InfoTip from '../../components/InfoTip'
import { WORDS } from '../../core/words.messages'
import styles from '../Import.module.css'
import shell from '../redesignShell/RedesignShell.module.css'
import { BankRulesEditor } from './BankRulesEditor'
import { ImportFindings } from './ImportFindings'
import { sourceRowNumber } from './importFlow'
import { IMPORT_PREVIEW } from './importPreview.messages'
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
        { id: 'new', label: IMPORT_PREVIEW.rows('new') },
        { id: 'changed', label: IMPORT_PREVIEW.rows('changed') },
        { id: 'waiting', label: IMPORT_PREVIEW.rows('waiting') },
        { id: 'read-differently', label: IMPORT_PREVIEW.rows('read-differently') },
        {
          id: 'mirrored',
          label: IMPORT_PREVIEW.rows(flow.mirroredMoves() === 'keep-both' ? 'twice' : 'linked'),
        },
        { id: 'existing', label: IMPORT_PREVIEW.rows('existing') },
        { id: 'duplicates', label: IMPORT_PREVIEW.rows('duplicates') },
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
              <span class={styles.statLabel}>{IMPORT_PREVIEW.totalRows}</span>
              <span class={styles.statValue} data-test-id="import-preview-total">
                {counts().all}
              </span>
            </div>
            <div class={styles.statItem}>
              <span class={styles.statLabel}>{IMPORT_PREVIEW.rows('new')}</span>
              <span class={styles.statValue} data-test-id="import-preview-new">
                {flow.newRowCount() === null ? '…' : counts().new}
              </span>
            </div>
            {counts().changed > 0 && (
              <div class={styles.statItem}>
                <span class={styles.statLabel}>{IMPORT_PREVIEW.rows('changed')}</span>
                <span class={styles.statValue} data-test-id="import-preview-changed">
                  {counts().changed}
                </span>
              </div>
            )}
            {counts().existing > 0 && (
              <div class={styles.statItem}>
                <span class={styles.statLabel}>{IMPORT_PREVIEW.rows('existing')}</span>
                <span class={styles.statValue} data-test-id="import-preview-existing">
                  {counts().existing}
                </span>
              </div>
            )}
            {counts().waiting > 0 && (
              <div class={styles.statItem}>
                <span class={styles.statLabel}>{IMPORT_PREVIEW.rows('waiting')}</span>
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
                {WORDS.cancel}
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
            <span>{IMPORT_PREVIEW.budgets}</span>
            <InfoTip text={IMPORT_PREVIEW.budgetsInfo} />
          </label>
        </div>
        {/* Only the rows dated inside it are imported. */}
        <div class={styles.dateRange} role="group" aria-label={IMPORT_PREVIEW.dateRange}>
          <div class={styles.dateRangeHead}>
            <span class={styles.mappingLabel}>{IMPORT_PREVIEW.dateRange}</span>
            <InfoTip
              label={IMPORT_PREVIEW.dateRangeAbout}
              testId="import-date-range-info"
              text={IMPORT_PREVIEW.dateRangeInfo}
            />
            <Show when={flow.importStartDate() || flow.importEndDate()}>
              <button
                type="button"
                class={styles.dateRangeClear}
                data-test-id="import-date-range-clear"
                onClick={() => {
                  flow.setImportStartDate('')
                  flow.setImportEndDate('')
                }}
              >
                {IMPORT_PREVIEW.clear}
              </button>
            </Show>
          </div>
          <div class={styles.dateRangeBoxes}>
            <FloatingInput
              label={IMPORT_PREVIEW.from}
              type="date"
              testId="import-date-from"
              value={flow.importStartDate()}
              onInput={(value) => flow.setImportStartDate(value)}
            />
            <FloatingInput
              label={IMPORT_PREVIEW.to}
              type="date"
              testId="import-date-to"
              value={flow.importEndDate()}
              onInput={(value) => flow.setImportEndDate(value)}
            />
          </div>
          <Show when={flow.dateSkippedCount() > 0}>
            <p class={styles.dateRangeNote} data-test-id="import-date-range-skipped">
              {IMPORT_PREVIEW.outsideRange(flow.dateSkippedCount(), { total: total() })}
            </p>
          </Show>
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
        <div
          class={styles.filterBar}
          role="group"
          aria-label={IMPORT_PREVIEW.rowsShown}
          data-test-id="import-preview-filter"
        >
          {/* The redesign's pills, on a track that wraps: on a phone they go to a second line
              instead of running off the screen. */}
          <div class={styles.filterPills}>
            <For
              each={[
                { id: 'all' as PreviewFilter, label: IMPORT_PREVIEW.rows('all') },
                ...filters(),
              ]}
            >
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
                  {filter.label} ({formatNumber(counts()[filter.id])})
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
                    aria-label={IMPORT_PREVIEW.selectAll}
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
                  const n = sourceRowNumber(actualIndex)
                  return summary
                    ? IMPORT_PREVIEW.importRowNamed({ n, summary })
                    : IMPORT_PREVIEW.importRow({ n })
                }
                const dupTitle = () => {
                  if (!isDuplicate()) return undefined
                  const c = counterpart()
                  if (!c) return IMPORT_PREVIEW.repeats
                  return c.summary
                    ? IMPORT_PREVIEW.repeatsRowNamed({ n: c.rowNo, summary: c.summary })
                    : IMPORT_PREVIEW.repeatsRow({ n: c.rowNo })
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
                        <span class={styles.dupBadge}>{IMPORT_PREVIEW.repeatMark}</span>
                        <Show when={counterpart()}>
                          <span
                            style={{
                              'font-size': '10px',
                              color: 'var(--text-secondary)',
                              'margin-left': '4px',
                              'white-space': 'nowrap',
                            }}
                          >
                            {IMPORT_PREVIEW.sameAsRow({ n: counterpart()!.rowNo })}
                          </span>
                        </Show>
                      </Show>
                      <Show when={validationIssue()}>
                        <span class={styles.errorBadge}>{IMPORT_PREVIEW.errorMark}</span>
                      </Show>
                      <Show when={linked().has(actualIndex)}>
                        <span class={styles.dupBadge} title={IMPORT_PREVIEW.linkInfo}>
                          {IMPORT_PREVIEW.linkMark}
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
                          {/* The cell that changed in the sheet, with what the app has now. */}
                          <Show when={flow.cellWas(actualIndex, column())}>
                            {(was) => (
                              <span class={styles.cellWas}>
                                {IMPORT_PREVIEW.was({ value: was() })}
                              </span>
                            )}
                          </Show>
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
            {IMPORT_PREVIEW.previous}
          </button>
          <span class={styles.pageInfo}>
            {IMPORT_PREVIEW.page({ page: flow.currentPage(), pages: flow.totalPages() })}
          </span>
          <button
            type="button"
            class={shell.ctrlBtn}
            disabled={flow.currentPage() === flow.totalPages()}
            onClick={() => flow.setCurrentPage((p) => p + 1)}
          >
            {IMPORT_PREVIEW.next}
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
