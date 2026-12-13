import { createMemo, createResource, createSignal, For, Show } from 'solid-js'
import { getCategorySvg } from '../../components/CategoryIcon'
import { RankedBars } from '../../components/charts'
import { TotalsOnlyNote } from '../../components/WidgetBoundary'
import { api, formatCurrency, formatDate, getLocalCurrency } from '../../core/api'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { withinTime } from '../../core/loadFailure'
import { gatedSource } from '../../core/pageVisibility'
import { activeIsTotalsOnly } from '../../core/profileAccess'
import { localToday } from '../../utils/period'
import { nextDue } from '../billDue'
import DashboardCard from './DashboardCard'
import styles from './SubscriptionsView.module.css'
import type { RankedBarItem } from '../../components/charts'
import type * as Models from '../../types/models'

export interface UnifiedRecurringItem {
  id: string
  name: string
  amount: number
  frequency: string
  nextDate: string
  monthlyEquivalent: number
  category: string
}

export interface DayChargeCluster {
  date: string
  daysAhead: number
  items: UnifiedRecurringItem[]
  total: number
  warm: boolean
}

const money = (amount: number) => formatCurrency(amount, getLocalCurrency())
const wholeMoney = (amount: number) =>
  formatCurrency(Math.round(amount), getLocalCurrency()).replace(/[.,]00(?=\D*$)/, '')

function toMonthlyEquivalent(amount: number, frequency: string): number {
  const f = frequency.toLowerCase()
  if (f === 'daily') return amount * 30.4375
  if (f === 'weekly') return (amount * 52) / 12
  if (f === 'biweekly') return (amount * 26) / 12
  if (f === 'yearly' || f === 'annual') return amount / 12
  return amount
}

function addDaysIso(baseIso: string, delta: number): string {
  const [y, m, d] = baseIso.split('-').map(Number)
  const dt = new Date(y, m - 1, d + delta)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number)
  const [y2, m2, d2] = toIso.split('-').map(Number)
  const a = new Date(y1, m1 - 1, d1).getTime()
  const b = new Date(y2, m2 - 1, d2).getTime()
  return Math.round((b - a) / 86_400_000)
}

function billToIso(bill: Models.Bill): string {
  return nextDue(bill).slice(0, 10)
}

