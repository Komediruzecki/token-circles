/**
 * The Savings Goals page's figures, with expected values worked out by hand. Every name and
 * amount is invented.
 *
 * Some cases pin behaviour that looks wrong (a negative overall percent, an overshoot that hides
 * another goal's shortfall, a lead sentence that quotes 24 months for a goal with no pace). They
 * are marked "current behaviour" and describe what the page shows today, not what it should.
 */
import { describe, expect, it } from 'vitest'
import {
  chartGoalName,
  goalPercent,
  goalsSummary,
  isGoalActive,
  isGoalReached,
  leadMonths,
  monthlyPace,
  monthsToTarget,
  projectedValue,
  projectGoal,
  projectionLead,
  projectionScale,
  projectionWaypoints,
  urgentGoalId,
} from '../goalsMath'
import type { GoalNumbers } from '../goalsMath'

let nextId = 1

function goal(over: Partial<GoalNumbers> = {}): GoalNumbers {
  return {
    id: nextId++,
    name: 'Bike',
    target_amount: 1000,
    current_amount: 0,
    monthly_contribution: 0,
    target_date: null,
    ...over,
  }
}

const money = (n: number) => `E${n}`
const monthLabel = (m: number) => `+${m}m`

describe('an empty profile', () => {
  it('has zero totals and no urgent goal', () => {
    expect(goalsSummary([])).toEqual({
      totalSaved: 0,
      totalTarget: 0,
      totalRemaining: 0,
      totalMonthly: 0,
      overallPct: 0,
    })
    expect(urgentGoalId([])).toBeNull()
  })

  it('still gets a one-year, 12,500 axis', () => {
    // maxTarget floor 10,000, step 2,500: ceil(10,800 / 2,500) = 5 steps.
    expect(projectionScale([], false)).toEqual({
      maxMonths: 12,
      yMax: 12_500,
      gridVals: [0, 4167, 8333, 12_500],
      xTicks: [0, 3, 6, 9, 12],
    })
    expect(projectionScale([], true)).toEqual({
      maxMonths: 12,
      yMax: 12_500,
      gridVals: [0, 6250, 12_500],
      xTicks: [0, 6, 12],
    })
  })

  it('leads with the all-reached sentence', () => {
    expect(projectionLead([], 0, money, monthLabel)).toBe(
      'Every goal in this profile has reached its target amount.'
    )
  })
})

describe('one goal', () => {
  const holiday = goal({
    name: 'Holiday',
    target_amount: 6000,
    current_amount: 1500,
    monthly_contribution: 250,
    target_date: '2027-03-01',
  })

  it('sums to its own figures', () => {
    expect(goalsSummary([holiday])).toEqual({
      totalSaved: 1500,
      totalTarget: 6000,
      totalRemaining: 4500,
      totalMonthly: 250,
      overallPct: 25,
    })
    expect(isGoalActive(holiday)).toBe(true)
    expect(isGoalReached(holiday)).toBe(false)
    expect(urgentGoalId([holiday])).toBe(holiday.id)
  })

  it('needs 18 months at 250 a month: 4,500 / 250', () => {
    expect(goalPercent(holiday)).toBe(25)
    expect(monthsToTarget(holiday)).toBe(18)
    expect(leadMonths(holiday)).toBe(18)
    expect(projectGoal(holiday)).toEqual({
      current: 1500,
      target: 6000,
      monthly: 250,
      rate: 250,
      isImplied: false,
      monthsNeeded: 18,
    })
  })

  it('projects 3,750 at the midpoint and stops at the target', () => {
    const line = projectGoal(holiday)
    expect(projectionWaypoints(line.monthsNeeded)).toEqual([0, 9, 18])
    expect(projectedValue(line, 0)).toBe(1500)
    expect(projectedValue(line, 9)).toBe(3750)
    expect(projectedValue(line, 18)).toBe(6000)
    expect(projectedValue(line, 30)).toBe(6000)
  })

  it('stretches the x-axis to 18 months', () => {
    expect(projectionScale([projectGoal(holiday)], false)).toEqual({
      maxMonths: 18,
      yMax: 12_500,
      gridVals: [0, 4167, 8333, 12_500],
      xTicks: [0, 5, 9, 14, 18],
    })
  })

  it('names the goal in the lead', () => {
    expect(projectionLead([holiday], 250, money, monthLabel)).toBe(
      'At E250 a month, Holiday reaches E6000 in +18m.'
    )
  })

  it('rounds an odd midpoint up', () => {
    expect(projectionWaypoints(7)).toEqual([0, 4, 7])
  })
})

