/**
 * The Savings Goals page's figures, as pure functions: the KPI strip totals, each card's percent
 * and months to target, the one goal that gets the warm deadline flag, and the numbers behind the
 * projection chart and its lead sentence.
 *
 * No Solid, no API, no DOM. GoalsRedesign.tsx wraps each in a createMemo. SVG pixel geometry
 * (padding, label spacing) stays in the page.
 *
 * Goals carry no currency of their own: every amount is a plain number in the profile's local
 * currency, and the page formats them all with getLocalCurrency(). Nothing here converts.
 */
import { formatList } from '../../../../shared/i18n/format'
import { GOALS } from './goals.messages'

/** The fields of a goal the figures read. */
export interface GoalNumbers {
  id: number
  name: string
  target_amount: number
  current_amount: number
  monthly_contribution?: number | null
  target_date: string | null
}

/** A goal with no monthly pace is drawn on an illustrative path this many months long. */
export const IMPLIED_PATH_MONTHS = 24
/** The projection chart draws no path longer than this many months. */
export const PROJECTION_MAX_MONTHS = 120
/** The chart's x-axis spans at least a year. */
export const PROJECTION_MIN_AXIS_MONTHS = 12
/** The chart's y-axis reaches at least this amount, so small goals do not fill it. */
export const PROJECTION_MIN_AXIS_AMOUNT = 10_000
/** The chart plots at most this many active goals. */
export const PROJECTION_MAX_GOALS = 4

/** Saved at least the target. */
export const isGoalReached = (g: GoalNumbers): boolean => g.current_amount >= g.target_amount

/** Saved less than the target. */
export const isGoalActive = (g: GoalNumbers): boolean => g.current_amount < g.target_amount

export interface GoalsSummary {
  /** Sum of every goal's saved amount, reached goals and any overshoot included. */
  totalSaved: number
  /** Sum of every goal's target. */
  totalTarget: number
  /** Sum over goals of what is left to save, never below zero per goal. */
  totalRemaining: number
  /** Sum of the active goals' monthly contributions, as stored. */
  totalMonthly: number
  /** totalSaved as a whole percent of totalTarget, at most 100; 0 when there is no target. */
  overallPct: number
}

/** The KPI strip's figures. */
export function goalsSummary(goals: readonly GoalNumbers[]): GoalsSummary {
  const totalSaved = goals.reduce((s, g) => s + (g.current_amount || 0), 0)
  const totalTarget = goals.reduce((s, g) => s + (g.target_amount || 0), 0)
  const totalRemaining = goals.reduce(
    (s, g) => s + Math.max(0, g.target_amount - g.current_amount),
    0
  )
  const totalMonthly = goals
    .filter(isGoalActive)
    .reduce((s, g) => s + (g.monthly_contribution ?? 0), 0)
  // Progress counts each goal up to its own target, so money past one goal's target cannot hide
  // another goal's shortfall, and a negative balance counts as none. Saved stays the real total.
  const progressSaved = goals.reduce(
    (s, g) => s + Math.min(Math.max(0, g.current_amount || 0), Math.max(0, g.target_amount || 0)),
    0
  )
  const overallPct =
    totalTarget > 0 ? Math.min(100, Math.round((progressSaved / totalTarget) * 100)) : 0
  return { totalSaved, totalTarget, totalRemaining, totalMonthly, overallPct }
}

/**
 * The id of the active goal with the soonest target date, or null. Goals without a date are
 * skipped; on a tie the first in list order wins.
 */
export function urgentGoalId(activeGoals: readonly GoalNumbers[]): number | null {
  const withDates = activeGoals
    .filter((g) => Boolean(g.target_date))
    .sort((a, b) => (a.target_date ?? '').localeCompare(b.target_date ?? ''))
  return withDates[0]?.id ?? null
}

/** A card's ring percent: whole, clamped to 0-100, measured against a target of at least 1. */
export function goalPercent(g: GoalNumbers): number {
  return Math.min(
    100,
    Math.max(0, Math.round((g.current_amount / Math.max(1, g.target_amount)) * 100))
  )
}

/** A monthly contribution the page can divide by: the stored value when finite and above zero, else 0. */
export function monthlyPace(raw: number | null | undefined): number {
  const value = raw ?? 0
  return Number.isFinite(value) && value > 0 ? value : 0
}

/** A card's months to target at its monthly pace, or null when reached or no pace is set. */
export function monthsToTarget(g: GoalNumbers): number | null {
  const pace = monthlyPace(g.monthly_contribution)
  if (isGoalReached(g) || pace <= 0) return null
  return Math.ceil(Math.max(0, g.target_amount - g.current_amount) / pace)
}

