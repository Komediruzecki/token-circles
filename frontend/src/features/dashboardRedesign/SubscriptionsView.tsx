import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  on,
  onCleanup,
  Show,
} from 'solid-js'
import { addDays, daysBetween } from '../../../../shared/calendarMonths'
import { getCategorySvg } from '../../components/CategoryIcon'
import { RankedBars } from '../../components/charts'
import ProfileOwnerBadge, { spansProfiles } from '../../components/ProfileOwnerBadge'
import { TotalsOnlyNote } from '../../components/WidgetBoundary'
import { answered } from '../../core/answered'
import { api, formatCurrency, formatDate, getLocalCurrency } from '../../core/api'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { cardFailure, withinTime } from '../../core/loadFailure'
import { gatedSource } from '../../core/pageVisibility'
import { activeIsTotalsOnly } from '../../core/profileAccess'
import { WORDS } from '../../core/words.messages'
import { localToday } from '../../utils/period'
import { nextDue } from '../billDue'
import { createBillEditorLauncher } from '../billsRedesign/billEditorLauncher'
import BrandGlyph from '../BrandGlyph'
import { matchBrand } from '../subscriptionBrands'
import { dashboardBills } from './dashboardBills'
import DashboardCard from './DashboardCard'
import {
  groupSameDay,
  layoutSubscriptionLine,
  LINE,
  stackFaces,
  stackWidth,
} from './subscriptionLineLayout'
import { SUBSCRIPTIONS } from './subscriptions.messages'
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
  /** The person's own category, where the charge has one. */
  category: string | null
  /** What the app files it under where it has none. */
  filedUnder: FiledUnder
  /** The bill behind a bill's row, which a tap opens in the editor. None for a recurring rule. */
  bill?: Models.Bill
}

type FiledUnder = Parameters<typeof SUBSCRIPTIONS.filedUnder>[0]

export interface DayChargeCluster {
  date: string
  daysAhead: number
  items: UnifiedRecurringItem[]
  total: number
  warm: boolean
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

const addDaysIso = addDays

const daysBetweenIso = daysBetween

function billToIso(bill: Models.Bill): string {
  return nextDue(bill).slice(0, 10)
}

const FREQUENCIES = ['daily', 'weekly', 'biweekly', 'monthly', 'yearly', 'annual'] as const

function formatFrequency(freq: string): string {
  const clean = freq.trim().toLowerCase()
  const known = FREQUENCIES.find((one) => one === (clean || 'monthly'))
  if (known) return SUBSCRIPTIONS.frequency(known)
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

/** A charge with how often it comes, "€120.00/yr"; a monthly one is the amount alone. */
function eachText(item: UnifiedRecurringItem): string {
  const freq = item.frequency.trim().toLowerCase()
  const known = (['yearly', 'annual', 'weekly', 'biweekly'] as const).find((one) => one === freq)
  const amount = money(item.amount)
  return known ? SUBSCRIPTIONS.each(known, { amount }) : amount
}

const categoryName = (item: UnifiedRecurringItem): string =>
  item.category ?? SUBSCRIPTIONS.filedUnder(item.filedUnder)

function dueCue(daysAhead: number, dateIso: string): string {
  if (daysAhead === 0) return SUBSCRIPTIONS.today
  if (daysAhead === 1) return SUBSCRIPTIONS.tomorrow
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

export interface SubscriptionsViewProps {
  /** Optional override for deterministic testing of 30-day window & clustering. */
  today?: string
  /**
   * Bumped by the Dashboard to read the bills and recurring rules again: its Refresh, and a link
   * that lands on this view while it is open.
   */
  reload?: number
}

/** Which of the view's two reads failed while the other answered, and why. */
interface MissingHalf {
  half: 'bills' | 'recurring'
  error: unknown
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
    async (): Promise<{ items: UnifiedRecurringItem[]; missing: MissingHalf | null }> => {
      if (activeIsTotalsOnly()) return { items: [], missing: null }
      const [billsRes, recRes] = await Promise.allSettled([
        // One read with the Activity feeds the Dashboard refreshes (dashboardBills.ts).
        withinTime(dashboardBills(props.reload ?? 0)),
        withinTime(api.getRecurring()),
      ])
      const bills =
        billsRes.status === 'fulfilled' && Array.isArray(billsRes.value) ? billsRes.value : []
      const recurring =
        recRes.status === 'fulfilled' && Array.isArray(recRes.value) ? recRes.value : []

      if (billsRes.status === 'rejected' && recRes.status === 'rejected') {
        // The bills read's own failure, so the card can say why (offline, for one).
        throw billsRes.reason instanceof Error
          ? billsRes.reason
          : new Error('Failed to load recurring items')
      }

      const out: UnifiedRecurringItem[] = []
      const seenKeys = new Set<string>()

      for (const bill of bills) {
        if (bill.is_active === 0 || bill.is_active === false) continue
        const iso = billToIso(bill)
        const freq = bill.frequency || 'monthly'
        const brand = matchBrand(bill.name)
        const filedUnder: FiledUnder =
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
          category: null,
          filedUnder,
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
          category: rec.category_name || null,
          filedUnder: 'Subscriptions',
        })
      }

      // One of the two reads failed: what the other brought shows, and the view says which half is
      // missing instead of reading it as none.
      const missing: MissingHalf | null =
        billsRes.status === 'rejected'
          ? { half: 'bills', error: billsRes.reason }
          : recRes.status === 'rejected'
            ? { half: 'recurring', error: recRes.reason }
            : null
      return { items: out.sort((a, b) => a.nextDate.localeCompare(b.nextDate)), missing }
    }
  )

