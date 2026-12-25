/** What a statement from a bank the app knows brings in (bankSummary.ts, BankImportSummary.tsx). */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  about: 'What the import brings in',

  // Heads the line. {banks} is a list of names.
  recognised: plural({ one: '{banks} file recognised', other: '{banks} files recognised' }),
  adds: plural({ one: '{recognised}: {n} entry.', other: '{recognised}: {n} entries.' }),
  // {dates} is a day, or the first and the last.
  addsDated: plural({
    one: '{recognised}: {n} entry, {dates}.',
    other: '{recognised}: {n} entries, {dates}.',
  }),
  nothingNow: '{recognised}: nothing goes in right away.',
  nothingNew: '{recognised}: nothing new to import.',
  allHere: plural({ other: '{recognised}: all {n} entries in it are here already.' }),
  everyHere: '{recognised}: every entry in it is here already.',
  noneCanGoIn: '{recognised}, but none of its rows can be imported as they are.',

  // Under it. {accounts} and {names} are lists of names.
  goesInto: 'Goes into {accounts}.',
  newCategories: 'New categories: {names}.',
  more: plural({ other: '{n} more' }),
  here: plural({
    one: '{n} entry in it is here already and stays as it is.',
    other: '{n} entries in it are here already and stay as they are.',
  }),
  alreadyWaits: plural({
    one: '{n} entry waits at a balance check already.',
    other: '{n} entries wait at a balance check already.',
  }),
  cannotGoIn: plural({
    one: "{n} row can't be imported as it is. Check the columns to see why.",
    other: "{n} rows can't be imported as they are. Check the columns to see why.",
  }),
  seeWhy: 'Check the columns to see why.',

  // A statement that may belong to another account, and the question after it. It takes three
  // entries to ask (shared/otherAccount.ts).
  inAnother: plural({
    other: '{n} entries are in {account} already, with the same dates and amounts.',
  }),
  belongsThere: 'Does this statement belong there?',
  // {files} is a list of names.
  belongThere: plural({
    one: 'Does {files} belong there?',
    other: 'Do {files} belong there?',
  }),
  switchTo: 'Switch to {account}',

  // Entries that look like a payment the person added.
  mayJoin: plural({
    one: '{n} entry may be a payment you added.',
    other: '{n} entries may be payments you added.',
  }),
  joins: plural({
    one: '{n} entry joins a payment you added ({names}).',
    other: '{n} entries join payments you added ({names}).',
  }),
  moreMayJoin: plural({ one: '{n} more may be one too.', other: '{n} more may be too.' }),

  checkColumns: 'Check the columns',
} as const

export type BankSummaryMessages = typeof EN
export const BANK_SUMMARY = /* @__PURE__ */ defineCopy('i18n:bank-summary', EN)
