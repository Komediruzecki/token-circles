/** What Advanced asks in Gross to net: four rows, what each counts with, and what is in it. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  kind: 'Kind of pay',
  // What a closed row counts with, in a list with commas: "Salary, two jobs, first pillar".
  salary: 'Salary',
  contract: 'Contract for work',
  twoJobs: 'two jobs',
  firstPillar: 'first pillar',
  firstJobShort: 'first job',
  paidAs: 'Paid as',
  otherJob: 'Gross from another job',
  otherJobMonth: 'Gross from another job, a month',
  pillars: 'Pension pillars',
  bothPillars: 'Both',
  firstOnly: 'First only',
  firstJob: 'First permanent job',

  allowance: 'Untaxed allowance',
  childrenShare: 'Children, your share',
  yourShare: 'Your share of the children',
  allChildren: 'All',
  halfChildren: 'Half',
  noChildren: 'None',
  dependants: 'Other dependants',
  fewerDependants: 'Fewer dependants',
  moreDependants: 'More dependants',
  disability: 'Disability',
  noDisability: 'None',
  partial: 'Partial',
  full: 'Full',

  extras: 'Untaxed extras',
  extrasYear: '{amount} a year',
  noExtras: 'None',
  // By the id each has in shared/pay/hr.ts.
  extra: select({
    award: 'Performance award',
    bonus: 'Christmas and holiday bonus',
    meals: 'Meals',
    holiday: 'Holiday services',
    home: 'Work from home',
    gift: 'Gifts for children up to 15',
  }),
  extraYear: '{extra}, a year',
  extraLimit: 'Up to {amount} a year',
  extraOver: '{amount} over: taxed as pay, not counted',

  settlement: 'Yearly settlement',
  movedBackShort: 'Moved back',
  to25: 'To 25',
  // What the closed row says, and the choice itself.
  to30Long: '26 to 30',
  to30: '26–30',
  over30: '31+',
  months: plural({ one: '{n} month', other: '{n} months' }),
  fullYear: 'Full year',
  age: 'Age this year',
  ageReached: 'Age you reach this year',
  monthsPaid: 'Months paid',
  fewerMonths: 'Fewer months',
  moreMonths: 'More months',
  movedBack: 'Moved back to Croatia',
} as const

export type PayAdvancedMessages = typeof EN
export const PAY_ADVANCED = /* @__PURE__ */ defineCopy('i18n:payAdvanced', EN)
