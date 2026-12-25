/**
 * Why a run of linked payments is refused, in both runtimes (schema.ts). The most one run holds is
 * MAX_RUN_LINKS there.
 */
import { defineCopy } from '../i18n/copy.ts';

const EN = {
  noLinks: 'Choose at least one payment to link.',
  tooMany: 'Link at most 1000 payments at a time.',
  badDue: 'Give each payment the date it was due.',
  badRole:
    'Say what each payment was: an installment, an extra payment, a fee, interim interest, insurance or the payout.',
  badAmount: 'Give each payment the amount that counts, 0 or more.',
  badTransaction: 'Name the transaction that paid it, or none when it was paid another way.',
  badFinder: "Say who found each payment: the app's proposal or you.",
  twice: 'That transaction is in the list twice for the same date.',
  outsideTwice: 'That date is in the list twice as paid another way.',
  chargeMissing: "That transaction isn't in this loan's profile.",
  chargeTakenByBill: 'That transaction already pays a bill.',
  chargeTakenByLoan: 'That transaction is already linked to a loan.',
  notThisLoan: 'You said that transaction is not this loan. Pick another one.',
  outsideAlready: 'That date is already marked as paid another way.',
  runMissing: 'Those payments were already taken back.',
  noPayments: 'Choose the linked payments to take back.',
  noTransactions: 'Choose the transactions that are not this loan.',
} as const;

export type LoanHistoryMessages = typeof EN;
export const LOAN_HISTORY_MESSAGES = /* @__PURE__ */ defineCopy('i18n:loan-history', EN);
