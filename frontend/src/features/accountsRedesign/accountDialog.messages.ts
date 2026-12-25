/** Adding an account, and changing one (AccountDialog.tsx). */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  add: 'Add account',
  edit: 'Edit account',
  close: 'Close account dialog',
  submit: 'Add',
  adding: 'Adding…',
  name: 'Account name',
  type: 'Account type',
  balance: 'Balance',
  currentBalance: 'Current balance',
  // Behind the balance's "i": the ones that apply, one after another.
  balanceNow: "What's on the account today, or on the starting date if you give one.",
  balanceCard: 'Money you owe on the card is a balance below zero, like -350.',
  balanceCorrection:
    'Correcting this adjusts the starting balance so your transaction history stays intact.',
  // {currency} is "EUR".
  balanceCurrency: 'Balances are in {currency}, the currency chosen in Settings.',
  // Buttons under the balance that put it below zero: of a card, and of an account with an overdraft.
  owed: 'Owed',
  overdrawn: 'Overdrawn',
  // Under a card's balance that is above zero. {button} is what the button under it says: "Owed".
  cardAhead: 'That is money the bank owes you. If you owe it, press "{button}".',
  bank: 'Bank',
  startingDate: 'Starting date',
  startingDateInfo: 'The day the account had this balance.',
  startingDateOf: 'The day the starting balance is from.',
  creditLimit: 'Credit limit',
  overdraftLimit: 'Overdraft limit',
  overdraftInfo:
    "How far below zero the bank lets this account go. Leave it blank if there's no overdraft.",
  rate: 'Interest rate',
  rateCard: 'The yearly rate the card charges on money you owe.',
  rateOverdraft: 'The yearly rate the bank charges while the account is below zero.',
  // A home, a car or another thing one owns.
  worth: 'Worth',
  worthOn: 'Valued on',
  loans: plural({ one: 'Loan on this property', other: 'Loans on this property' }),
  // One of them. {owed} is "€182,400".
  loan: '{name}, {owed} owed',
  inNetWorth: 'Counts in net worth',
} as const

export type AccountDialogMessages = typeof EN
export const ACCOUNT_DIALOG = /* @__PURE__ */ defineCopy('i18n:accountDialog', EN)
