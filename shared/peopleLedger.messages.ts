/**
 * Why a person or a loan row was not saved, and what a row says of the loan it belongs to
 * (peopleLedger.ts). The Worker and the storage in the browser refuse in these words.
 */
import { defineCopy, select } from './i18n/copy';

const EN = {
  name: 'Give the person a name.',
  // PERSON_NAME_MAX and PERSON_NOTE_MAX.
  nameLength: 'Keep the name to 120 characters or fewer.',
  note: 'Keep the note to 500 characters or fewer.',
  nameTaken: 'You already have someone called "{name}". Choose another name.',
  linkedProfile: 'Choose a profile you can access, or leave it blank.',
  linkedProfileTaken: 'Another person is already linked to that profile.',
  inUse: 'This person still has loan rows. Move, merge, or delete those rows first.',
  person: 'Choose a person from the list, or leave it blank.',
  mergeTarget: 'Choose another person to merge into.',
  mergeSame: 'Choose a different person to merge into.',

  // The three roles a loan row can have. The refusals after them name them the same way.
  role: select({ lent: 'Lent', borrowed: 'Borrowed', repaid: 'Repaid' }),
  loanRole: 'Choose Lent, Borrowed, or Repaid, or leave it blank.',
  personNeedsLoanCategory: 'Only rows in a loan category can name a person.',
  loanRoleNeedsLoanCategory: 'Only rows in a loan category can carry a loan role.',
  lentNeedsExpense: 'Lent can only be used on money out (an expense).',
  borrowedNeedsIncome: 'Borrowed can only be used on money in (income).',
  repaidNeedsFlow: 'Repaid can only be used on money out or money in.',

  // Under a row whose role doesn't fit what was open before it. {day} is a day: 3 Dec.
  repaidNothingOpen: 'Repaid, but nothing was open with {name} on {day}.',
  repaidYouOwed: 'Repaid, but you owed {name} on {day}.',
  repaidTheyOwed: 'Repaid, but {name} owed you on {day}.',
  lentMoneyIn: 'Lent is for money out, not money in.',
  lentYouOwed: 'Lent, but you owed {name} on {day}.',
  borrowedMoneyOut: 'Borrowed is for money in, not money out.',
  borrowedTheyOwed: 'Borrowed, but {name} owed you on {day}.',

  // What is open with a person.
  owesYou: '{name} owes you {amount}',
  youOwe: 'You owe {name} {amount}',
  settledWith: 'Settled with {name}',

  // In the place of a name: a person, a profile, and the loan rows that name nobody.
  thisPerson: 'this person',
  profileNumber: 'Profile #{id}',
  notNamed: 'Not named yet',
} as const;

export type PersonMessages = typeof EN;
export const PERSON_MESSAGES = /* @__PURE__ */ defineCopy('i18n:people-ledger', EN);