function formatFrequency(freq: string): string {
  const clean = freq.trim().toLowerCase()
  if (!clean) return 'Monthly'
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

export interface SubscriptionsViewProps {
  /** Optional override for deterministic testing of 30-day window & clustering. */
  today?: string
}

export default function SubscriptionsView(props: SubscriptionsViewProps) {
  const state = useAppState()
  const todayIso = () => props.today ?? localToday()
  const [selectedDate, setSelectedDate] = createSignal<string | null>(null)

  const [subsResource, { refetch }] = createResource(
    gatedSource('dashboard', () => ({
      pv: state.profileVersion,
      bv: entityVersion('bills'),
      rv: entityVersion('recurring'),
    })),
    async () => {
      if (activeIsTotalsOnly()) return [] as UnifiedRecurringItem[]
      const [billsRes, recRes] = await Promise.allSettled([
        withinTime(api.getBills()),
        withinTime(api.getRecurring()),
      ])
      const bills =
        billsRes.status === 'fulfilled' && Array.isArray(billsRes.value) ? billsRes.value : []
      const recurring =
        recRes.status === 'fulfilled' && Array.isArray(recRes.value) ? recRes.value : []

      if (billsRes.status === 'rejected' && recRes.status === 'rejected') {
        throw new Error('Failed to load recurring items')
      }

      const out: UnifiedRecurringItem[] = []
      const seenKeys = new Set<string>()

      for (const bill of bills) {
        if (bill.is_active === 0 || bill.is_active === false) continue
        const iso = billToIso(bill)
        const freq = bill.frequency || 'monthly'
        const category = bill.type === 'subscription' ? 'Subscriptions' : 'Bills'
        const key = `${bill.name.toLowerCase()}|${iso}|${bill.amount}`
        seenKeys.add(key)
        out.push({
          id: `bill-${bill.id}`,
          name: bill.name,
          amount: Math.abs(bill.amount),
          frequency: freq,
          nextDate: iso,
          monthlyEquivalent: toMonthlyEquivalent(Math.abs(bill.amount), freq),
          category,
        })
      }

      for (const rec of recurring) {
        if (rec.type !== 'expense' || !rec.next_date) continue
        const iso = rec.next_date.slice(0, 10)
        const key = `${rec.description.toLowerCase()}|${iso}|${rec.amount}`
        if (seenKeys.has(key)) continue
        out.push({
          id: `rec-${rec.id}`,
          name: rec.description,
          amount: Math.abs(rec.amount),
          frequency: rec.frequency || 'monthly',
          nextDate: iso,
          monthlyEquivalent: toMonthlyEquivalent(Math.abs(rec.amount), rec.frequency || 'monthly'),
          category: rec.category_name || 'Subscriptions',
        })
      }

      return out.sort((a, b) => a.nextDate.localeCompare(b.nextDate))
    }
  )

  const items = () => subsResource.latest ?? []
  const loading = () => subsResource.loading && !subsResource.latest

  const next30Items = createMemo(() => {
    const start = todayIso()
    return items().filter((item) => {
      const diff = daysBetweenIso(start, item.nextDate)
      return diff >= 0 && diff <= 30
    })
  })

  const next30Total = createMemo(() => next30Items().reduce((sum, item) => sum + item.amount, 0))

  const dayClusters = createMemo<DayChargeCluster[]>(() => {
    const start = todayIso()
    const grouped = new Map<string, UnifiedRecurringItem[]>()
    for (const item of next30Items()) {
      const list = grouped.get(item.nextDate) ?? []
      list.push(item)
      grouped.set(item.nextDate, list)
    }
    const sorted = [...grouped.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    let warmUsed = false
    return sorted.map(([date, groupItems]) => {
      const daysAhead = daysBetweenIso(start, date)
      const warm = !warmUsed && daysAhead >= 0 && daysAhead <= 3
      if (warm) warmUsed = true
      return {
        date,
        daysAhead,
        items: groupItems,
        total: groupItems.reduce((s, it) => s + it.amount, 0),
        warm,
      }
    })
  })

  const activeCluster = createMemo(
    () => dayClusters().find((c) => c.date === selectedDate()) ?? null
  )

  const monthlyTotal = createMemo(() =>
    items().reduce((sum, item) => sum + item.monthlyEquivalent, 0)
  )
  const yearlyTotal = () => monthlyTotal() * 12

  const categoryBars = createMemo<RankedBarItem[]>(() => {
    const totals = new Map<string, number>()
    for (const item of items()) {
      totals.set(item.category, (totals.get(item.category) ?? 0) + item.monthlyEquivalent)
    }
    return [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, amount]) => ({
        id: name,
        label: name,
        amount,
        icon: getCategorySvg(name, 16),
      }))
  })

  const midIso = () => addDaysIso(todayIso(), 15)
  const endIso = () => addDaysIso(todayIso(), 30)

  return (
    <div class={styles.grid} data-test-id="dashboard-subscriptions-view">
      <DashboardCard
        title="Next 30 days"
        sentence={
          next30Items().length > 0
            ? `${money(next30Total())} due across ${next30Items().length} ${next30Items().length === 1 ? 'charge' : 'charges'} in the next 30 days.`
            : 'No recurring charges due in the next 30 days.'
        }
        loading={loading()}
        minBodyHeight={220}
        error={subsResource.error ? "Couldn't load this. Try again." : null}
        onRetry={() => void refetch()}
        empty={!loading() && items().length === 0}
        emptyTitle="No recurring items yet."
        emptyMessage="Add bills or recurring expenses to see upcoming charges here."
        testId="subs-next-30-days"
        class={styles.nextCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="recurring-insights" title="Next 30 days" />}
        >
          <Show
            when={dayClusters().length > 0}
            fallback={
              <p class={styles.rowMeta}>
                Nothing scheduled between {formatDate(todayIso())} and {formatDate(endIso())}.
              </p>
            }
          >
            <div class={styles.timelineDesktop} data-test-id="subs-timeline-desktop">
              <div class={styles.timelineTrackWrap}>
                <div class={styles.timelineAxis}>
                  <For each={dayClusters()}>
                    {(cluster) => {
                      const pct = Math.min(96, Math.max(4, (cluster.daysAhead / 30) * 100))
                      const isMulti = cluster.items.length > 1
                      const isOpen = () => selectedDate() === cluster.date
                      const label = isMulti
                        ? `${cluster.items.length} charges on ${formatDate(cluster.date)}, totalling ${money(cluster.total)}`
                        : `${cluster.items[0]!.name}, ${money(cluster.total)} on ${formatDate(cluster.date)}`
                      return (
                        <div class={styles.tokenWrap} style={{ left: `${pct.toFixed(1)}%` }}>
                          <button
                            type="button"
                            class={styles.tokenBtn}
                            classList={{ [styles.tokenBtnSelected]: isOpen() }}
                            aria-expanded={isOpen()}
                            aria-label={label}
                            data-test-id={
                              isMulti ? `subs-cluster-${cluster.date}` : `subs-day-${cluster.date}`
                            }
                            data-warm-touch={cluster.warm ? 'true' : undefined}
                            onClick={() => {
                              setSelectedDate((cur) => (cur === cluster.date ? null : cluster.date))
                            }}
                          >
                            <Show when={cluster.warm}>
                              <span class={styles.warmDot} aria-hidden="true" />
                            </Show>
                            <span>
                              {isMulti
                                ? `${cluster.items.length} · ${wholeMoney(cluster.total)}`
                                : wholeMoney(cluster.total)}
                            </span>
                          </button>
                        </div>
                      )
                    }}
                  </For>
                </div>
                <div class={styles.timelineTicks}>
                  <span>{formatDate(todayIso())}</span>
                  <span>{formatDate(midIso())}</span>
                  <span>{formatDate(endIso())}</span>
                </div>
              </div>

              <Show when={activeCluster()}>
                {(cluster) => (
                  <div
                    class={styles.clusterDetail}
                    role="region"
                    aria-label={`Charges on ${formatDate(cluster().date)}`}
                    data-test-id="subs-cluster-detail"
                  >
                    <div class={styles.clusterHeader}>
                      <span>
                        {formatDate(cluster().date)} · {cluster().items.length}{' '}
                        {cluster().items.length === 1 ? 'charge' : 'charges'} ·{' '}
                        {money(cluster().total)}
                      </span>
                      <button
                        type="button"
                        class={styles.clusterClose}
                        onClick={() => {
                          setSelectedDate(null)
                        }}
                      >
                        Close
                      </button>
                    </div>
                    <div class={styles.listRows}>
                      <For each={cluster().items}>
                        {(item) => (
                          <div class={styles.listRow} data-test-id={`subs-cluster-item-${item.id}`}>
                            <div style={{ 'min-width': 0 }}>
                              <div class={styles.rowPrimary}>{item.name}</div>
                              <div class={styles.rowMeta}>
                                {formatFrequency(item.frequency)} · {item.category}
                              </div>
                            </div>
                            <span class={styles.rowAmount}>{money(item.amount)}</span>
                          </div>
                        )}
                      </For>
                    </div>
                  </div>
                )}
              </Show>
            </div>

            <div class={styles.timelinePhone} data-test-id="subs-timeline-phone">
              <div class={styles.listRows}>
                <For each={next30Items()}>
                  {(item) => (
                    <div class={styles.listRow}>
                      <div style={{ 'min-width': 0 }}>
                        <div class={styles.rowPrimary}>{item.name}</div>
                        <div class={styles.rowMeta}>{formatDate(item.nextDate)}</div>
                      </div>
                      <span class={styles.rowAmount}>{money(item.amount)}</span>
                    </div>
                  )}
                </For>
              </div>
            </div>
          </Show>
        </Show>
      </DashboardCard>

      <DashboardCard
        title="Every month"
        sentence={
          items().length > 0
            ? `${money(monthlyTotal())} a month, ${wholeMoney(yearlyTotal())} a year across ${items().length} recurring ${items().length === 1 ? 'item' : 'items'}.`
            : 'Monthly standing cost across your recurring items.'
        }
        loading={loading()}
        minBodyHeight={220}
        empty={!loading() && items().length === 0}
        emptyMessage="No recurring bills or subscriptions yet."
        testId="subs-every-month"
        class={styles.monthlyCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="recurring-insights" title="Every month" />}
        >
          <div class={styles.monthlyHero}>
            <div class={styles.monthlyValue}>{money(monthlyTotal())}</div>
            <div class={styles.monthlySub}>
              {wholeMoney(yearlyTotal())} a year across {items().length}{' '}
              {items().length === 1 ? 'item' : 'items'}
            </div>
          </div>

          <RankedBars
            sentence={`Monthly recurring spend by category (${money(monthlyTotal())} a month).`}
            items={categoryBars()}
            testId="subs-category-bars"
          />
        </Show>
      </DashboardCard>

      <DashboardCard
        title="Recurring items"
        sentence="All active subscriptions and regular bills ordered by next date."
        loading={loading()}
        empty={!loading() && items().length === 0}
        emptyTitle="No recurring bills or subscriptions yet."
        emptyMessage="Track regular bills on the Bills page to plan the month ahead."
        testId="subs-list"
        class={styles.tableCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="recurring-insights" title="Recurring items" />}
        >
          <div class={styles.tableWrap}>
            <table class={styles.table}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Category</th>
                  <th>Cycle</th>
                  <th>Next due</th>
                  <th class={styles.numCol}>Amount</th>
                </tr>
              </thead>
              <tbody>
                <For each={items()}>
                  {(item) => (
                    <tr data-test-id="subs-table-row">
                      <td>{item.name}</td>
                      <td>{item.category}</td>
                      <td>{formatFrequency(item.frequency)}</td>
                      <td>{formatDate(item.nextDate)}</td>
                      <td class={styles.numCol}>{money(item.amount)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
          <a href="#bills" class={styles.ctaLink}>
            Open Bills
          </a>
        </Show>
      </DashboardCard>
    </div>
  )
}