describe('reached goals', () => {
  it('counts an overshoot in saved, caps the ring at 100 and leaves nothing remaining', () => {
    const car = goal({ target_amount: 6000, current_amount: 7000, monthly_contribution: 300 })
    expect(isGoalReached(car)).toBe(true)
    expect(isGoalActive(car)).toBe(false)
    expect(goalPercent(car)).toBe(100)
    expect(monthsToTarget(car)).toBeNull()
    // A reached goal's monthly amount is left out of the monthly total.
    expect(goalsSummary([car])).toEqual({
      totalSaved: 7000,
      totalTarget: 6000,
      totalRemaining: 0,
      totalMonthly: 0,
      overallPct: 100,
    })
  })

  it('current behaviour: one overshoot hides another goal shortfall in the overall percent', () => {
    const behind = goal({ target_amount: 1000, current_amount: 0, monthly_contribution: 100 })
    const ahead = goal({ target_amount: 1000, current_amount: 2000 })
    // 2,000 of 2,000 reads as 100% while 1,000 is still to save.
    expect(goalsSummary([behind, ahead])).toEqual({
      totalSaved: 2000,
      totalTarget: 2000,
      totalRemaining: 1000,
      totalMonthly: 100,
      overallPct: 100,
    })
  })
})

describe('negative and zero values', () => {
  it('current behaviour: a negative saved amount gives a negative overall percent', () => {
    const debt = goal({ target_amount: 2000, current_amount: -500 })
    expect(isGoalActive(debt)).toBe(true)
    expect(goalPercent(debt)).toBe(0)
    expect(goalsSummary([debt])).toEqual({
      totalSaved: -500,
      totalTarget: 2000,
      totalRemaining: 2500,
      totalMonthly: 0,
      overallPct: -25,
    })
  })

  it('draws a goal with no monthly amount on a 24-month illustrative path', () => {
    const sofa = goal({ target_amount: 3000, current_amount: 600, monthly_contribution: 0 })
    expect(monthsToTarget(sofa)).toBeNull()
    expect(leadMonths(sofa)).toBe(24)
    // 2,400 left over 24 months: 100 a month.
    expect(projectGoal(sofa)).toEqual({
      current: 600,
      target: 3000,
      monthly: 0,
      rate: 100,
      isImplied: true,
      monthsNeeded: 24,
    })
  })

  it('treats a negative monthly amount as no pace on the card and the chart', () => {
    const odd = goal({ target_amount: 3000, current_amount: 600, monthly_contribution: -150 })
    expect(monthlyPace(odd.monthly_contribution)).toBe(0)
    expect(monthsToTarget(odd)).toBeNull()
    expect(projectGoal(odd).isImplied).toBe(true)
    expect(leadMonths(odd)).toBe(24)
  })

  it('current behaviour: a negative monthly amount lowers the monthly total', () => {
    const paced = goal({ target_amount: 5000, current_amount: 1000, monthly_contribution: 400 })
    const odd = goal({ target_amount: 3000, current_amount: 600, monthly_contribution: -150 })
    expect(goalsSummary([paced, odd]).totalMonthly).toBe(250)
  })

  it('current behaviour: the lead quotes 24 months for a goal with no pace when another has one', () => {
    const paced = goal({
      name: 'Laptop',
      target_amount: 2000,
      current_amount: 800,
      monthly_contribution: 200,
    })
    const unpaced = goal({ name: 'Piano', target_amount: 4000, current_amount: 0 })
    expect(projectionLead([paced, unpaced], 200, money, monthLabel)).toBe(
      'At E200 a month, Laptop reaches E2000 in +6m and Piano reaches E4000 in +24m.'
    )
  })

  it('uses the illustrative sentence when the monthly total is zero or below', () => {
    const sofa = goal({ target_amount: 3000, current_amount: 600, monthly_contribution: -100 })
    const sentence =
      'No monthly pace set yet. Showing an illustrative 24-month path; edit a goal to set your monthly contribution.'
    expect(projectionLead([sofa], 0, money, monthLabel)).toBe(sentence)
    expect(projectionLead([sofa], -100, money, monthLabel)).toBe(sentence)
  })

  it('reads non-finite amounts as zero on the chart and no pace on the card', () => {
    const broken = goal({
      target_amount: 5000,
      current_amount: Number.NaN,
      monthly_contribution: 500,
    })
    expect(projectGoal(broken)).toEqual({
      current: 0,
      target: 5000,
      monthly: 500,
      rate: 500,
      isImplied: false,
      monthsNeeded: 10,
    })
    expect(monthlyPace(Number.POSITIVE_INFINITY)).toBe(0)
    expect(monthlyPace(Number.NaN)).toBe(0)
    expect(monthlyPace(null)).toBe(0)
    expect(monthlyPace(undefined)).toBe(0)
    expect(monthlyPace(12.5)).toBe(12.5)
  })

  it('shows 0% for a legacy zero target and counts no target in the overall percent', () => {
    const empty = goal({ target_amount: 0, current_amount: 0 })
    expect(isGoalReached(empty)).toBe(true)
    expect(goalPercent(empty)).toBe(0)
    expect(goalsSummary([empty]).overallPct).toBe(0)
  })

  it('current behaviour: a target under 1 is measured against 1', () => {
    // 0.25 of 0.50 is half, but the ring divides by max(1, target): 25%.
    expect(goalPercent(goal({ target_amount: 0.5, current_amount: 0.25 }))).toBe(25)
  })
})

