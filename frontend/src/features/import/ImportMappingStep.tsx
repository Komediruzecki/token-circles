/**
 * Column-mapping step of the import flow: map source columns onto the 12 target
 * fields (three of them required, and starred) and review detected category types (with per-account setup for values
 * flagged as accounts). Shared by the Import page and the onboarding wizard.
 */
import { createUniqueId, For, Show } from 'solid-js'
import { getLocalCurrency } from '../../core/api'
import { FIELD_NAMES } from '../../core/importMapping'
import styles from '../Import.module.css'
import { IMPORT_ACCOUNT_TYPES } from './accountTypeChoices'
import { StepMessage } from './StepMessage'
import type { ImportCheckReason } from '../../../../shared/importChoices'
import type { ImportFlow, UploadResult } from './importFlow'

/**
 * Why Map columns opened before an import of a sheet the person imported before (F4): its rows
 * were deleted, or its saved sheet was removed. The import they run from here clears the mark.
 */
export const CHECK_REASON_LINES: Record<ImportCheckReason, string> = {
  deleted: 'Rows from this sheet were deleted. Check these choices before you import it again.',
  removed:
    'This sheet was removed from your saved sheets. Check these choices before you import it again.',
}

/**
 * What the rows being matched came from, as Map columns names it: the file, with its sheet when
 * the workbook has more than one, or the count of bank statements read together. Null for pasted
 * text, which is no file (importFlow's paste path names its sheet 'Pasted'), and for a Google
 * Sheet, which leaves no upload result. Setup's Open in Import lands here with the file it could
 * not read, and nothing on the page said which file that was.
 */
export function mappingSource(
  upload: Pick<UploadResult, 'filename' | 'sheetName' | 'sheetNames'> | null
): string | null {
  if (!upload || upload.sheetName === 'Pasted') return null
  return upload.sheetNames.length > 1
    ? `${upload.filename}, sheet ${upload.sheetName}`
    : upload.filename
}

/**
 * `embedded`: rendered inside the onboarding wizard, whose footer carries the
 * step's forward action — hide the in-body Cancel/Continue row so there's a
 * single visible CTA. The standalone Import page omits it.
 * `onCancel`: what Cancel does where the step sits in a dialog (a saved sheet's Sync and Fetch &
 * preview), which closes it; the Import page starts the form over.
 */
