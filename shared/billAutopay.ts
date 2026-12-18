/**
 * Autopay records the payment (decision D4): a bill with autopay on is paid by the bank on its due
 * date without the person doing anything, so on that date the app writes the expense, as Mark paid
 * with "Also add it to my transactions" writes it, with a payment row of kind `autopay`. When the
 * bank's charge comes in, it takes that one's place (shared/billMatcher.ts): the row links the
 * charge and the expense goes. Pure, for both runtimes: each runs it after the matcher on the same
 * reads and writes what it answers in the same atomic write.
 *
 * A bill's date is recorded when all of these hold:
 * - the bill is active and has autopay on;
 * - the date is the bill's latest on or before today (shared/billSchedule.ts lastDueOnOrBefore),
 *   so nothing is recorded before it is due, and a monthly date late in the month is still
 *   recorded in the next month's first days;
 * - it is no older than the bill's charge window (chargeWindowDays: 10 days for a monthly bill), so
 *   a bill nobody looked at for a month is not recorded for a date long past;
 * - it is later than the bill's `autopay_through` (migration 0056), the last date autopay recorded,
 *   so an autopay payment the person undid or deleted is not recorded again; and
 * - it is not paid: no payment is dated in its period (the bill's paid date), and none is filed
 *   under it or a later date, counting the ones the matcher has just made on the same read.
 *
 * `autopay_through` also keeps autopay from recording a date that passed before it was on: a bill
 * added with autopay on, turned on or resumed starts from the day before (autopayThroughFrom), and
 * one with none yet (it had autopay on before migration 0056, local-first kept it from before this
 * version, or a backup made before it restored it) starts from the day before its first read, on
 * the person's calendar (autopayStart), which writes that date.
 */
import { addDays } from './calendarMonths';
import { chargeWindowDays, lastDueOnOrBefore, paidDateFor, paidFrom } from './billSchedule';
import type { BillTiming } from './billSchedule';

/** What the autopay rule reads of a bill. */
export interface AutopayBill extends BillTiming {
  id: number;
  amount: unknown;
  is_active?: unknown;
  autopay?: unknown;
  /**
   * The last date autopay recorded, YYYY-MM-DD. None for a bill autopay has not started on yet (one
   * that had autopay on before migration 0056, or restored from a file made before it): it starts
   * from autopayStart(today) on its first read, which writes that date.
   */
  autopay_through?: unknown;
}

/** What the rule reads of a payment: the bill's date it is filed under. */
export interface AutopayPayment {
  bill_id: number;
  occurrence: string;
}

/** A payment autopay records: the expense and its `autopay` row, both on `occurrence`. */
export interface AutopayRecord {
  bill_id: number;
  /** The due date it pays, and the expense's date. */
  occurrence: string;
  /** The bill's amount, in the base currency. */
  amount: number;
  /** The day it counts as paid on (billSchedule.ts paidDateFor). */
  paid_date: string;
}

export interface AutopayInput {
  bills: readonly AutopayBill[];
  /**
   * The payments of the bills from the matcher's reach on, with the ones the matcher has just made
   * (its links and takeovers) added.
   */
  payments: readonly AutopayPayment[];
  /** The person's date. */
  today: string;
}

/** Whether a stored flag is on: 1 or true. */
const on = (value: unknown) => value === 1 || value === true || value === '1';

/** Whether a stored flag is off: 0 or false. Anything else counts as on, as is_active reads. */
const off = (value: unknown) => value === 0 || value === false || value === '0';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The YYYY-MM-DD at the start of a stored value, or null. */
const dayOf = (value: unknown): string | null =>
  typeof value === 'string' && DATE.test(value.slice(0, 10)) ? value.slice(0, 10) : null;

/** Whether the bill has autopay on and is active. */
export function autopayOn(bill: Pick<AutopayBill, 'autopay' | 'is_active'>): boolean {
  return on(bill.autopay) && !off(bill.is_active);
}

/**
 * The `autopay_through` a bill starts with when it had autopay on before autopay recorded
 * anything (migration 0056, a backup made before it, local-first's bills from before it): the day
 * before `today`, so a date already past is not recorded, and today's is.
 */
export function autopayStart(today: string): string {
  return addDays(today, -1);
}

/**
 * The `autopay_through` a bill takes when autopay goes on for it on `today`: when it is added with
 * autopay on, when autopay is turned on, and when a paused bill with autopay on is resumed. The
 * later of its own and autopayStart(today), so a date that passed before autopay was on, or while
 * the bill was paused, is not recorded, today's is, and a date autopay already recorded stays its
 * own.
 */
export function autopayThroughFrom(current: unknown, today: string): string {
  const start = autopayStart(today);
  const day = dayOf(current);
  return day !== null && day >= start ? day : start;
}

/**
 * The payments autopay records on `today`: at most one for each bill, on its open date, when the
 * rules above hold. Bills with autopay off, paused, paid up or not yet due answer none.
 */
export function autopayToRecord(input: AutopayInput): AutopayRecord[] {
  // The latest date each bill has a payment filed under.
  const filed = new Map<number, string>();
  for (const p of input.payments) {
    if (p.occurrence > (filed.get(p.bill_id) ?? '')) filed.set(p.bill_id, p.occurrence);
  }
  const records: AutopayRecord[] = [];
  for (const bill of input.bills) {
    if (!autopayOn(bill)) continue;
    const occurrence = lastDueOnOrBefore(bill, input.today);
    if (occurrence === null) continue;
    if (occurrence < addDays(input.today, -chargeWindowDays(bill))) continue;
    const through = dayOf(bill.autopay_through) ?? autopayStart(input.today);
    if (occurrence <= through) continue;
    // Paid in its period: the bill's paid date is in it or after.
    const paid = dayOf(bill.last_paid_date);
    if (paid !== null && paid >= paidFrom(bill, occurrence)) continue;
    // A payment filed under the date or a later one pays it, even one counted as paid before its
    // period began, which leaves the bill's paid date behind it.
    if ((filed.get(bill.id) ?? '') >= occurrence) continue;
    records.push({
      bill_id: bill.id,
      occurrence,
      amount: Math.abs(Number(bill.amount) || 0),
      paid_date: paidDateFor(bill, occurrence, occurrence, input.today),
    });
  }
  return records;
}
