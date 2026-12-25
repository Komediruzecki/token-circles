/** Gross to net: what the page asks, answers and says, but for what stands behind each i (payTips). */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  // The country, and what a wide window adds to it before the year: "Croatia, paid in 2026".
  country: 'Croatia',
  paidIn: ', paid in',
  yearLabel: 'Year the pay arrives',
  modes: 'How much to ask',
  simple: 'Simple',
  advanced: 'Advanced',

  // What the amount typed is, and what the answer is.
  grossMonth: 'Gross a month',
  netMonth: 'Net a month',
  grossYear: 'Gross a year',
  netYear: 'Net a year',
  fromNet: 'From net',
  fromGross: 'From gross',
  town: 'Town you live in',
  children: 'Children',
  notCounted: 'Not counted',
  fewerChildren: 'Fewer children',
  moreChildren: 'More children',

  // The answer. {name} is one of the four above.
  answer: 'Answer',
  said: '{name} {amount}.',
  aYear: '{amount} a year',
  shownFor: 'Shown for',
  month: 'Month',
  year: 'Year',
  cost: 'Costs your employer',
  foot: 'Rates for {town}, {year}. For information, not tax advice.',
  sources: 'Rules and sources',

  // The payslip.
  pillar1: 'Pension, first pillar',
  pillar2: 'Pension, second pillar',
  tax: 'Income tax',
  taxHalved: 'Income tax, halved',
  ofGross: '{percent} of gross',

  // How the year ends.
  secondNet: 'Net from the second job',
  taxToPay: 'Tax to pay after the year',
  taxBack: 'Tax back after the year',
  noTaxBack: 'None',
  extrasSum: 'Untaxed extras in the year',
  reaches: 'Reaches you in the year',

  // The line under the amount.
  upTo: 'Up to {amount} a month.',
  underMinimum: 'Under the {year} full-time minimum, {amount} gross.',
  capNotOut: "The {year} pension cap isn't published yet. {amount} follows from the average pay.",

  // A year counted with older rules, older town rates or both. {counted} is the year they are from.
  olderBoth:
    'No {year} rules or town rates here yet. Counted with the {rules} rules and {towns} town rates.',
  olderBothSame: "No {year} rules or town rates here yet. Counted with {counted}'s.",
  olderRules: "No {year} rules here yet. Counted with {counted}'s.",
  olderTowns: "No {year} town rates here yet. Counted with {counted}'s.",

  // What Simple says of the choices made in Advanced: one or two of them, and how many more there are.
  fromAdvanced: 'From Advanced',
  choices: '{first}, {second}',
  choicesMore: plural({
    one: '{first}, {second} and {n} more',
    other: '{first}, {second} and {n} more',
  }),
  // Each choice there: the first of them is written with a capital.
  contract: 'contract for work',
  secondJob: 'second job',
  firstPillarOnly: 'first pillar only',
  firstPermanentJob: 'first permanent job',
  childrenLeftOut: 'children not counted',
  childrenShared: plural({ one: '{n} child shared', other: '{n} children shared' }),
  otherDependants: plural({ one: '{n} other dependant', other: '{n} other dependants' }),
  disability: select({ partial: 'partial disability', full: 'full disability' }),
  monthsPaid: plural({ one: '{n} month paid', other: '{n} months paid' }),

  // The salary that arrived. {month} is a month's name.
  start: "Start from {month}'s salary, {amount}",
  salaryIn: 'Your salary in {month}',
  // How it compares with the page's net: one job's or both's, and in the year view a month's.
  // The first word is written with a capital where nothing stands before it.
  gapNone: select({
    one: 'equal to this net',
    both: 'equal to both nets',
    oneMonthly: 'equal to the monthly net',
    bothMonthly: 'equal to both monthly nets',
  }),
  gapMore: select({
    one: '{amount} more than this net',
    both: '{amount} more than both nets',
    oneMonthly: '{amount} more than the monthly net',
    bothMonthly: '{amount} more than both monthly nets',
  }),
  gapLess: select({
    one: '{amount} less than this net',
    both: '{amount} less than both nets',
    oneMonthly: '{amount} less than the monthly net',
    bothMonthly: '{amount} less than both monthly nets',
  }),
  payments: plural({ one: '{n} payment, {gap}', other: '{n} payments, {gap}' }),

  // The monthly income of the retirement plan, which only the plan's Advanced counts.
  use: select({
    one: 'Use this net in Retirement',
    both: 'Use both nets in Retirement',
    oneMonthly: 'Use the monthly net in Retirement',
    bothMonthly: 'Use both monthly nets in Retirement',
  }),
  planHas: select({
    one: 'Retirement has this net',
    both: 'Retirement has both nets',
    oneMonthly: 'Retirement has the monthly net',
    bothMonthly: 'Retirement has both monthly nets',
  }),
  advancedHas: select({
    one: "Retirement's Advanced has this net",
    both: "Retirement's Advanced has both nets",
    oneMonthly: "Retirement's Advanced has the monthly net",
    bothMonthly: "Retirement's Advanced has both monthly nets",
  }),
  planNow: 'Monthly income there now: {amount}',
  advancedNow: 'Monthly income in its Advanced now: {amount}',
  planSaved: 'Monthly income in Retirement is now {amount}.',
  advancedSaved: "Monthly income in Retirement's Advanced is now {amount}.",
  planBack: 'Monthly income in Retirement is back to {amount}.',
  advancedBack: "Monthly income in Retirement's Advanced is back to {amount}.",
  undo: 'Undo',
  undoThere: 'To undo it, open Retirement.',
  notUndone: "Couldn't undo it. Change it in Retirement.",
  notChanged: "Couldn't change the plan. Try again.",

  // The list of towns.
  searchTowns: 'Search towns',
  townOrMunicipality: 'Town or municipality',
  noTown: 'No town called "{name}".',
  towns: 'Towns',
  // {county} is one's name (shared/pay/counties.messages.ts).
  halfTax: '{county}, half the monthly tax',
} as const

export type GrossNetMessages = typeof EN
export const GROSS_NET = /* @__PURE__ */ defineCopy('i18n:grossNet', EN)
