/**
 * The card an import leaves at the top of the page (ImportAfter.tsx): what to look at next, the
 * balances it changed (ImportBalances.tsx), and what its review taught (TaughtRows.tsx).
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  moves: 'Moves between your accounts',
  review: plural({ one: 'Review {n} transfer', other: 'Review {n} transfers' }),
  keptEdits: 'Changed in your sheet, not here',
  lookAlike: 'Possible duplicates',

  needsCategory: 'Needs a category',
  withoutCategory: plural({
    one: '{n} row came in without one.',
    other: '{n} rows came in without one.',
  }),
  showThem: 'Show in Transactions',

  notNamed: 'Not named yet',
  openPeople: 'Open Who owes whom',

  waiting: 'Waiting at a balance check',
  waitingAbout: 'About rows waiting at a check',
  waitingInfo:
    "Importing them would change the check, so they stay out until you choose. Pick what your bank shows now: one figure keeps the check, the other moves it with the rows. Same payment skips a row the app has already. Skip keeps a row out of later imports as well. They also wait in the account's Balance check on Accounts.",
  noneWaiting: 'Nothing from this import waits at a check now.',

  // A category set apart in the import whose switch is still off. {name} is the category.
  loan: 'Money lent or borrowed',
  excluded: 'Excluded from totals',
  loanOn:
    'Holds money lent or borrowed is on for {name}. Its rows stay out of your totals and charts and appear in Who owes whom.',
  excludedOn:
    'Exclude from totals & charts is on for {name}. Its rows are out of your totals and charts.',

  balances: 'Balances today',
  accountsChanged: plural({ one: '{n} account changed.', other: '{n} accounts changed.' }),
  showBalances: 'Show balances',
  hideBalances: 'Hide balances',
  setBalance: "Not what your bank shows? Set today's balance",
  bankShows: 'What {account} shows at your bank today',
  // {example} is a number, 1240.50.
  balanceUnread: 'Type the balance as a number, like {example}.',
  balanceSet: '{account} reads {amount} today.',
  balanceNotSet: "Couldn't set the balance. Try again.",

  subscriptions: 'Subscriptions',
  scan: 'Scan for subscriptions',

  // The Google Sheet it read, to keep. A sentence on the rows left out follows either of the first two.
  sheet: 'Google Sheet',
  syncAbout: 'About Sync',
  syncInfo: "Sync brings in every row of the sheet that isn't in Token Circles yet.",
  keepSheet: 'Keep it in Connected sources.',
  sheetKept: '"{name}" is in Connected sources below.',
  leftOut: plural({
    one: 'Its first Sync brings in the one row this import left out.',
    other: 'Its first Sync brings in the {n} rows this import left out.',
  }),
  sheetName: 'Name for the sheet',
  sheetNameHint: 'Name (optional)',
  saveSheet: 'Save sheet',
  saving: 'Saving…',

  // What the review taught. {names} are words and payees, or categories the rows moved from.
  word: '“{word}”',
  andMore: plural({ other: '{names} and {n} more' }),
  notRemembered: plural({
    one: '{names} wasn’t remembered',
    other: '{names} weren’t remembered',
  }),
  remembered: 'Remembered {names}',
  forgot: 'Forgot {names}',
  moved: plural({ one: 'Moved {n} row from {names}', other: 'Moved {n} rows from {names}' }),
  movedBack: plural({ one: '{n} row back under {names}', other: '{n} rows back under {names}' }),
  other: 'Other',
  undo: 'Undo',
  undoRemembering: 'Undo remembering {names}',
  undoMoving: plural({ one: 'Undo moving {n} row', other: 'Undo moving {n} rows' }),
  teachUnreached: 'Couldn’t reach your data. Try again.',
} as const

export type ImportAfterMessages = typeof EN
export const IMPORT_AFTER = /* @__PURE__ */ defineCopy('i18n:import-after', EN)
