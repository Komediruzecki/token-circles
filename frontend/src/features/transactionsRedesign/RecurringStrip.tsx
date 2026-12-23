/**
 * RecurringStrip: flat hairline collapsible recurring rules strip for TransactionsRedesign.
 * Preserves the exact recurringListOpen storage key, "Recurring Transactions" heading,
 * "Add recurring transaction" last row (data-test-id="recurring-add-row", >= 44px touch height),
 * and createRecurringForm modal (data-test-id="recurring-modal") with 16px touch inputs.
 */
import { createMemo, createSignal, For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { RECURRING_FREQUENCIES, RECURRING_TYPES } from '../../../../shared/recurringSchema'
import { Figure, FigureBar } from '../../components/Figure'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import { Writable } from '../../components/WriteGate'
import { api, errorStatus, formatCurrency, getLocalCurrency, toast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { profileReadScope } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import { entityVersion } from '../../core/dataVersions'
import { headerAddsShown } from '../../core/orbitAdd'
import { refetchOnActive } from '../../core/pageVisibility'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { createRecurringForm, ruleName } from '../recurringForm'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './TransactionsRedesign.module.css'
import type { ReadState } from '../../components/Figure'
import type { Category, RecurringTransaction } from '../../types/models'

const OPEN_KEY = 'recurringListOpen'

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) === '1'
  } catch {
    return false
  }
}

function notOffered(offered: readonly string[], stored: string | undefined): string | null {
  return stored && !offered.includes(stored) ? stored : null
}

const asLabel = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1)

function monthlyEquivalent(item: RecurringTransaction): number {
  const amt = Math.abs(item.amount || 0)
  switch (item.frequency) {
    case 'daily':
      return amt * 30
    case 'weekly':
      return (amt * 52) / 12
    case 'yearly':
      return amt / 12
    default:
      return amt
  }
}

export interface RecurringStripProps {
  categories: Category[]
  accounts: Array<{ id: number; name: string }>
}

