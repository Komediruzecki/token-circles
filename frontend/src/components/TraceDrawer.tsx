/**
 * TraceDrawer — interactive calculation trace & drill-down drawer.
 *
 * Graduated from the former dev-only CalcTracer modal so every user can inspect
 * any KPI card or chart slice: formula, active data scope & exclusions, category/
 * account/profile breakdown, top contributing transactions (loaded on demand),
 * and a one-click CTA to open the matching filtered Transactions view.
 */
import { createEffect, createMemo, createSignal, createUniqueId, For, Show } from 'solid-js'
import {
  buildTransactionFilterHash,
  buildTransactionsApiQuery,
  hasTraceFilterCriteria,
} from '../../../shared/transactionFilterUrl'
import {
  apiHouseholdGet,
  formatCurrency,
  formatDate,
  getLocalCurrency,
  listRows,
} from '../core/api'
import { householdProfileIds } from '../core/apiProfileScope'
import { useAppState } from '../core/appStore'
import { txBaseValue } from '../core/currency'
import { isTotalsOnlyRefusal } from '../core/loadFailure'
import { SHARED_PROFILE } from '../core/sharedProfile.messages'
import { useSheetViewport } from '../core/visualViewport'
import { dialogFocus } from '../utils/dialogFocus'
import styles from './TraceDrawer.module.css'
import type { TransactionFilterParams } from '../../../shared/transactionFilterUrl'
import type { Transaction } from '../types/models'

export interface TraceBreakdownItem {
  label: string
  value: string
  share?: string
  dotColor?: string
  filter?: TransactionFilterParams
  /** A short second line under the label that carries a value ("€50,000 of it yours"). */
  detail?: string
  /** Where the row goes, in the app ("#accounts?add=property"): the drawer shuts on the way. */
  href?: string
}

/** One list of a breakdown in parts (net worth's money, property and loans), with its sum. */
export interface TraceGroup {
  title: string
  total: string
  items: TraceBreakdownItem[]
  testId?: string
}

export interface CalcTrace {
  title: string
  subtitle?: string
  formula: string
  inputs: Array<{ label: string; value: string | number }>
  /** Active scope pills (period, profiles, exclusions, tag filters). */
  scope?: string[]
  /** Breakdown rows (by category, account, or profile), optionally clickable. */
  breakdown?: TraceBreakdownItem[]
  /** A breakdown in parts, each list under its own heading and sum, after the formula. */
  groups?: TraceGroup[]
  /** Tabular breakdown rows (e.g., month-by-month figures). */
  rows?: { columns: string[]; data: Array<Array<string | number>> }
  /** Standardized transaction filter backing top contributors & Open in Transactions. */
  filter?: TransactionFilterParams
  note?: string
}

export interface TraceDrawerProps {
  trace: CalcTrace | null
  onClose: () => void
}

const TOP_CONTRIBUTOR_LIMIT = 8

function extractTagIds(tx: Transaction): number[] {
  const out: number[] = []
  const rawTags = tx.tags as unknown
  if (Array.isArray(rawTags)) {
    for (const item of rawTags) {
      if (typeof item === 'number' && Number.isInteger(item)) out.push(item)
      else if (
        item &&
        typeof item === 'object' &&
        typeof (item as { id?: unknown }).id === 'number'
      ) {
        out.push((item as { id: number }).id)
      }
    }
  }
  const extra = (tx as unknown as { tag_ids?: unknown }).tag_ids
  if (Array.isArray(extra)) {
    for (const id of extra) {
      if (typeof id === 'number' && Number.isInteger(id)) out.push(id)
    }
  }
  return out
}

function matchesClientSideFilter(tx: Transaction, filter: TransactionFilterParams): boolean {
  if (filter.uncategorised && tx.category_id !== null && tx.category_id !== undefined) return false

  if (filter.category && filter.categoryId === undefined) {
    const wanted = filter.category.trim().toLowerCase()
    const actual = (tx.category_name ?? '').trim().toLowerCase()
    if (wanted === 'uncategorized' || wanted === 'uncategorised' || wanted === 'no category') {
      if (tx.category_id !== null && tx.category_id !== undefined && actual !== wanted) return false
    } else if (actual !== wanted) {
      return false
    }
  }

  if (filter.accountIds && filter.accountIds.length > 1) {
    const allowed = new Set(filter.accountIds)
    const hit =
      (tx.account_id !== null && tx.account_id !== undefined && allowed.has(tx.account_id)) ||
      (tx.transfer_account_id !== null &&
        tx.transfer_account_id !== undefined &&
        allowed.has(tx.transfer_account_id))
    if (!hit) return false
  }

  const wantedTags =
    filter.tagIds && filter.tagIds.length > 0
      ? filter.tagIds
      : filter.tag !== undefined
        ? [filter.tag]
        : []
  if (wantedTags.length > 0) {
    const rowTags = new Set(extractTagIds(tx))
    if (!wantedTags.some((id) => rowTags.has(id))) return false
  }

  return true
}

