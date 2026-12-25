/**
 * What an import says of a row's cells, and of a value set to Account that names a category
 * (importRowChecks.ts, importDate.ts, importNumber.ts), in both runtimes. The keys that end in Done are
 * said after the import, those with Bare of rows without a category, and those with Many of several
 * names.
 */
import { defineCopy, plural, select } from './i18n/copy';

const EN = {
  startingBalanceKept:
    '{name} already has a starting balance or transactions, so the starting balance of {amount} in this import was not applied to it.',

  noDate:
    "No date in this row, so it was imported with today's date. Open the transaction to set the real one.",
  dateNotRead:
    'Could not read the date "{date}", so the row imports with today\'s date. Fix the date in the sheet, or open the transaction to set it.',
  // {fields}: the names of the columns, as the API has them.
  numbersNotRead: 'Could not read {fields}. Check the number format.',
  threeDigits:
    '{field} "{written}" has three digits after the separator, so it was read as a decimal. If your sheet meant thousands, fix the row before importing.',
  rounded: '{field} "{written}" has more than two decimals, so it was rounded to cents.',

  // A value set to Account that rows with a Means of Payment use as their category.
  cameOff: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it will come off {paid} in the {name} category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they will come off {paid} in the {name} category.',
  }),
  cameOffDone: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it came off {paid} in the {name} category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they came off {paid} in the {name} category.',
  }),
  cameOffBare: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it will come off {paid} with no category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they will come off {paid} with no category.',
  }),
  cameOffBareDone: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it came off {paid} with no category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they came off {paid} with no category.',
  }),
  wentInto: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it will go into {paid} in the {name} category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they will go into {paid} in the {name} category.',
  }),
  wentIntoDone: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it went into {paid} in the {name} category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they went into {paid} in the {name} category.',
  }),
  wentIntoBare: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it will go into {paid} with no category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they will go into {paid} with no category.',
  }),
  wentIntoBareDone: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it went into {paid} with no category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they went into {paid} with no category.',
  }),
  bookedTo: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it will be booked to {paid} in the {name} category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they will be booked to {paid} in the {name} category.',
  }),
  bookedToDone: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it was booked to {paid} in the {name} category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they were booked to {paid} in the {name} category.',
  }),
  bookedToBare: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it will be booked to {paid} with no category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they will be booked to {paid} with no category.',
  }),
  bookedToBareDone: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment, so it was booked to {paid} with no category.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment, so they were booked to {paid} with no category.',
  }),
  markedAsAccount: plural({
    one: '"{name}" is set to Account in the mapping step, but its row has {paid} as its Means of Payment.',
    other:
      '"{name}" is set to Account in the mapping step, but its {n} rows have {paid} as their Means of Payment.',
  }),
  noAccount: plural({
    one: '{others} is not an account, so it will be left with no account, in the {name} category.',
    other:
      '{others} is not an account, so they will be left with no account, in the {name} category.',
  }),
  noAccountDone: plural({
    one: '{others} is not an account, so it was left with no account, in the {name} category.',
    other: '{others} is not an account, so they were left with no account, in the {name} category.',
  }),
  noAccountBare: plural({
    one: '{others} is not an account, so it will be left with no account and no category.',
    other: '{others} is not an account, so they will be left with no account and no category.',
  }),
  noAccountBareDone: plural({
    one: '{others} is not an account, so it was left with no account and no category.',
    other: '{others} is not an account, so they were left with no account and no category.',
  }),
  noAccountMany: plural({
    one: '{others} are not accounts, so it will be left with no account, in the {name} category.',
    other:
      '{others} are not accounts, so they will be left with no account, in the {name} category.',
  }),
  noAccountManyDone: plural({
    one: '{others} are not accounts, so it was left with no account, in the {name} category.',
    other: '{others} are not accounts, so they were left with no account, in the {name} category.',
  }),
  noAccountManyBare: plural({
    one: '{others} are not accounts, so it will be left with no account and no category.',
    other: '{others} are not accounts, so they will be left with no account and no category.',
  }),
  noAccountManyBareDone: plural({
    one: '{others} are not accounts, so it was left with no account and no category.',
    other: '{others} are not accounts, so they were left with no account and no category.',
  }),
  someBooked: select({
    one: 'The rows with {paid} will be booked to it, and the rest will be left with no account because {others} is not an account.',
    many: 'The rows with {paid} will be booked to it, and the rest will be left with no account because {others} are not accounts.',
  }),
  someBookedDone: select({
    one: 'The rows with {paid} were booked to it, and the rest were left with no account because {others} is not an account.',
    many: 'The rows with {paid} were booked to it, and the rest were left with no account because {others} are not accounts.',
  }),
  someBookedMany: select({
    one: 'The rows with {paid} will be booked to those accounts, and the rest will be left with no account because {others} is not an account.',
    many: 'The rows with {paid} will be booked to those accounts, and the rest will be left with no account because {others} are not accounts.',
  }),
  someBookedManyDone: select({
    one: 'The rows with {paid} were booked to those accounts, and the rest were left with no account because {others} is not an account.',
    many: 'The rows with {paid} were booked to those accounts, and the rest were left with no account because {others} are not accounts.',
  }),
  allInCategory: 'All of them will be in the {name} category.',
  allInCategoryDone: 'All of them are in the {name} category.',
  noneInCategory: 'None of them has a category.',
  setItTo: select({
    income: 'Set {name} to Income.',
    both: 'Set {name} to Expense or Income.',
    expense: 'Set {name} to Expense.',
  }),
  makeItATransfer: plural({
    one: "To move the money into {name} instead, change this row's Type to Transfer before you import.",
    other:
      "To move the money into {name} instead, change these rows' Type to Transfer before you import.",
  }),
  makeItATransferDone: plural({
    one: "To move the money into {name} instead, delete this import under Recent Imports, change this row's Type to Transfer, and import again.",
    other:
      "To move the money into {name} instead, delete this import under Recent Imports, change these rows' Type to Transfer, and import again.",
  }),
} as const;

export type ImportRowChecksMessages = typeof EN;
export const IMPORT_ROWS = /* @__PURE__ */ defineCopy('i18n:import-rows', EN);
