/** What a person's own entries, bills and loans say about their car, and the list they tick it in. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  // Several payees whose names say the same.
  several: select({
    energy: 'Petrol stations',
    insurance: 'Car insurers',
    registration: 'Registration',
    service: 'Car services',
    tyres: 'Tyre shops',
    parking: 'Parking',
    tolls: 'Tolls',
    transit: 'Other transport',
    gas: 'Gas',
    garage: 'Garages',
    station: 'Ina',
    installment: 'Installments',
    price: 'Large payments',
  }),
  unnamed: 'Entries',
  // What a name leaves open.
  question: select({
    gas: 'For the car or the home?',
    garage: 'Parking or repairs?',
    station: 'A petrol station, or a person?',
    installment: 'Already in the loan?',
    lease: 'Loan or leasing?',
    price: 'The car itself, or a repair?',
  }),

  // The small line of a row, a list with commas: "Category, 12 entries", "Bill, yearly".
  category: 'Category',
  restOfCategory: 'Rest of the category',
  bill: 'Bill',
  loan: 'Loan',
  payee: 'Payee',
  entries: plural({ one: '{n} entry', other: '{n} entries' }),
  payees: plural({ one: '{n} payee', other: '{n} payees' }),
  paymentsLeft: plural({ one: '{n} payment left', other: '{n} payments left' }),
  often: select({
    daily: 'daily',
    weekly: 'weekly',
    biweekly: 'biweekly',
    monthly: 'monthly',
    yearly: 'yearly',
    annual: 'annual',
  }),
  yourFigure: 'Your own figure is used',
  notTheCar: 'Not the car’s',

  // The small line of a part made of them.
  yourEntries: plural({ one: 'Your entries, {n} month', other: 'Your entries, {n} months' }),
  entriesAndBill: plural({
    one: 'Your entries, {n} month, and a bill',
    other: 'Your entries, {n} months, and a bill',
  }),
  entriesAndBills: plural({
    one: 'Your entries, {n} month, and bills',
    other: 'Your entries, {n} months, and bills',
  }),
  yourBill: 'Your bill, {often}',
  yourBills: plural({ other: '{n} of your bills' }),
  loanLeft: '{loan}, {amount} left',

  // The way into the list.
  offer: plural({
    one: 'One thing in your entries looks like this car’s, {amount}.',
    other: '{n} things in your entries look like this car’s, {amount}.',
  }),
  offerAndLoan: plural({
    one: 'One thing in your entries looks like this car’s, {amount} and a loan.',
    other: '{n} things in your entries look like this car’s, {amount} and a loan.',
  }),
  offerLoan: '{loan} looks like this car’s loan.',
  offerUnnamed: 'A loan looks like this car’s loan.',
  check: plural({ one: 'Check it', other: 'Check them' }),
  fromEntries: 'From your entries',
  // What counts now: "3 ticked, 12 months, 1 new".
  nothingTicked: 'Nothing ticked',
  ticked: plural({ other: '{n} ticked' }),
  months: plural({ one: '{n} month', other: '{n} months' }),
  fresh: plural({ other: '{n} new' }),
  andLoan: 'and the {loan}',

  // The list.
  title: 'What belongs to the car',
  window: '{from} to {to}, a month',
  noWindow: 'A month',
  none: 'No category, payee or bill of yours names a car.',
  paysFor: 'What {name} pays for',
  find: 'Find a category, payee or bill',
  findHint: 'Category, payee or bill',
  nothingLeft: 'Nothing left to add.',
  noMatch: 'Nothing by that name.',
  addAnother: 'Add another category or payee',
  use: 'Use {amount} a month',
  useAndLoan: 'Use {amount} a month and the loan',
  useLoan: 'Use the loan',
  done: 'Done',
  noneOfThese: 'None of these',
} as const

export type CarFoundMessages = typeof EN
export const CAR_FOUND = /* @__PURE__ */ defineCopy('i18n:carFound', EN)
