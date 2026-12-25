/**
 * What opens under a person's row on Who owes whom: Record money, their balance over time and every row in
 * date order. What is done once in a while is in its three dots: Edit, Forgive the rest (one for each
 * currency they owe you in), Merge into another person and Delete.
 *
 * It opens the way a loan's chart opens under its card on Loans (LoanChartPanel): straight under
 * the row, one at a time, and the row's second press or Escape shuts it (PeoplePage). Opened low on the
 * screen, it scrolls into view once the person's rows have arrived, without taking the row off the top.
 *
 * Remove on a forgiven row opens the loan again.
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
import LineChart from '../../components/charts/LineChart'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import { MENU_ICONS, menuIcon } from '../../components/menuIcon'
import OverflowMenu from '../../components/OverflowMenu'
import { Writable } from '../../components/WriteGate'
import { api, formatCurrency, showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { showConfirm } from '../../core/confirmStore'
import { activeIsReadOnly } from '../../core/profileAccess'
import { WORDS } from '../../core/words.messages'
import shell from '../redesignShell/RedesignShell.module.css'
import LedgerRow from './LedgerRow'
import { openAfter } from './ledgerWords'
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
  /** Whether there is an account to record money on. */
  hasAccounts: boolean
  onRetry: () => void
  onRecord: () => void
  onEdit: () => void
  /** Forgive what they owe you in this currency. */
  onForgive: (currency: string) => void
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

/** A gift: the money stays with them. Drawn anew for each currency, as an icon is in one place at a time. */
const forgiveIcon = () =>
  menuIcon(
    <path d="M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z" />
  )
const MERGE_ICON = menuIcon(<path d="m8 6 4-4 4 4M12 2v10.3a4 4 0 0 1-1.17 2.87L4 22M20 22l-5-5" />)

export default function PersonPanel(props: Props) {
  const name = () => props.person.name
  const balances = () => props.person.balances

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
    // Only what they owe you can be forgiven. With two such balances each says its amount.
    const owed = balances().filter((balance) => balance.open >= 0.005)
    return [
      {
        label: WORDS.edit,
        testId: 'person-edit-btn',
        icon: MENU_ICONS.edit,
        onSelect: () => {
          props.onEdit()
        },
      },
      ...owed.map((balance) => ({
        label:
          owed.length === 1
            ? PANEL.forgiveRest
            : PANEL.forgive({ amount: formatCurrency(balance.open, balance.currency) }),
        testId: 'forgive-open-btn',
        icon: forgiveIcon(),
        onSelect: () => {
          props.onForgive(balance.currency)
        },
      })),
      ...(props.canMerge
        ? [
            {
              label: PANEL.merge,
              testId: 'person-merge-item',
              icon: MERGE_ICON,
              onSelect: () => {
                props.onMerge()
              },
            },
          ]
        : []),
      {
        label: PANEL.delete,
        testId: 'person-delete-item',
        danger: true,
        icon: MENU_ICONS.delete,
        onSelect: () => {
          props.onDelete()
        },
      },
    ]
  })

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
      <div class={styles.panelHead}>
        <Show when={props.person.note}>
          {(note) => (
            <p class={styles.panelNote} data-test-id="person-panel-note">
              {note()}
            </p>
          )}
        </Show>
        <Writable>
          <div class={styles.panelBar}>
            <Show when={!props.hasAccounts}>
              <a
                href="#accounts"
                id={`${props.id}-why`}
                class={`${shell.inlineLink} ${styles.panelWhy}`}
              >
                {PANEL.accountFirst}
              </a>
            </Show>
            <button
              type="button"
              class={`${shell.btnPrimary} ${styles.record}`}
              data-test-id="record-money-btn"
              disabled={!props.hasAccounts}
              aria-describedby={props.hasAccounts ? undefined : `${props.id}-why`}
              onClick={() => {
                props.onRecord()
              }}
            >
              {PANEL.recordMoney}
            </button>
            <OverflowMenu
              label={PANEL.more({ name: name() })}
              testId="person-panel-menu"
              menuTestId="person-menu"
              class={styles.panelMenu}
              items={menuItems()}
            />
          </div>
        </Writable>
      </div>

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
                    <InfoTipRow>
                      <h4 class={styles.blockTitle}>{PANEL.overTime}</h4>
                      <InfoTip text={balanceKey(name())} testId="person-chart-info" overhang />
                    </InfoTipRow>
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
                  <Show when={d().rows.length > 0}>
                    <span class={styles.blockSub}>{PANEL.rows(d().rows.length)}</span>
                  </Show>
                </div>
                <Show
                  when={d().rows.length > 0}
                  fallback={
                    <p class={styles.historyEmpty} data-test-id="person-ledger-empty">
                      {activeIsReadOnly() ? PANEL.noRows({ name: name() }) : PANEL.noRowsLead}
                    </p>
                  }
                >
                  <ol class={styles.ledgerList}>
                    <For each={d().rows}>
                      {(row) => (
                        <LedgerRow
                          row={row}
                          name={row.description || row.category_name || PANEL.loanRow}
                          testId="person-ledger-row"
                          act={
                            <Show when={row.source === 'forgiven'}>
                              <Writable>
                                <button
                                  type="button"
                                  class={`${shell.inlineLink} ${styles.ledgerAct}`}
                                  data-test-id="ledger-remove-forgiven-btn"
                                  aria-label={PANEL.removeOf({
                                    amount: formatCurrency(Math.abs(row.amount), row.currency),
                                  })}
                                  onClick={() => void handleRemoveForgiven(row)}
                                >
                                  {PANEL.remove}
                                </button>
                              </Writable>
                            </Show>
                          }
                          end={
                            <span class={styles.ledgerAfter} data-test-id="ledger-running-balance">
                              {openAfter(row)}
                            </span>
                          }
                        >
                          <Show when={row.flag}>
                            {(flag) => (
                              <p
                                class={styles.ledgerFlag}
                                role="note"
                                data-test-id="ledger-row-flag"
                              >
                                {flag()}
                              </p>
                            )}
                          </Show>
                        </LedgerRow>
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
