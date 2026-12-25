/**
 * What the retirement projection writes on its chart and above it (retirementRedesign/retirementMath.ts,
 * projectionLayout.ts), and what a goal or a plan is refused with (shared/retirementGoalSchema.ts,
 * retirementPlanSchema.ts): word for word and in the test language. The page is held by
 * retirementTexts.test.tsx, the rules by the tests of each file.
 */
import { describe, expect, it } from 'vitest'
import { withLanguage } from '../../../../shared/i18n/testing'
import {
  checkRetirementGoalCreate,
  RETIREMENT_GOAL_NAME_MAX,
} from '../../../../shared/retirementGoalSchema'
import { checkRetirementPlan } from '../../../../shared/retirementPlanSchema'
import { deriveSettings } from '../../../../shared/retirementSettings'
import { crossingText, layoutProjection } from '../retirementRedesign/projectionLayout'
import {
  compactMoney,
  projectionSentence,
  tickMoney,
  tooltipEntries,
} from '../retirementRedesign/retirementMath'
import type { LifestyleResult } from '../../../../shared/retirement'
import type { LifestyleLine } from '../retirementRedesign/projectionLayout'
import type { ChartPoint } from '../retirementRedesign/retirementMath'

const point = (year: number, val: number): ChartPoint => ({
  year,
  xYr: year,
  month: `${year}-12`,
  age: year - 1986,
  val,
  hi: val * 1.1,
  lo: val * 0.9,
  paid: val / 2,
})
const line = (label: string, target: number, age: number | null): LifestyleLine => ({
  id: label,
  label,
  target,
  targetToday: target,
  crossing: { xYr: 2027.5, age, monthLabel: 'Jun 2027' },
})
/** Six targets a hair apart on a small chart: most of its labels go under it. */
const underTheChart = () =>
  layoutProjection({
    width: 310,
    height: 120,
    narrow: true,
    points: [point(2026, 1000), point(2027, 1010), point(2028, 1020)],
    lifestyles: ['A', 'B', 'C', 'D', 'E', 'F'].map((name, i) => line(name, 1012 + i, 41.5)),
    showBand: true,
    showMarkers: true,
    nominal: false,
    startYr: 2026,
    currency: 'EUR',
    money: (amount) => compactMoney(amount, 'EUR'),
  })
const reached = (label: string, age: number | null) =>
  ({ label, crossing: { month: '2041-03', age } }) as LifestyleResult
const missed = (label: string) => ({ label, crossing: null }) as LifestyleResult
const lead = (...lifestyles: LifestyleResult[]) => [
  projectionSentence(lifestyles, 2086, () => 'THE-MONTH'),
]

const refused = (read: { ok: true } | { ok: false; fields: object }) =>
  read.ok ? [] : Object.values(read.fields)
const goal = (extra: object = {}) =>
  refused(
    checkRetirementGoalCreate({
      name: 'Bridge',
      target_amount: 1000,
      current_age: 40,
      retirement_age: 65,
      expected_return_rate: 5,
      ...extra,
    })
  )
const plan = (body: object) => refused(checkRetirementPlan(body))
/** What the plan of someone with a year of entries starts with. */
const startsWith = (monthsObserved: number) =>
  deriveSettings(
    null,
    {
      netWorth: 1000,
      monthlyIncome: 2000,
      monthlyExpenses: 1500,
      currentAge: null,
      monthsObserved,
    },
    '2026-12'
  ).settings.lifestyles.map(({ label }) => label)

