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
 * Autopay writes the expense only on what the person keeps by hand (decision A, maff's): when
 * nothing was ever imported on the bill's account (on the profile, for a bill that names no
 * account). Where the person imports, the bank's line is the payment and pays the bill through the
 * matcher, so autopay writes nothing. When an import covers the account up to the date or later,
 * that is settled. When imports there stop short of the date and still do by the end of the date's
 * month, the app cannot tell whether that statement will come: autopay asks under Payments to check
 * whether to add the payment, and one tap adds it. "Imported" means an import_id on the row or a
 * transaction_sources row naming it, the latest such day on the bill's account, else the profile.
 * An import more than a period and its grace old (31 days and 5 for a monthly bill:
 * importStaleDays) no longer counts: the account is kept by hand now, and autopay records there
 * again. That is how PR 7's missed payments (shared/billMissed.ts) read who imports, so the two
 * agree.
 *
 * `autopay_through` also keeps autopay from recording a date that passed before it was on: a bill
 * added with autopay on, turned on or resumed starts from the day before (autopayThroughFrom), and
 * one with none yet (it had autopay on before migration 0056, local-first kept it from before this
 * version, or a backup made before it restored it) starts from the day before its first read, on
 * the person's calendar (autopayStart), which writes that date.
 */
import { addCalendarMonths, addDays, daysInMonth } from './calendarMonths';
import { chargeWindowDays, lastDueOnOrBefore, paidDateFor, paidFrom } from './billSchedule';
import type { BillTiming } from './billSchedule';

