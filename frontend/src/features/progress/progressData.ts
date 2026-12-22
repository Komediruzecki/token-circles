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
   * What is under the circles is worked out and drawn a part to a task, once there is something to
   * read, so a slow phone never stands still for long (scripts/prints-perf.mjs): 1 what to look at,
   * 2 which months make a print, 3 their money and the newest print, 4 every year, 5 the badges.
   * Until its turn a part that would move the page holds its place.
   */
  const [part, setPart] = createSignal(0)
  const known = createMemo(() => snapshot() !== null)
  createEffect(() => {
    if (!known()) return
    let later = 0
    const next = () => {
      if (setPart((n) => n + 1) < 5) later = window.setTimeout(next, 0)
    }
    later = window.setTimeout(next, 0)
    onCleanup(() => {
      clearTimeout(later)
      setPart(0)
    })
  })
  const partIsIn = (n: number): boolean => part() >= n
  /** The badges don't wait for a snapshot: without one they are drawn at once, and stay. */
  const badgesIn = createMemo<boolean>((was) => was || !untrack(known) || partIsIn(5), false)
  const shelfRead = createMemo(() => {
    const s = snapshot()
    if (!s || !partIsIn(2)) return null
    return shelfView({
      transactions: s.transactions,
      trackedMonths: s.evaluation.trackedMonths,
      today: s.today,
      categories: s.categories,
    })
  })
  const money = createMemo(() => {
    const s = snapshot()
    if (!s || !partIsIn(3)) return null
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
    if (!s || !partIsIn(3)) return null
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
    earned,
    latest,
  }
}

export type ProgressData = ReturnType<typeof createProgressData>