type Says = readonly [string, () => unknown[], string[]]
const SAYS: readonly Says[] = [
  ['no lifestyle', () => lead(), ['Adjust your assumptions to project your retirement timeline.']],
  [
    'one reached',
    () => lead(reached('Village', null)),
    ['Your net worth reaches the target for Village in THE-MONTH.'],
  ],
  [
    'three reached, one not',
    () => lead(reached('A', 52.4), reached('B', 53), missed('Yacht'), reached('C', null)),
    [
      'Your net worth reaches the target for A in THE-MONTH (age 52), B in THE-MONTH (age 53) and C in THE-MONTH. Yacht stays out of reach through 2086.',
    ],
  ],
  [
    'none reached',
    () => lead(missed('A'), missed('B')),
    ['A and B stay out of reach through 2086.'],
  ],
  [
    'where a lifestyle is reached',
    () => [
      crossingText(line('Village', 1, 41.5), true),
      crossingText(line('Village', 1, 41.5), false),
      crossingText(line('Village', 1, null), false),
    ],
    ['Age 41', 'Age 41 · Village', 'Jun 2027 · Village'],
  ],
  ['the end of the line on a phone', () => [underTheChart().end?.caption], ['End']],
  [
    'what goes under the chart',
    () =>
      underTheChart()
        .legend.filter(({ kind }) => kind === 'crossing')
        .slice(0, 2)
        .map(({ text }) => text),
    ['B reached: Age 41', 'C reached: Age 41'],
  ],
  [
    'one year of it',
    () => tooltipEntries(point(2026, 1000), true, 'EUR').map(({ label }) => label),
    ['Projected', 'Paid in', '+3% return', '-3% return'],
  ],
  [
    'the first lifestyle',
    () => [...startsWith(0), ...startsWith(12)],
    ['Retirement', 'Current lifestyle'],
  ],
  [
    'a goal with nothing in it',
    () => refused(checkRetirementGoalCreate({})),
    [
      'Give the goal a name.',
      'Enter the amount you want to retire with.',
      'Enter your age as a whole number from 18 to 100.',
      'Enter the age you want to retire at, a whole number from 18 to 100.',
      'Enter the return you expect each year, like 7, or 0 for none.',
    ],
  ],
  [
    'a goal that is refused',
    () => [
      ...goal({ name: 'x'.repeat(RETIREMENT_GOAL_NAME_MAX + 1) }),
      ...goal({ target_amount: 'x' }),
      ...goal({ target_amount: 0 }),
      ...goal({ target_amount: 1.005 }),
      ...goal({ target_amount: 1e12 }),
      ...goal({ current_amount: 'x' }),
      ...goal({ current_amount: -1 }),
      ...goal({ monthly_contribution: 'x' }),
      ...goal({ monthly_contribution: -1 }),
      ...goal({ deadline: 'x' }),
      ...goal({ current_age: 17 }),
      ...goal({ retirement_age: 101 }),
      ...goal({ expected_return_rate: 'x' }),
      ...goal({ expected_return_rate: 21 }),
      ...goal({ notes: 5 }),
    ],
    [
      'Keep the name to 100 characters or fewer.',
      'Enter the target as a number, like 750000.',
      'Enter a target more than zero.',
      'Use at most two decimal places, like 250.50.',
      'Enter an amount below one trillion.',
      'Enter what you have saved as a number of zero or more, like 42000, or leave it blank.',
      'Enter what you have saved as a number of zero or more, like 42000, or leave it blank.',
      'Enter the monthly contribution as a number of zero or more, like 500, or leave it blank.',
      'Enter the monthly contribution as a number of zero or more, like 500, or leave it blank.',
      'Enter a real date, written like 2050-01-01, or leave it blank.',
      'Enter your age as a whole number from 18 to 100.',
      'Enter the age you want to retire at, a whole number from 18 to 100.',
      'Enter the return as a number, like 6.5.',
      'Enter a return from 0 to 20.',
      'Write the notes as text.',
    ],
  ],
  [
    'a plan that is refused',
    () => [
      ...plan({ mode: 'x' }),
      ...plan({ useAllocation: 'x' }),
      ...plan({ birthMonth: 'x' }),
      ...plan({ lifeExpectancyAge: 39 }),
      ...plan({ netWorth: 'x' }),
      ...plan({ monthlyContribution: 'x' }),
      ...plan({ monthlyIncome: -1 }),
      ...plan({ monthlyExpenses: -1 }),
      ...plan({ annualRaisePct: 101 }),
      ...plan({ annualReturnPct: 51 }),
      ...plan({ annualInflationPct: 51 }),
      ...plan({ safeWithdrawalRatePct: 0 }),
      ...plan({ annualReturnPct: 1.005 }),
      ...plan({ lifestyles: 'x' }),
    ],
    [
      'Choose simple or advanced.',
      'Choose on or off.',
      'Choose the month and year you were born, or leave it blank.',
      'Enter an age from 40 to 120, in whole years.',
      'Enter your net worth as a number below one trillion, like 25000.',
      'Enter what you put away each month as a number, like 500.',
      'Enter your monthly income as a number of zero or more, like 3000.',
      'Enter your monthly spending as a number of zero or more, like 2000.',
      'Enter a yearly pay rise from -50 to 100 percent, like 2.',
      'Enter a yearly return from -50 to 50 percent, like 7.',
      'Enter inflation from 0 to 50 percent, like 2.5.',
      'Enter a withdrawal rate from 0.1 to 20 percent, like 4.',
      'Use at most two decimal places, like 2.75.',
      'Send this as a list.',
    ],
  ],
  [
    "a plan's rows that are refused",
    () => [
      ...plan({ incomeSteps: [{ monthlyAmount: -1 }] }),
      ...plan({ expensePeriods: [{ monthlyAmount: 'x' }] }),
      ...plan({ expensePeriods: [{ fromMonth: '2026-10', toMonth: '2026-09' }] }),
      ...plan({
        allocation: [{ label: '', weightPct: 0.5, annualReturnPct: 51, erodesWithInflation: 'x' }],
      }),
      ...plan({ lifestyles: [{ label: ' ', monthlySpendToday: 0 }] }),
    ],
    [
      'Choose the month this pay starts.',
      'Enter the monthly income from then as a number of zero or more, like 3500.',
      'Choose the month this spending starts.',
      'Enter the extra monthly spending as a number, like 300, or below zero for a saving.',
      'Choose an end on or after the start, or leave it ongoing.',
      'Give this part of your portfolio a name.',
      'Enter a share from 0 to 100, in whole percent.',
      'Enter a yearly return from -50 to 50 percent, like 4.',
      'Choose on or off.',
      'Give this lifestyle a name.',
      "Enter what this lifestyle costs a month in today's money, more than zero.",
    ],
  ],
]

describe('what the retirement projection and its checks say', () => {
  it.each(SAYS)('%s', (_name, says, english) => {
    expect(says()).toEqual(english)
  })

  it.each(SAYS)('%s, in the test language', (_name, says) => {
    for (const sentence of withLanguage('en-XA', says)) expect(sentence).toMatch(/^⟦.*⟧$/)
  })

  it('short amounts, beside the axis and on the chart', () => {
    const amounts = () => [
      ...[950, 12_400, -12_400, 1_254_000].map((amount) => compactMoney(amount, 'EUR')),
      ...[0, 200_000, -50_000, 1_500_000].map((amount) => tickMoney(amount, 'EUR')),
    ]
    expect(amounts()).toEqual([
      ...['€950', '€12k', '-€12k', '€1.25M'],
      ...['€0', '€200k', '-€50k', '€1.5M'],
    ])
    expect(
      withLanguage('en-XA', amounts).filter((amount) => /^-?€[\d.]+[kM]$/.test(amount))
    ).toEqual([])
  })
})
