import { createMemo, createResource, createSignal, For, onCleanup, Show } from 'solid-js'
import { getCategorySvg } from '../../components/CategoryIcon'
import { RankedBars } from '../../components/charts'
import ProfileOwnerBadge, { spansProfiles } from '../../components/ProfileOwnerBadge'
import { TotalsOnlyNote } from '../../components/WidgetBoundary'
import { api, formatCurrency, formatDate, getLocalCurrency } from '../../core/api'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { withinTime } from '../../core/loadFailure'
import { gatedSource } from '../../core/pageVisibility'
import { activeIsTotalsOnly } from '../../core/profileAccess'
import { localToday } from '../../utils/period'
import { nextDue } from '../billDue'
import { createBillEditorLauncher } from '../billsRedesign/billEditorLauncher'
import BrandGlyph from '../BrandGlyph'
import { matchBrand } from '../subscriptionBrands'
import DashboardCard from './DashboardCard'
import { layoutSubscriptionLine, LINE, nodesFit, pillWidth } from './subscriptionLineLayout'
import styles from './SubscriptionsView.module.css'
import type { RankedBarItem } from '../../components/charts'
import type * as Models from '../../types/models'
import type { LineCalloutInput, LineLayout } from './subscriptionLineLayout'

export interface UnifiedRecurringItem {
  id: string
  name: string
  amount: number
  frequency: string
  nextDate: string
  monthlyEquivalent: number
  category: string
  /** The bill behind a bill's row, which a tap opens in the editor. None for a recurring rule. */
  bill?: Models.Bill
}