export default function RecurringStrip(props: RecurringStripProps) {
  const state = useAppState()
  const [items, setItems] = createSignal<RecurringTransaction[]>([])
  /** Whether the list was read: "0 active" and "No recurring rules" wait for an answer. */
  const [itemsRead, setItemsRead] = createSignal<ReadState>('waiting')
  const remembers = !headerAddsShown()
  const [expanded, setExpandedNow] = createSignal(remembers && readOpen())
  const [populating, setPopulating] = createSignal<ReadonlySet<number>>(new Set())

  const ruleForm = createRecurringForm()
  useSheetViewport(() => ruleForm.isOpen())

  const setExpanded = (open: boolean) => {
    setExpandedNow(open)
    if (!remembers) return
    try {
      localStorage.setItem(OPEN_KEY, open ? '1' : '0')
    } catch {
      /* ignore storage errors */
    }
  }

  let itemsAsked = 0
  let itemsShown = 0
  let itemsShownFor = ''

  const loadItems = async () => {
    const asked = ++itemsAsked
    const scope = profileReadScope()
    try {
      const data = await api.getRecurring()
      if (!Array.isArray(data)) throw new TypeError('The recurring list is not a list')
      if (asked < itemsShown) return
      itemsShown = asked
      itemsShownFor = scope
      setItems(data)
      setItemsRead('ready')
    } catch {
      if (asked < itemsShown || itemsShownFor === scope) return
      itemsShown = asked
      itemsShownFor = scope
      setItems([])
      setItemsRead('failed')
    }
  }

  refetchOnActive(
    'transactions',
    () => [state.profileVersion, entityVersion('recurring'), entityVersion('categories')],
    () => {
      void loadItems()
    }
  )

  const monthlyTotal = createMemo(() =>
    items().reduce((sum, item) => sum + monthlyEquivalent(item), 0)
  )

  const summaryMeta = createMemo(() => {
    const count = items().length
    if (count === 0) return '0 active'
    return `${count} active · ${formatCurrency(monthlyTotal(), getLocalCurrency())}/mo`
  })

  const handleDelete = async (item: RecurringTransaction) => {
    if (
      !(await showConfirm(`Delete recurring "${item.description}"?`, {
        danger: true,
        confirmText: 'Delete',
      }))
    ) {
      return
    }
    try {
      await api.deleteRecurring(item.id)
      toast(`Deleted ${ruleName(item.description)}.`, 'success')
    } catch (error) {
      if (errorStatus(error) === 404) {
        toast('That recurring transaction was already deleted.', 'info')
        void loadItems()
        return
      }
      toast(plainMessage(error, "Couldn't delete the recurring transaction. Try again."), 'error')
    }
  }

  const handlePopulate = async (item: RecurringTransaction) => {
    if (populating().has(item.id)) return
    setPopulating((ids) => new Set(ids).add(item.id))
    try {
      await api.populateRecurring(item.id)
      toast(`Added ${ruleName(item.description)} to your transactions.`, 'success')
    } catch (error) {
      if (errorStatus(error) === 404) {
        toast('That recurring transaction was already deleted.', 'info')
        void loadItems()
        return
      }
      toast(plainMessage(error, "Couldn't add it to your transactions. Try again."), 'error')
    } finally {
      setPopulating((ids) => {
        const left = new Set(ids)
        left.delete(item.id)
        return left
      })
    }
  }

  return (
    <section class={styles.recurringCard} data-test-id="recurring-strip">
      <div
        class={styles.recurringHeader}
        onClick={() => {
          setExpanded(!expanded())
        }}
      >
        <button
          type="button"
          class={styles.recurringToggle}
          data-test-id="recurring-strip-toggle"
          aria-expanded={expanded()}
          onClick={(e) => {
            e.stopPropagation()
            setExpanded(!expanded())
          }}
        >
          <svg
            width="15"
            height="15"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            viewBox="0 0 24 24"
            class={styles.recurringChevron}
            classList={{ [styles.recurringChevronOpen]: expanded() }}
            aria-hidden="true"
          >
            <path d="M9 18l6-6-6-6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <h2 class={styles.recurringHeading}>Recurring Transactions</h2>
        </button>
        <span class={styles.recurringMeta}>
          <Figure state={itemsRead()} chars={8}>
            {summaryMeta()}
          </Figure>
        </span>
      </div>

      <Show when={expanded()}>
        <div class={styles.recurringBody}>
          <Show
            when={items().length > 0}
            fallback={
              <div class={styles.recurringEmpty}>
                <Show
                  when={itemsRead() !== 'failed'}
                  fallback={
                    <DidNotLoad testId="recurring" onRetry={() => void loadItems()}>
                      Your recurring rules didn't load.
                    </DidNotLoad>
                  }
                >
                  <Show when={itemsRead() === 'ready'} fallback={<FigureBar chars={28} />}>
                    No recurring rules set up yet.
                  </Show>
                </Show>
              </div>
            }
          >
            <For each={items()}>
              {(item) => (
                <div class={styles.recurringRow} data-test-id="recurring-item">
                  <div class={styles.recurringInfo}>
                    <span
                      class={styles.recurringDot}
                      style={{ 'background-color': item.category_color || 'var(--primary)' }}
                      aria-hidden="true"
                    />
                    <span class={styles.recurringName}>{item.description}</span>
                    <span class={styles.recurringFreq}>{item.frequency}</span>
                  </div>
                  <div class={styles.recurringRight}>
                    <span
                      class={styles.recurringAmount}
                      classList={{
                        [styles.toneIncome]: item.type === 'income',
                        [styles.toneExpense]: item.type === 'expense',
                        [styles.toneTransfer]: item.type === 'transfer',
                      }}
                    >
                      {item.type === 'expense' ? '-' : item.type === 'income' ? '+' : ''}
                      {formatCurrency(item.amount, getLocalCurrency())}
                    </span>
                    <span class={styles.recurringNext}>
                      {item.next_date ? formatDate(item.next_date) : '-'}
                    </span>
                    <Writable>
                      <div class={styles.recurringActions}>
                        <button
                          type="button"
                          class={styles.recurringIconBtn}
                          title="Add to transactions"
                          aria-label={`Add ${item.description} to transactions`}
                          aria-disabled={populating().has(item.id) ? 'true' : undefined}
                          onClick={() => {
                            void handlePopulate(item)
                          }}
                        >
                          <svg
                            width="14"
                            height="14"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                          >
                            <path d="M12 5v14M5 12h14" stroke-linecap="round" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          class={styles.recurringIconBtn}
                          title="Edit"
                          aria-label={`Edit ${item.description}`}
                          onClick={() => {
                            ruleForm.openEdit(item)
                          }}
                        >
                          <svg
                            width="14"
                            height="14"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                          >
                            <path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          class={`${styles.recurringIconBtn} ${styles.recurringIconBtnDanger}`}
                          title="Delete"
                          aria-label={`Delete ${item.description}`}
                          onClick={() => {
                            void handleDelete(item)
                          }}
                        >
                          <svg
                            width="14"
                            height="14"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                          >
                            <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    </Writable>
                  </div>
                </div>
              )}
            </For>
          </Show>

          <Writable>
            <button
              type="button"
              class={styles.recurringAddRow}
              data-test-id="recurring-add-row"
              onClick={() => {
                ruleForm.openNew()
              }}
            >
              <svg
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" stroke-linecap="round" />
              </svg>
              Add recurring transaction
            </button>
          </Writable>
        </div>
      </Show>

      {/* Recurring Add / Edit Modal (flat hairline + keyboard-aware bottom sheet on mobile) */}
      <Show when={ruleForm.isOpen()}>
        <div
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) ruleForm.close()
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, {
                onEscape: () => {
                  ruleForm.close()
                },
              })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="recurring-modal-heading"
            data-test-id="recurring-modal"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h3 id="recurring-modal-heading" class={shell.modalTitle}>
                {ruleForm.editing() ? 'Edit recurring rule' : 'Add recurring rule'}
              </h3>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close"
                onClick={() => {
                  ruleForm.close()
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path
                    d="M6 6l12 12M18 6L6 18"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>

            <form
              id="recurring-rule-form"
              class={styles.drawerForm}
              {...ruleForm.attrs}
              data-test-id="recurring-form"
            >
              <FormNotice form={ruleForm} testId="recurring-form-notice" />

              <Field
                form={ruleForm}
                name="description"
                label="Description"
                class={styles.fieldGroup}
                labelClass={styles.fieldLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={styles.fieldControl}
                    data-test-id="recurring-form-description"
                    value={ruleForm.values.description}
                    onInput={(e) => ruleForm.set('description', e.currentTarget.value)}
                  />
                )}
              </Field>

              <div class={styles.fieldGrid2}>
                <Field
                  form={ruleForm}
                  name="amount"
                  label="Amount"
                  class={styles.fieldGroup}
                  labelClass={styles.fieldLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputmode="decimal"
                      class={styles.fieldControl}
                      placeholder="0.00"
                      data-test-id="recurring-form-amount"
                      value={ruleForm.values.amount}
                      onInput={(e) => ruleForm.set('amount', e.currentTarget.value)}
                    />
                  )}
                </Field>

                <Field
                  form={ruleForm}
                  name="type"
                  label="Type"
                  class={styles.fieldGroup}
                  labelClass={styles.fieldLabel}
                >
                  {(control) => (
                    <select
                      {...control}
                      class={styles.fieldControl}
                      data-test-id="recurring-form-type"
                      value={ruleForm.values.type}
                      onInput={(e) => ruleForm.set('type', e.currentTarget.value)}
                    >
                      <option value="expense">Expense</option>
                      <option value="income">Income</option>
                      <option value="transfer">Transfer</option>
                      <Show when={notOffered(RECURRING_TYPES, ruleForm.editing()?.type)}>
                        {(stored) => (
                          <option value={stored()} selected={ruleForm.values.type === stored()}>
                            {asLabel(stored())}
                          </option>
                        )}
                      </Show>
                    </select>
                  )}
                </Field>
              </div>

              <div class={styles.fieldGrid2}>
                <Field
                  form={ruleForm}
                  name="frequency"
                  label="Frequency"
                  class={styles.fieldGroup}
                  labelClass={styles.fieldLabel}
                >
                  {(control) => (
                    <select
                      {...control}
                      class={styles.fieldControl}
                      data-test-id="recurring-form-frequency"
                      value={ruleForm.values.frequency}
                      onInput={(e) => ruleForm.set('frequency', e.currentTarget.value)}
                    >
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                      <option value="yearly">Yearly</option>
                      <Show when={notOffered(RECURRING_FREQUENCIES, ruleForm.editing()?.frequency)}>
                        {(stored) => (
                          <option
                            value={stored()}
                            selected={ruleForm.values.frequency === stored()}
                          >
                            {asLabel(stored())}
                          </option>
                        )}
                      </Show>
                    </select>
                  )}
                </Field>

                <Field
                  form={ruleForm}
                  name="day_of_month"
                  label="Day of month"
                  class={styles.fieldGroup}
                  labelClass={styles.fieldLabel}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      inputmode="numeric"
                      class={styles.fieldControl}
                      placeholder="1-31"
                      data-test-id="recurring-form-day"
                      value={ruleForm.values.day_of_month}
                      onInput={(e) => ruleForm.set('day_of_month', e.currentTarget.value)}
                    />
                  )}
                </Field>
              </div>

              <Field
                form={ruleForm}
                name="next_date"
                label="Next date"
                class={styles.fieldGroup}
                labelClass={styles.fieldLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="date"
                    class={styles.fieldControl}
                    data-test-id="recurring-form-next-date"
                    value={ruleForm.values.next_date}
                    onInput={(e) => ruleForm.set('next_date', e.currentTarget.value)}
                  />
                )}
              </Field>

              <div class={styles.fieldGrid2}>
                <Field
                  form={ruleForm}
                  name="account_id"
                  label={ruleForm.values.type === 'transfer' ? 'From account' : 'Account'}
                  class={styles.fieldGroup}
                  labelClass={styles.fieldLabel}
                >
                  {(control) => (
                    <select
                      {...control}
                      class={styles.fieldControl}
                      data-test-id="recurring-form-account"
                      value={ruleForm.values.account_id}
                      onInput={(e) => ruleForm.set('account_id', e.currentTarget.value)}
                    >
                      <option value="">None (reminder only)</option>
                      <For each={props.accounts}>
                        {(acc) => (
                          <option
                            value={String(acc.id)}
                            selected={String(acc.id) === ruleForm.values.account_id}
                          >
                            {acc.name}
                          </option>
                        )}
                      </For>
                    </select>
                  )}
                </Field>

                <Show when={ruleForm.values.type === 'transfer'}>
                  <Field
                    form={ruleForm}
                    name="transfer_account_id"
                    label="To account"
                    class={styles.fieldGroup}
                    labelClass={styles.fieldLabel}
                  >
                    {(control) => (
                      <select
                        {...control}
                        class={styles.fieldControl}
                        data-test-id="recurring-form-transfer-account"
                        value={ruleForm.values.transfer_account_id}
                        onInput={(e) => ruleForm.set('transfer_account_id', e.currentTarget.value)}
                      >
                        <option value="">Select destination...</option>
                        <For each={props.accounts}>
                          {(acc) => (
                            <option
                              value={String(acc.id)}
                              selected={String(acc.id) === ruleForm.values.transfer_account_id}
                            >
                              {acc.name}
                            </option>
                          )}
                        </For>
                      </select>
                    )}
                  </Field>
                </Show>
              </div>

              <Field
                form={ruleForm}
                name="category_id"
                label="Category"
                class={styles.fieldGroup}
                labelClass={styles.fieldLabel}
              >
                {(control) => (
                  <select
                    {...control}
                    class={styles.fieldControl}
                    data-test-id="recurring-form-category"
                    value={ruleForm.values.category_id}
                    onInput={(e) => ruleForm.set('category_id', e.currentTarget.value)}
                  >
                    <option value="">Select category...</option>
                    <For each={props.categories}>
                      {(cat) => (
                        <option
                          value={String(cat.id)}
                          selected={String(cat.id) === ruleForm.values.category_id}
                        >
                          {cat.name}
                        </option>
                      )}
                    </For>
                  </select>
                )}
              </Field>

              <Field
                form={ruleForm}
                name="notes"
                label="Notes"
                class={styles.fieldGroup}
                labelClass={styles.fieldLabel}
              >
                {(control) => (
                  <textarea
                    {...control}
                    class={styles.fieldControl}
                    rows="2"
                    data-test-id="recurring-form-notes"
                    value={ruleForm.values.notes}
                    onInput={(e) => ruleForm.set('notes', e.currentTarget.value)}
                  />
                )}
              </Field>
            </form>

            <div class={shell.modalFooter}>
              <button
                type="button"
                class={shell.btnSecondary}
                onClick={() => {
                  ruleForm.close()
                }}
              >
                Cancel
              </button>
              <SubmitButton
                form="recurring-rule-form"
                class={shell.btnPrimary}
                data-test-id="recurring-form-submit"
                busy={ruleForm.submitting()}
              >
                Save
              </SubmitButton>
            </div>
          </div>
        </div>
      </Show>
    </section>
  )
}
