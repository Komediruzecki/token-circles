/**
 * The transfers to check (transferLinks.ts, transferReviews.ts): why two rows were not linked on their own,
 * and why a decision on them is refused. An item keeps the reason it was made with, in the language it was
 * made in.
 */
import { defineCopy, plural } from './i18n/copy';

const EN = {
  // One item can give several, one after the other.
  ambiguous:
    'One of the rows could pair with another row too, so which pair is the move is a guess.',
  late: plural({
    one: 'The rows are more than {n} day apart, so they do not link on their own.',
    other: 'The rows are more than {n} days apart, so they do not link on their own.',
  }),
  sharedCategory:
    'The rows count as spending or income now: linking the pair takes them out of your totals.',
  // {day} as it is in Settings: 2026-10-14.
  beforeAutoLink: 'The rows are dated before {day}, the day pairs start linking on their own.',
  cardWallet:
    'The bank booked the money to one account, and another account recorded it arriving. Pick the account that got it.',
  subAccount: plural({
    one: 'This row moves money to or from a sub-account you have no account for, and no move within {n} day pairs with it. Import the statement with the move that funded it, or add an account for the sub-account.',
    other:
      'This row moves money to or from a sub-account you have no account for, and no move within {n} days pairs with it. Import the statement with the move that funded it, or add an account for the sub-account.',
  }),
  dismissedBefore:
    'You dismissed this pair earlier, and one of its rows changed since then, so it did not link on its own.',
  lookLikeOne:
    'Both rows look like one move between your accounts. Review and link them into one transfer, or keep them apart.',

  // What an API client sent. The words it has to send stay as they are.
  sendAction: 'Send action "link", "keep_apart" or "dismiss".',
  sendTo: 'Send "to" as the id of the account that got the money.',
  sendKind: 'Send kind "pair" or "card_wallet": the section to decide.',

  notFound: 'This profile has no transfer to check with id {id}.',
  notOpen: 'Transfer to check {id} is decided already.',
  rowsGone: 'A row of transfer to check {id} is no longer in the app, so it cannot be linked.',
  pickAccount:
    'Transfer to check {id} needs "to": the account the money reached, one of the two it names.',
  waiting:
    'Transfer to check {id} has one row, waiting for the move that funded it. Import the statement with that move and the import links them, or keep it apart or dismiss it.',
  notLinked: 'Transaction {id} has fewer than two sources, so there is nothing to unlink.',
  transactionNotFound: 'This profile has no transaction {id}.',

  // Why a transfer's second row can't be split off again.
  unreadable:
    'The second row of transaction {id} no longer reads as a row with the rules of today, so it cannot be split off.',
  accountGone:
    'The second row of transaction {id} names an account that is no longer in the app, so it cannot be split off.',
} as const;

export type TransferReviewMessages = typeof EN;
export const TRANSFER_REVIEW_MESSAGES = /* @__PURE__ */ defineCopy('i18n:transfer-checks', EN);