export interface DayChargeCluster {
  date: string
  daysAhead: number
  items: UnifiedRecurringItem[]
  total: number
  warm: boolean
  /** Collision-adjusted percentage position along the 30-day track, before the axis is measured. */
  posPercent: number
  /** The day's own place on the track in percent (10..88), which the measured layout spreads. */
  atPercent: number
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

function cadenceSuffix(freq: string): string {
  const f = freq.trim().toLowerCase()
  if (f === 'yearly' || f === 'annual') return '/yr'
  if (f === 'weekly') return '/wk'
  if (f === 'biweekly') return '/2wk'
  return ''
}

function dueCue(daysAhead: number, dateIso: string): string {
  if (daysAhead === 0) return 'Today'
  if (daysAhead === 1) return 'Tomorrow'
  return formatDate(dateIso, 'dayMonth')
}

const CATEGORY_ICON_HINT: Record<string, string> = {
  streaming: 'tv',
  music: 'music',
  cloud: 'globe',
  software: 'monitor',
  security: 'shield',
  ai: 'zap',
  gaming: 'gamepad',
  productivity: 'folder',
  shopping: 'shoppingbag',
  telecom: 'smartphone',
  phone: 'smartphone',
  home: 'home',
  bills: 'calendar',
  subscriptions: 'clock',
}

function renderServiceGlyph(name: string) {
  const brand = matchBrand(name)
  if (brand.displayName) {
    return <BrandGlyph brand={brand} class={styles.brandGlyph} />
  }
  return getCategorySvg(name, 16)
}

/** The chevron a row that opens its bill ends with, as on the Upcoming card. */
function OpenChevron() {
  return (
    <span class={styles.openChev} aria-hidden="true">
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      >
        <path d="M9 6l6 6-6 6" />
      </svg>
    </span>
  )
}

function renderCategoryGlyph(category: string) {
  const hint = CATEGORY_ICON_HINT[category.trim().toLowerCase()]
  return getCategorySvg(category, 16, hint)
}

/** Spread nodes apart horizontally when dates cluster tightly so labels and circles stay legible. */
function spreadNodePositions(raw: number[], isMulti: boolean[]): number[] {
  if (raw.length <= 1) return raw.map((v) => Math.min(88, Math.max(10, v)))
  const baseGap = Math.min(14, 78 / raw.length)
  const out = raw.map((v) => Math.min(88, Math.max(10, v)))
  for (let i = 1; i < out.length; i++) {
    const gap = isMulti[i] || isMulti[i - 1] ? Math.max(baseGap, 17) : baseGap
    if (out[i]! - out[i - 1]! < gap) {
      out[i] = out[i - 1]! + gap
    }
  }
  const overflow = out[out.length - 1]! - 88
  if (overflow > 0) {
    for (let i = out.length - 1; i >= 0; i--) {
      out[i] = Math.max(10, out[i]! - overflow)
      if (i > 0) {
        const gap = isMulti[i] || isMulti[i - 1] ? Math.max(baseGap, 17) : baseGap
        if (out[i]! - out[i - 1]! < gap) {
          out[i - 1] = Math.max(10, out[i]! - gap)
        }
      }
    }
  }
  return out
}

export interface SubscriptionsViewProps {
  /** Optional override for deterministic testing of 30-day window & clustering. */
  today?: string
  /**
   * Bumped by the Dashboard to read the bills and recurring rules again: its Refresh, and a link
   * that lands on this view while it is open.
   */
  reload?: number
}

export default function SubscriptionsView(props: SubscriptionsViewProps) {
  const state = useAppState()
  const todayIso = () => props.today ?? localToday()
  const [selectedDate, setSelectedDate] = createSignal<string | null>(null)

  // A bill's row under the line opens that bill in the editor, as an Upcoming row does (#825), with
  // its rules: not on a profile shared View only or Totals only, and not for a recurring rule,
  // which is not a bill. A save refreshes this view through the bills version it reads.
  const billEditor = createBillEditorLauncher()
  const opens = (item: UnifiedRecurringItem) =>
    item.bill !== undefined && billEditor.opensBill(item.bill)
  const open = (item: UnifiedRecurringItem) => {
    if (item.bill) billEditor.openBill(item.bill)
  }
  /** The row's name: a button when the row opens its bill, so Enter and Space open it too. */
  const ItemName = (p: { item: UnifiedRecurringItem }) => (
    <Show when={opens(p.item)} fallback={<div class={styles.rowPrimary}>{p.item.name}</div>}>
      <button
        type="button"
        class={`${styles.rowPrimary} ${styles.openBtn}`}
        data-test-id="subs-item-open"
        aria-haspopup="dialog"
        onClick={(e) => {
          e.stopPropagation()
          open(p.item)
        }}
      >
        {p.item.name}
      </button>
    </Show>
  )

  const [subsResource, { refetch }] = createResource(
    gatedSource('dashboard', () => ({
      pv: state.profileVersion,
      bv: entityVersion('bills'),
      rv: entityVersion('recurring'),
      // Each rule's category name is joined from categories, and the bars group by it.
      cv: entityVersion('categories'),
      // The profile list can land after a read was refused: once it says the profile is shared as
      // totals only, read again (which asks for nothing), so the refusal gives way to the note.
      to: activeIsTotalsOnly(),
      reload: props.reload ?? 0,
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
        const brand = matchBrand(bill.name)
        const category =
          bill.type === 'subscription'
            ? brand.displayName
              ? brand.defaultCategory
              : 'Subscriptions'
            : brand.displayName
              ? brand.defaultCategory
              : 'Bills'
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
          bill,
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

  const subsLatest = () =>
    subsResource.state === 'errored' || subsResource.error ? undefined : subsResource.latest
  const items = () => subsLatest() ?? []
  // With several profiles selected the bills can be several profiles': a bill's row says whose it
  // is, so two of one name can be told apart (its save goes to that profile, billEditorLauncher).
  const billsSpanProfiles = createMemo(() =>
    spansProfiles(items().flatMap((item) => (item.bill ? [item.bill] : [])))
  )
  /** Whose bill a row is, first on its meta line, when the bills are several profiles'. */
  const Owner = (p: { item: UnifiedRecurringItem }) => (
    <Show when={billsSpanProfiles() && p.item.bill}>
      {(bill) => (
        <>
          <ProfileOwnerBadge profileId={bill().profile_id} class={styles.rowOwner} />{' '}
        </>
      )}
    </Show>
  )
  const loading = () => subsResource.loading && !subsLatest()
  // Every card here is built from this one read, so each says so when it failed.
  const subsError = () => (subsResource.error ? "Couldn't load this. Try again." : null)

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
    const rawPositions = sorted.map(([date]) => (daysBetweenIso(start, date) / 30) * 78 + 10)
    const multiFlags = sorted.map(([, groupItems]) => groupItems.length > 1)
    const spread = spreadNodePositions(rawPositions, multiFlags)

    let warmUsed = false
    return sorted.map(([date, groupItems], idx) => {
      const daysAhead = daysBetweenIso(start, date)
      const warm = !warmUsed && daysAhead >= 0 && daysAhead <= 3
      if (warm) warmUsed = true
      return {
        date,
        daysAhead,
        items: groupItems,
        total: groupItems.reduce((s, it) => s + it.amount, 0),
        warm,
        posPercent: spread[idx] ?? 50,
        atPercent: rawPositions[idx] ?? 50,
      }
    })
  })

  // The desktop line is laid out in pixels along its measured axis (subscriptionLineLayout.ts),
  // so a crowded week stacks its callouts instead of printing names over names.
  const [axisWidth, setAxisWidth] = createSignal(0)
  let axisObserver: ResizeObserver | undefined
  const observeAxis = (el: HTMLDivElement) => {
    axisObserver?.disconnect()
    const read = () => {
      const w = Math.floor(el.getBoundingClientRect().width)
      if (Math.abs(w - axisWidth()) >= 1) setAxisWidth(w)
    }
    read()
    if (typeof ResizeObserver !== 'undefined') {
      axisObserver = new ResizeObserver(read)
      axisObserver.observe(el)
    }
  }
  onCleanup(() => axisObserver?.disconnect())

  const fullPillText = (cluster: DayChargeCluster) =>
    `${cluster.items.length} due · ${money(cluster.total)}`
  // A month too crowded for every pill to show its total drops the totals from the pills; each
  // pill's accessible label and its list still give them.
  const compactPills = createMemo(() => {
    const width = axisWidth()
    if (width <= 0) return false
    const widths = dayClusters().map((c) =>
      c.items.length > 1 ? pillWidth(fullPillText(c)) : LINE.circle
    )
    return !nodesFit(width, widths)
  })
  const pillText = (cluster: DayChargeCluster) =>
    compactPills() ? `${cluster.items.length} due` : fullPillText(cluster)

  type LineCallout = LineCalloutInput & { date: string; kind: 'single' | 'date' | 'cue' }
  const lineCallouts = createMemo(() =>
    dayClusters().flatMap((cluster, idx): LineCallout[] => {
      const prefer: 'above' | 'below' = idx % 2 === 0 ? 'above' : 'below'
      const base = { date: cluster.date }
      if (cluster.items.length > 1) {
        return [
          {
            ...base,
            id: `${cluster.date}:date`,
            kind: 'date',
            lines: [formatDate(cluster.date, 'dayMonth')],
            prefer: 'above',
            priority: 100 - idx,
          },
          {
            ...base,
            id: `${cluster.date}:cue`,
            kind: 'cue',
            lines: ['Open list'],
            prefer: 'below',
            priority: 10 - idx / 100,
            optional: true,
          },
        ]
      }
      return [
        {
          ...base,
          id: `${cluster.date}:single`,
          kind: 'single',
          lines: [
            cluster.items[0]!.name,
            `${dueCue(cluster.daysAhead, cluster.date)} · ${money(cluster.total)}`,
          ],
          prefer,
          priority: (cluster.warm ? 200 : 100) - idx,
        },
      ]
    })
  )

  const lineLayout = createMemo<LineLayout>(() => {
    const width = axisWidth()
    if (width <= 0) return { nodeX: {}, callouts: {}, hidden: [], above: 0, below: 0 }
    const callouts = lineCallouts()
    return layoutSubscriptionLine(
      width,
      dayClusters().map((cluster) => {
        const multi = cluster.items.length > 1
        return {
          key: cluster.date,
          at: cluster.atPercent / 100,
          w: multi ? pillWidth(pillText(cluster)) : LINE.circle,
          h: multi ? LINE.pillH : LINE.circle,
          callouts: callouts.filter((c) => c.date === cluster.date),
        }
      })
    )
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
        icon: renderCategoryGlyph(name),
      }))
  })

