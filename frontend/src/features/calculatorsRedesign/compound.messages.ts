/** Compound interest: what goes in, the projection with its chart, and the same at other returns. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  modes: 'Compound calculator mode',

  // The line beside the title.
  basis: '{compounding} · {money}',
  compounding: select({
    monthly: 'Monthly compounding',
    quarterly: 'Quarterly compounding',
    yearly: 'Annual compounding',
  }),
  nominal: 'Nominal',
  // {percent} is the inflation taken off.
  real: 'Real ({percent} inf)',

  balance: 'Projected balance',
  balanceAt: plural({ one: '{n} yr at {percent}', other: '{n} yrs at {percent}' }),
  contributed: 'Total contributed',
  contributedAs: '{start} + {monthly}/mo',
  interest: 'Interest earned',
  interestShare: '{percent} of balance',
  multiple: 'Growth multiple',
  times: '{n}x',
  doubles: 'Doubles ~{years} yrs',
  zeroReturn: 'Zero return',

  start: 'Initial investment',
  monthly: 'Monthly contribution',
  annualReturn: 'Annual return',
  presets: 'Horizon presets',
  presetYears: '{n}y',
  compoundingLabel: 'Compounding',
  compoundingChoice: select({
    monthly: 'Monthly (12/yr)',
    quarterly: 'Quarterly (4/yr)',
    yearly: 'Annually (1/yr)',
  }),
  inflation: 'Inflation (%)',

  // The chart. {low} and {high} are 4% and 8%.
  projection: 'Growth projection',
  toggles: 'Projection display options',
  bands: '{low} / {high} bands',
  bandsLegend: '{low} and {high} reference',
  chart: 'Compound interest growth projection chart',
  reaches: plural({
    one: 'Projected balance reaches {balance} after {n} year, with {contributed} contributed and {interest} in interest.',
    other:
      'Projected balance reaches {balance} after {n} years, with {contributed} contributed and {interest} in interest.',
  }),
  yearRead: 'Year {year}: balance {balance}, contributed {contributed}',
  // The year growth passes what was paid in: on a phone, and with more room. Without one, a year's balance.
  growthTagShort: 'Yr {year} · >50% growth',
  growthTag: 'Yr {year} · Growth > paid',
  balanceTag: 'Yr {year} · {amount}',
  tipBalance: 'Total balance',
  tipContributed: 'Contributed',
  tipInterest: 'Interest',
  contributions: 'Contributions',
  loss: 'Loss',

  comparison: 'Return rate comparison',
  aboutComparison: 'About Return rate comparison',
  comparisonText:
    'Every row uses the same deposit and monthly saving. Only the return rate changes.',
  scenarioColumn: 'Scenario',
  returnColumn: 'Return',
  splitColumn: 'Principal vs. growth',
  finalColumn: 'Final balance',
  interestColumn: 'Interest',
  scenario: select({
    conservative: 'Conservative',
    moderate: 'Moderate',
    optimistic: 'Optimistic',
    plan: 'Your plan',
  }),
  active: 'Active',
  returnOf: '{percent} return',
  splitRead: 'Contributions {contributed} / interest {interest}',
} as const

export type CompoundMessages = typeof EN
export const COMPOUND = /* @__PURE__ */ defineCopy('i18n:compound', EN)
