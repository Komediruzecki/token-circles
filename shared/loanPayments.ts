/**
 * A loan's payment as the bank takes it: a bill that names the loan (bills.loan_id, migration
 * 0057), whose paid occurrences are its bill_payments rows. One set of rules for the Loans page,
 * the binding flows and the contract scenarios, so both runtimes' answers read the same way.
 *
 * - The bank's amount is what its latest linked charge took, else the bill's amount. The bank's
 *   day is the bill's due day: its day of the month, else its first due date's.
 * - The schedule's payment is the one the loan's schedule expects next (shared/loanSchedule.ts
 *   loanStatus monthly_payment); its day is the day of the loan's start date, the first payment's.
 * - The two amounts differ when they are more than 1% of the schedule's apart; the two days differ
 *   when they are not the same day of the month.
 * - Paid this month: a payment whose date it covers falls in today's calendar month.
 * - A new loan payment's first due date is the payment's day nearest the earliest charge seen, so
 *   every charge found from then on falls near one of its dates (shared/billSchedule.ts
 *   occurrenceNear skips dates before a bill's first).
 *
 * Pure: no clock and no time zone. Dates are YYYY-MM-DD.
 */
import { chargeWindowDays } from './billSchedule';
import { addCalendarMonths, addDays, daysInMonth } from './calendarMonths';

/** How far apart the bank's amount and the schedule's may be, as a share of the schedule's. */
export const AMOUNT_TOLERANCE = 0.01;

const DATE = /^(\d{4})-(\d{2})-(\d{2})/;

/** A bill as these rules read it. */
export interface LoanPaymentBill {
  id: number;
  loan_id?: number | null;
  amount: number;
  due_date?: string | null;
  day_of_month?: number | null;
  is_active?: number | boolean | null;
}

/** A paid occurrence as GET /api/bills/:id/payments lists it. */
export interface LoanPaymentRow {
  occurrence: string;
  paid_date: string;
  amount: number;
  kind: string;
  transaction_id: number | null;
}

/** The day of the month of `date`, or null when it cannot be read. */
export function dayOfDate(date: string | null | undefined): number | null {
  const match = DATE.exec(date ?? '');
  if (!match) return null;
  const day = Number(match[3]);
  return day >= 1 && day <= 31 ? day : null;
}

