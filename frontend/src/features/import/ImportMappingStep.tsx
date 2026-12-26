/**
 * Column-mapping step of the import flow: map source columns onto the 12 target
 * fields (three of them required, and starred) and review detected category types (with per-account setup for values
 * flagged as accounts). Shared by the Import page and the onboarding wizard.
 */
import { createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js'
import { ACCOUNT_MESSAGES } from '../../../../shared/accountSchema'
import { IMPORT_FIELDS } from '../../../../shared/importMapping.messages'
import BelowZero, { cardAhead } from '../../components/BelowZero'
import { FloatingInput } from '../../components/form'
import InfoTip from '../../components/InfoTip'
import { getLocalCurrency } from '../../core/api'
import { FIELD_NAMES } from '../../core/importMapping'
import { slots, withSlots } from '../../core/richText'
import { readAmount } from '../../core/typedNumber'
import { WORDS } from '../../core/words.messages'
import styles from '../Import.module.css'
import { IMPORT_ACCOUNT_TYPES } from './accountTypeChoices'
import { IMPORT_MAPPING } from './importMappingStep.messages'
import { importSourceName } from './importSourceName'
import { StepMessage } from './StepMessage'
import type { JSX } from 'solid-js'
import type { ImportFlow, UploadResult } from './importFlow'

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
    ? IMPORT_MAPPING.sheetOf({ file: upload.filename, sheet: upload.sheetName })
    : importSourceName(upload.filename)
}

/** What an account held on its start date, and the button that puts it below zero. */
function StartingBalance(props: {
  type: string
  value: string
  error?: string
  onInput: (value: string) => void
  onField?: (el: HTMLInputElement | undefined) => void
}): JSX.Element {
  let field: HTMLInputElement | undefined
  const errorId = createUniqueId()
  const aheadId = createUniqueId()
  const ahead = () => cardAhead(props.type, props.value)
  onCleanup(() => {
    props.onField?.(undefined)
  })
  return (
    <div>
      <FloatingInput
        ref={(el) => {
          field = el
          props.onField?.(el)
        }}
        label={IMPORT_MAPPING.startingBalance({ currency: getLocalCurrency() })}
        inputmode="decimal"
        testId="import-account-balance"
        invalid={Boolean(props.error)}
        describedby={props.error ? errorId : ahead() ? aheadId : undefined}
        value={props.value}
        onInput={props.onInput}
      />
      <Show when={props.error}>
        {(words) => (
          <p
            id={errorId}
            class={styles.accountBalanceError}
            data-test-id="import-account-balance-error"
          >
            {words()}
          </p>
        )}
      </Show>
      <Show when={!props.error && ahead()}>
        {(words) => (
          <p id={aheadId} class={styles.accountBalanceHint}>
            {words()}
          </p>
        )}
      </Show>
      <BelowZero
        type={props.type}
        value={props.value}
        onInput={props.onInput}
        field={() => field}
        testId="import-account-balance-below"
      />
    </div>
  )
}