function needsClientNarrowing(filter: TransactionFilterParams): boolean {
  return Boolean(
    (filter.category && filter.categoryId === undefined) ||
    (filter.accountIds && filter.accountIds.length > 1)
  )
}

/** A breakdown's rows: a row with a filter opens its entries, one without is plain. */
function BreakdownItems(props: {
  items: readonly TraceBreakdownItem[]
  onOpen: (item: TraceBreakdownItem, filter: TransactionFilterParams) => void
  onLeave: () => void
}) {
  const inner = (item: TraceBreakdownItem) => (
    <>
      <span class={styles.breakdownLeft}>
        <Show when={item.dotColor}>
          <span class={styles.breakdownDot} style={{ background: item.dotColor }} />
        </Show>
        <span class={styles.breakdownText}>
          <span class={styles.breakdownName}>{item.label}</span>
          <Show when={item.detail}>
            <span class={styles.breakdownDetail} data-test-id="trace-drawer-detail">
              {item.detail}
            </span>
          </Show>
        </span>
      </span>
      <span class={styles.breakdownRight}>
        <Show when={item.share}>
          <span class={styles.breakdownShare}>{item.share}</span>
        </Show>
        <span class={styles.breakdownValue}>{item.value}</span>
      </span>
    </>
  )
  return (
    <For each={props.items}>
      {(item) => (
        <Show
          when={item.filter}
          fallback={
            <Show when={item.href} fallback={<div class={styles.breakdownRow}>{inner(item)}</div>}>
              {(href) => (
                <a
                  class={`${styles.breakdownRow} ${styles.breakdownClickable} ${styles.breakdownLink}`}
                  href={href()}
                  data-test-id="trace-drawer-link"
                  onClick={() => {
                    props.onLeave()
                  }}
                >
                  {inner(item)}
                </a>
              )}
            </Show>
          }
        >
          {(itemFilter) => (
            <button
              type="button"
              class={`${styles.breakdownRow} ${styles.breakdownClickable}`}
              onClick={() => {
                props.onOpen(item, itemFilter())
              }}
            >
              {inner(item)}
            </button>
          )}
        </Show>
      )}
    </For>
  )
}

