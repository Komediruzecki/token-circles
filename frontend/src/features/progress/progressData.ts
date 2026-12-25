/**
 * What Progress draws, worked out on this device from the badges' snapshot
 * (core/achievementsStore.ts) and the circles' view (core/guidance.ts). Nothing here is stored.
 *
 * **A year here is a print's twelve months**, whichever month they start in, so the figures beside
 * a print are always of the months drawn on it.
 */
import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js'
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
import { PROGRESS } from './progress.messages'
import type { AdviceCard } from '../../core/achievements/advice'
import type { AchievementDef, AchievementId } from '../../core/achievements/definitions'
import type { UnlockRecord } from '../../core/achievements/records'
import type { Span } from '../../core/prints/money'

/** Money in whole units of the base currency, as the page writes it everywhere. */
export const whole = (amount: number): string => formatWholeCurrency(amount)

/** The page's parts in the order they are drawn, after its title and the circles. */
const PARTS = {
  /** The next step, and how many circles are reached. */
  reached: 1,
  /** What to look at this month. */
  look: 2,
  /** Which months make a print. */
  months: 3,
  /** Their money, and the newest print. */
  print: 4,
  years: 5,
  badges: 6,
} as const

/** How long the parts wait for the circles before they are drawn without them. */
const LATE_MS = 8000

/** `measured`: whether the page knows its own width yet, without which nothing on it is drawn. */
export function createProgressData(measured: () => boolean = () => true) {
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
   * for long (scripts/prints-perf.mjs). They come from the top down, once the circles are known and
   * their drawing has its size, so nothing on screen is moved by what comes after it. Where the
   * circles don't come (a read of theirs that failed), the rest does after a while. All of it is
   * read from the evaluation: without one the page says why (WorkingOut) and draws no part of it,
   * as "0 of 34 earned" would be a figure nobody worked out.
   */
  const [part, setPart] = createSignal(0)
  const ready = createMemo(() => measured() && view() !== null)
  const evaluated = createMemo(() => snapshot() !== null)
  createEffect(() => {
    const next = () => {
      if (setPart((n) => n + 1) < PARTS.badges) later = window.setTimeout(next, 0)
    }
    if (!ready()) setPart(0)
    if (!evaluated()) return
    let later = window.setTimeout(next, ready() ? 0 : LATE_MS)
    onCleanup(() => {
      clearTimeout(later)
    })
  })
  const partIsIn = (name: keyof typeof PARTS): boolean => part() >= PARTS[name]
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
    snapshot()?.categories.find((c) => c.id === id)?.name ?? PROGRESS.uncategorised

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
