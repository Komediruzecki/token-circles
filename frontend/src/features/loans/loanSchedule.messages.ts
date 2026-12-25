/**
 * Month by month: LoanSchedule.tsx. The file it writes keeps its English column names, whatever the
 * app's language.
 */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  noPayments: 'This loan has no payments to show.',
  payments: 'Payments',
  lastPayment: 'Last payment',
  interestInAll: 'Interest in all',
  ofItInterim: '{amount} of it interim',
  download: 'Download CSV',
  asTheBank: 'Rounded as the bank does',
  asTheBankAbout: "How the bank's rounding is followed",
  asTheBankInfo:
    'Worked out as the bank\'s plan is: the rate cut to 8 decimals, every amount to the cent. The "i" beside a rate change or an extra payment shows how the rest was worked out again.',
  neverRepaid:
    'From payment {n} the installment no longer covers the interest, so this loan is never repaid. The table stops there.',

  // The table.
  scheduleFor: 'Schedule for {loan}',
  due: 'Due',
  paid: 'Paid',
  installment: 'Installment',
  interest: 'Interest',
  principal: 'Principal',
  extra: 'Extra',
  balance: 'Balance',
  rate: 'Rate',
  note: 'Note',
  interim: 'Interim interest',
  interimAbout: 'What the interim interest is',
  extraAbout: 'What the extra payment with payment {n} did',
  rateAbout: 'What the rate change with payment {n} did',

  // A Paid cell, and what a screen reader says of it.
  notLinked: 'No payment linked',
  anotherWay: 'Another way',
  paidOn: 'Paid on {day}, due {due}',
  paidAnotherWay: 'Paid another way, due {due}',
  interimPaidOn: 'Interim interest, paid on {day}',
  interimPaidAnotherWay: 'Interim interest, paid another way',
} as const

export type LoanScheduleMessages = typeof EN
export const LOAN_SCHEDULE = /* @__PURE__ */ defineCopy('i18n:loan-schedule', EN)