  const subsLatest = () => answered(subsResource)
  const items = () => subsLatest()?.items ?? []
  /** The half of the read that failed, if one did. */
  const missing = () => subsLatest()?.missing ?? null
  /** Both reads answered: only then may a card say there is nothing. */
  const complete = () => subsLatest() !== undefined && missing() === null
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
  const subsError = () => (subsResource.error ? cardFailure(subsResource.error) : null)

  const next30Items = createMemo(() => {
    const start = todayIso()
    return items().filter((item) => {
      const diff = daysBetweenIso(start, item.nextDate)
      return diff >= 0 && diff <= 30
    })
  })

  const next30Total = createMemo(() => next30Items().reduce((sum, item) => sum + item.amount, 0))

  // Only charges on the same day share a node (a stack); every other day keeps its own.
  const dayClusters = createMemo<DayChargeCluster[]>(() => {
    const start = todayIso()
    let warmUsed = false
    return groupSameDay(next30Items()).map(({ date, items: groupItems }) => {
      const daysAhead = daysBetweenIso(start, date)
      const warm = !warmUsed && daysAhead >= 0 && daysAhead <= 3
      if (warm) warmUsed = true
      return {
        date,
        daysAhead,
        items: groupItems,
        total: groupItems.reduce((s, it) => s + it.amount, 0),
        warm,
        atPercent: (daysAhead / 30) * 78 + 10,
      }
    })
  })

