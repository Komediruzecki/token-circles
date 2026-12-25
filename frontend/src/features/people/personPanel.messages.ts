/**
 * A person's open row on Who owes whom (PersonPanel.tsx): the balance over time, every row, and forgiving
 * what they owe (ForgiveSheet.tsx).
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  panel: '{name}: balance and history',
  recordMoney: 'Record money',
  accountFirst: 'Add an account first',
  more: 'More actions for {name}',
  merge: 'Merge into another person',
  delete: 'Delete',

  // Forgiving what a person owes: the rest of it, or in one currency of several.
  forgiveRest: 'Forgive the rest',
  forgive: 'Forgive {amount}',
  category: 'Count it as spending in',
  categoryInfo:
    'Dated today. Remove the forgiven row from the history later, and the loan is open again.',
  chooseCategory: 'Choose a category',
  categoryNeeded: 'Pick a spending category.',
  categoryFirst: 'Add a spending category first, then come back to forgive this.',
  openCategories: 'Open Categories',
  forgiving: 'Forgiving...',
  forgiven: '{name} no longer owes you {amount}.',
  notForgiven: "Couldn't forgive this loan. Try again.",

  // Taking that back. {name} owes {amount} again.
  removeTitle: 'Remove the forgiven row?',
  removeQuestion: '{name} will owe you {amount} again, and the row leaves your spending.',
  remove: 'Remove',
  removeOf: 'Remove the forgiven row of {amount}',
  removed: '{name} owes you {amount} again.',
  notRemoved: "Couldn't remove the forgiven row. Try again.",

  loading: "Loading {name}'s rows",
  didNotLoad: "{name}'s rows did not load. Try again in a moment.",

  // The chart.
  overTime: 'Balance over time',
  currency: 'Currency',
  balance: 'Balance',
  chartKey: 'Above zero, {name} owes you. Below zero, you owe {name}.',
  // Its name, read out. {key} is the sentence above. On one day, and over several.
  chartOnDay: plural({
    one: 'Your balance with {name} in {currency} after its one row, on {day}. {key}',
    other: 'Your balance with {name} in {currency} after each of the {n} rows, on {day}. {key}',
  }),
  chartOverDays: plural({
    other:
      'Your balance with {name} in {currency} after each of the {n} rows, {from} to {to}. {key}',
  }),

  // Every row.
  rowsInOrder: 'Rows in date order',
  history: 'History',
  rows: plural({ one: '{n} row', other: '{n} rows' }),
  noRows: 'No rows with {name} yet.',
  noRowsLead: 'No rows yet. Record money here, or mark rows as loans on Transactions.',
  // In the place of a row's description.
  loanRow: 'Loan row',
  // What a row was, by the side the money moved. The row stands under the person's name.
  youLent: 'You lent',
  youBorrowed: 'You borrowed',
  youRepaid: 'You repaid',
  repaidToYou: 'Repaid to you',
  transferOut: 'Household transfer to them',
  transferIn: 'Household transfer to you',
  moneyOut: 'Money out',
  moneyIn: 'Money in',
  forgivenRow: 'Forgiven',
  // What was open once the row was in, said as the list says it: Owes you €5.00.
  afterOwesYou: 'After: owes you {amount}',
  afterYouOwe: 'After: you owe {amount}',
  afterSettled: 'After: settled',
} as const

export type PersonPanelMessages = typeof EN
export const PANEL = /* @__PURE__ */ defineCopy('i18n:person-panel', EN)
