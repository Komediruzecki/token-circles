/** A person's open row on Who owes whom (PersonPanel.tsx): what is open, the balance over time, every row. */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  panel: '{name}: balance and history',
  recordRepayment: 'Record a repayment',
  accountFirst: 'Add an account first',
  more: 'More actions for {name}',
  merge: 'Merge into another person',
  delete: 'Delete',

  // Forgiving what a person owes.
  forgiveRest: 'Forgive the rest',
  forgiveRestOf: 'Forgive the rest of {amount}',
  forgiveLead:
    '{name} owes you {amount}. Forgiving it turns it into spending in the category you pick, dated today. Remove it later to open the loan again.',
  categoryFirst: 'Add a spending category first, then come back to forgive this.',
  openCategories: 'Open Categories',
  category: 'Spending category',
  chooseCategory: 'Choose a category',
  categoryNeeded: 'Pick a spending category.',
  forgive: 'Forgive {amount}',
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
  noRowsLead:
    "No rows yet. Lend or borrow with the buttons on {name}'s row, or mark rows as loans on Transactions.",
  // In the place of a row's description.
  loanRow: 'Loan row',
  householdTransfer: 'Household transfer',
  forgivenRow: 'Forgiven',
  // What was open once the row was in. {balance} is said as in the list: Ana owes you €5.00.
  after: 'After: {balance}',
  afterSettled: 'After: Settled',
} as const

export type PersonPanelMessages = typeof EN
export const PANEL = /* @__PURE__ */ defineCopy('i18n:person-panel', EN)