export interface GoalProjection {
  /** Saved so far, 0 when not finite. */
  current: number
  /** The target, 0 when not finite. */
  target: number
  /** The monthly pace, 0 when none is set. */
  monthly: number
  /** The slope drawn: the pace, or for a goal without one, the remainder spread over its path. */
  rate: number
  /** True when no pace is set and the path is illustrative. */
  isImplied: boolean
  /** Path length in months: 1-120 at the pace, or 24 without one. */
  monthsNeeded: number
}

/** One goal's line on the projection chart. */
export function projectGoal(g: GoalNumbers): GoalProjection {
  const current = Number.isFinite(g.current_amount) ? g.current_amount : 0
  const target = Number.isFinite(g.target_amount) ? g.target_amount : 0
  const rem = Math.max(0, target - current)
  const monthly = monthlyPace(g.monthly_contribution)
  const monthsNeeded =
    monthly > 0
      ? Math.min(PROJECTION_MAX_MONTHS, Math.max(1, Math.ceil(rem / monthly)))
      : IMPLIED_PATH_MONTHS
  const rate = monthly > 0 ? monthly : rem / Math.max(1, monthsNeeded)
  return { current, target, monthly, rate, isImplied: monthly <= 0, monthsNeeded }
}

export interface ProjectionScale {
  /** The x-axis end, in months from now. */
  maxMonths: number
  /** The y-axis end, a whole number of grid steps above the largest target plus 8%. */
  yMax: number
  /** Grid line values: 3 on a phone, 4 otherwise. */
  gridVals: number[]
  /** Month offsets for the x-axis labels: 3 on a phone, 5 otherwise. */
  xTicks: number[]
}

/** The chart's axes for a set of projected lines. */
export function projectionScale(
  lines: readonly Pick<GoalProjection, 'monthsNeeded' | 'target'>[],
  phone: boolean
): ProjectionScale {
  const maxMonths = Math.max(PROJECTION_MIN_AXIS_MONTHS, ...lines.map((p) => p.monthsNeeded))
  const maxTarget = Math.max(PROJECTION_MIN_AXIS_AMOUNT, ...lines.map((p) => p.target))
  const step = maxTarget > 30_000 ? 15_000 : maxTarget > 12_000 ? 5_000 : 2_500
  const yMax = Math.ceil((maxTarget * 1.08) / step) * step
  const gridVals = phone
    ? [0, Math.round(yMax / 2), yMax]
    : [0, Math.round(yMax / 3), Math.round((yMax * 2) / 3), yMax]
  const tickCount = phone ? 2 : 4
  const xTicks = Array.from({ length: tickCount + 1 }, (_, i) =>
    Math.round((maxMonths / tickCount) * i)
  )
  return { maxMonths, yMax, gridVals, xTicks }
}

/** The month offsets a line marks with a dot: start, midpoint, end. */
export function projectionWaypoints(monthsNeeded: number): number[] {
  return [0, Math.round(monthsNeeded / 2), monthsNeeded]
}

/** The amount a line shows `month` months from now, never past its target. */
export function projectedValue(
  line: Pick<GoalProjection, 'current' | 'target' | 'rate'>,
  month: number
): number {
  return Math.min(line.target, line.current + line.rate * month)
}

/**
 * Months the lead sentence quotes for a goal: remaining over the stored monthly amount, rounded
 * up, or 24 when that amount is not above zero. Unlike projectGoal, not capped at 120.
 */
export function leadMonths(g: GoalNumbers): number {
  const rem = Math.max(0, g.target_amount - g.current_amount)
  const monthly = g.monthly_contribution ?? 0
  return monthly > 0 ? Math.ceil(rem / monthly) : IMPLIED_PATH_MONTHS
}

/**
 * The sentence above the projection chart. `money` formats an amount, `monthLabel` turns a
 * month offset into a label; the page passes its own.
 */
export function projectionLead(
  activeGoals: readonly GoalNumbers[],
  totalMonthly: number,
  money: (amount: number) => string,
  monthLabel: (monthsAhead: number) => string
): string {
  if (activeGoals.length === 0) return GOALS.allReached
  if (totalMonthly <= 0) {
    return GOALS.noPace
  }
  const parts = activeGoals.slice(0, 2).map((g) =>
    GOALS.reaches({
      goal: g.name,
      amount: money(g.target_amount),
      month: monthLabel(leadMonths(g)),
    })
  )
  return GOALS.pace({ amount: money(totalMonthly), goals: formatList(parts) })
}

/**
 * A goal name short enough for a chart label: SVG text cannot wrap, so a long name is cut to
 * `max` characters with an ellipsis. The full name stays in the card title and the tooltip.
 */
export function chartGoalName(name: string, max = 24): string {
  const chars = Array.from(name)
  return chars.length <= max ? name : `${chars.slice(0, max - 1).join('')}…`
}
