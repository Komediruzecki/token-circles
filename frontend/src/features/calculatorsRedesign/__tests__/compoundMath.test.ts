import { describe, expect, it } from 'vitest'
import {
  compactMoney,
  computeEmergencyPlan,
  computeRentBuy,
  DEFAULT_RENT_BUY_INPUT,
  percentFixed,
  percentOf,
  tickMoney,
} from '../calcHelpers'
import { compoundScenarios, DEFAULT_COMPOUND_INPUT, projectCompoundInterest } from '../compoundMath'

describe('figures in short', () => {
  it('writes a percentage with the decimals it has, or with as many as it is asked for', () => {
    expect([3.875, 7, 0, -0, -5, 1234.5].map(percentOf)).toEqual([
      ...['3.875%', '7%', '0%', '0%', '-5%', '1234.5%'],
    ])
    // Rounded as the figure is stored: 8.35 is a hair below 8.35.
    expect([8.35, 7, 1234.56].map((value) => percentFixed(value, 1))).toEqual([
      ...['8.3%', '7.0%', '1234.6%'],
    ])
  })

  it('writes money in thousands from 1,000 on, and in millions from 1,000,000', () => {
    const amounts = [0, 999, 1000, -1500, 999_999, 1_000_000]
    expect(amounts.map((amount) => compactMoney(amount, 'EUR'))).toEqual([
      ...['€0', '€999', '€1k', '-€2k', '€1000k', '€1.00M'],
    ])
    expect(amounts.map((amount) => tickMoney(amount, 'EUR'))).toEqual([
      ...['€0', '€999', '€1k', '-€2k', '€1000k', '€1.0M'],
    ])
  })
})

describe('compoundMath', () => {
  it('matches the /api/calculator/compound-interest monthly compounding formula exactly', () => {
    const res = projectCompoundInterest({
      principal: 10000,
      monthlyContribution: 500,
      annualReturn: 7,
      years: 10,
      compoundsPerYear: 12,
    })

    // Reference loop matching worker/src/routes/calculators.ts
    let bal = 10000
    let contrib = 10000
    for (let y = 1; y <= 10; y++) {
      for (let m = 0; m < 12; m++) bal = bal * (1 + 0.07 / 12) + 500
      contrib += 6000
    }

    expect(res.points).toHaveLength(11)
    expect(res.points[0]).toEqual({ year: 0, balance: 10000, contributions: 10000, interest: 0 })
    expect(res.finalBalance).toBe(Math.round(bal))
    expect(res.totalContributions).toBe(contrib)
    expect(res.totalInterest).toBe(Math.round(bal - contrib))
    expect(res.growthMultiple).toBeCloseTo(res.finalBalance / res.totalContributions, 4)
    expect(res.rule72Years).toBeCloseTo(10.3, 1)
  })

  it('keeps annual contributions consistent across monthly, quarterly, and annual compounding', () => {
    const monthly = projectCompoundInterest({ ...DEFAULT_COMPOUND_INPUT, compoundsPerYear: 12 })
    const quarterly = projectCompoundInterest({ ...DEFAULT_COMPOUND_INPUT, compoundsPerYear: 4 })
    const annually = projectCompoundInterest({ ...DEFAULT_COMPOUND_INPUT, compoundsPerYear: 1 })

    expect(monthly.totalContributions).toBe(10000 + 500 * 12 * 15)
    expect(quarterly.totalContributions).toBe(monthly.totalContributions)
    expect(annually.totalContributions).toBe(monthly.totalContributions)

    // More frequent compounding earns slightly more interest at the same nominal rate.
    expect(monthly.finalBalance).toBeGreaterThan(quarterly.finalBalance)
    expect(quarterly.finalBalance).toBeGreaterThan(annually.finalBalance)
  })

  it("deflates balance and contributions when Today's money (realMode) is enabled", () => {
    const nominal = projectCompoundInterest({ ...DEFAULT_COMPOUND_INPUT, realMode: false })
    const real = projectCompoundInterest({
      ...DEFAULT_COMPOUND_INPUT,
      annualInflationPct: 2.5,
      realMode: true,
    })

    expect(real.finalBalance).toBeLessThan(nominal.finalBalance)
    expect(real.totalContributions).toBeLessThan(nominal.totalContributions)
    expect(real.points[0]!.balance).toBe(nominal.points[0]!.balance)
  })

  it('handles 0% return cleanly without NaN or infinite Rule of 72', () => {
    const res = projectCompoundInterest({
      principal: 5000,
      monthlyContribution: 200,
      annualReturn: 0,
      years: 5,
    })

    expect(res.finalBalance).toBe(5000 + 200 * 12 * 5)
    expect(res.totalInterest).toBe(0)
    expect(res.growthMultiple).toBe(1)
    expect(res.rule72Years).toBeNull()
  })

  it('builds 4%, 6%, and 8% scenario bands plus a sorted active Your plan row when rate differs', () => {
    const bundle = compoundScenarios({ ...DEFAULT_COMPOUND_INPUT, annualReturn: 7 })
    expect(bundle.rows.map((r) => r.id)).toEqual(['conservative', 'moderate', 'plan', 'optimistic'])
    expect(bundle.rows.filter((r) => r.isCurrent)).toHaveLength(1)
    expect(bundle.rows.find((r) => r.isCurrent)?.rate).toBe(7)
    expect(bundle.optimistic[bundle.optimistic.length - 1]!.balance).toBeGreaterThan(
      bundle.conservative[bundle.conservative.length - 1]!.balance
    )

    // When rate equals 6%, Moderate is active and no duplicate Your plan row is inserted.
    const exact6 = compoundScenarios({ ...DEFAULT_COMPOUND_INPUT, annualReturn: 6 })
    expect(exact6.rows).toHaveLength(3)
    expect(exact6.rows.find((r) => r.id === 'moderate')?.isCurrent).toBe(true)
  })
})

