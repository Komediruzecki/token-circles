/** Setup's statement step: the way to choose a file, a card for each one, and what came in (FirstImport.tsx). */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  choose: 'Choose a statement',
  kinds: "CSV or Excel, as your bank's app exports it. Several at once is fine.",
  // {banks} is a list of names.
  banks:
    'Reads exports from {banks}. Any other file goes to the Import page, where you match its columns.',
  ynab: "Moving from YNAB? Choose the Register file from its Export Plan download here. Each row goes to its own account, transfers stay transfers, and YNAB's starting balances go to accounts that are new or still empty.",
  addFile: 'Add another file',

  // A file's card. {file} is its name.
  remove: 'Remove {file}',
  reading: 'Reading the statement…',
  newInIt: plural({ one: '{n} new transaction', other: '{n} new transactions' }),
  // The first and the last day, each a date.
  dates: '{from} to {to}',
  // {accounts} is a list of names, three at most, then `more`.
  ownAccounts: 'Each row goes to its own account: {accounts}.',
  more: '{n} more',
  belowZero: plural({
    one: 'Starts below zero, as a card often does. What kind of account is it?',
    other: 'These start below zero, as cards often do. What kind of account is each?',
  }),
  goesInto: 'Goes into',
  newAccount: 'New account: {name}',
  elsewhere: plural({
    one: '{n} transaction in it is in {account} already, with the same date and amount. Does it belong there?',
    other:
      '{n} transactions in it are in {account} already, with the same dates and amounts. Does it belong there?',
  }),
  switchTo: 'Switch to {account}',
  hereAlready: plural({
    one: '{n} transaction in it is here already and stays as it is.',
    other: '{n} transactions in it are here already and stay as they are.',
  }),
  repeats: plural({
    one: '{n} transaction in it is in an earlier file too, and goes in once.',
    other: '{n} transactions in it are in an earlier file too, and go in once.',
  }),
  newCategories: 'New categories: {names}.',
  nothingNew: select({
    here: 'Nothing new: every transaction in it is here already.',
    earlierFile: 'Nothing new: every transaction in it is in an earlier file too.',
  }),

  // A file set aside. {currency} and {base} are codes, EUR.
  problem: select({
    unknown:
      "We don't recognise the bank in this file. The Import page reads it once you match its columns.",
    unread: "We couldn't read any transactions in this file. The Import page shows what's in it.",
  }),
  otherCurrency:
    'This statement is in {currency}. Your balances are kept in {base}, so importing it would count its amounts as {base}.',
  openFile: 'Open {file} in Import',

  // What came in.
  nothingYet: 'Nothing was imported yet.',
  nothingCameIn: 'Nothing new was imported: every transaction in it was here already.',
  imported: plural({ one: 'Imported {n} transaction.', other: 'Imported {n} transactions.' }),
  // {accounts} is a list of names, three at most.
  importedInto: plural({
    one: 'Imported {n} transaction into {accounts}.',
    other: 'Imported {n} transactions into {accounts}.',
  }),
  // {accounts} is how many there are, four or more.
  importedIntoMany: plural({
    one: 'Imported {n} transaction into {accounts} accounts.',
    other: 'Imported {n} transactions into {accounts} accounts.',
  }),
  importedIntoYours: plural({
    one: 'Imported {n} transaction into your account.',
    other: 'Imported {n} transactions into your account.',
  }),
  another: 'Bring in another statement',
} as const

export type FirstImportMessages = typeof EN
export const FIRST_IMPORT = /* @__PURE__ */ defineCopy('i18n:first-import', EN)
