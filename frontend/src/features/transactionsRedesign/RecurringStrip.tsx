/**
 * RecurringStrip: flat hairline collapsible strip of the recurring transactions, for TransactionsRedesign.
 * Preserves the exact recurringListOpen storage key, "Recurring transactions" heading and
 * "Add recurring transaction" last row (data-test-id="recurring-add-row", >= 44px touch height).
 * RecurringDialog.tsx adds and changes one.
 */
import { createMemo, createSignal, For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import CategoryDot from '../../components/CategoryDot'
import { Figure, FigureBar } from '../../components/Figure'
import { Writable } from '../../components/WriteGate'
import { api, errorStatus, formatCurrency, getLocalCurrency, toast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { profileReadScope } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import { entityVersion } from '../../core/dataVersions'
import { headerAddsShown } from '../../core/orbitAdd'
import { refetchOnActive } from '../../core/pageVisibility'
import { createRecurringForm } from '../recurringForm'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import RecurringDialog from './RecurringDialog'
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

/** One of them as a message names it. */
const ruleName = (description: string): string => {
  const name = description.trim()
  return name ? `"${name}"` : 'the recurring transaction'
}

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
  /** Whether the list was read: "0 active" and "No recurring transactions" wait for an answer. */
  const [itemsRead, setItemsRead] = createSignal<ReadState>('waiting')
  const remembers = !headerAddsShown()
  const [expanded, setExpandedNow] = createSignal(remembers && readOpen())
  const [populating, setPopulating] = createSignal<ReadonlySet<number>>(new Set())

  const ruleForm = createRecurringForm()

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
    <>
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
            <h2 class={styles.recurringHeading}>Recurring transactions</h2>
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
                        Your recurring transactions didn't load.
                      </DidNotLoad>
                    }
                  >
                    <Show when={itemsRead() === 'ready'} fallback={<FigureBar chars={28} />}>
                      No recurring transactions yet.
                    </Show>
                  </Show>
                </div>
              }
            >
              <For each={items()}>
                {(item) => (
                  <div class={styles.recurringRow} data-test-id="recurring-item">
                    <div class={styles.recurringInfo}>
                      <CategoryDot color={item.category_color} />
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
      </section>
      <RecurringDialog form={ruleForm} categories={props.categories} accounts={props.accounts} />
    </>
  )
}