/** What the autopay rule reads of a bill. */
export interface AutopayBill extends BillTiming {
  id: number;
  amount: unknown;
  is_active?: unknown;
  autopay?: unknown;
  /** The account the bill is paid from, or none. */
  account_id?: unknown;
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

/**
 * The latest day of an imported row (import_id set, or a transaction_sources row naming it) on each
 * of the profile's accounts, and on the profile as a whole. Read through importedThrough with the
 * day's date, an import more than a period and its grace old counts for nothing, as missed payments
 * read it.
 */
export interface ImportedDays {
  byAccount: ReadonlyMap<number, string>;
  profile: string | null;
}

/**
 * A question autopay asks under Payments to check: the profile imports, but no import covers the
 * bill's date by the end of its month, so the app cannot tell whether the bank's line will come.
 * One tap adds the payment (POST /api/bills/:id/autopay).
 */
export interface AutopayAsk {
  bill_id: number;
  occurrence: string;
  /** The bill's amount, in the base currency. */
  amount: number;
  /**
   * On the newest of a bill's questions only, when it has more open dates than AUTOPAY_ASK_DATES:
   * how many earlier dates also have no import or payment. Those are not asked about.
   */
  more?: number;
}

export interface AutopayPlan {
  records: AutopayRecord[];
  asks: AutopayAsk[];
}

export interface AutopayInput {
  bills: readonly AutopayBill[];
  /** Where the profile's imports reach (ImportedDays). None: the profile imports nothing. */
  imported?: ImportedDays;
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
 * How many days after an account's last import it still counts as imported: one period of the bill
 * and its grace (shared/billMissed.ts graceDays), 2 for a daily bill, 10 for a weekly one, 17 for
 * a biweekly one, 36 for a monthly one, 376 for a yearly one. Older, the account is kept by hand.
 */
export function importStaleDays(bill: BillTiming): number {
  // The frequency as shared/billSchedule.ts reads it: monthly for one it does not know.
  const frequency =
    typeof bill.frequency === 'string' ? bill.frequency.trim().toLowerCase() : 'monthly';
  switch (frequency) {
    case 'daily':
      return 1 + 1;
    case 'weekly':
      return 7 + 3;
    case 'biweekly':
      return 14 + 3;
    case 'yearly':
      return 366 + 10;
    default:
      return 31 + 5;
  }
}

/**
 * The latest day an import covers for the bill: its account's. Null when nothing was imported
 * there, or, given `today`, only longer ago than importStaleDays: the person keeps that account by
 * hand. A bill that names no account is kept by hand only on a profile that imports nothing (or
 * not lately); on one that imports, no import covers it (an empty string, before every date),
 * since which account's line pays it is not known, and autopay asks.
 */
export function importedThrough(
  bill: AutopayBill,
  imported: ImportedDays | undefined,
  today?: string
): string | null {
  if (imported === undefined) return null;
  const lately = (day: string | null | undefined): string | null =>
    day === null || day === undefined
      ? null
      : today !== undefined && addDays(day, importStaleDays(bill)) < today
        ? null
        : day;
  const account = Number(bill.account_id);
  if (bill.account_id !== null && bill.account_id !== undefined && Number.isInteger(account)) {
    return lately(imported.byAccount.get(account));
  }
  return lately(imported.profile) === null ? null : '';
}

/** The last day of the month `date` is in. */
function endOfMonth(date: string): string {
  const days = daysInMonth(Number(date.slice(0, 4)), Number(date.slice(5, 7)));
  return `${date.slice(0, 7)}-${String(days).padStart(2, '0')}`;
}

/** How far back autopay asks about a date no import covers: three calendar months. */
export const AUTOPAY_ASK_MONTHS = 3;

/**
 * The most of a bill's open dates autopay asks about: the latest three. The newest question counts
 * the rest; those stay unpaid, and an answer for one is refused.
 */
export const AUTOPAY_ASK_DATES = 3;

/** autopayPlan's records alone. */
export function autopayToRecord(input: AutopayInput): AutopayRecord[] {
  return autopayPlan(input).records;
}

/**
 * The payments autopay records on `today`: at most one for each bill, on its open date, when the
 * rules above hold. Bills with autopay off, paused, paid up or not yet due answer none.
 */
export function autopayPlan(input: AutopayInput): AutopayPlan {
  // The latest date each bill has a payment filed under.
  const filed = new Map<number, string>();
  for (const p of input.payments) {
    if (p.occurrence > (filed.get(p.bill_id) ?? '')) filed.set(p.bill_id, p.occurrence);
  }
  const records: AutopayRecord[] = [];
  const asks: AutopayAsk[] = [];
  const filedAt = new Set(input.payments.map((p) => `${p.bill_id}|${p.occurrence}`));
  const askFrom = addCalendarMonths(input.today, -AUTOPAY_ASK_MONTHS);
  for (const bill of input.bills) {
    if (!autopayOn(bill)) continue;
    const latest = lastDueOnOrBefore(bill, input.today);
    if (latest === null) continue;
    const through = dayOf(bill.autopay_through) ?? autopayStart(input.today);
    const amount = Math.abs(Number(bill.amount) || 0);
    const covered = importedThrough(bill, input.imported, input.today);
    if (covered !== null) {
      // Imported: the bank's line is the payment, and the matcher links it. Each date after the
      // last one autopay recorded and the bill's latest payment, up to three months back, that no
      // import covers and nothing paid, once its month is over and its charge window has passed:
      // ask. A date older than a payment is history, not a question.
      const window = chargeWindowDays(bill);
      const lastFiled = filed.get(bill.id) ?? '';
      let bound = through > askFrom ? through : askFrom;
      if (lastFiled > bound) bound = lastFiled;
      const open: string[] = [];
      for (
        let date: string | null = latest;
        date !== null && date > bound;
        date = lastDueOnOrBefore(bill, addDays(date, -1))
      ) {
        if (covered >= date || filedAt.has(`${bill.id}|${date}`)) continue;
        if (input.today <= endOfMonth(date) || input.today <= addDays(date, window)) continue;
        open.push(date);
      }
      // The latest few, newest first; the newest says how many more are open.
      open.slice(0, AUTOPAY_ASK_DATES).forEach((date, i) => {
        const more = open.length - AUTOPAY_ASK_DATES;
        asks.push(
          i === 0 && more > 0
            ? { bill_id: bill.id, occurrence: date, amount, more }
            : { bill_id: bill.id, occurrence: date, amount }
        );
      });
      continue;
    }
    // Kept by hand: autopay records the latest date, within its charge window.
    const occurrence = latest;
    if (occurrence <= through) continue;
    // Paid in its period: the bill's paid date is in it or after.
    const paid = dayOf(bill.last_paid_date);
    if (paid !== null && paid >= paidFrom(bill, occurrence)) continue;
    // A payment filed under the date or a later one pays it, even one counted as paid before its
    // period began, which leaves the bill's paid date behind it.
    if ((filed.get(bill.id) ?? '') >= occurrence) continue;
    if (occurrence < addDays(input.today, -chargeWindowDays(bill))) continue;
    records.push({
      bill_id: bill.id,
      occurrence,
      amount,
      paid_date: paidDateFor(bill, occurrence, occurrence, input.today),
    });
  }
  return { records, asks };
}

/** The answer to one of autopay's questions: add the payment for the date, or leave it. */
export interface AutopayAnswer {
  occurrence: string;
  /** True: add the payment, as autopay would have recorded it. False: leave the date unpaid. */
  add: boolean;
}

/** The words both runtimes answer POST /api/bills/:id/autopay with. */
export const AUTOPAY_MESSAGES = {
  badAnswer: 'Say which date, and whether to add its payment.',
  settled: 'That date is settled already.',
} as const;

/** A request body as an AutopayAnswer: `{ occurrence: 'YYYY-MM-DD', add?: boolean }`, else null. */
export function autopayAnswer(body: unknown): AutopayAnswer | null {
  if (body === null || typeof body !== 'object') return null;
  const { occurrence, add } = body as Record<string, unknown>;
  if (typeof occurrence !== 'string' || !DATE.test(occurrence) || occurrence.length !== 10) {
    return null;
  }
  if (add !== undefined && typeof add !== 'boolean') return null;
  return { occurrence, add: add ?? true };
}

/**
 * Whether autopay takes an answer about `occurrence` for `bill` now: it is the oldest date the bill
 * is asked about. Answering moves autopay_through to the date, so answering a later one first
 * would leave the earlier ones asked no more; and the answer to a question that no longer stands
 * (the bank's line came, the date was paid, or it is past the three asked) is refused.
 */
export function autopayAsks(
  bill: AutopayBill,
  occurrence: string,
  input: Omit<AutopayInput, 'bills'>
): boolean {
  const asked = autopayPlan({ ...input, bills: [bill] }).asks.map((ask) => ask.occurrence);
  return asked.length > 0 && asked.sort()[0] === occurrence;
}
