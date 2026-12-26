/**
 * An account's balance checks, and the ones that are off (BalanceCheck.tsx). {day} is a day with its
 * year: 30 Nov 2026. A balance typed wrong is refused in shared/balanceAnchors.messages.ts.
 */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  title: 'Balance check',
  loading: 'Loading the checks…',
  didNotLoad: "Couldn't load this account's checks.",
  now: 'Balance now',
  nowFromCheck: 'Your {day} check plus every row after it.',
  nowFromOpening: 'Your opening balance plus every row.',
  driftOff: 'Drift checks are off for this account, so its checks are never flagged.',
  checks: 'Checks',
  noChecks: "No checks yet. Enter today's balance and the app compares it with its count.",

  // Who gave a check's balance.
  byYou: 'You entered',
  byStatement: 'From a statement',
  byBank: 'From your bank',
  opening: 'Opening balance',
  byOther: 'Balance',

  // How a check compares with the app's count.
  startsHere: 'Where the app starts counting.',
  firstCheck: "First check, so there's nothing to compare it with yet.",
  matches: "Matches the app's count.",
  off: 'Off by {amount}.',
  offAccepted: 'Off by {amount}, accepted {day}.',
  offWithin: 'Off by {amount}, within what this account allows.',
  offNowMatched: "Off by {amount} now. It matched the app's count when it was saved.",
  offNowWithin:
    'Off by {amount} now. When it was saved it was off by {saved}, within what this account allows.',
  holds: 'Available {available}, with {held} held. Holds are not drift.',

  // A check that is off by more than the account allows.
  counted: 'The app counted',
  yourBalance: 'Your balance',
  difference: 'Difference',
  allowed: 'Allowed',
  period: 'Period',
  accept: 'Accept',
  accepting: 'Accepting…',
  acceptOn: 'Accept the difference on {day}',
  acceptInfo:
    'Add the rows the app is missing and the difference shrinks. Accept it, and it stays on record on this check.',
  accepted: 'Accepted. The difference stays on your {day} check.',
  notAccepted: "Couldn't accept the difference.",

  // The days a check covers, and its rows. {from} is without its year when both days are in one.
  periodUpTo: plural({ one: 'Up to {day}, {n} row', other: 'Up to {day}, {n} rows' }),
  periodDay: plural({ one: '{day}, {n} row', other: '{day}, {n} rows' }),
  periodDays: plural({ one: '{from} to {to}, {n} row', other: '{from} to {to}, {n} rows' }),

  enterToday: "Enter today's balance",
  bankNow: "Your bank's balance now",
  /** The same of an account that is a wallet. */
  cashNow: 'Cash now',
  saving: 'Saving…',
  todaySaved: "Today's balance saved. The app compares it with its own count.",
  todayNotSaved: "Couldn't save the balance.",

  // An account with no opening balance, which is worked back from its first check.
  beforeFirst: 'Before your first check',
  beforeFirstInfo:
    'Add the day the account opened and its balance on that day or a later one, up to {day}. The app works back from there, and the account adds up from that day on.',
  worksBack:
    'Until {day}, the app works this balance back from that check: its balance less the rows in between.',
  addOpening: 'Add opening balance',
  openedOn: 'Opened on',
  balance: 'Balance',
  /** The button that asks for the balance's own day. */
  balanceLater: 'Balance from a later day',
  balanceOn: 'Balance on',
  balanceOnInfo:
    'A day after the account opened, up to {day}. Without one, the balance is from the opening day.',
  enterOpened: 'Enter the day the account opened.',
  openingSaved: 'Opening balance saved. The account adds up from {day}.',
  openingNotSaved: "Couldn't save the opening balance.",

  // The rows an import left out. The title is the one on Transfers to check.
  waiting: 'Waiting at a balance check',
  waitingInfo:
    'An import left these rows out: importing them would change the check. Pick what your bank shows now: one figure keeps the check, the other moves it with the rows. Same payment skips a row the app has already. Skip keeps a row out of later imports as well.',

  // The checks that are off, on the Accounts page.
  offTitle: 'Balance checks',
  offCount: plural({
    one: '{n} check is off by more than its account allows.',
    other: '{n} checks are off by more than their accounts allow.',
  }),
  offOne: '{day}: off by {amount}',
  open: 'Open',
  openFor: 'Open the balance check for {account}',

  // By how much a check is off, and which way: the person's balance beside what the app counted.
  lessThanCounted: '{amount} less than the app counted.',
  moreThanCounted: '{amount} more than the app counted.',
  // The same where both are below zero: a card, a loan.
  owesMore: 'You owe {amount} more than the app counted.',
  owesLess: 'You owe {amount} less than the app counted.',
} as const

export type BalanceCheckMessages = typeof EN
export const BALANCE_CHECK = /* @__PURE__ */ defineCopy('i18n:balance-check', EN)
