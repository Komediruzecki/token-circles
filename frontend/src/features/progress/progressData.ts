/**
 * What Progress draws, worked out on this device from the badges' snapshot
 * (core/achievementsStore.ts) and the circles' view (core/guidance.ts). Nothing here is stored.
 *
 * **A year here is a print's twelve months**, whichever month they start in, so the figures beside
 * a print are always of the months drawn on it.
 */
import { createEffect, createMemo, createSignal, onCleanup, untrack } from 'solid-js'
import { paceToNext, pathCircles } from '../../../../shared/guidance/path'
import { buildAdvice } from '../../core/achievements/advice'
import { ACHIEVEMENTS } from '../../core/achievements/definitions'
import { buildYearReview } from '../../core/achievements/review'
import { dismissedAdvice, snapshot, streak, unlocks } from '../../core/achievementsStore'
import { formatCurrency, formatWholeCurrency } from '../../core/api'
import { useGuidance } from '../../core/guidance'
import { buildExploreView, exploreAllLevels } from '../../core/guidanceExplore'
import { moneyByMonth, spanOf } from '../../core/prints/money'
import { shelfView } from '../../core/prints/shelf'
import { activeIsReadOnly } from '../../core/profileAccess'
import type { AdviceCard } from '../../core/achievements/advice'
import type { AchievementDef, AchievementId } from '../../core/achievements/definitions'
import type { UnlockRecord } from '../../core/achievements/records'
import type { Span } from '../../core/prints/money'

/** Money in whole units of the base currency, as the page writes it everywhere. */
export const whole = (amount: number): string => formatWholeCurrency(amount)

/** The page's parts in the order they are drawn, after its title, the circles and the next step. */
const PARTS = {
  /** How many circles are reached. */
  reached: 1,
  /** What to look at this month. */
  look: 2,
  /** Which months make a print. */
  months: 3,
  /** Their money, and the newest print. */
  print: 4,
  years: 5,
  /** The engraving the small badges share. */
  laces: 6,
  badges: 7,
} as const

export function createProgressData() {
  const guidance = useGuidance('progress')
  const explore = () =>
    import.meta.env.MODE !== 'production' && !activeIsReadOnly() && exploreAllLevels()
  const view = createMemo(() => {
    const real = guidance()
    if (!real) return null
    return import.meta.env.MODE !== 'production' && explore() ? buildExploreView(real) : real
  })
  const circles = createMemo(() => {
    const v = view()
    return v ? pathCircles(v.placement, v.facts, v.rows, v.words) : null
  })
  const pace = createMemo(() => {
    const v = view()
    return v ? paceToNext(v.placement, v.facts) : null
  })

  /**
   * The page is worked out and drawn a part to a task (PARTS), so a slow phone never stands still
   * for long (scripts/prints-perf.mjs). All but the first need a snapshot and wait for one. Until
   * its turn a part that would move the page holds its place.
   */
  const [part, setPart] = createSignal(0)
  const known = createMemo(() => snapshot() !== null)
  createEffect(() => {
    const last = known() ? PARTS.badges : PARTS.reached
    let later = 0
    const next = () => {
      if (setPart((n) => Math.min(n + 1, last)) < last) later = window.setTimeout(next, 0)
    }
    later = window.setTimeout(next, 0)
    onCleanup(() => {
      clearTimeout(later)
    })
  })
  const partIsIn = (name: keyof typeof PARTS): boolean => part() >= PARTS[name]
  /** The badges don't wait for a snapshot: without one they are drawn at once, and stay. */
  const badgesIn = createMemo<boolean>((was) => was || !untrack(known) || partIsIn('badges'), false)
  const shelfRead = createMemo(() => {
    const s = snapshot()
    if (!s || !partIsIn('months')) return null
    return shelfView({
      transactions: s.transactions,
      trackedMonths: s.evaluation.trackedMonths,
      today: s.today,
      categories: s.categories,
    })
  })
  const money = createMemo(() => {
    const s = snapshot()
    if (!s || !partIsIn('print')) return null
    return moneyByMonth({
      transactions: s.transactions,
      trackedMonths: s.evaluation.trackedMonths,
      categories: s.categories,
    })
  })
  /** The prints, with the money of their months: neither is drawn without the other. */
  const shelf = () => (money() ? shelfRead() : null)
  /** The money of `count` months from `from` on, added up once a snapshot. */
  const spans = createMemo(() => {
    const read = money()
    const known = new Map<string, Span>()
    return (from: string, count = 12): Span | null => {
      if (!read) return null
      const key = `${from}/${count}`
      const span = known.get(key) ?? spanOf(read, from, count)
      known.set(key, span)
      return span
    }
  })
  const span = (from: string, count?: number): Span | null => spans()(from, count)

  /** A calendar year in totals: the one still running, or one before it to its last day. */
  const reviewOf = (year?: string) => {
    const s = snapshot()
    if (!s || !partIsIn('print')) return null
    const today = year !== undefined && year < s.today.slice(0, 4) ? `${year}-12-31` : s.today
    return buildYearReview({ transactions: s.transactions, today, categories: s.categories })
  }
  const review = createMemo(() => reviewOf())
  const categoryName = (id: number): string =>
    snapshot()?.categories.find((c) => c.id === id)?.name ?? 'Uncategorised'

  const advice = createMemo<AdviceCard[]>(() => {
    const s = snapshot()
    if (!s) return []
    return buildAdvice(
      {
        transactions: s.transactions,
        budgets: s.budgets,
        goals: s.goals,
        importLogs: s.importLogs,
        loans: s.loans,
        categories: s.categories,
        bills: s.bills,
        selfHosted: false,
        today: s.today,
        dismissed: dismissedAdvice(),
        money: (n) => formatCurrency(n),
        whole,
        readOnly: activeIsReadOnly(),
      },
      streak()
    )
  })

  /** Without one entry there is nothing to look at, and no way to say that all is well. */
  const mayLook = () => advice().length > 0 || (snapshot()?.transactions.length ?? 0) > 0

  const earned = createMemo(
    () => new Map<AchievementId, UnlockRecord>(unlocks().map((u) => [u.id, u]))
  )
  /** The badges earned, newest month first; within a month, the later in the list is the rarer. */
  const latest = createMemo<AchievementDef[]>(() =>
    ACHIEVEMENTS.map((badge, i) => ({ badge, i, on: earned().get(badge.id)?.earnedOn }))
      .filter((b): b is typeof b & { on: string } => b.on !== undefined)
      .sort((a, b) => b.on.slice(0, 7).localeCompare(a.on.slice(0, 7)) || b.i - a.i)
      .map((b) => b.badge)
  )

  return {
    snapshot,
    streak,
    partIsIn,
    badgesIn,
    readOnly: activeIsReadOnly,
    explore,
    view,
    circles,
    pace,
    shelf,
    span,
    review,
    reviewOf,
    categoryName,
    advice,
    mayLook,
    earned,
    latest,
  }
}

export type ProgressData = ReturnType<typeof createProgressData>
