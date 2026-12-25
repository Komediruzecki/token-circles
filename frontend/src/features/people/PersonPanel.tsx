/**
 * What opens under a person's row on Who owes whom: what is open with them, the ways to settle it
 * (a repayment, or forgiving the rest of what they owe you), their balance over time and every row
 * in date order. Merging them into someone else and deleting them are in its menu.
 *
 * It opens the way a loan's chart opens under its card on Loans (LoanChartPanel): straight under
 * the row, one at a time, and the row's second press, Close or Escape shuts it (PeoplePage).
 * Opened low on the screen, it scrolls into view once the person's rows have arrived, without
 * taking the row off the top.
 *
 * "Forgive the rest" turns what the person owes you in one currency into spending in a category
 * you pick, dated today (shared/peopleForgive.ts). Remove on the forgiven row opens the loan again.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
} from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { formatPersonBalancePhrase, PERSON_MESSAGES } from '../../../../shared/peopleLedger'
import LineChart from '../../components/charts/LineChart'
import { menuIcon } from '../../components/menuIcon'
import OverflowMenu from '../../components/OverflowMenu'
import { Writable } from '../../components/WriteGate'
import { api, formatCurrency, showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { showConfirm } from '../../core/confirmStore'
import { activeIsReadOnly } from '../../core/profileAccess'
import { WORDS } from '../../core/words.messages'
import { localToday } from '../../utils/period'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './PeoplePage.module.css'
import {
  balanceKey,
  balancePoints,
  balanceSentence,
  ledgerCurrencies,
  MIN_CHART_ROWS,
  rowsIn,
} from './personChart'
import { PANEL } from './personPanel.messages'
import type {
  CurrencyOpenBalance,
  PersonLedgerRow,
  PersonRecord,
  PersonSummaryItem,
} from '../../../../shared/peopleLedger'
import type { OverflowMenuItem } from '../../components/OverflowMenu'
import type { Category } from '../../types/models'

/** A person's rows as GET /api/people/:id/rows answers. */
export interface PersonDetailData {
  person: PersonRecord & { linked_profile_name: string | null }
  rows: PersonLedgerRow[]
  balances: CurrencyOpenBalance[]
  last_date: string | null
  flag_count: number
}

export type PanelStatus = 'loading' | 'ready' | 'error'

interface Props {
  /** The panel's id, which the row's button controls. */
  id: string
  /** The person as the list read them, so the balance and note show before their rows arrive. */
  person: PersonSummaryItem
  /** Their rows, once read. Null while the first read is on its way. */
  detail: PersonDetailData | null
  status: PanelStatus
  /** Whether there is anyone else to merge them into. */
  canMerge: boolean
  /** Whether there is an account to record a repayment on. */
  hasAccounts: boolean
  /** What a loan can be forgiven into: spending categories that do not hold loans. */
  spendingCategories: Category[]
  onRetry: () => void
  onClose: () => void
  onRepayment: () => void
  onMerge: () => void
  onDelete: () => void
}

/**
 * Room kept above the row when the panel is brought into view, under what the page keeps clear at
 * its top (the phone's floating menu button sets the page's scroll-padding-top).
 */
const MARGIN = 16
/** Room kept under the panel: the add button takes the bottom of the window. */
const BELOW = 88