/** Whether a starting balance typed for an account cannot be read as a number. */
const unreadBalance = (value: string | undefined): boolean => {
  const trimmed = (value ?? '').trim()
  return trimmed !== '' && readAmount(trimmed) === null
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
  // Account rows whose starting balance was refused on Continue (e.g. a lone minus after pressing
  // Owed with nothing typed): marked at their own field instead of failing on the last step.
  const [refusedBalances, setRefusedBalances] = createSignal<ReadonlySet<string>>(new Set())
  const balanceFields = new Map<string, HTMLInputElement>()
  const clearBalanceError = (name: string) => {
    if (!refusedBalances().has(name)) return
    const next = new Set(refusedBalances())
    next.delete(name)
    setRefusedBalances(next)
  }
  const continueToPreview = () => {
    const types = flow.categoryTypes()
    const balances = flow.accountBalances()
    const bad = flow
      .mappingValues()
      .filter((name) => types[name] === 'account' && unreadBalance(balances[name]))
    if (bad.length > 0) {
      setRefusedBalances(new Set(bad))
      balanceFields.get(bad[0])?.focus()
      return
    }
    setRefusedBalances(new Set<string>())
    void flow.goToPreview()
  }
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
        <h2 class={styles.mappingTitle}>{IMPORT_MAPPING.title}</h2>
        <Show when={mappingSource(flow.uploadResult())}>
          {(source) => (
            <p class={styles.mappingSource} data-test-id="import-map-source">
              {withSlots(IMPORT_MAPPING.from(slots('source')), {
                source: () => <strong>{source()}</strong>,
              })}
            </p>
          )}
        </Show>
        {/* A delete marked the sheet's choices to check: why this step opened first (F4). The
            import run from here clears the mark. */}
        <Show
          when={
            flow.activeImportTab() === 'google-sheets' && flow.rememberedChoices()?.check_reason
          }
        >
          {(reason) => (
            <p class={styles.mappingCheck} data-test-id="import-map-check">
              {IMPORT_MAPPING.check(reason())}
            </p>
          )}
        </Show>
        {/* A sheet an import brought in before starts from that import's choices (F4). */}
        <Show
          when={
            flow.activeImportTab() === 'google-sheets' &&
            flow.rememberedChoices() &&
            !flow.remembersNoColumn()
          }
        >
          <p class={styles.mappingSource} data-test-id="import-map-remembered">
            {IMPORT_MAPPING.remembered}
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
                {IMPORT_MAPPING.sheet}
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
              <p class={styles.sheetPickerHint}>{IMPORT_MAPPING.sheets(names().length)}</p>
            </div>
          )}
        </Show>
        <StepMessage flow={flow} />
        <p class={styles.mappingSubtitle} data-test-id="import-map-intro">
          {IMPORT_MAPPING.starred}
        </p>

        <div class={styles.mappingGrid}>
          <For each={FIELD_NAMES}>
            {(field) => (
              <div class={styles.mappingField}>
                <label class={styles.mappingLabel}>
                  {IMPORT_FIELDS[field.key]}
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
                  <option value="">{IMPORT_MAPPING.selectColumn}</option>
                  <For each={headers()}>{(h, i) => <option value={i()}>{h}</option>}</For>
                </select>
              </div>
            )}
          </For>
        </div>
      </div>

      {/* Category type review */}
      <div class={styles.categoryReview} data-test-id="import-map-values">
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
            {IMPORT_MAPPING.types}
          </h3>
          <Show when={hasValues()}>
            <div class={styles.trackingStart}>
              <FloatingInput
                label={IMPORT_MAPPING.trackingStart}
                type="date"
                testId="import-tracking-start"
                value={flow.universalStartDate()}
                onChange={(value) => {
                  flow.applyUniversalStartDate(value)
                }}
              />
              <InfoTip
                label={IMPORT_MAPPING.trackingStartAbout}
                testId="import-tracking-start-info"
                text={IMPORT_MAPPING.trackingStartInfo}
              />
            </div>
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
              {IMPORT_MAPPING.noTypes}
            </p>
          }
        >
          <div style="max-height: 400px; overflow-y: auto;">
            <table class={styles.categoryTable} data-test-id="import-category-types">
              <thead>
                <tr>
                  <th>{IMPORT_MAPPING.category}</th>
                  <th class={styles.categoryTableType}>{IMPORT_MAPPING.type}</th>
                  <th class={styles.categoryTableConfig}>{IMPORT_MAPPING.accountSetup}</th>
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
                              {IMPORT_MAPPING.typeOf('expense')}
                            </button>
                            <button
                              class={`${styles.pill} ${currentType() === 'income' ? styles.incomeActive : ''}`}
                              onClick={() => {
                                flow.handleCategoryTypeToggle(category, 'income')
                              }}
                            >
                              {IMPORT_MAPPING.typeOf('income')}
                            </button>
                            <button
                              class={`${styles.pill} ${isAccount() ? styles.accountActive : ''}`}
                              onClick={() => {
                                flow.handleCategoryTypeToggle(category, 'account')
                              }}
                            >
                              {IMPORT_MAPPING.typeOf('account')}
                            </button>
                            {/* Its rows keep their type and file under it, and the category is
                                made with Exclude from totals & charts on (shared/importPlan.ts). */}
                            <button
                              class={`${styles.pill} ${currentType() === 'excluded' ? styles.excludedActive : ''}`}
                              onClick={() => {
                                flow.handleCategoryTypeToggle(category, 'excluded')
                              }}
                            >
                              {IMPORT_MAPPING.typeOf('excluded')}
                            </button>
                            <button
                              class={`${styles.pill} ${currentType() === 'loan' ? styles.loanActive : ''}`}
                              data-test-id="import-type-loan"
                              onClick={() => {
                                flow.handleCategoryTypeToggle(category, 'loan')
                              }}
                            >
                              {IMPORT_MAPPING.typeOf('loan')}
                            </button>
                          </div>
                        </td>
                        <td class={styles.categoryTableConfig}>
                          {isAccount() ? (
                            <div class={styles.accountConfig} role="group" aria-label={category}>
                              <select
                                class={styles.accountTypeSelect}
                                aria-label={IMPORT_MAPPING.accountType}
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
                              <FloatingInput
                                label={IMPORT_MAPPING.startDate}
                                type="date"
                                testId="import-account-start"
                                value={flow.accountBalanceDates()[category] || ''}
                                onChange={(value) => {
                                  flow.setAccountBalanceDates({
                                    ...flow.accountBalanceDates(),
                                    [category]: value,
                                  })
                                }}
                              />
                              <StartingBalance
                                type={flow.accountTypeOf(category)}
                                value={flow.accountBalances()[category] || ''}
                                error={
                                  refusedBalances().has(category)
                                    ? ACCOUNT_MESSAGES.startingBalance
                                    : undefined
                                }
                                onField={(el) => {
                                  if (el) balanceFields.set(category, el)
                                  else balanceFields.delete(category)
                                }}
                                onInput={(value) => {
                                  clearBalanceError(category)
                                  flow.setAccountBalances({
                                    ...flow.accountBalances(),
                                    [category]: value,
                                  })
                                }}
                              />
                            </div>
                          ) : (
                            // In words: a bare dash left the column's empty cell unexplained.
                            <span class={styles.categoryTableNone}>
                              {IMPORT_MAPPING.notAnAccount}
                            </span>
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
          {IMPORT_MAPPING.totals(flow.currentRows().length, {
            mapped: Object.keys(flow.columnMapping()).length,
          })}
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
              {WORDS.cancel}
            </button>
            <button
              class={`${styles.btn} ${styles.btnPrimary}`}
              data-test-id="import-continue-preview"
              onClick={() => {
                continueToPreview()
              }}
              disabled={flow.loading()}
            >
              {IMPORT_MAPPING.toPreview}
            </button>
          </div>
        </Show>
      </div>
    </>
  )
}
