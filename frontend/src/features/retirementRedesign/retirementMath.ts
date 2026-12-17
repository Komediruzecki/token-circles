/**
 * The Retirement page's own figures, as pure functions.
 *
 * The projection itself is shared/retirement.ts (projectRetirement). Everything the page derives
 * from it, the yearly chart points, the y scale, the readout strip, the goals total and the money
 * labels, lives here so it can be tested without rendering the page. No Solid, no API, no DOM:
 * RetirementRedesign.tsx wraps each of these in a createMemo and passes the local currency in.
 */
import { projectRetirement } from '../../../../shared/retirement'
import {
  effectiveReturnPct,
  normalizeSettings,
  settingsToInput,
} from '../../../../shared/retirementSettings'
import type { LifestyleResult, Month, RetirementProjection } from '../../../../shared/retirement'
import type { RetirementSettings } from '../../../../shared/retirementSettings'

// ---------------------------------------------------------------------------------------------
// Money labels
// ---------------------------------------------------------------------------------------------

/**
 * The same text core/api.ts formatCurrency writes ("€1,234.50"), repeated here so this module
 * stays free of the API client. retirementMath.test.ts compares the two so they cannot drift.
 * What rounds to no cents is "€0.00", never "-€0.00".
 */
export function formatMoney(amount: number, currency: string): string {
  const cents = Math.abs(amount) < 0.005 ? 0 : amount
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents)
}

/** Whole units with the cents dropped: "€12,000", "-€12,000". */
export function wholeMoney(amount: number, currency: string): string {
  return formatMoney(Math.round(amount), currency).replace(/[.,]00(?=\D*$)/, '')
}

/** The currency's sign as Intl writes it ("€", "$", "CHF"), or the code when it has none. */
export function currencySymbol(currency: string): string {
  return formatMoney(0, currency).replace(/[\d.,\s-]/g, '') || currency
}

/** Short form for chart labels: "€950", "€12k", "-€12k", "€1.25M". */
export function compactMoney(amount: number, currency: string): string {
  const sym = currencySymbol(currency)
  const abs = Math.abs(amount)
  const sign = amount < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 1000) return `${sign}${sym}${Math.round(abs / 1000)}k`
  return `${sign}${sym}${Math.round(abs)}`
}

