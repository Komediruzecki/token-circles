/**
 * Pure frontend compound interest math for the Wave-3c Compound Interest calculator.
 *
 * Kept strictly under frontend/src/features/calculatorsRedesign/ (no shared/ or worker/ edits)
 * so updates run synchronously at 60fps in createMemo with zero network latency or spinner flash.
 *
 * For monthly compounding (compoundsPerYear = 12, the default used by /api/calculator/compound-interest),
 * perPeriodAdd equals monthlyContribution, matching the API calculation to the penny.
 * For quarterly (4) and annual (1) compounding, contributions scale by (monthlyContribution * 12) / n
 * so total annual contributions stay consistent across frequencies.
 */

export type CompoundingFrequency = 12 | 4 | 1

export interface CompoundInterestInput {
  principal: number
  monthlyContribution: number
  annualReturn: number
  years: number
  compoundsPerYear?: CompoundingFrequency
  annualInflationPct?: number
  realMode?: boolean
}

export interface CompoundPoint {
  year: number
  balance: number
  contributions: number
  interest: number
}

export interface CompoundProjectionResult {
  points: CompoundPoint[]
  finalBalance: number
  totalContributions: number
  totalInterest: number
  interestSharePct: number
  growthMultiple: number
  rule72Years: number | null
}

export interface CompoundScenarioRow {
  id: 'conservative' | 'moderate' | 'optimistic' | 'plan'
  rate: number
  points: CompoundPoint[]
  end: CompoundPoint
  isCurrent: boolean
}

export const DEFAULT_COMPOUND_INPUT: Required<CompoundInterestInput> = {
  principal: 10000,
  monthlyContribution: 500,
  annualReturn: 7,
  years: 15,
  compoundsPerYear: 12,
  annualInflationPct: 2.5,
  realMode: false,
}

export const HORIZON_PRESETS = [5, 10, 15, 20, 30] as const

const clampFinite = (value: number, min: number, max: number, fallback: number): number => {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

export function projectCompoundInterest(input: CompoundInterestInput): CompoundProjectionResult {
  const principal = clampFinite(input.principal, 0, 1_000_000_000, 0)
  const monthlyContribution = clampFinite(input.monthlyContribution, 0, 10_000_000, 0)
  // A losing year is a real input: negative returns shrink the balance instead of reading as 0%.
  const annualReturn = clampFinite(input.annualReturn, -50, 50, 0)
  const years = Math.round(clampFinite(input.years, 1, 50, 1))
  const n: number = input.compoundsPerYear === 4 ? 4 : input.compoundsPerYear === 1 ? 1 : 12
  const annualInflationPct = clampFinite(input.annualInflationPct ?? 2.5, 0, 30, 2.5)
  const realMode = Boolean(input.realMode)

  const rate = annualReturn / 100
  const inf = annualInflationPct / 100
  const perPeriodAdd = (monthlyContribution * 12) / n

  const points: CompoundPoint[] = []
  let balance = principal
  let contributions = principal

  for (let y = 0; y <= years; y++) {
    const deflator = realMode ? Math.pow(1 + inf, y) : 1
    const adjBalance = balance / deflator
    const adjContributions = contributions / deflator
    const roundedBalance = Math.round(adjBalance)
    const roundedContributions = Math.round(adjContributions)
    points.push({
      year: y,
      balance: roundedBalance,
      contributions: roundedContributions,
      interest: Math.round(adjBalance - adjContributions),
    })

    for (let p = 0; p < n; p++) {
      balance = balance * (1 + rate / n) + perPeriodAdd
    }
    contributions += monthlyContribution * 12
  }

  const last = points[points.length - 1] ?? {
    year: years,
    balance: Math.round(principal),
    contributions: Math.round(principal),
    interest: 0,
  }
  const interestSharePct =
    last.balance > 0 ? Math.round((last.interest / last.balance) * 1000) / 10 : 0
  const growthMultiple = last.contributions > 0 ? last.balance / last.contributions : 1
  const rule72Years = annualReturn > 0 ? Math.round((72 / annualReturn) * 10) / 10 : null

  return {
    points,
    finalBalance: last.balance,
    totalContributions: last.contributions,
    totalInterest: last.interest,
    interestSharePct,
    growthMultiple,
    rule72Years,
  }
}

export interface CompoundScenariosBundle {
  conservative: CompoundPoint[]
  moderate: CompoundPoint[]
  optimistic: CompoundPoint[]
  rows: CompoundScenarioRow[]
}

export function compoundScenarios(input: CompoundInterestInput): CompoundScenariosBundle {
  const rate = clampFinite(input.annualReturn, -50, 50, 0)
  const s4 = projectCompoundInterest({ ...input, annualReturn: 4 })
  const s6 = projectCompoundInterest({ ...input, annualReturn: 6 })
  const s8 = projectCompoundInterest({ ...input, annualReturn: 8 })
  const active = projectCompoundInterest(input)

  const rows: CompoundScenarioRow[] = [
    {
      id: 'conservative',
      rate: 4,
      points: s4.points,
      end: s4.points[s4.points.length - 1]!,
      isCurrent: Math.abs(rate - 4) < 0.001,
    },
    {
      id: 'moderate',
      rate: 6,
      points: s6.points,
      end: s6.points[s6.points.length - 1]!,
      isCurrent: Math.abs(rate - 6) < 0.001,
    },
    {
      id: 'optimistic',
      rate: 8,
      points: s8.points,
      end: s8.points[s8.points.length - 1]!,
      isCurrent: Math.abs(rate - 8) < 0.001,
    },
  ]

  if (!rows.some((r) => r.isCurrent)) {
    rows.push({
      id: 'plan',
      rate,
      points: active.points,
      end: active.points[active.points.length - 1]!,
      isCurrent: true,
    })
    rows.sort((a, b) => a.rate - b.rate)
  }

  return {
    conservative: s4.points,
    moderate: s6.points,
    optimistic: s8.points,
    rows,
  }
}
