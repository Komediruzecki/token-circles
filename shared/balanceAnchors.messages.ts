/**
 * What the balance checks say (balanceAnchors.ts): why one is refused, and what a change does to the
 * checks it reaches. {day} is a day with its year: 30 Nov 2026.
 */
import { defineCopy, plural } from './i18n/copy';

const EN = {
  date: 'Enter the day as a real date, written like 2026-10-14.',
  balance: 'Enter the balance as a number, like 1250.00.',
  holds: 'Enter the holds as an amount of 0 or more, like 25.00, or leave them blank.',
  note: 'Write the note as text.',
  // The three words are what an API client sends.
  source: 'Choose you, statement or bank_api as the source.',
  currency: 'Use a three-letter currency code, like EUR.',
  tolerance: 'Enter the tolerance as an amount of 0 or more, like 0.01, or leave it blank.',
  driftCheck: 'Turn the drift check on (1) or off (0).',
  // MAX_ANCHORS_PER_REQUEST.
  list: 'Send between 1 and 500 balances.',
  migrated: 'The opening balance is set from your starting balance and cannot be accepted.',
  dayTaken: 'This account already has a balance for that day. Change that one instead.',
  notFound: 'This account has no balance check with that id.',
  followsCheck:
    "This account's balance follows its latest balance check, so it can't be typed here. Enter today's balance instead.",
  openingTaken: 'This account already has an opening balance.',
  openingNoCheck: 'Enter a balance check first: the opening balance comes before it.',
  openingDay: 'The account has to open before its first balance check.',
  openingBalanceDay:
    'Give the balance for the opening day or a later one, up to its first balance check.',

  // Asked before a change that reaches a check. {n} are the checks besides the one named.
  changesACheck: 'This changes a balance check. Change it anyway?',
  changes: 'This changes your {day} check by {amount}. Change it anyway?',
  changesMore: plural({
    one: 'This changes your {day} check by {amount} and {n} more. Change it anyway?',
    other: 'This changes your {day} check by {amount} and {n} more. Change it anyway?',
  }),

  // Why a check can't move with the rows an import puts in.
  countStartsAgain:
    "This account's count starts again at its opening balance on {day}, so its checks can't move with rows from before. Import them with the checks kept as they are.",
  fromBank:
    "Your {day} check came from your bank, so it can't move with the rows. Import them with the check kept as it is.",
  fromStatement:
    "Your {day} check came from a statement, so it can't move with the rows. Import them with the check kept as it is.",
} as const;

export type AnchorMessages = typeof EN;
export const ANCHOR_MESSAGES = /* @__PURE__ */ defineCopy('i18n:balance-checks', EN);