export default function TraceDrawer(props: TraceDrawerProps) {
  useSheetViewport(() => props.trace !== null)
  const state = useAppState()
  const headingId = createUniqueId()
  const [contributors, setContributors] = createSignal<Transaction[]>([])
  const [totalEntries, setTotalEntries] = createSignal<number | null>(null)
  const [loadingTx, setLoadingTx] = createSignal(false)
  const [txError, setTxError] = createSignal<string | null>(null)

  let fetchSeq = 0

  createEffect(() => {
    const current = props.trace
    const filter = current?.filter
    const seq = ++fetchSeq

    if (!current || !filter || !hasTraceFilterCriteria(filter)) {
      setContributors([])
      setTotalEntries(null)
      setLoadingTx(false)
      setTxError(null)
      return
    }

    setLoadingTx(true)
    setTxError(null)
    setContributors([])
    setTotalEntries(null)

    const url = buildTransactionsApiQuery(filter, 200, {
      sortByAmountAbs: true,
      withTotal: true,
    })
    void apiHouseholdGet(url)
      .then((res) => {
        if (seq !== fetchSeq) return
        const rows = listRows<Transaction>(res)
        const narrowed = rows.filter((tx) => matchesClientSideFilter(tx, filter))
        const serverTotal =
          res &&
          typeof res === 'object' &&
          !Array.isArray(res) &&
          typeof (res as { total?: unknown }).total === 'number'
            ? (res as { total: number }).total
            : null

        const count =
          !needsClientNarrowing(filter) && serverTotal !== null ? serverTotal : narrowed.length
        const sorted = [...narrowed].sort((a, b) => {
          const diff = Math.abs(txBaseValue(b)) - Math.abs(txBaseValue(a))
          if (diff !== 0) return diff
          return (b.date ?? '').localeCompare(a.date ?? '')
        })

        setContributors(sorted.slice(0, TOP_CONTRIBUTOR_LIMIT))
        setTotalEntries(count)
        setLoadingTx(false)
      })
      .catch((error: unknown) => {
        if (seq !== fetchSeq) return
        setContributors([])
        setTotalEntries(null)
        setLoadingTx(false)
        // On a profile shared as totals only, the transactions behind a figure stay with its owner.
        setTxError(
          isTotalsOnlyRefusal(error) ? SHARED_PROFILE.totalsOnly : "Couldn't load the entries."
        )
      })
  })

  const activeScopePills = createMemo(() => {
    const current = props.trace
    if (!current) return []
    const pills: string[] = [...(current.scope ?? [])]

    const ids = householdProfileIds()
    if (ids.length > 1) {
      const names = ids
        .map((id) => state.profiles.find((p) => p.id === id)?.name)
        .filter((n): n is string => Boolean(n))
      const label = names.length > 0 ? `Profiles: ${names.join(', ')}` : `${ids.length} profiles`
      if (!pills.some((p) => p.toLowerCase().startsWith('profile'))) {
        pills.push(label)
      }
    }

    const filter = current.filter
    if (filter && pills.length === 0) {
      if (filter.period === 'all') pills.push('Period: All time')
      else if (filter.from && filter.to) {
        pills.push(
          filter.from === filter.to
            ? `Date: ${formatDate(filter.from)}`
            : `Range: ${formatDate(filter.from)} – ${formatDate(filter.to)}`
        )
      }
      if (filter.type) pills.push(`Type: ${filter.type}`)
      if (filter.category) pills.push(`Category: ${filter.category}`)
    }

    return pills
  })

  const openFilteredTransactions = (filter: TransactionFilterParams, traceLabel: string) => {
    const hash = buildTransactionFilterHash({
      ...filter,
      trace: traceLabel,
    })
    props.onClose()
    window.location.hash = hash
  }

  /** A breakdown row opened: its entries in Transactions, named after the figure and the row. */
  const openItem = (item: TraceBreakdownItem, filter: TransactionFilterParams) => {
    const shown = props.trace
    openFilteredTransactions(filter, `${shown?.title ?? ''}: ${item.label}`)
  }

  const ctaLabel = createMemo(() => {
    const count = totalEntries()
    if (count === null) return 'Open in Transactions'
    return `Open in Transactions (${count} ${count === 1 ? 'entry' : 'entries'})`
  })

  const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

  return (
    <Show when={props.trace}>
      {(trace) => (
        <div
          class={styles.overlay}
          data-test-id="trace-drawer-overlay"
          onClick={() => {
            props.onClose()
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: props.onClose })
            }}
            class={styles.sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby={headingId}
            data-test-id="trace-drawer"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={styles.header}>
              <div class={styles.headerMeta}>
                <div class={styles.eyebrow}>How it adds up</div>
                <h2 id={headingId} class={styles.title} data-test-id="trace-drawer-title">
                  {trace().title}
                </h2>
                <Show when={trace().subtitle}>
                  <p class={styles.subtitle}>{trace().subtitle}</p>
                </Show>
              </div>
              <button
                type="button"
                class={styles.closeBtn}
                onClick={() => {
                  props.onClose()
                }}
                aria-label="Close"
                data-test-id="trace-drawer-close"
              >
                <svg
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div class={styles.body}>
              {/* Formula */}
              <div class={styles.section}>
                <h3 class={styles.sectionTitle}>Worked out as</h3>
                <pre class={styles.formula} data-test-id="trace-drawer-formula">
                  {trace().formula}
                </pre>
              </div>

              {/* Active Scope */}
              <Show when={activeScopePills().length > 0}>
                <div class={styles.section} data-test-id="trace-drawer-scope">
                  <h3 class={styles.sectionTitle}>What it covers</h3>
                  <ul class={styles.scopeList}>
                    <For each={activeScopePills()}>
                      {(pill) => <li class={styles.scopePill}>{pill}</li>}
                    </For>
                  </ul>
                </div>
              </Show>

              {/* Inputs */}
              <Show when={trace().inputs.length > 0}>
                <div class={styles.section}>
                  <h3 class={styles.sectionTitle}>Figures used</h3>
                  <div class={styles.inputsGrid}>
                    <For each={trace().inputs}>
                      {(inp) => (
                        <div class={styles.inputCard}>
                          <div class={styles.inputLabel}>{inp.label}</div>
                          <div class={styles.inputValue}>{inp.value}</div>
                        </div>
                      )}
                    </For>
                  </div>
                </div>
              </Show>

              {/* Breakdown in parts, each list with its sum */}
              <For each={trace().groups ?? []}>
                {(group) => (
                  <div
                    class={styles.section}
                    data-test-id={`trace-drawer-group${group.testId ? `-${group.testId}` : ''}`}
                  >
                    <div class={styles.groupHead}>
                      <h3 class={styles.sectionTitle}>{group.title}</h3>
                      <span class={styles.groupTotal}>{group.total}</span>
                    </div>
                    <Show when={group.items.length > 0}>
                      <div class={styles.breakdownList}>
                        <BreakdownItems
                          items={group.items}
                          onOpen={openItem}
                          onLeave={props.onClose}
                        />
                      </div>
                    </Show>
                  </div>
                )}
              </For>

              {/* Breakdown by category / account / profile */}
              <Show when={(trace().breakdown?.length ?? 0) > 0}>
                <div class={styles.section} data-test-id="trace-drawer-breakdown">
                  <h3 class={styles.sectionTitle}>Breakdown</h3>
                  <div class={styles.breakdownList}>
                    <BreakdownItems
                      items={trace().breakdown ?? []}
                      onOpen={openItem}
                      onLeave={props.onClose}
                    />
                  </div>
                </div>
              </Show>

              {/* Tabular rows */}
              <Show when={trace().rows && trace().rows!.data.length > 0}>
                <div class={styles.section}>
                  <h3 class={styles.sectionTitle}>Series detail</h3>
                  <div class={styles.tableWrap}>
                    <table class={styles.table}>
                      <thead>
                        <tr>
                          <For each={trace().rows!.columns}>{(col) => <th>{col}</th>}</For>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={trace().rows!.data}>
                          {(row) => (
                            <tr>
                              <For each={row}>{(cell) => <td>{cell}</td>}</For>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </div>
              </Show>

              {/* Largest entries behind the figure (on demand) */}
              <Show when={hasTraceFilterCriteria(trace().filter)}>
                <div class={styles.section} data-test-id="trace-drawer-contributors">
                  <h3 class={styles.sectionTitle}>Largest entries</h3>
                  <Show
                    when={!loadingTx()}
                    fallback={<p class={styles.txMuted}>Loading entries...</p>}
                  >
                    <Show when={!txError()} fallback={<p class={styles.txMuted}>{txError()}</p>}>
                      <Show
                        when={contributors().length > 0}
                        fallback={
                          <p class={styles.txMuted}>No matching transactions in this scope.</p>
                        }
                      >
                        <div class={styles.txList}>
                          <For each={contributors()}>
                            {(tx) => {
                              const val = Math.abs(txBaseValue(tx))
                              return (
                                <div class={styles.txRow} data-test-id="trace-drawer-tx-row">
                                  <div class={styles.txMeta}>
                                    <div class={styles.txDesc}>
                                      {tx.description || tx.category_name || 'Transaction'}
                                    </div>
                                    <div class={styles.txSub}>
                                      {formatDate(tx.date)}
                                      {tx.category_name ? ` · ${tx.category_name}` : ''}
                                    </div>
                                  </div>
                                  <div
                                    class={`${styles.txAmount} ${tx.type === 'income' ? styles.txIncome : tx.type === 'expense' ? styles.txExpense : ''}`}
                                  >
                                    {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                                    {money(val)}
                                  </div>
                                </div>
                              )
                            }}
                          </For>
                        </div>
                      </Show>
                    </Show>
                  </Show>
                </div>
              </Show>

              {/* Explanatory note */}
              <Show when={trace().note}>
                <p class={styles.note}>{trace().note}</p>
              </Show>
            </div>

            <div class={styles.footer}>
              <Show when={hasTraceFilterCriteria(trace().filter)}>
                <button
                  type="button"
                  class={styles.primaryCta}
                  data-test-id="trace-drawer-open-transactions"
                  onClick={() => {
                    openFilteredTransactions(trace().filter!, trace().title)
                  }}
                >
                  {ctaLabel()}
                </button>
              </Show>
              <button
                type="button"
                class={styles.secondaryBtn}
                onClick={() => {
                  props.onClose()
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </Show>
  )
}