  const endIso = () => addDaysIso(todayIso(), 30)
  const tickDates = createMemo(() => [
    todayIso(),
    addDaysIso(todayIso(), 7),
    addDaysIso(todayIso(), 15),
    addDaysIso(todayIso(), 22),
    endIso(),
  ])

  const soonestWarmItemId = createMemo(() => {
    const first = next30Items()[0]
    if (!first) return null
    const diff = daysBetweenIso(todayIso(), first.nextDate)
    return diff >= 0 && diff <= 3 ? first.id : null
  })

  return (
    <div class={styles.grid} data-test-id="dashboard-subscriptions-view">
      <DashboardCard
        title="Next 30 days"
        sentence={
          next30Items().length > 0
            ? `${money(next30Total())} due across ${next30Items().length} ${next30Items().length === 1 ? 'charge' : 'charges'} between ${formatDate(todayIso())} and ${formatDate(endIso())}.`
            : 'No recurring charges due in the next 30 days.'
        }
        loading={loading()}
        minBodyHeight={240}
        error={subsError()}
        onRetry={() => void refetch()}
        empty={!loading() && !activeIsTotalsOnly() && items().length === 0}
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
            <div class={styles.nextHeroBand}>
              <span class={styles.nextHeroValue}>{money(next30Total())}</span>
              <span class={styles.nextHeroMeta}>
                {next30Items().length} {next30Items().length === 1 ? 'charge' : 'charges'} in the
                next 30 days
              </span>
            </div>

            <div class={styles.timelineDesktop} data-test-id="subs-timeline-desktop">
              <div
                class={styles.timelineStage}
                style={{
                  'padding-top': `${Math.max(68, lineLayout().above + 8)}px`,
                }}
              >
                <div class={styles.timelineAxis} ref={observeAxis}>
                  <For each={dayClusters()}>
                    {(cluster) => {
                      const isMulti = cluster.items.length > 1
                      const isOpen = () => selectedDate() === cluster.date
                      const primaryItem = () => cluster.items[0]!
                      const label = isMulti
                        ? `${cluster.items.length} charges on ${formatDate(cluster.date)}, totalling ${money(cluster.total)}`
                        : `${primaryItem().name}, ${money(cluster.total)} on ${formatDate(cluster.date)}`
                      const left = () => {
                        const x = lineLayout().nodeX[cluster.date]
                        return x === undefined ? `${cluster.posPercent.toFixed(1)}%` : `${x}px`
                      }
                      return (
                        <div class={styles.nodeAnchor} style={{ left: left() }}>
                          <Show
                            when={isMulti}
                            fallback={
                              <button
                                type="button"
                                class={styles.circleNode}
                                classList={{
                                  [styles.circleNodeWarm]: cluster.warm,
                                  [styles.circleNodeSelected]: isOpen(),
                                }}
                                aria-expanded={isOpen()}
                                aria-label={label}
                                title={label}
                                data-test-id={`subs-day-${cluster.date}`}
                                data-warm-touch={cluster.warm ? 'true' : undefined}
                                onClick={() => {
                                  setSelectedDate((cur) =>
                                    cur === cluster.date ? null : cluster.date
                                  )
                                }}
                              >
                                {renderServiceGlyph(primaryItem().name)}
                              </button>
                            }
                          >
                            <button
                              type="button"
                              class={styles.clusterNode}
                              classList={{ [styles.clusterNodeWarm]: cluster.warm }}
                              aria-expanded={isOpen()}
                              aria-label={label}
                              data-test-id={`subs-cluster-${cluster.date}`}
                              data-warm-touch={cluster.warm ? 'true' : undefined}
                              onClick={() => {
                                setSelectedDate((cur) =>
                                  cur === cluster.date ? null : cluster.date
                                )
                              }}
                            >
                              <span>{pillText(cluster)}</span>
                            </button>
                          </Show>
                        </div>
                      )
                    }}
                  </For>
                  <For each={lineCallouts()}>
                    {(c) => (
                      <Show when={lineLayout().callouts[c.id]}>
                        {(box) => (
                          <div
                            class={styles.lineLabel}
                            style={{
                              left: `${box().x}px`,
                              top: `${box().y}px`,
                              width: `${box().w}px`,
                            }}
                            aria-hidden="true"
                            data-line-label={c.kind}
                          >
                            <span class={c.kind === 'cue' ? styles.clusterCue : styles.calloutName}>
                              {c.kind === 'cue' && selectedDate() === c.date
                                ? 'Hide list'
                                : c.lines[0]}
                            </span>
                            <Show when={c.lines[1]}>
                              <span class={styles.calloutMeta}>{c.lines[1]}</span>
                            </Show>
                          </div>
                        )}
                      </Show>
                    )}
                  </For>
                </div>
                <div
                  class={styles.timelineTicks}
                  style={{ 'margin-top': `${Math.max(52, lineLayout().below + 6)}px` }}
                >
                  <For each={tickDates()}>
                    {(d) => <span data-line-tick="">{formatDate(d, 'dayMonth')}</span>}
                  </For>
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
                          <div
                            class={styles.listRow}
                            classList={{ [styles.rowOpens]: opens(item) }}
                            data-test-id={`subs-cluster-item-${item.id}`}
                            onClick={() => {
                              open(item)
                            }}
                          >
                            <div class={styles.rowLead}>
                              <span class={styles.rowIcon} aria-hidden="true">
                                {renderServiceGlyph(item.name)}
                              </span>
                              <div style={{ 'min-width': 0 }}>
                                <ItemName item={item} />
                                <div class={styles.rowMeta}>
                                  <Owner item={item} />
                                  {formatFrequency(item.frequency)} · {item.category}
                                </div>
                              </div>
                            </div>
                            <span class={styles.rowRight}>
                              <span class={styles.rowAmount}>{money(item.amount)}</span>
                              <Show when={opens(item)}>
                                <OpenChevron />
                              </Show>
                            </span>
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
                    <div
                      class={styles.listRow}
                      classList={{ [styles.rowOpens]: opens(item) }}
                      data-test-id={`subs-phone-item-${item.id}`}
                      onClick={() => {
                        open(item)
                      }}
                    >
                      <div class={styles.rowLead}>
                        <span class={styles.rowIcon} aria-hidden="true">
                          {renderServiceGlyph(item.name)}
                        </span>
                        <div style={{ 'min-width': 0 }}>
                          <ItemName item={item} />
                          <div class={styles.rowMeta}>
                            <Owner item={item} />
                            {formatDate(item.nextDate)}
                          </div>
                        </div>
                      </div>
                      <span class={styles.rowRight}>
                        <span class={styles.rowAmount}>{money(item.amount)}</span>
                        <Show when={soonestWarmItemId() === item.id}>
                          <span class={styles.warmDot} aria-hidden="true" />
                        </Show>
                        <Show when={opens(item)}>
                          <OpenChevron />
                        </Show>
                      </span>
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
        minBodyHeight={240}
        error={subsError()}
        onRetry={() => void refetch()}
        empty={!loading() && !activeIsTotalsOnly() && items().length === 0}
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
              {wholeMoney(yearlyTotal())} a year · {items().length}{' '}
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
        sentence="Every active subscription and regular bill in date order. Yearly plans show their monthly share."
        loading={loading()}
        error={subsError()}
        onRetry={() => void refetch()}
        empty={!loading() && !activeIsTotalsOnly() && items().length === 0}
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
                  <th>Cadence</th>
                  <th>Next due</th>
                  <th class={styles.numCol}>Monthly share</th>
                  <th class={styles.numCol}>Charge</th>
                </tr>
              </thead>
              <tbody>
                <For each={items()}>
                  {(item) => (
                    <tr
                      data-test-id="subs-table-row"
                      classList={{ [styles.tableRowOpens]: opens(item) }}
                      onClick={() => {
                        open(item)
                      }}
                    >
                      <td>
                        <span class={styles.nameCell}>
                          <span class={styles.rowIcon} aria-hidden="true">
                            {renderServiceGlyph(item.name)}
                          </span>
                          <Show when={opens(item)} fallback={<span>{item.name}</span>}>
                            <button
                              type="button"
                              class={styles.openBtn}
                              data-test-id="subs-table-open"
                              aria-haspopup="dialog"
                              onClick={(e) => {
                                e.stopPropagation()
                                open(item)
                              }}
                            >
                              {item.name}
                            </button>
                          </Show>
                          <Show when={billsSpanProfiles() && item.bill}>
                            {(bill) => (
                              <ProfileOwnerBadge
                                profileId={bill().profile_id}
                                class={styles.tableOwner}
                              />
                            )}
                          </Show>
                        </span>
                      </td>
                      <td class={styles.mutedCell}>{item.category}</td>
                      <td class={styles.mutedCell}>{formatFrequency(item.frequency)}</td>
                      <td>{formatDate(item.nextDate)}</td>
                      <td class={`${styles.numCol} ${styles.mutedCell}`}>
                        {money(item.monthlyEquivalent)}/mo
                      </td>
                      <td class={styles.numCol}>
                        {money(item.amount)}
                        {cadenceSuffix(item.frequency)}
                      </td>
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

      <billEditor.Dialog />
    </div>
  )
}