describe('large amounts', () => {
  const house = goal({
    target_amount: 2_500_000,
    current_amount: 1_000_000,
    monthly_contribution: 12_500,
  })

  it('sums and divides without rounding drift', () => {
    expect(goalsSummary([house])).toEqual({
      totalSaved: 1_000_000,
      totalTarget: 2_500_000,
      totalRemaining: 1_500_000,
      totalMonthly: 12_500,
      overallPct: 40,
    })
    expect(monthsToTarget(house)).toBe(120)
  })

  it('uses 15,000 steps above 30,000: ceil(2,700,000 / 15,000) = 180 steps', () => {
    expect(projectionScale([projectGoal(house)], false)).toEqual({
      maxMonths: 120,
      yMax: 2_700_000,
      gridVals: [0, 900_000, 1_800_000, 2_700_000],
      xTicks: [0, 30, 60, 90, 120],
    })
  })

  it('switches step size at 12,000 and 30,000', () => {
    const yMaxFor = (target: number) => projectionScale([{ target, monthsNeeded: 1 }], false).yMax
    expect(yMaxFor(12_000)).toBe(15_000) // step 2,500: ceil(12,960 / 2,500) = 6
    expect(yMaxFor(12_001)).toBe(15_000) // step 5,000: ceil(12,961.08 / 5,000) = 3
    expect(yMaxFor(30_000)).toBe(35_000) // step 5,000: ceil(32,400 / 5,000) = 7
    expect(yMaxFor(30_001)).toBe(45_000) // step 15,000: ceil(32,401.08 / 15,000) = 3
  })

  it('current behaviour: the chart caps a path at 120 months, the lead does not', () => {
    const slow = goal({ target_amount: 1_000_000, current_amount: 0, monthly_contribution: 100 })
    expect(projectGoal(slow).monthsNeeded).toBe(120)
    expect(leadMonths(slow)).toBe(10_000)
  })

  it('keeps a whole-cent sum near the one trillion ceiling exact', () => {
    const a = goal({ target_amount: 999_999_999_999.99, current_amount: 0 })
    const b = goal({ target_amount: 0.01, current_amount: 0 })
    expect(goalsSummary([a, b]).totalTarget).toBe(1_000_000_000_000)
  })
})

describe('several goals', () => {
  it('flags the active goal with the soonest date, skipping undated and reached ones', () => {
    const later = goal({ target_date: '2027-05-01' })
    const undated = goal({ target_date: null })
    const soonest = goal({ target_date: '2026-12-31' })
    const tie = goal({ target_date: '2026-12-31' })
    const done = goal({ target_date: '2026-01-15', current_amount: 1000 })
    const active = [later, undated, soonest, tie, done].filter(isGoalActive)
    expect(urgentGoalId(active)).toBe(soonest.id)
    expect(active.map((g) => g.id)).toEqual([later.id, undated.id, soonest.id, tie.id])
  })

  it('names only the first two active goals in the lead', () => {
    const goals = [
      goal({ name: 'Bike', target_amount: 900, current_amount: 300, monthly_contribution: 100 }),
      goal({ name: 'Camera', target_amount: 1500, current_amount: 0, monthly_contribution: 300 }),
      goal({ name: 'Tent', target_amount: 400, current_amount: 0, monthly_contribution: 50 }),
    ]
    expect(goalsSummary(goals).totalMonthly).toBe(450)
    expect(projectionLead(goals, 450, money, monthLabel)).toBe(
      'At E450 a month, Bike reaches E900 in +6m and Camera reaches E1500 in +5m.'
    )
  })

  it('adds amounts as plain numbers: goals carry no currency to convert', () => {
    // A stray currency field on a row is ignored; the page formats every total in the local
    // currency.
    const rows = [
      { ...goal({ target_amount: 2000, current_amount: 1000 }), currency: 'EUR' },
      { ...goal({ target_amount: 1000, current_amount: 500 }), currency: 'USD' },
    ]
    expect(goalsSummary(rows)).toEqual({
      totalSaved: 1500,
      totalTarget: 3000,
      totalRemaining: 1500,
      totalMonthly: 0,
      overallPct: 50,
    })
  })
})

describe('chartGoalName', () => {
  it('keeps a short name and cuts a long one to 24 characters with an ellipsis', () => {
    expect(chartGoalName('New laptop')).toBe('New laptop')
    const long = chartGoalName('Sailboat'.repeat(12))
    expect(Array.from(long)).toHaveLength(24)
    expect(long.endsWith('\u2026')).toBe(true)
    expect(chartGoalName('x'.repeat(24))).toBe('x'.repeat(24))
  })
})
