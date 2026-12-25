/** What the scan for subscriptions shows (SubscriptionScan.tsx, ScanCharges.tsx). */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  title: 'Detected subscriptions',
  scanning: 'Scanning your transactions…',
  nothing: 'No transactions to scan yet',
  none: 'No subscriptions found',
  scanFailed: "The scan didn't finish",
  importStatement: 'Import a statement',
  /** In the setup wizard, under `none`: where the button is afterwards (BILLS.scan). */
  laterFromBills: 'You can scan again later: Bills → Subscriptions → Scan.',
  alreadyTracked: 'Already tracked',

  // One find.
  regular: 'Regular',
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
  linked: 'Linked to "{name}".',
  linkFailed: "Couldn't link it. Try again.",
  undo: 'Undo',
  unlinked: 'Unlinked from "{name}".',
  unlinkFailed: "Couldn't undo the link. Try again.",
  noLongerTracked: 'No longer tracked as {name}.',
  untrackFailed: "Couldn't take it off that bill. Try again.",

  // The charges under it.
  charges: plural({ one: '{n} charge', other: '{n} charges' }),
  chargesBehind: 'Charges behind {name}',
  everyDays: plural({ one: 'Every day', other: 'Every {n} days' }),
  everyFewDays: 'Every {fewest} to {most} days',
  /** The days between the charges, all of them or one number, as `apart` in the lines below. */
  oneGap: plural({ one: '{n} day apart', other: '{n} days apart' }),
  daysApart: '{fewest} to {most} days apart',
  fitWeekly: '{apart}, {steady} of {count} weekly',
  fitBiweekly: '{apart}, {steady} of {count} every two weeks',
  fitMonthly: '{apart}, {steady} of {count} monthly',
  fitYearly: '{apart}, {steady} of {count} yearly',
  noPeriod: '{apart}, no regular period',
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

  // What an add answers.
  added: plural({ one: '{n} subscription added', other: '{n} subscriptions added' }),
  addFailed: "Couldn't add the subscriptions. Try again.",
  /** Under a bill whose answer was lost and could not be found again. */
  chargeNotLinked:
    "Added, but its charge isn't linked yet: Token Circles didn't send the bill back. Reload, then link the charge from the bill.",
  addedSetDate: "Added. Its latest charge couldn't be linked: set its due date on Bills.",
  addedChargeTaken: "Added. Its latest charge pays another bill, so it's due {day}.",
  addedNotLinked: "Added. Its latest charge couldn't be linked, so it's due {day}.",
  /** The server refused a detail the scan has no field for. `it` is the find's name, or "it". */
  refusedCategory:
    "The scan chose a category this profile doesn't have. Add {it} from Bills and pick one there.",
  refusedName:
    "A name longer than {most} characters can't be kept. Add {it} from Bills with a shorter one.",
  refusedDate:
    "The scan couldn't tell when the next payment is due. Add {it} from Bills and pick the date.",
  refusedDetail:
    "A detail the scan doesn't show was refused. Add {it} from Bills, where every detail can be changed.",
} as const

export type ScanMessages = typeof EN
export const SCAN = /* @__PURE__ */ defineCopy('i18n:subscription-scan', EN)