/** Y-axis tick label: "€0", "€200k", "€1.5M", "-€50k". */
export function tickMoney(amount: number, currency: string): string {
  const sym = currencySymbol(currency)
  if (amount === 0) return `${sym}0`
  const abs = Math.abs(amount)
  const sign = amount < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(1)}M`
  return `${sign}${sym}${Math.round(abs / 1000)}k`
}

// ---------------------------------------------------------------------------------------------
// Projection and chart points
// ---------------------------------------------------------------------------------------------

export interface ProjectionBundle {
  base: RetirementProjection
  /** The same plan at 3 points more return; null when the range band is off. */
  high: RetirementProjection | null
  /** The same plan at 3 points less return (never below -5%); null when the band is off. */
  low: RetirementProjection | null
}

/** The expected projection plus the ±3% return range the chart draws around it. */
export function buildProjectionBundle(
  settings: RetirementSettings,
  startMonth: Month,
  withBand: boolean
): ProjectionBundle {
  const cur = normalizeSettings(settings)
  const baseInput = settingsToInput(cur, startMonth)
  const base = projectRetirement(baseInput)
  const nominalReturn = effectiveReturnPct(cur)
  const high = withBand
    ? projectRetirement({ ...baseInput, annualReturnPct: nominalReturn + 3 })
    : null
  const low = withBand
    ? projectRetirement({ ...baseInput, annualReturnPct: Math.max(-5, nominalReturn - 3) })
    : null
  return { base, high, low }
}

export interface ChartPoint {
  year: number
  /** Fractional year on the x axis. */
  xYr: number
  month: Month
  age: number | null
  /** Projected net worth, whole units; nominal or in today's money. Negative while in debt. */
  val: number
  /** The +3% return line at this point (equals val when the band is off). */
  hi: number
  /** The -3% return line at this point (equals val when the band is off). */
  lo: number
  /** Opening net worth plus everything saved so far, nominal. */
  paid: number
}

/** One point a year from the monthly rows, plus the last row when the horizon ends mid-year. */
export function buildChartPoints(
  bundle: ProjectionBundle,
  nominal: boolean,
  startMonth: Month
): ChartPoint[] {
  const { base, high, low } = bundle
  const rows = base.rows
  const openingNw = rows[0]?.netWorth ?? 0
  const startYr = rows[0] ? Number(rows[0].month.slice(0, 4)) : Number(startMonth.slice(0, 4))
  const pick = (row: { netWorth: number; netWorthReal: number }) =>
    nominal ? row.netWorth : row.netWorthReal

  const point = (
    r: RetirementProjection['rows'][number],
    hr: RetirementProjection['rows'][number] | undefined,
    lr: RetirementProjection['rows'][number] | undefined
  ): ChartPoint => {
    const val = pick(r)
    return {
      year: Number(r.month.slice(0, 4)),
      xYr: startYr + r.index / 12,
      month: r.month,
      age: r.age !== null ? Math.floor(r.age) : null,
      val: Math.round(val),
      hi: Math.round(hr ? pick(hr) : val),
      lo: Math.round(lr ? pick(lr) : val),
      paid: Math.round(openingNw + r.cumulativeSaved),
    }
  }

  const pts: ChartPoint[] = []
  for (let i = 0; i < rows.length; i += 12) {
    pts.push(point(rows[i]!, high?.rows[i], low?.rows[i]))
  }
  if (rows.length > 1 && (rows.length - 1) % 12 !== 0) {
    pts.push(
      point(
        rows[rows.length - 1]!,
        high?.rows[high.rows.length - 1],
        low?.rows[low.rows.length - 1]
      )
    )
  }
  return pts
}

/** The net worth a lifestyle's milestone guide sits at, in the chart's money. */
export function milestoneValue(
  life: LifestyleResult,
  nominal: boolean,
  base: RetirementProjection
): number {
  if (!nominal) return life.targetToday
  if (life.crossing) return life.crossing.targetNominal
  const lastIdx = base.rows[base.rows.length - 1]?.index ?? 0
  return life.targetToday * Math.pow(1 + base.monthlyInflationRate, lastIdx)
}

/** The projected line's value at a fractional year, straight between the yearly points. */
export function curveValAt(pts: ChartPoint[], xYr: number, fallback: number): number {
  if (pts.length === 0) return fallback
  if (xYr <= pts[0]!.xYr) return pts[0]!.val
  const lastPt = pts[pts.length - 1]!
  if (xYr >= lastPt.xYr) return lastPt.val
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    if (xYr <= curr.xYr) {
      const span = curr.xYr - prev.xYr
      const frac = span > 0 ? (xYr - prev.xYr) / span : 0
      return prev.val + (curr.val - prev.val) * frac
    }
  }
  return fallback
}

// ---------------------------------------------------------------------------------------------
// Y scale
// ---------------------------------------------------------------------------------------------

export const NICE_STEPS = [
  50_000, 100_000, 150_000, 200_000, 250_000, 400_000, 500_000, 600_000, 750_000, 1_000_000,
  1_500_000, 2_000_000, 2_500_000, 5_000_000,
]

/** The smallest round step at least `raw`; whole millions past 5M. */
export function niceStep(raw: number): number {
  return NICE_STEPS.find((s) => s >= raw) ?? Math.ceil(raw / 1_000_000) * 1_000_000
}

export interface ChartScale {
  yMin: number
  yMax: number
  step: number
  /** Values that get a grid line and a tick label, bottom to top. */
  gridVals: number[]
}

export interface ScaleOptions {
  points: ChartPoint[]
  /** The lifestyles drawn as milestones. Ignored when `targets` is given. */
  lifestyles?: LifestyleResult[]
  /** The milestone values already in the chart's money: one per drawn target line. */
  targets?: number[]
  nominal?: boolean
  showBand: boolean
  showMarkers: boolean
  /** The phone layout labels every other step. */
  phone: boolean
}

/**
 * The y range and grid for the projection chart.
 *
 * While every plotted value is 0 or more the axis starts at 0 and has four steps, as it always
 * has. Once anything drawn (the line, or the band when it is on) goes below 0, the axis extends
 * down in whole steps so 0 stays on a grid line, and the step is sized to the whole range.
 */
export function projectionScale(opts: ScaleOptions): ChartScale {
  const { points, showBand, showMarkers, phone } = opts
  const targets =
    opts.targets ??
    (opts.lifestyles ?? []).map((l) =>
      opts.nominal ? (l.crossing ? l.crossing.targetNominal : l.targetToday) : l.targetToday
    )
  const maxLifestyle = showMarkers ? Math.max(0, ...targets.map((t) => t * 1.12)) : 0
  const lowest = (p: ChartPoint) => (showBand ? Math.min(p.val, p.hi, p.lo) : p.val)
  const highest = (p: ChartPoint) => (showBand ? Math.max(p.val, p.hi, p.lo) : p.val)
  const minVal = points.reduce((m, p) => Math.min(m, lowest(p)), 0)

  if (minVal >= 0) {
    // The whole series sets the top, so a plan that peaks at retirement and is drawn down
    // afterwards stays on the chart instead of running off it.
    const peak = points.reduce((m, p) => Math.max(m, highest(p)), 0)
    const maxVal = Math.max(peak, maxLifestyle, 200_000)
    const step = niceStep(maxVal / 4)
    const yMax = step * 4
    const gridVals = phone ? [0, step * 2, yMax] : [0, step, step * 2, step * 3, yMax]
    return { yMin: 0, yMax, step, gridVals }
  }

  const top = points.reduce((m, p) => Math.max(m, highest(p)), maxLifestyle)
  const step = niceStep((top - minVal) / 4)
  const stepsDown = Math.ceil(-minVal / step)
  const stepsUp = Math.max(1, Math.ceil(top / step))
  const gridVals: number[] = []
  for (let k = -stepsDown; k <= stepsUp; k++) {
    if (!phone || k % 2 === 0 || k === -stepsDown || k === stepsUp) gridVals.push(k * step)
  }
  return { yMin: -stepsDown * step, yMax: stepsUp * step, step, gridVals }
}

/** Map a value onto SVG y (top < bottom) for a scale. */
export function yPosition(
  value: number,
  scale: Pick<ChartScale, 'yMin' | 'yMax'>,
  plotTop: number,
  plotBottom: number
): number {
  const span = scale.yMax - scale.yMin
  if (span === 0) return (plotTop + plotBottom) / 2
  const t = (value - scale.yMin) / span
  return plotBottom - t * (plotBottom - plotTop)
}

// ---------------------------------------------------------------------------------------------
// Tooltip, readout strip, goals
// ---------------------------------------------------------------------------------------------

export interface MoneyEntry {
  label: string
  value: string
}

/** The hover tooltip's rows for one chart point. */
export function tooltipEntries(pt: ChartPoint, showBand: boolean, currency: string): MoneyEntry[] {
  const entries: MoneyEntry[] = [
    { label: 'Projected', value: wholeMoney(pt.val, currency) },
    { label: 'Paid in', value: wholeMoney(pt.paid, currency) },
  ]
  if (showBand) {
    entries.push({ label: '+3% return', value: wholeMoney(pt.hi, currency) })
    entries.push({ label: '-3% return', value: wholeMoney(pt.lo, currency) })
  }
  return entries
}

export interface SummaryStats {
  finalNw: number
  /** Opening net worth plus everything saved over the horizon. */
  paidIn: number
  /** Final net worth minus paid in. */
  growth: number
  realReturnPct: number
  /** What the final pot pays a month at the safe withdrawal rate; never below 0. */
  monthlyDraw: number
  swr: number
}

/** The readout strip under the chart. */
export function summaryStats(
  base: RetirementProjection,
  nominal: boolean,
  swrPct: number
): SummaryStats {
  const finalNw = nominal ? base.finalNetWorth : base.finalNetWorthReal
  const paidIn = (base.rows[0]?.netWorth ?? 0) + base.totalSaved
  const growth = finalNw - paidIn
  const monthlyDraw = Math.max(0, (finalNw * (swrPct / 100)) / 12)
  return {
    finalNw,
    paidIn,
    growth,
    realReturnPct: base.realAnnualReturnPct,
    monthlyDraw,
    swr: swrPct,
  }
}

/** Whole years the projection covers, at least 1. */
export function horizonYears(rowCount: number): number {
  return Math.max(1, Math.round((rowCount - 1) / 12))
}

/** The contribution slider's top: 5,000, or 1.5x the current amount rounded up to 500. */
export function contributionSliderMax(monthlyContribution: number): number {
  return Math.max(5000, Math.ceil((monthlyContribution * 1.5) / 500) * 500)
}

/**
 * Sum of what is already in each retirement pot. The amounts are added as stored: a goal
 * carries no currency of its own, so nothing is converted.
 */
export function goalsAllocatedTotal(goals: ReadonlyArray<{ current_amount: number }>): number {
  return goals.reduce((sum, g) => sum + (g.current_amount || 0), 0)
}

/** A goal's progress as a whole percent, 0 to 100. A target of 0 or less counts as 1. */
export function goalProgressPct(current: number, target: number): number {
  return Math.min(100, Math.max(0, Math.round((current / Math.max(1, target)) * 100)))
}

/**
 * A name cut to `max` characters with an ellipsis, for the chart's milestone tags: SVG text does
 * not wrap, so a long lifestyle name would otherwise push its tag off the chart.
 */
export function shortLabel(label: string, max = 24): string {
  const chars = Array.from(label)
  return chars.length <= max
    ? label
    : `${chars
        .slice(0, max - 1)
        .join('')
        .trimEnd()}\u2026`
}

/**
 * The sentence above the projection chart. The chart's target lines carry each lifestyle's name and
 * target, so the sentence says only when each is reached, and which ones stay out of reach.
 * `when` writes a crossing's month ("Mar 2041").
 */
export function projectionSentence(
  lifestyles: ReadonlyArray<Pick<LifestyleResult, 'label' | 'crossing'>>,
  endYear: number,
  when: (month: Month) => string
): string {
  if (lifestyles.length === 0) return 'Adjust your assumptions to project your retirement timeline.'
  const list = (items: string[]) =>
    items.length <= 1
      ? (items[0] ?? '')
      : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
  const reached = lifestyles.filter((l) => l.crossing)
  const missed = lifestyles.filter((l) => !l.crossing)
  const parts: string[] = []
  if (reached.length > 0) {
    const items = reached.map((l) => {
      const c = l.crossing!
      const age = c.age !== null ? ` (age ${Math.floor(c.age)})` : ''
      return `${l.label} in ${when(c.month)}${age}`
    })
    parts.push(`Your net worth reaches the target for ${list(items)}.`)
  }
  if (missed.length > 0) {
    const names = list(missed.map((l) => l.label))
    const verb = missed.length === 1 ? 'stays' : 'stay'
    parts.push(`${names} ${verb} out of reach through ${endYear}.`)
  }
  return parts.join(' ')
}
