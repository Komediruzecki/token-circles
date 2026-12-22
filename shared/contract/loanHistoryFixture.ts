/**
 * The test loan of the approved design (audit 6.0.1, section 6, loan-match.ts), built for any
 * "today", for the matcher's unit tests and the loan history contract scenario. Invented bank,
 * texts and amounts.
 *
 * A bank-exact loan of 25,000 over 84 months, with two rate changes and one extra payment that
 * lowers the installment, and 43 installments due by today. Its charges: one split installment
 * (two charges six days apart), one paid with the next (one charge for two), one late with default
 * interest, one kept as a transfer, the extra payment and its fee. Beside them, a rent of a similar
 * amount and a second loan at the same bank, whose text differs only in its contract mark.
 *
 * Test-only, like the rest of shared/contract: the app never imports it.
 */
import { addCalendarMonths, addDays, weekdayOf } from '../calendarMonths';
import { amortizeLoan, roundToCent } from '../loanSchedule';
import type { LoanInput } from '../loanSchedule';

/** What a charge really was: the installment months it paid, or another loan, rent, extra, fee. */
export type Truth = { months: number[] } | { other: 'extra' | 'fee' | 'rent' | 'other loan' };

export interface FixtureCharge {
  date: string;
  amount: number;
  description: string;
  type: 'expense' | 'transfer';
  truth: Truth;
}

/** The bank's text of the loan's installments. */
export const LOAN_TEXT = 'BANKA PRIMJER KREDIT TEST-A';

/** A weekend day moved to the Monday after, as a bank books it. */
function business(date: string): string {
  let day = date;
  while (weekdayOf(day) === 0 || weekdayOf(day) === 6) day = addDays(day, 1);
  return day;
}

/**
 * The bank's loan for `today`, its first payment on `day` of the month 42 or 43 months back, so
 * that 43 installments are due by today; and how a person might have entered it.
 */
export function auditLoan(today: string, day = 5) {
  const thisMonth = addCalendarMonths(`${today.slice(0, 7)}-01`, 0, day);
  const firstDue = addCalendarMonths(thisMonth, thisMonth <= today ? -42 : -43, day);
  const extraDay = addDays(addCalendarMonths(firstDue, 15, day), 11);
  const bank: LoanInput = {
    principal: 25000,
    interest_rate: 3.9,
    start_date: firstDue,
    term_months: 84,
    repayment_type: 'annuity',
    bank_rounding: 1,
    interest_method: 'proportional',
    payout_date: addDays(addCalendarMonths(firstDue, -1, day), 7),
    rate_periods: [
      { rate: 4.7, start_month: 14, end_month: 31 },
      { rate: 4.2, start_month: 32 },
    ],
    prepayments: [{ month: 16, amount: 2000, mode: 'lower', paid_on: extraDay }],
  };
  const plan = amortizeLoan(bank);
  const due = plan.rows.filter((row) => row.date <= today);
  const charges: FixtureCharge[] = [];
  const add = (
    date: string,
    amount: number,
    description: string,
    truth: Truth,
    type: FixtureCharge['type'] = 'expense'
  ) => charges.push({ date, amount: roundToCent(amount), description, type, truth });
  due.forEach((row, i) => {
    const { month, payment } = row;
    const date = business(row.date);
    if (month === 8) {
      // Two charges for one installment.
      add(date, payment / 2, LOAN_TEXT, { months: [8] });
      add(addDays(date, 6), payment - roundToCent(payment / 2), LOAN_TEXT, { months: [8] });
    } else if (month === 20) {
      // Paid with the next one.
    } else if (month === 21) {
      add(date, due[i - 1]!.payment + payment, LOAN_TEXT, { months: [20, 21] });
    } else if (month === 25) {
      // Late, with default interest.
      add(addDays(date, 13), payment + 1.37, LOAN_TEXT, { months: [25] });
    } else if (month === 28) {
      add(date, payment, LOAN_TEXT, { months: [28] }, 'transfer');
    } else {
      add(date, payment, LOAN_TEXT, { months: [month] });
    }
  });
  add(extraDay, 2000, 'BANKA PRIMJER PRIJEVREMENA OTPLATA TEST-A', { other: 'extra' });
  add(extraDay, 20, 'BANKA PRIMJER NAKNADA TEST-A', { other: 'fee' });
  const otherFirst = addDays(addCalendarMonths(firstDue, 2, day), -2);
  for (let i = 0; i < 40; i++) {
    const date = business(addCalendarMonths(otherFirst, i));
    if (date <= today) add(date, 189.4, 'BANKA PRIMJER KREDIT TEST-B', { other: 'other loan' });
  }
  const rentFirst = addCalendarMonths(firstDue, 0, 1);
  for (let i = 0; i < 43; i++) {
    const date = business(addCalendarMonths(rentFirst, i, 1));
    if (date <= today) add(date, 340, 'STAN PRIMJER NAJAM', { other: 'rent' });
  }
  charges.sort(
    (a, b) => a.date.localeCompare(b.date) || a.description.localeCompare(b.description)
  );

  const last = due[due.length - 1]!;
  /** The four ways a person enters it (audit 6.0.1, section 6, the table). */
  const entered: Record<'exact' | 'today rate' | 'first rate' | 'from balance', LoanInput> = {
    exact: bank,
    'today rate': { ...bank, interest_rate: 4.2, rate_periods: [], prepayments: [] },
    'first rate': { ...bank, rate_periods: [], prepayments: [] },
    'from balance': {
      principal: last.balance,
      interest_rate: 4.2,
      start_date: addCalendarMonths(last.date, 1, day),
      term_months: 84 - due.length,
      bank_rounding: 1,
      repayment_type: 'annuity',
    },
  };
  return { bank, plan, due, charges, entered, firstDue };
}

/** The installment months a charge really paid, or none. */
export function monthsOf(truth: Truth): number[] {
  return 'months' in truth ? truth.months : [];
}