describe('computeRentBuy and computeEmergencyPlan helpers', () => {
  it('runs the default Rent vs. Buy horizon and multiplies monthly HOA by 12', () => {
    const base = computeRentBuy(DEFAULT_RENT_BUY_INPUT)
    expect(base.rows).toHaveLength(30)

    const higherHoa = computeRentBuy({ ...DEFAULT_RENT_BUY_INPUT, hoa: 300 })
    // +100/mo HOA over 30 years adds exactly 100 * 12 * 30 = 36,000 to cumulative buy cost.
    expect(higherHoa.last.buyCumulative - base.last.buyCumulative).toBeCloseTo(36000, 2)
  })

  it('computes Emergency Fund runway, exact gap, crossing months, and 3/6/12-month tiers', () => {
    const plan = computeEmergencyPlan({
      monthlyExpenses: 2400,
      currentCash: 11500,
      targetMonths: 6,
      monthlyTopUp: 500,
    })

    expect(plan.runwayMonths).toBeCloseTo(11500 / 2400, 4)
    expect(plan.targetAmount).toBe(14400)
    expect(plan.gap).toBe(2900)
    expect(plan.monthsToTarget).toBe(6)
    expect(plan.tiers.map((t) => [t.id, t.months, t.complete])).toEqual([
      ['starter', 3, true],
      ['standard', 6, false],
      ['conservative', 12, false],
    ])
  })
})

describe('negative values are kept, not clamped to zero', () => {
  it('a negative annual return shrinks the balance', () => {
    const res = projectCompoundInterest({
      principal: 10000,
      monthlyContribution: 0,
      annualReturn: -12,
      years: 1,
      compoundsPerYear: 12,
    })
    // 10,000 * (1 - 0.12 / 12)^12 = 8,863.85
    expect(res.finalBalance).toBe(8864)
    expect(res.totalInterest).toBe(-1136)
  })

  it('an overdrawn emergency fund keeps its negative balance in runway, gap and trajectory', () => {
    const plan = computeEmergencyPlan({
      monthlyExpenses: 2000,
      currentCash: -1000,
      targetMonths: 6,
      monthlyTopUp: 500,
    })
    expect(plan.runwayMonths).toBeCloseTo(-0.5, 6)
    expect(plan.gap).toBe(13000)
    expect(plan.monthsToTarget).toBe(26)
    expect(plan.trajectory[0]!.balance).toBe(-1000)
    expect(plan.tiers[0]).toMatchObject({ current: -1000, coveragePct: 0, complete: false })
  })
})
