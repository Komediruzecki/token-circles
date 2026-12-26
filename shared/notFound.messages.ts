/**
 * What both runtimes answer for a row that isn't there: deleted meanwhile, on another device or by another
 * member of the household, or never the asking profile's.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  // Where the answer doesn't say what.
  any: 'Not found',

  account: 'Account not found',
  balanceHistory: 'Balance history not found',
  bill: 'Bill not found',
  budget: 'Budget not found',
  category: 'Category not found',
  categoryMapping: 'Category mapping not found',
  extraPayment: 'Extra payment not found',
  fee: 'Fee not found',
  file: 'File not found',
  goal: 'Goal not found',
  holding: 'Holding not found',
  household: 'Household not found',
  housingExpense: 'Housing expense not found',
  import: 'Import not found',
  insurancePolicy: 'Insurance policy not found',
  invite: 'Invite not found',
  loan: 'Loan not found',
  member: 'Member not found',
  pendingInvite: 'Pending invite not found',
  person: 'Person not found',
  profile: 'Profile not found',
  ratePeriod: 'Rate period not found',
  receipt: 'Receipt not found',
  receiptFile: 'Receipt file not found',
  recurringTransaction: 'Recurring transaction not found',
  report: 'Report not found',
  retirementGoal: 'Retirement goal not found',
  rule: 'Rule not found',
  session: 'Session not found',
  tag: 'Tag not found',
  targetPerson: 'Target person not found',
  transaction: 'Transaction not found',
  transfer: 'Cross-profile transfer not found',
  user: 'User not found',
} as const;

export type NotFoundMessages = typeof EN;
export const NOT_FOUND = /* @__PURE__ */ defineCopy('i18n:not-found', EN);
