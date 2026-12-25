/** What the scan for subscriptions shows (SubscriptionScan.tsx, ScanCharges.tsx). */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  title: 'Detected subscriptions',
  scanning: 'Scanning your transactions…',
  nothing: 'No transactions to scan yet',
  none: 'No subscriptions found',
  importStatement: 'Import a statement',
  /** In the setup wizard, under `none`: where the button is afterwards (BILLS.scan). */
  laterFromBills: 'You can scan again later: Bills → Subscriptions → Scan.',
  alreadyTracked: 'Already tracked',

  // One find.
  regular: 'Regular payment',
  lastCharge: 'Last charge {day}',
  last: 'last {day}',
  likely: 'Likely',
  possible: 'Possible',
  trackedAs: 'Tracked as {name}',
  price: '{name} price',
  period: '{name} billing period',
  choose: 'Choose',
  weekly: 'Weekly',
  biweekly: 'Biweekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
  oneCharge: 'One charge so far. Monthly or yearly?',

  // The menu in its corner, and what it leads to.
  more: 'More for {name}',
  linkToABill: 'Link to a bill',
  notBill: 'Not {name}',
  looksLike: 'Looks like your {name} bill',
  whichBill: 'Which bill is it?',
  linkTo: 'Link to {name}',
  link: 'Link',
  loanPayment: 'This is a loan payment',

  // The charges under it.
  charges: plural({ one: '{n} charge', other: '{n} charges' }),
  chargesBehind: 'Charges behind {name}',
  everyDays: plural({ one: 'Every day', other: 'Every {n} days' }),
  oneGap: plural({ one: '{n} day apart', other: '{n} days apart' }),
  everyFewDays: 'Every {fewest} to {most} days',
  daysApart: '{fewest} to {most} days apart',
  fitWeekly: '{steady} of {count} weekly',
  fitBiweekly: '{steady} of {count} every two weeks',
  fitMonthly: '{steady} of {count} monthly',
  fitYearly: '{steady} of {count} yearly',
  noPeriod: 'no regular period',
  eachTime: '{amount} each time',
  between: '{lowest} to {highest}',
  changed: '{before}, then {after} since {day}',
  allCharges: 'All {n} charges',
  openCharge: '{day}, {amount}, {text}. Open in Transactions',
  leftOut: plural({
    one: '{n} more charge to this name, at another amount or in another currency, is not counted.',
    other:
      '{n} more charges to this name, at other amounts or in another currency, are not counted.',
  }),

  // The foot.
  nothingSelected: 'Nothing selected',
  selected: plural({ one: '{n} selected', other: '{n} selected' }),
  aMonth: '{amount} a month',
  rescan: 'Scan again',
  add: 'Add',
  addSome: 'Add {n}',
  adding: 'Adding…',
} as const

export type ScanMessages = typeof EN
export const SCAN = /* @__PURE__ */ defineCopy('i18n:subscription-scan', EN)