  // The desktop line is laid out in pixels along its measured axis (subscriptionLineLayout.ts),
  // so a crowded week stacks its callouts instead of printing names over names. The width read is
  // the scroller's, less the stage's side padding: when the month needs more than that, the line
  // takes the width it needs and the scroller lets it move sideways.
  const [axisWidth, setAxisWidth] = createSignal(0)
  const [edges, setEdges] = createSignal({ start: false, end: false })
  const [dragging, setDragging] = createSignal(false)
  let scroller: HTMLDivElement | undefined
  let axisObserver: ResizeObserver | undefined
  const readEdges = () => {
    if (!scroller) return
    const max = scroller.scrollWidth - scroller.clientWidth
    const next = { start: scroller.scrollLeft > 1, end: max - scroller.scrollLeft > 1 }
    const cur = edges()
    if (cur.start !== next.start || cur.end !== next.end) setEdges(next)
  }
  // A mouse press that travels this far is a drag, not a click on a node.
  const DRAG_THRESHOLD = 6
  let drag: { id: number; x: number; left: number; moved: boolean } | null = null
  let swallowClick = false
  const observeScroller = (el: HTMLDivElement) => {
    scroller = el
    axisObserver?.disconnect()
    const read = () => {
      const w = Math.floor(el.clientWidth) - LINE.sidePad * 2
      if (w > 0 && Math.abs(w - axisWidth()) >= 1) setAxisWidth(w)
      readEdges()
    }
    read()
    if (typeof ResizeObserver !== 'undefined') {
      axisObserver = new ResizeObserver(read)
      axisObserver.observe(el)
    }
    // A drag ends with the button let go over whatever node it started on; the click that follows
    // is the drag's, not a press on that node, so it stops here before any node sees it.
    el.addEventListener(
      'click',
      (e) => {
        if (!swallowClick) return
        swallowClick = false
        e.preventDefault()
        e.stopPropagation()
      },
      { capture: true }
    )
  }
  onCleanup(() => axisObserver?.disconnect())