export default function PersonPanel(props: Props) {
  const name = () => props.person.name
  const balances = () => props.person.balances
  /** The balances the person owes you: the ones that can be forgiven. */
  const owed = createMemo(() => balances().filter((b) => b.open >= 0.005))

  // Forgive the rest: one currency at a time, in a form under the actions.
  const [forgiveCurrency, setForgiveCurrency] = createSignal<string | null>(null)
  const [forgiveCategoryId, setForgiveCategoryId] = createSignal('')
  const [forgiveError, setForgiveError] = createSignal<(() => string) | null>(null)
  const [savingForgive, setSavingForgive] = createSignal(false)
  /** The balance the form is open for, while the person still owes you in that currency. */
  const forgiveTarget = createMemo(() => {
    const currency = forgiveCurrency()
    return currency ? (owed().find((b) => b.currency === currency) ?? null) : null
  })

  const openForgive = (currency: string) => {
    if (activeIsReadOnly()) return
    setForgiveCurrency(currency)
    setForgiveCategoryId('')
    setForgiveError(null)
  }

  const handleForgive = async (e: Event) => {
    e.preventDefault()
    const bal = forgiveTarget()
    if (!bal || savingForgive()) return
    const categoryId = parseInt(forgiveCategoryId(), 10)
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      setForgiveError(() => () => PANEL.categoryNeeded)
      return
    }
    const who = name()
    setSavingForgive(true)
    setForgiveError(null)
    try {
      await api.forgivePersonLoan(props.person.id, {
        currency: bal.currency,
        category_id: categoryId,
        date: localToday(),
      })
      setForgiveCurrency(null)
      showToast(
        PANEL.forgiven({ name: who, amount: formatCurrency(bal.open, bal.currency) }),
        'success'
      )
    } catch (err) {
      setForgiveError(() => () => plainMessage(err, PANEL.notForgiven))
    } finally {
      setSavingForgive(false)
    }
  }

  const handleRemoveForgiven = async (row: PersonLedgerRow) => {
    if (activeIsReadOnly()) return
    const who = name()
    const amount = formatCurrency(Math.abs(row.amount), row.currency)
    const confirmed = await showConfirm(PANEL.removeQuestion({ name: who, amount }), {
      title: PANEL.removeTitle,
      danger: true,
      confirmText: PANEL.remove,
    })
    if (!confirmed) return
    try {
      await api.deleteTransaction(row.id)
      showToast(PANEL.removed({ name: who, amount }), 'success')
    } catch (err) {
      showToast(plainMessage(err, PANEL.notRemoved), 'error')
    }
  }

  // The chart shows one currency at a time: the largest open balance first.
  const currencies = createMemo(() => ledgerCurrencies(props.detail?.rows ?? [], balances()))
  const [pickedCurrency, setPickedCurrency] = createSignal<string | null>(null)
  const chartCurrency = createMemo(() => {
    const picked = pickedCurrency()
    const list = currencies()
    return picked && list.includes(picked) ? picked : (list[0] ?? null)
  })

  const menuItems = createMemo<OverflowMenuItem[]>(() => {
    const items: OverflowMenuItem[] = []
    if (props.canMerge) {
      items.push({
        label: PANEL.merge,
        testId: 'person-merge-item',
        icon: menuIcon(<path d="M7 4v6a5 5 0 0 0 5 5h5M14 12l3 3-3 3M7 20v-4" />),
        onSelect: () => {
          props.onMerge()
        },
      })
    }
    items.push({
      label: PANEL.delete,
      testId: 'person-delete-item',
      danger: true,
      icon: menuIcon(
        <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
      ),
      onSelect: () => {
        props.onDelete()
      },
    })
    return items
  })

  const formatRunningAfter = (row: PersonLedgerRow): string => {
    if (Math.abs(row.open_after) < 0.005) return PANEL.afterSettled
    const amount = formatCurrency(Math.abs(row.open_after), row.currency)
    return PANEL.after({ balance: formatPersonBalancePhrase(name(), row.open_after, amount) })
  }

  let section!: HTMLElement
  /**
   * The opening has played. A page that is not shown is display: none, which starts a CSS
   * animation over when it shows again, so from here on the panel is just there.
   */
  const [played, setPlayed] = createSignal(false)
  const settle = () => {
    const opening =
      typeof section.getAnimations === 'function' ? section.getAnimations({ subtree: false }) : []
    void Promise.allSettled(opening.map((animation) => animation.finished)).then(() => {
      setPlayed(true)
    })
  }

  // Opened low on the screen, the panel opens out of sight: bring it into view once the rows have
  // arrived (they change its height), without taking the row off the top.
  const reveal = () => {
    const row = section.previousElementSibling
    const top = section.getBoundingClientRect().top
    const below = top + section.offsetHeight + BELOW - window.innerHeight
    if (below <= 0) return
    const clear = parseFloat(window.getComputedStyle(document.documentElement).scrollPaddingTop)
    const rowTop = row
      ? row.getBoundingClientRect().top - MARGIN - (Number.isFinite(clear) ? clear : 0)
      : top
    const by = Math.min(below, Math.max(0, rowTop))
    if (by <= 0) return
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.scrollBy({ top: by, behavior: still ? 'auto' : 'smooth' })
  }
  let frame = 0
  createEffect(() => {
    if (frame === 0 && props.status !== 'loading' && typeof requestAnimationFrame === 'function') {
      frame = requestAnimationFrame(() => {
        reveal()
        settle()
      })
    }
  })
  onCleanup(() => {
    if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
  })

  return (
    <section
      ref={section}
      id={props.id}
      class={styles.panel}
      aria-label={PANEL.panel({ name: name() })}
      data-test-id="person-panel"
      data-played={played() ? '' : undefined}
    >
      <div class={styles.panelBar}>
        <Writable>
          <Show when={balances().length > 0}>
            <div class={styles.panelActions}>
              <button
                type="button"
                class={shell.btnSecondary}
                data-test-id="record-repayment-btn"
                disabled={!props.hasAccounts}
                title={props.hasAccounts ? undefined : PANEL.accountFirst}
                onClick={() => {
                  props.onRepayment()
                }}
              >
                {PANEL.recordRepayment}
              </button>
              <For each={owed()}>
                {(bal) => (
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    data-test-id="forgive-open-btn"
                    data-currency={bal.currency}
                    aria-label={PANEL.forgiveRestOf({
                      amount: formatCurrency(bal.open, bal.currency),
                    })}
                    aria-expanded={forgiveCurrency() === bal.currency}
                    onClick={() => {
                      openForgive(bal.currency)
                    }}
                  >
                    {PANEL.forgiveRest}
                  </button>
                )}
              </For>
            </div>
          </Show>
        </Writable>
        <div class={styles.panelTools}>
          <Writable>
            <OverflowMenu
              label={PANEL.more({ name: name() })}
              testId="person-panel-menu"
              menuTestId="person-menu"
              class={styles.panelMenu}
              items={menuItems()}
            />
          </Writable>
          <button
            type="button"
            class={styles.panelClose}
            aria-label={WORDS.close}
            title={WORDS.close}
            data-test-id="person-panel-close"
            onClick={() => {
              props.onClose()
            }}
          >
            <svg
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      <Show when={props.person.note}>
        {(note) => (
          <p class={styles.panelNote} data-test-id="person-panel-note">
            {note()}
          </p>
        )}
      </Show>

      <Writable>
        <Show when={forgiveTarget()}>
          {(bal) => (
            <form
              class={styles.forgivePanel}
              data-test-id="forgive-form"
              onSubmit={(e) => void handleForgive(e)}
            >
              <p class={styles.forgiveCopy}>
                {PANEL.forgiveLead({
                  name: name(),
                  amount: formatCurrency(bal().open, bal().currency),
                })}
              </p>
              <Show when={forgiveError()}>
                {(message) => (
                  <div class={styles.formError} role="alert" data-test-id="forgive-form-error">
                    {message()()}
                  </div>
                )}
              </Show>
              <Show
                when={props.spendingCategories.length > 0}
                fallback={
                  <p class={styles.formHint} data-test-id="forgive-no-categories">
                    {PANEL.categoryFirst}{' '}
                    <a href="#categories" class={shell.inlineLink}>
                      {PANEL.openCategories}
                    </a>
                  </p>
                }
              >
                <div class={styles.formGroup}>
                  <label class={styles.formLabel} for={`${props.id}-forgive-category`}>
                    {PANEL.category}
                  </label>
                  <select
                    id={`${props.id}-forgive-category`}
                    class={shell.ctrlSelect}
                    data-test-id="forgive-category-select"
                    value={forgiveCategoryId()}
                    onChange={(e) => {
                      setForgiveCategoryId(e.currentTarget.value)
                    }}
                  >
                    <option value="">{PANEL.chooseCategory}</option>
                    <For each={props.spendingCategories}>
                      {(cat) => (
                        <option
                          value={String(cat.id)}
                          selected={String(cat.id) === forgiveCategoryId()}
                        >
                          {cat.name}
                        </option>
                      )}
                    </For>
                  </select>
                </div>
              </Show>
              <div class={styles.actionRow}>
                <button
                  type="submit"
                  class={shell.btnPrimary}
                  data-test-id="forgive-confirm-btn"
                  disabled={savingForgive() || props.spendingCategories.length === 0}
                >
                  {savingForgive()
                    ? PANEL.forgiving
                    : PANEL.forgive({ amount: formatCurrency(bal().open, bal().currency) })}
                </button>
                <button
                  type="button"
                  class={shell.btnSecondary}
                  data-test-id="forgive-cancel-btn"
                  onClick={() => setForgiveCurrency(null)}
                >
                  {WORDS.cancel}
                </button>
              </div>
            </form>
          )}
        </Show>
      </Writable>

      <Switch>
        <Match when={props.status === 'error' && !props.detail}>
          <div class={styles.panelError} role="alert" data-test-id="person-panel-error">
            <p>{PANEL.didNotLoad({ name: name() })}</p>
            <button
              type="button"
              class={shell.btnSecondary}
              onClick={() => {
                props.onRetry()
              }}
            >
              {WORDS.tryAgain}
            </button>
          </div>
        </Match>
        <Match when={!props.detail}>
          <div class={styles.panelSkeleton} aria-busy="true" data-test-id="person-panel-loading">
            <span class={styles.visuallyHidden}>{PANEL.loading({ name: name() })}</span>
          </div>
        </Match>
        <Match when={props.detail}>
          {(d) => (
            <>
              <Show
                when={
                  chartCurrency() !== null &&
                  rowsIn(d().rows, chartCurrency()!).length >= MIN_CHART_ROWS
                }
              >
                <div class={styles.chartBlock} data-test-id="person-balance-chart">
                  <div class={styles.blockHead}>
                    <h4 class={styles.blockTitle}>{PANEL.overTime}</h4>
                    <Show when={currencies().length > 1}>
                      <div class={shell.tabPills} role="group" aria-label={PANEL.currency}>
                        <For each={currencies()}>
                          {(currency) => (
                            <button
                              type="button"
                              class={shell.tabPill}
                              classList={{ [shell.tabPillActive]: currency === chartCurrency() }}
                              aria-pressed={currency === chartCurrency()}
                              data-test-id={`person-chart-currency-${currency}`}
                              onClick={() => setPickedCurrency(currency)}
                            >
                              {currency}
                            </button>
                          )}
                        </For>
                      </div>
                    </Show>
                  </div>
                  <p class={styles.chartKey}>{balanceKey(name())}</p>
                  <div class={styles.chartFrame}>
                    <LineChart
                      sentence={balanceSentence(name(), chartCurrency()!, d().rows)}
                      seriesLabel={PANEL.balance}
                      points={balancePoints(d().rows, chartCurrency()!)}
                      currency={chartCurrency()!}
                      includeZero
                      height={180}
                      testId="person-balance-line"
                    />
                  </div>
                </div>
              </Show>

              <div
                class={styles.historyBlock}
                aria-label={PANEL.rowsInOrder}
                data-test-id="person-ledger"
              >
                <div class={styles.blockHead}>
                  <h4 class={styles.blockTitle}>{PANEL.history}</h4>
                  <span class={styles.blockSub}>{PANEL.rows(d().rows.length)}</span>
                </div>
                <Show
                  when={d().rows.length > 0}
                  fallback={
                    <p class={styles.historyEmpty} data-test-id="person-ledger-empty">
                      {activeIsReadOnly()
                        ? PANEL.noRows({ name: name() })
                        : PANEL.noRowsLead({ name: name() })}
                    </p>
                  }
                >
                  <ol class={styles.ledgerList}>
                    <For each={d().rows}>
                      {(row) => (
                        <li class={styles.ledgerRow} data-test-id="person-ledger-row">
                          <div class={styles.ledgerRowTop}>
                            <div class={styles.ledgerInfo}>
                              <div class={styles.ledgerTitleLine}>
                                <span class={styles.ledgerDesc}>
                                  {row.description || row.category_name || PANEL.loanRow}
                                </span>
                                <Show when={row.source === 'household_transfer'}>
                                  <span class={styles.badge}>{PANEL.householdTransfer}</span>
                                </Show>
                                <Show when={row.source === 'forgiven'}>
                                  <span class={styles.badge} data-test-id="ledger-forgiven-badge">
                                    {PANEL.forgivenRow}
                                  </span>
                                </Show>
                                <Show when={row.source === 'loan' && row.loan_role}>
                                  {(role) => (
                                    <span class={styles.badge}>{PERSON_MESSAGES.role(role())}</span>
                                  )}
                                </Show>
                              </div>
                              <div class={styles.ledgerMeta}>
                                {formatDate(row.date)}
                                <Show when={row.category_name}>{(cat) => <> · {cat()}</>}</Show>
                                <Show when={row.account_name}>{(acc) => <> · {acc()}</>}</Show>
                              </div>
                            </div>

                            <div class={styles.ledgerNumbers}>
                              <Show
                                when={row.source === 'forgiven'}
                                fallback={
                                  <span
                                    class={styles.ledgerAmount}
                                    classList={{
                                      [styles.toneOwed]: row.type === 'expense',
                                      [styles.toneOwe]: row.type === 'income',
                                    }}
                                  >
                                    {row.type === 'income' ? '+' : '-'}
                                    {formatCurrency(Math.abs(row.amount), row.currency)}
                                  </span>
                                }
                              >
                                {/* Spending, not money that moved: no sign and no owed colour. */}
                                <span class={styles.ledgerAmount}>
                                  {formatCurrency(Math.abs(row.amount), row.currency)}
                                </span>
                              </Show>
                              <span
                                class={styles.ledgerRunning}
                                data-test-id="ledger-running-balance"
                              >
                                {formatRunningAfter(row)}
                              </span>
                            </div>
                          </div>

                          <Show when={row.source === 'forgiven'}>
                            <Writable>
                              <div class={styles.ledgerActions}>
                                <button
                                  type="button"
                                  class={shell.btnSecondary}
                                  data-test-id="ledger-remove-forgiven-btn"
                                  aria-label={PANEL.removeOf({
                                    amount: formatCurrency(Math.abs(row.amount), row.currency),
                                  })}
                                  onClick={() => void handleRemoveForgiven(row)}
                                >
                                  {PANEL.remove}
                                </button>
                              </div>
                            </Writable>
                          </Show>

                          <Show when={row.flag}>
                            {(flagText) => (
                              <div
                                class={styles.flagCallout}
                                role="note"
                                data-test-id="ledger-row-flag"
                              >
                                {flagText()}
                              </div>
                            )}
                          </Show>
                        </li>
                      )}
                    </For>
                  </ol>
                </Show>
              </div>
            </>
          )}
        </Match>
      </Switch>
    </section>
  )
}
