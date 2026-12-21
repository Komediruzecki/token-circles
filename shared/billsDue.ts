/**
 * What bills still ask for this month, and what they have already been paid: one reading for the
 * Bills page's "Remaining <Month>", the Budgets page's month-end forecast and Progress's budget
 * advice, in both runtimes. Dates are YYYY-MM-DD on the person's calendar (shared/billSchedule.ts).
 *
 * What it replaces: "Remaining <Month>" added up the monthly equivalent of every active bill not
 * paid up, whenever it fell due. A 310 yearly bill due on 1 January counted 25.83 in December, and
 * the same bill due on 28 December counted 25.83 as well, where the person still has 310 to pay.
 *
 * - **Left this month**: every date from the bill's next due date (nextDueDate, overdue when it is
 *   past) through the last day of the month, each at the bill's full amount. A weekly bill counts
 *   once for each of its dates left, a yearly one only in the month it falls due. A paused bill
 *   (is_active 0) asks for nothing. A date past and not paid stays left until it is paid.
 * - **Paid this month**: the bill's dates this month up to today that come before its next due
 *   date, which nextDueDate has moved past because they were paid. A bill paid this month for a
 *   date after it (rent due on the 1st, paid on the 29th before) has its paid date in this month
 *   and no such date: that payment counts once.
 *
 * Amounts are the bill's own, in the base currency: a bill has no currency field
 * (worker/src/routes/bills.ts, markPaid), so nothing here converts.
 */
import { addDays, daysInMonth } from './calendarMonths';
import { dueDatesBetween, nextDueDate } from './billSchedule';
import type { ScheduledBill } from './billSchedule';

/** What these sums read of a bill, as either runtime answers it. */
export interface DueBill extends ScheduledBill {
  amount?: unknown;
  category_id?: unknown;
}

/** Whether the bill falls due at all: a paused one (is_active 0 or false) does not. */
function active(bill: DueBill): boolean {
  return bill.is_active !== 0 && bill.is_active !== false;
}

/** One payment of the bill: its amount, never negative, 0 when it cannot be read. */
export function billAmount(bill: DueBill): number {
  const amount = Math.abs(Number(bill.amount));
  return Number.isFinite(amount) ? amount : 0;
}

/** The first and last day of the month `today` is in. */
export function monthOfDay(today: string): { start: string; end: string } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return {
    start: `${today.slice(0, 7)}-01`,
    end: `${today.slice(0, 7)}-${String(daysInMonth(year, month)).padStart(2, '0')}`,
  };
}

/**
 * The bill's dates still to pay from its next due date through `through`, oldest first: the next
 * one may be past (overdue). None for a paused bill.
 */
export function datesLeftThrough(bill: DueBill, today: string, through: string): string[] {
  if (!active(bill)) return [];
  const next = nextDueDate(bill, today);
  if (next > through) return [];
  return [next, ...dueDatesBetween(bill, addDays(next, 1), through, today)];
}

/** The bill's dates left to pay by the end of `today`'s month. */
export function datesLeftThisMonth(bill: DueBill, today: string): string[] {
  return datesLeftThrough(bill, today, monthOfDay(today).end);
}

/** How many of the bill's payments this month has had so far (see the header). */
export function paymentsThisMonth(bill: DueBill, today: string): number {
  if (!active(bill)) return 0;
  const { start } = monthOfDay(today);
  const next = nextDueDate(bill, today);
  const paid = dueDatesBetween(bill, start, today, today).filter((date) => date < next).length;
  if (paid > 0) return paid;
  const last = typeof bill.last_paid_date === 'string' ? bill.last_paid_date.slice(0, 10) : '';
  return last >= start && last <= today ? 1 : 0;
}

/** What the bills still ask for this month, and how many payments that is. */
export interface LeftThisMonth {
  amount: number;
  /** One per date left: a weekly bill with three dates left counts three. */
  payments: number;
  /** The bills with a date left, each once. */
  bills: number;
  /** Payments this month already made (paymentsThisMonth), over every bill. */
  paid: number;
}

/** "Remaining <Month>" on the Bills page: every date left this month, at its full amount. */
export function leftThisMonth(bills: readonly DueBill[], today: string): LeftThisMonth {
  const sum: LeftThisMonth = { amount: 0, payments: 0, bills: 0, paid: 0 };
  for (const bill of bills) {
    const left = datesLeftThisMonth(bill, today).length;
    sum.amount += left * billAmount(bill);
    sum.payments += left;
    if (left > 0) sum.bills += 1;
    sum.paid += paymentsThisMonth(bill, today);
  }
  return sum;
}

/** A category's bills in `today`'s month: what is still due, and what they have been paid. */
export interface CategoryBills {
  left: number;
  paid: number;
}

/** The bills of each category (by category_id) this month; a bill with no category is left out. */
export function billsByCategory(
  bills: readonly DueBill[],
  today: string
): Map<number, CategoryBills> {
  const out = new Map<number, CategoryBills>();
  for (const bill of bills) {
    const id = Number(bill.category_id);
    if (!Number.isInteger(id) || id <= 0) continue;
    const amount = billAmount(bill);
    const left = datesLeftThisMonth(bill, today).length * amount;
    const paid = paymentsThisMonth(bill, today) * amount;
    if (left === 0 && paid === 0) continue;
    const held = out.get(id) ?? { left: 0, paid: 0 };
    held.left += left;
    held.paid += paid;
    out.set(id, held);
  }
  return out;
}