  const lineScrolls = () => lineLayout().scroll
  const onLinePointerDown = (e: PointerEvent) => {
    swallowClick = false
    // Touch and pen scroll natively, with momentum; only a mouse needs dragging by hand.
    if (!lineScrolls() || e.pointerType !== 'mouse' || e.button !== 0 || !scroller) return
    drag = { id: e.pointerId, x: e.clientX, left: scroller.scrollLeft, moved: false }
  }
  const onLinePointerMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id || !scroller) return
    const dx = e.clientX - drag.x
    if (!drag.moved) {
      if (Math.abs(dx) < DRAG_THRESHOLD) return
      drag.moved = true
      setDragging(true)
      scroller.setPointerCapture?.(e.pointerId)
    }
    e.preventDefault()
    scroller.scrollLeft = drag.left - dx
  }
  const onLinePointerEnd = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return
    if (drag.moved) swallowClick = true
    drag = null
    setDragging(false)
    if (scroller?.hasPointerCapture?.(e.pointerId)) scroller.releasePointerCapture(e.pointerId)
  }
  const onLineKeyDown = (e: KeyboardEvent) => {
    if (!lineScrolls() || !scroller) return
    const step = Math.max(120, Math.round(scroller.clientWidth * 0.6))
    const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const behavior: ScrollBehavior = smooth ? 'smooth' : 'auto'
    if (e.key === 'ArrowRight') scroller.scrollBy({ left: step, behavior })
    else if (e.key === 'ArrowLeft') scroller.scrollBy({ left: -step, behavior })
    else if (e.key === 'Home') scroller.scrollTo({ left: 0, behavior })
    else if (e.key === 'End') scroller.scrollTo({ left: scroller.scrollWidth, behavior })
    else return
    e.preventDefault()
  }

  type LineCallout = LineCalloutInput & { date: string; kind: 'single' | 'stack' }
  const lineCallouts = createMemo(() =>
    dayClusters().flatMap((cluster, idx): LineCallout[] => {
      const prefer: 'above' | 'below' = idx % 2 === 0 ? 'above' : 'below'
      const base = { date: cluster.date }
      if (cluster.items.length > 1) {
        // A stack is captioned like a single charge: its day, then how many and their total.
        return [
          {
            ...base,
            id: `${cluster.date}:stack`,
            kind: 'stack',
            lines: [
              dueCue(cluster.daysAhead, cluster.date),
              `${cluster.items.length} · ${money(cluster.total)}`,
            ],
            prefer,
            priority: (cluster.warm ? 200 : 100) - idx,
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
    if (width <= 0) {
      return { width: 0, scroll: false, nodeX: {}, callouts: {}, hidden: [], above: 0, below: 0 }
    }
    const callouts = lineCallouts()
    return layoutSubscriptionLine(
      width,
      dayClusters().map((cluster) => {
        return {
          key: cluster.date,
          at: cluster.atPercent / 100,
          w: stackWidth(cluster.items.length),
          h: LINE.circle,
          callouts: callouts.filter((c) => c.date === cluster.date),
        }
      })
    )
  })

  // The fades follow the scroll position, and a new layout (a resize, a refreshed month) can move
  // the ends; read them again once the line has its new width.
  createEffect(
    on(
      () => lineLayout().width,
      () => requestAnimationFrame(readEdges)
    )
  )

  const activeCluster = createMemo(
    () => dayClusters().find((c) => c.date === selectedDate()) ?? null
  )

  const monthlyTotal = createMemo(() =>
    items().reduce((sum, item) => sum + item.monthlyEquivalent, 0)
  )
  const yearlyTotal = () => monthlyTotal() * 12

  const categoryBars = createMemo<RankedBarItem[]>(() => {
    // By the name it is read under: the person's own "Subscriptions" and the app's are one bar.
    const totals = new Map<string, { category: string; amount: number }>()
    for (const item of items()) {
      const name = categoryName(item)
      const held = totals.get(name) ?? { category: item.category ?? item.filedUnder, amount: 0 }
      totals.set(name, { ...held, amount: held.amount + item.monthlyEquivalent })
    }
    return [...totals.entries()]
      .sort((a, b) => b[1].amount - a[1].amount)
      .slice(0, 6)
      .map(([name, { category, amount }]) => ({
        id: name,
        label: name,
        amount,
        icon: renderCategoryGlyph(category),
      }))
  })

  const endIso = () => addDaysIso(todayIso(), 30)
  const days = () => ({ from: formatDate(todayIso()), to: formatDate(endIso()) })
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
      <Show when={missing()}>
        {(half) => (
          <div class={styles.partialNote} role="status" data-test-id="subs-partial">
            <span>
              {half().half === 'bills' ? SUBSCRIPTIONS.noBills : SUBSCRIPTIONS.noRecurring}{' '}
              {cardFailure(half().error, '')}
            </span>
            <button type="button" class={styles.partialRetry} onClick={() => void refetch()}>
              {WORDS.tryAgain}
            </button>
          </div>
        )}
      </Show>
      <DashboardCard
        title={SUBSCRIPTIONS.next30}
        sentence={
          next30Items().length > 0
            ? SUBSCRIPTIONS.due(next30Items().length, { amount: money(next30Total()), ...days() })
            : complete()
              ? SUBSCRIPTIONS.noneDue
              : undefined
        }
        loading={loading()}
        minBodyHeight={240}
        error={subsError()}
        onRetry={() => void refetch()}
        empty={!loading() && complete() && !activeIsTotalsOnly() && items().length === 0}
        emptyTitle={SUBSCRIPTIONS.noItems}
        emptyMessage={SUBSCRIPTIONS.addItems}
        testId="subs-next-30-days"
        class={styles.nextCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="recurring-insights" title={SUBSCRIPTIONS.next30} />}
        >
          <Show
            when={dayClusters().length > 0}
            fallback={<p class={styles.rowMeta}>{SUBSCRIPTIONS.nothingBetween(days())}</p>}
          >
            <div class={styles.nextHeroBand}>
              <span class={styles.nextHeroValue}>{money(next30Total())}</span>
              <span class={styles.nextHeroMeta}>
                {SUBSCRIPTIONS.inNext30(next30Items().length)}
              </span>
            </div>

            <div class={styles.timelineDesktop} data-test-id="subs-timeline-desktop">
              <div
                class={styles.lineScroller}
                classList={{
                  [styles.lineScrolls]: lineScrolls(),
                  [styles.lineDragging]: dragging(),
                }}
                ref={observeScroller}
                data-test-id="subs-line-scroller"
                data-scrolls={lineScrolls() ? 'true' : 'false'}
                data-fade-start={lineScrolls() && edges().start ? 'true' : undefined}
                data-fade-end={lineScrolls() && edges().end ? 'true' : undefined}
                tabIndex={lineScrolls() ? 0 : undefined}
                role={lineScrolls() ? 'region' : undefined}
                aria-label={lineScrolls() ? SUBSCRIPTIONS.lineLabel : undefined}
                onScroll={readEdges}
                onKeyDown={onLineKeyDown}
                onPointerDown={onLinePointerDown}
                onPointerMove={onLinePointerMove}
                onPointerUp={onLinePointerEnd}
                onPointerCancel={onLinePointerEnd}
              >
                <div
                  class={styles.timelineStage}
                  style={{
                    'padding-top': `${Math.max(68, lineLayout().above + 8)}px`,
                    width: lineScrolls() ? `${lineLayout().width + LINE.sidePad * 2}px` : undefined,
                  }}
                >
                  <div class={styles.timelineAxis}>
                    <For each={dayClusters()}>
                      {(cluster) => {
                        const isMulti = cluster.items.length > 1
                        const isOpen = () => selectedDate() === cluster.date
                        const primaryItem = () => cluster.items[0]!
                        const faces = stackFaces(cluster.items.length)
                        const label = () => {
                          const said = {
                            amount: money(cluster.total),
                            date: formatDate(cluster.date),
                          }
                          return isMulti
                            ? SUBSCRIPTIONS.charges(cluster.items.length, {
                                ...said,
                                names: cluster.items.map((item) => item.name).join(', '),
                              })
                            : SUBSCRIPTIONS.charge({ ...said, name: primaryItem().name })
                        }
                        const left = () => {
                          const x = lineLayout().nodeX[cluster.date]
                          return x === undefined ? `${cluster.atPercent.toFixed(1)}%` : `${x}px`
                        }
                        const toggle = () => {
                          setSelectedDate((cur) => (cur === cluster.date ? null : cluster.date))
                        }
                        // A single bill opens in the editor in one tap, through the launcher its
                        // rows use. Where it can't (View only, a recurring rule) the node opens the
                        // day's list instead, as a stack always does.
                        const singleOpens = () => !isMulti && opens(primaryItem())
                        const pressSingle = () => {
                          if (singleOpens()) open(primaryItem())
                          else toggle()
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
                                  aria-expanded={singleOpens() ? undefined : isOpen()}
                                  aria-haspopup={singleOpens() ? 'dialog' : undefined}
                                  aria-label={label()}
                                  title={label()}
                                  data-test-id={`subs-day-${cluster.date}`}
                                  data-warm-touch={cluster.warm ? 'true' : undefined}
                                  onClick={pressSingle}
                                >
                                  {renderServiceGlyph(primaryItem().name)}
                                </button>
                              }
                            >
                              <button
                                type="button"
                                class={styles.stackNode}
                                classList={{
                                  [styles.stackNodeWarm]: cluster.warm,
                                  [styles.stackNodeSelected]: isOpen(),
                                }}
                                style={{ width: `${stackWidth(cluster.items.length)}px` }}
                                aria-expanded={isOpen()}
                                aria-label={label()}
                                title={label()}
                                data-test-id={`subs-cluster-${cluster.date}`}
                                data-stack-count={cluster.items.length}
                                data-warm-touch={cluster.warm ? 'true' : undefined}
                                onClick={toggle}
                              >
                                <For each={cluster.items.slice(0, faces.shown)}>
                                  {(item, i) => (
                                    <span
                                      class={styles.stackFace}
                                      style={{
                                        left: `${i() * LINE.stackStep}px`,
                                        'z-index': faces.shown + 1 - i(),
                                      }}
                                      data-stack-face=""
                                    >
                                      {renderServiceGlyph(item.name)}
                                    </span>
                                  )}
                                </For>
                                <Show when={faces.extra > 0}>
                                  <span
                                    class={`${styles.stackFace} ${styles.stackMore}`}
                                    style={{ left: `${faces.shown * LINE.stackStep}px` }}
                                    data-stack-more=""
                                  >
                                    +{faces.extra}
                                  </span>
                                </Show>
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
                              <span class={styles.calloutName}>{c.lines[0]}</span>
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
              </div>

              <Show when={activeCluster()}>
                {(cluster) => (
                  <div
                    class={styles.clusterDetail}
                    role="region"
                    aria-label={SUBSCRIPTIONS.chargesOn({ date: formatDate(cluster().date) })}
                    data-test-id="subs-cluster-detail"
                  >
                    <div class={styles.clusterHeader}>
                      <span>
                        {SUBSCRIPTIONS.dayTotal(cluster().items.length, {
                          date: formatDate(cluster().date),
                          amount: money(cluster().total),
                        })}
                      </span>
                      <button
                        type="button"
                        class={styles.clusterClose}
                        onClick={() => {
                          setSelectedDate(null)
                        }}
                      >
                        {WORDS.close}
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
                                  {formatFrequency(item.frequency)} · {categoryName(item)}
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
        title={SUBSCRIPTIONS.everyMonth}
        loading={loading()}
        minBodyHeight={240}
        error={subsError()}
        onRetry={() => void refetch()}
        empty={!loading() && complete() && !activeIsTotalsOnly() && items().length === 0}
        emptyMessage={SUBSCRIPTIONS.noMonthly}
        testId="subs-every-month"
        class={styles.monthlyCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="recurring-insights" title={SUBSCRIPTIONS.everyMonth} />}
        >
          <div class={styles.monthlyHero}>
            <div class={styles.monthlyValue}>{money(monthlyTotal())}</div>
            <div class={styles.monthlySub}>
              {SUBSCRIPTIONS.aYear(items().length, { amount: wholeMoney(yearlyTotal()) })}
            </div>
          </div>

          <RankedBars
            sentence={SUBSCRIPTIONS.byCategory({ amount: money(monthlyTotal()) })}
            items={categoryBars()}
            testId="subs-category-bars"
          />
        </Show>
      </DashboardCard>

      <DashboardCard
        title={SUBSCRIPTIONS.items}
        info={SUBSCRIPTIONS.itemsInfo}
        infoTestId="subs-list-info"
        loading={loading()}
        error={subsError()}
        onRetry={() => void refetch()}
        empty={!loading() && complete() && !activeIsTotalsOnly() && items().length === 0}
        emptyTitle={SUBSCRIPTIONS.noMonthly}
        emptyMessage={SUBSCRIPTIONS.trackBills}
        testId="subs-list"
        class={styles.tableCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="recurring-insights" title={SUBSCRIPTIONS.items} />}
        >
          <div class={styles.tableWrap}>
            <table class={styles.table}>
              <thead>
                <tr>
                  <th>{SUBSCRIPTIONS.name}</th>
                  <th>{SUBSCRIPTIONS.category}</th>
                  <th>{SUBSCRIPTIONS.cadence}</th>
                  <th>{SUBSCRIPTIONS.nextDue}</th>
                  <th class={styles.numCol}>{SUBSCRIPTIONS.monthlyShare}</th>
                  <th class={styles.numCol}>{SUBSCRIPTIONS.charged}</th>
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
                      <td class={styles.mutedCell}>{categoryName(item)}</td>
                      <td class={styles.mutedCell}>{formatFrequency(item.frequency)}</td>
                      <td>{formatDate(item.nextDate)}</td>
                      <td class={`${styles.numCol} ${styles.mutedCell}`}>
                        {SUBSCRIPTIONS.aMonth({ amount: money(item.monthlyEquivalent) })}
                      </td>
                      <td class={styles.numCol}>{eachText(item)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
          <a href="#bills" class={styles.ctaLink}>
            {SUBSCRIPTIONS.openBills}
          </a>
        </Show>
      </DashboardCard>

      <billEditor.Dialog />
    </div>
  )
}