/** "1st", "2nd", "3rd", "4th", "11th", "21st", "22nd", "31st". */
export function dayOrdinal(day: number): string {
  const tens = day % 100;
  if (tens >= 11 && tens <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

/**
 * The bill that pays `loanId`, among `bills`: an active one first, then the lowest id. Null when
 * no bill names the loan.
 */
export function paymentBillOf<T extends LoanPaymentBill>(
  bills: readonly T[],
  loanId: number
): T | null {
  const bound = bills.filter((bill) => bill.loan_id != null && Number(bill.loan_id) === loanId);
  const active = (bill: T) => bill.is_active !== 0 && bill.is_active !== false;
  bound.sort((a, b) => Number(active(b)) - Number(active(a)) || a.id - b.id);
  return bound[0] ?? null;
}

/**
 * The day the bank takes the bill on: its due date's day, as the bill's schedule reads it
 * (billSchedule.ts billDay), so an edit of the due date moves it. The day of the month counts only
 * where a short month clamped the due date: on 28 February or 30 November, a bill set up for the
 * 31st keeps the 31st. Else the day of the month, else null.
 */
export function bankDayOf(bill: Pick<LoanPaymentBill, 'due_date' | 'day_of_month'>): number | null {
  const kept = Number(bill.day_of_month);
  const keptDay = bill.day_of_month != null && Number.isInteger(kept) && kept >= 1 && kept <= 31;
  const match = DATE.exec(bill.due_date ?? '');
  const due = dayOfDate(bill.due_date);
  if (match && due !== null) {
    const monthEnd = daysInMonth(Number(match[1]), Number(match[2]));
    return due === monthEnd && keptDay && kept > due ? kept : due;
  }
  return keptDay ? kept : null;
}

/**
 * The day the bank takes the payment on, from the charges linked to the bill: the day of the month
 * most of them were paid on, the latest's on a tie. A bill converted into a loan payment keeps its
 * own day when it has payments (billConversion), so a mortgage due the 1st that the bank charges
 * on the 3rd says the 3rd here. With no linked charge (none yet, or paid outside the app only),
 * the bill's day (bankDayOf).
 */
export function bankDayFrom(
  bill: Pick<LoanPaymentBill, 'due_date' | 'day_of_month'>,
  payments: readonly LoanPaymentRow[]
): number | null {
  const days = payments
    .filter((p) => p.transaction_id != null)
    .sort(
      (a, b) => a.paid_date.localeCompare(b.paid_date) || a.occurrence.localeCompare(b.occurrence)
    )
    .map((p) => dayOfDate(p.paid_date))
    .filter((day): day is number => day !== null);
  return days.length > 0 ? mostCommon(days) : bankDayOf(bill);
}

/** What the bank takes: its latest linked charge's amount, else the bill's amount. */
export function bankAmountOf(bill: LoanPaymentBill, payments: readonly LoanPaymentRow[]): number {
  const linked = payments
    .filter((p) => p.transaction_id != null && Number(p.amount) > 0)
    .sort(
      (a, b) => b.occurrence.localeCompare(a.occurrence) || b.paid_date.localeCompare(a.paid_date)
    );
  return linked.length > 0 ? Number(linked[0]!.amount) : Number(bill.amount);
}

/** The payment covering a date in today's month, the latest first, or null. */
export function paidThisMonth(
  payments: readonly LoanPaymentRow[],
  today: string
): LoanPaymentRow | null {
  const month = today.slice(0, 7);
  const covering = payments
    .filter((p) => p.occurrence.slice(0, 7) === month)
    .sort((a, b) => b.paid_date.localeCompare(a.paid_date));
  return covering[0] ?? null;
}

/** The bank's payment against the schedule's. */
export interface ScheduleCheck {
  bankAmount: number;
  scheduleAmount: number;
  /** More than AMOUNT_TOLERANCE of the schedule's apart. False when either is unknown or zero. */
  amountDiffers: boolean;
  bankDay: number | null;
  scheduleDay: number | null;
  /** Not the same day of the month. False when either is unknown. */
  dayDiffers: boolean;
}

/**
 * The bank's amount and day against the schedule's: `scheduleAmount` is the payment the schedule
 * expects (0 once the loan is repaid), `startDate` the loan's first payment's date.
 */
export function checkAgainstSchedule(
  bank: { amount: number; day: number | null },
  schedule: { amount: number; startDate: string | null | undefined }
): ScheduleCheck {
  const bankAmount = Number(bank.amount);
  const scheduleAmount = Number(schedule.amount);
  const comparable = bankAmount > 0 && scheduleAmount > 0;
  // In cents, so 646.40 against 640.00 is 6.40 apart, not 6.3999...
  const apart = Math.abs(Math.round(bankAmount * 100) - Math.round(scheduleAmount * 100));
  const scheduleDay = dayOfDate(schedule.startDate);
  return {
    bankAmount,
    scheduleAmount,
    amountDiffers: comparable && apart > Math.round(scheduleAmount * 100) * AMOUNT_TOLERANCE,
    bankDay: bank.day,
    scheduleDay,
    dayDiffers: bank.day !== null && scheduleDay !== null && bank.day !== scheduleDay,
  };
}

/**
 * The loan's start date moved to `day` of the same month ("Use the 10th"), or to that month's last
 * day when it is shorter. '' when `startDate` cannot be read. Only the day changes: the first
 * payment's month, and so every month of the schedule, stays.
 */
export function startDateOnDay(startDate: string, day: number): string {
  const match = DATE.exec(startDate);
  if (!match || !Number.isInteger(day) || day < 1 || day > 31) return '';
  const [year, month] = [Number(match[1]), Number(match[2])];
  const landed = Math.min(day, daysInMonth(year, month));
  return `${match[1]}-${match[2]}-${String(landed).padStart(2, '0')}`;
}

/**
 * A new loan payment's first due date: `day` of the latest month that has that day and falls no
 * later than a monthly bill's charge window after `earliest`, the earliest charge seen, so Mark
 * paid can place that charge (billSchedule.ts occurrenceNear). A month that lacks the day is
 * passed over: a first due date clamped to 28 February would make the 28th the bill's day, where
 * the bank takes the 31st. '' when `earliest` cannot be read.
 */
export function firstDueDate(earliest: string, day: number): string {
  if (!DATE.test(earliest) || !Number.isInteger(day) || day < 1 || day > 31) return '';
  const date = earliest.slice(0, 10);
  const latest = addDays(date, chargeWindowDays({ frequency: 'monthly' }));
  for (const months of [1, 0, -1, -2]) {
    const candidate = addCalendarMonths(date, months, day);
    if (candidate === '' || Number(candidate.slice(8, 10)) !== day) continue;
    if (candidate <= latest) return candidate;
  }
  return '';
}

/** A charge the bank took for a loan, as the binding's shape and conversion read it. */
export interface ShapeCharge {
  id: number;
  date: string;
  /** What it took, a positive amount. */
  amount: number;
  account_id?: number | null;
}

/** The most common of `values`; on a tie, the one that comes last (the latest charge's). */
function mostCommon(values: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = values[values.length - 1]!;
  for (const value of values) if ((counts.get(value) ?? 0) > (counts.get(best) ?? 0)) best = value;
  return best;
}

/**
 * What the bank takes, as most of the charges show it: the amount (to the cent) and the day of the
 * month most of them have, the latest charge's on a tie. A one-off extra payment in a selection
 * neither sets the bill's amount nor its day.
 */
export function paymentShapeOf(charges: readonly ShapeCharge[]): { amount: number; day: number } {
  const oldestFirst = [...charges].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const cents = mostCommon(oldestFirst.map((c) => Math.round(c.amount * 100)));
  return {
    amount: cents / 100,
    day: mostCommon(oldestFirst.map((c) => Number(c.date.slice(8, 10)))),
  };
}

/**
 * The edit that makes `bill` the payment of loan `loanId`, as `charges` (oldest first) show it:
 * the loan, type 'bill', the amount most charges show and the latest charge's account. The payee
 * words are set only on a bill that has learned none: a learned pattern already finds its charges.
 *
 * A bill with no payments yet takes the charges' day too (its first due date moves to that day of
 * its own month). A bill that has payments keeps its day: each payment is filed under one of its
 * dates, and moving the day would leave them under dates the bill no longer has, so one date reads
 * paid and missed at once and a month can hold two payments. A charge a few days off the bill's
 * date still falls near that date, within the charge window, so it links under it.
 */
export function billConversion(
  bill: { due_date?: string | null; payee_pattern?: string | null },
  loanId: number,
  charges: readonly ShapeCharge[],
  payee: string | null | undefined,
  hasPayments: boolean
): Record<string, unknown> {
  const edit: Record<string, unknown> = { loan_id: loanId, type: 'bill' };
  const latest = charges[charges.length - 1];
  if (!latest) return edit;
  const shape = paymentShapeOf(charges);
  edit.amount = shape.amount;
  if (!hasPayments) edit.day_of_month = shape.day;
  if (!hasPayments && bill.due_date) {
    const moved = startDateOnDay(bill.due_date, shape.day);
    if (moved) edit.due_date = moved;
  }
  if ((latest.account_id ?? null) !== null) edit.account_id = latest.account_id;
  if (payee && !bill.payee_pattern) edit.payee_pattern = payee;
  return edit;
}