export function ImportMappingStep(props: {
  flow: ImportFlow
  embedded?: boolean
  onCancel?: () => void
}) {
  const flow = props.flow
  const headers = () => flow.currentHeaders()
  /** Values Category types can type: a Category or Means of Payment column's. */
  const hasValues = () => flow.mappingValues().length > 0
  // A workbook's sheets, to choose from here: the upload goes straight on to this step, and the
  // choice that sat on the upload step was never on screen once a file read.
  const sheets = () => {
    const upload = flow.uploadResult()
    return upload && upload.sheetName !== 'Pasted' && upload.sheetNames.length > 1
      ? upload.sheetNames
      : null
  }
  const sheetPickerId = `map-sheets-${createUniqueId()}`
  return (
    <>
      <div class={styles.mappingSection}>
        <h2 class={styles.mappingTitle}>Map columns</h2>
        <Show when={mappingSource(flow.uploadResult())}>
          {(source) => (
            <p class={styles.mappingSource} data-test-id="import-map-source">
              From <strong>{source()}</strong>
            </p>
          )}
        </Show>
        {/* A delete marked the sheet's choices to check: why this step opened first (F4). */}
        <Show
          when={
            flow.activeImportTab() === 'google-sheets' && flow.rememberedChoices()?.check_reason
          }
        >
          {(reason) => (
            <p class={styles.mappingCheck} data-test-id="import-map-check">
              {CHECK_REASON_LINES[reason()]}
            </p>
          )}
        </Show>
        {/* A sheet an import brought in before starts from that import's choices (F4). */}
        <Show when={flow.activeImportTab() === 'google-sheets' && flow.rememberedChoices()}>
          <p class={styles.mappingSource} data-test-id="import-map-remembered">
            Filled in from your last import of this sheet. What you change here is remembered for
            next time.
          </p>
        </Show>
        <Show when={sheets()}>
          {(names) => (
            <div
              class={styles.sheetPicker}
              role="group"
              aria-labelledby={sheetPickerId}
              data-test-id="import-map-sheets"
            >
              <span id={sheetPickerId} class={styles.sheetPickerLabel}>
                Sheet
              </span>
              <div class={styles.sheetTabs}>
                <For each={names()}>
                  {(name) => (
                    <button
                      type="button"
                      class={styles.sheetTab}
                      aria-pressed={flow.selectedSheet() === name ? 'true' : 'false'}
                      disabled={flow.loading()}
                      onClick={() => {
                        flow.chooseUploadedSheet(name)
                      }}
                    >
                      {name}
                    </button>
                  )}
                </For>
              </div>
              <p class={styles.sheetPickerHint}>
                This workbook has {names().length} sheets. Choose another to match its columns
                instead.
              </p>
            </div>
          )}
        </Show>
        <StepMessage flow={flow} />
        <p class={styles.mappingSubtitle} data-test-id="import-map-intro">
          Match your columns. Starred fields are required.
        </p>

        <div class={styles.mappingGrid}>
          <For each={FIELD_NAMES}>
            {(field) => (
              <div class={styles.mappingField}>
                <label class={styles.mappingLabel}>
                  {field.label}
                  {field.required && <span class={styles.required}>*</span>}
                </label>
                <select
                  class={styles.mappingSelect}
                  data-test-id={`import-map-${field.key}`}
                  value={flow.columnMapping()[field.key] ?? ''}
                  onChange={(e) => {
                    flow.handleColumnMappingChange(field.key, parseInt(e.target.value))
                  }}
                >
                  <option value="">-- Select column --</option>
                  <For each={headers()}>{(h, i) => <option value={i()}>{h}</option>}</For>
                </select>
              </div>
            )}
          </For>
        </div>
      </div>

      {/* Category type review */}
      <div class={styles.categoryReview}>
        <div
          style={{
            display: 'flex',
            'align-items': 'center',
            gap: '16px',
            'margin-bottom': '16px',
            'flex-wrap': 'wrap',
          }}
        >
          <h3 class={styles.categoryReviewTitle} style={{ margin: 0 }}>
            Category types
          </h3>
          <Show when={hasValues()}>
            <label
              style={{
                display: 'flex',
                'align-items': 'center',
                gap: '6px',
                'font-size': '13px',
                color: 'var(--text-secondary)',
              }}
            >
              Tracking start date:
              <input
                type="date"
                value={flow.universalStartDate()}
                onchange={(e) => {
                  flow.applyUniversalStartDate(e.currentTarget.value)
                }}
                style={{
                  padding: '4px 8px',
                  border: '1px solid var(--border)',
                  'border-radius': '4px',
                  'font-size': '13px',
                  background: 'var(--bg)',
                  color: 'var(--text)',
                }}
              />
            </label>
          </Show>
        </div>
        {/* With no Category or Means of Payment column, the table was a header over no rows. */}
        <Show
          when={hasValues()}
          fallback={
            <p
              class={styles.dropzoneHint}
              style={{ margin: 0 }}
              data-test-id="import-category-types-empty"
            >
              Map a Category or Means of Payment column to choose, for each of its values, whether
              it's an expense, income, an account, excluded from totals, or money lent or borrowed.
            </p>
          }
        >
          <div style="max-height: 400px; overflow-y: auto;">
            <table class={styles.categoryTable} data-test-id="import-category-types">
              <thead>
                <tr>
                  <th>Category</th>
                  <th class={styles.categoryTableType}>Type</th>
                  <th class={styles.categoryTableConfig}>Account setup</th>
                </tr>
              </thead>
              <tbody>
                {/* mappingValues, not detectCategories: the Means-of-Payment / transfer-destination
                  values become accounts on import, and an account this run will create has to be
                  visible here — with its balance setup — not created silently. */}
                <For each={flow.mappingValues()}>
                  {(category) => {
                    const currentType = () => flow.categoryTypes()[category] || 'expense'
                    const isAccount = () => currentType() === 'account'
                    return (
                      <tr>
                        <td class={styles.categoryTableName}>{category}</td>
                        <td class={styles.categoryTableType}>
                          <div class={styles.pillGroup}>
                            <button
                              class={`${styles.pill} ${currentType() === 'expense' ? styles.expenseActive : ''}`}
                              onClick={() => {
                                flow.handleCategoryTypeToggle(category, 'expense')
                              }}
                            >
                              Expense
                            </button>
                            <button
                              class={`${styles.pill} ${currentType() === 'income' ? styles.incomeActive : ''}`}
                              onClick={() => {
                                flow.handleCategoryTypeToggle(category, 'income')
                              }}
                            >
                              Income
                            </button>
                            <button
                              class={`${styles.pill} ${isAccount() ? styles.accountActive : ''}`}
                              onClick={() => {
                                flow.handleCategoryTypeToggle(category, 'account')
                              }}
                            >
                              Account
                            </button>
                            {/* Its rows keep their type and file under it, and the category is
                                made with Exclude from totals & charts on (shared/importPlan.ts). */}
                            <button
                              class={`${styles.pill} ${currentType() === 'excluded' ? styles.excludedActive : ''}`}
                              onClick={() => {
                                flow.handleCategoryTypeToggle(category, 'excluded')
                              }}
                            >
                              Excluded from totals
                            </button>
                            <button
                              class={`${styles.pill} ${currentType() === 'loan' ? styles.loanActive : ''}`}
                              data-test-id="import-type-loan"
                              onClick={() => {
                                flow.handleCategoryTypeToggle(category, 'loan')
                              }}
                            >
                              Money lent or borrowed
                            </button>
                          </div>
                        </td>
                        <td class={styles.categoryTableConfig}>
                          {isAccount() ? (
                            <div class={styles.accountConfig}>
                              <select
                                class={styles.accountTypeSelect}
                                value={flow.accountTypeOf(category)}
                                onchange={(e) => {
                                  const v = { ...flow.accountTypes() }
                                  v[category] = e.currentTarget.value
                                  flow.setAccountTypes(v)
                                }}
                              >
                                <For each={IMPORT_ACCOUNT_TYPES}>
                                  {(choice) => (
                                    <option
                                      value={choice.value}
                                      selected={choice.value === flow.accountTypeOf(category)}
                                    >
                                      {choice.label}
                                    </option>
                                  )}
                                </For>
                              </select>
                              <input
                                type="text"
                                inputmode="decimal"
                                class={styles.accountBalanceInput}
                                placeholder={`Starting balance (${getLocalCurrency()})`}
                                title={`Account starting balance in ${getLocalCurrency()}`}
                                value={flow.accountBalances()[category] || ''}
                                oninput={(e) => {
                                  const v = { ...flow.accountBalances() }
                                  v[category] = e.currentTarget.value
                                  flow.setAccountBalances(v)
                                }}
                              />
                              <input
                                type="date"
                                class={styles.accountDateInput}
                                placeholder="Start date"
                                title="Date the account was opened or when tracking began. Left empty, it starts the day before its first row in this import."
                                value={flow.accountBalanceDates()[category] || ''}
                                onchange={(e) => {
                                  const v = { ...flow.accountBalanceDates() }
                                  v[category] = e.currentTarget.value
                                  flow.setAccountBalanceDates(v)
                                }}
                              />
                            </div>
                          ) : (
                            // In words: a bare dash left the column's empty cell unexplained.
                            <span class={styles.categoryTableNone}>Not an account</span>
                          )}
                        </td>
                      </tr>
                    )
                  }}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </div>

      <div class={styles.previewHeader}>
        <span data-test-id="import-map-totals">
          {flow.currentRows().length} row{flow.currentRows().length === 1 ? '' : 's'} ·{' '}
          {Object.keys(flow.columnMapping()).length} of 12 columns mapped
        </span>
        <Show when={!props.embedded}>
          <div class={styles.previewActions}>
            {/* Neutral, so Continue is the one that stands out: outlined in the primary colour,
                Cancel read as much like the step's action as Continue did. */}
            <button
              class={`${styles.btn} ${styles.btnSecondary}`}
              onClick={() => {
                ;(props.onCancel ?? flow.resetForm)()
              }}
            >
              Cancel
            </button>
            <button
              class={`${styles.btn} ${styles.btnPrimary}`}
              data-test-id="import-continue-preview"
              onClick={() => {
                void flow.goToPreview()
              }}
              disabled={flow.loading()}
            >
              Continue to preview
            </button>
          </div>
        </Show>
      </div>
    </>
  )
}
