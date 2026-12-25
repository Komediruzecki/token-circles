/**
 * Rows an import holds at a balance check (checkedPeriod.ts, waitingQuestion.ts): why one waits, how many
 * do, and what a decision on them is refused with. {day} is the check's day: 14 Oct 2026.
 */
import { defineCopy, plural } from './i18n/copy';

const EN = {
  // What an API client sent. The words it has to send stay as they are.
  choose: 'Name the rows by id, or give an account_id, with an as_of_date for one check.',
  // MAX_CHECKED_PERIOD_IDS.
  ids: 'Send between 1 and 5000 ids, each a whole number.',
  account: 'Give the account as its id, a whole number.',
  asOfDate: 'Give the check day as a real date, written like 2026-10-14, with its account_id.',
  check: "Send check as 'keep' or 'move', or leave it out to keep the checks.",
  notFound: 'No row waits at a balance check with id {id}.',
  notOpen: 'Row {id} no longer waits at a balance check.',
  decideHere:
    'This row waits at a balance check: choose Import anyway or Skip for it, not a transfer decision.',

  // Why a row waits.
  insideACheck: 'This row is dated inside a balance check, so importing it would change it.',
  inside: 'This row is dated inside your {day} check, so importing it would change that check.',
  insideOn:
    'This row is dated inside your {day} check on {account}, so importing it would change that check.',

  // How many wait at a check.
  wait: plural({
    one: '{n} row waits at your {day} check.',
    other: '{n} rows wait at your {day} check.',
  }),
  waitOn: plural({
    one: '{n} row waits at your {day} check on {account}.',
    other: '{n} rows wait at your {day} check on {account}.',
  }),

  // Before an import, and what each screen calls a row.
  rowsWill: plural({
    one: '{n} row will wait at your {day} check, for you to import or skip.',
    other: '{n} rows will wait at your {day} check, for you to import or skip.',
  }),
  rowsWillOn: plural({
    one: '{n} row will wait at your {day} check on {account}, for you to import or skip.',
    other: '{n} rows will wait at your {day} check on {account}, for you to import or skip.',
  }),
  entriesWill: plural({
    one: '{n} entry will wait at your {day} check, for you to import or skip.',
    other: '{n} entries will wait at your {day} check, for you to import or skip.',
  }),
  entriesWillOn: plural({
    one: '{n} entry will wait at your {day} check on {account}, for you to import or skip.',
    other: '{n} entries will wait at your {day} check on {account}, for you to import or skip.',
  }),
  transactionsWill: plural({
    one: '{n} transaction will wait at your {day} check, for you to import or skip.',
    other: '{n} transactions will wait at your {day} check, for you to import or skip.',
  }),
  transactionsWillOn: plural({
    one: '{n} transaction will wait at your {day} check on {account}, for you to import or skip.',
    other:
      '{n} transactions will wait at your {day} check on {account}, for you to import or skip.',
  }),

  // The question over the rows, and what the answer does to a check. {day}: 12 Oct, or 21 Dec 2025.
  askCash: 'How much is in it now?',
  askBank: 'What does your bank show now?',
  moves: '{day} check {from} → {to}',
  stays: '{day} check stays {amount}',
} as const;

export type CheckedPeriodMessages = typeof EN;
export const CHECKED_PERIOD_MESSAGES = /* @__PURE__ */ defineCopy('i18n:checked-period', EN);
