/**
 * Missed payments (decision D6): when a bill's date has gone by with no payment, and whether the
 * import has caught up with that date yet. One rule for both runtimes: the Worker and local-first
 * answer it on every bill GET /api/bills lists (`missed_payment`), and the Worker's reminder email
 * reads it too. Dates are YYYY-MM-DD on the person's calendar.
 *
 * A date is missed when all of these hold:
 *
 * - The bill is active. A paused bill falls due on no date, so it misses none.
 * - The date plus the bill's grace has gone by: 1 day for a daily bill, 3 for a weekly or biweekly
 *   one, 5 for a monthly one, 10 for a yearly one, and 5 for any other.
 * - No payment is filed under that date or a later one, or counts on a day that covers one (a bill
 *   whose due day moved keeps the payments filed under its old day), and the bill's paid date
 *   (last_paid_date) covers neither. A later date paid says the person pays the bill, so an older gap is history,
 *   not a question.
 * - The import has caught up: the bill's account (its profile, for a bill with no account) has an
 *   imported transaction dated at least two days past the date. An account that has never imported
 *   anything waits for no import: its payments are entered by hand, so the grace alone decides.
 *
 * - The bill was not paused then: a date before resumed_on (the day it was last resumed) went by
 *   while it was paused, and is neither asked nor counted.
 * - Autopay doesn't answer for it: with autopay on, the dates up to autopay_through are autopay's,
 *   recorded or deliberately left alone when autopay started or resumed.
 *
 * An import more than a period and its grace old (31 days and 5 for a monthly bill) no longer
 * counts: the account is kept by hand now, so nothing waits for it. The bill's paid date
 * (last_paid_date) counts only when no payment row carries that day.
 *
 * While the import has not caught up with the latest date gone by, the bill is waiting instead:
 * the Bills page reads "Waiting for your next import" where it said overdue. Only the latest date
 * past its grace can be missed; only the latest date gone by can be waiting.
 *
 * `misses` counts this miss and the earlier ones that the app can tell apart (both after the bill
 * was added, within LOOKBACK_DAYS): the date before this one with no payment either, and any date
 * whose payment was recorded by hand ("Paid outside the app", or the expense Mark paid adds) only
 * after its grace ran out, the way a miss is answered. Charges the matcher found are never counted:
 * those dates were paid. The Bills page offers the standing-order advice by itself once a bill
 * reaches its second miss.
 */
import type { ImportedDays } from './billAutopay';
import { addDays } from './calendarMonths';
import { billFrequency, coveredDate, datesOnOrBefore, paymentCovers } from './billSchedule';
import type { BillTiming } from './billSchedule';
import { dayOfMoment } from './dateFormat';

/** What the rule reads of a bill. */
export interface MissedBill extends BillTiming {
  is_active?: unknown;
  /** When the bill was added: earlier dates are not counted as misses. */
  created_at?: unknown;
  /** Autopay on: the dates up to autopay_through are autopay's, recorded or left alone. */
  autopay?: unknown;
  autopay_through?: unknown;
  /** The day a paused bill was resumed: a date before it went by while it was paused. */
  resumed_on?: unknown;
}

/** One of the bill's payments, as bill_payments holds it. */
export interface MissedPaymentRow {
  occurrence: string;
  kind: string;
  paid_date?: string | null;
  created_at?: string | null;
}

export interface MissedInput {
  bill: MissedBill;
  /** The bill's own payments: at least those filed under dates from LOOKBACK_DAYS ago. */
  payments: readonly MissedPaymentRow[];
  /** The person's date. */
  today: string;
  /**
   * The latest day an imported transaction is dated on, on the bill's account (on its profile, for
   * a bill with no account). Null when there is none: the profile doesn't import, or that account
   * never has.
   */
  importedThrough: string | null;
  /**
   * Whether the bill's profile imports at all, for the words: a profile that doesn't has no next
   * import to mention. Read from importedThrough when not given.
   */
  imports?: boolean;
  /**
   * Reads an instant a miss looks at (when the bill was added, when a payment was recorded) as the
   * day it fell on for the person, YYYY-MM-DD, '' for what is not one. The Worker passes one in the
   * person's zone (shared/calendarDate.ts dayOfInstant), its own clock being UTC; the app leaves it
   * out, and this runtime's zone, the device's, is the person's (dateFormat.ts dayOfMoment). A
   * reader, not a zone, so the app's bundle does not take in the zone formatter.
   */
  dayOfInstant?: (value: unknown) => string;
}

/** A bill's missed or waiting date, as GET /api/bills answers it in `missed_payment`. */
export interface MissedPayment {
  /** `missed`: ask the person. `waiting`: the import has not reached the date yet. */
  state: 'missed' | 'waiting';
  /** The date the payment was due on. */
  occurrence: string;
  /** How many times the bill has missed, this one included (see above). 0 while waiting. */
  misses: number;
  /** The day the bill's last payment counts on, or null when it has none. */
  since: string | null;
  /** Whether the bill's profile imports: the standing-order advice mentions the next import. */
  imports: boolean;
}

/**
 * The latest imported day that counts for a bill's missed payments: its account's, or for a bill
 * that names no account, the profile's. Autopay reads a bill with no account on an importing
 * profile as covered by no import (shared/billAutopay.ts importedThrough), so it asks; a missed
 * payment waits for the profile's next import instead, as any account's line can pay it. How old
 * an import may be is the rule's own question (missedPayment's cap), so the day comes as read.
 */
export function importedThroughFor(
  bill: { account_id?: unknown },
  imported: ImportedDays | undefined
): string | null {
  if (imported === undefined) return null;
  const account = Number(bill.account_id);
  if (bill.account_id !== null && bill.account_id !== undefined && Number.isInteger(account)) {
    return imported.byAccount.get(account) ?? null;
  }
  return imported.profile;
}

/** How far back earlier misses are counted. */
export const LOOKBACK_DAYS = 400;

/** How many days after its date a payment can still show up before it counts as missed. */
export function graceDays(bill: BillTiming): number {
  switch (billFrequency(bill)) {
    case 'daily':
      return 1;
    case 'weekly':
    case 'biweekly':
      return 3;
    case 'yearly':
      return 10;
    default:
      return 5;
  }
}

/**
 * Whether `date` is one of the bill's dates, on or before `today`: a date "Paid outside the app"
 * and Mark paid's sheet can be asked about for a missed payment.
 */
export function isDueDateGoneBy(bill: BillTiming, date: string, today: string): boolean {
  return DATE.test(date) && date <= today && datesOnOrBefore(bill, date, 1)[0] === date;
}

/** How many days past the date the import must reach before a missing payment counts. */
export const IMPORT_LAG_DAYS = 2;

/** The longest one period of the bill runs, in days: a month is up to 31, a year up to 366. */
function periodDays(bill: BillTiming): number {
  switch (billFrequency(bill)) {
    case 'daily':
      return 1;
    case 'weekly':
      return 7;
    case 'biweekly':
      return 14;
    case 'yearly':
      return 366;
    default:
      return 31;
  }
}

/** Whether a stored flag is on: 1 or true. */
const on = (value: unknown) => value === 1 || value === true || value === '1';

/**
 * The last date autopay answers for, when the bill has autopay on: up to it, autopay recorded the
 * payment or, starting or resuming, deliberately left the date alone. Null otherwise.
 */
function autopayDone(bill: MissedBill): string | null {
  return on(bill.autopay) ? dayOf(bill.autopay_through) : null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The YYYY-MM-DD at the start of a stored date (a paid date, a due date), or null. */
const dayOf = (value: unknown): string | null =>
  typeof value === 'string' && DATE.test(value.slice(0, 10)) ? value.slice(0, 10) : null;

/** The reader of a miss's instants: the caller's, else this runtime's zone (see MissedInput). */
type InstantReader = (value: unknown) => string;

/**
 * The day an instant (a created_at) fell on for the person, or null. Its first ten characters are
 * UTC's day: at 00:30 in Zagreb, still yesterday.
 */
const instantDay = (value: unknown, read: InstantReader): string | null => read(value) || null;

/** Whether a stored flag is off: 0 or false. Anything else counts as active, as is_active reads. */
const paused = (value: unknown) => value === 0 || value === false || value === '0';

/** Whether a payment answers a miss: recorded by hand once the grace had run out. */
function answeredLate(
  row: MissedPaymentRow,
  date: string,
  grace: number,
  read: InstantReader
): boolean {
  if (row.kind !== 'outside' && row.kind !== 'recorded') return false;
  const made = instantDay(row.created_at, read);
  return made !== null && made > addDays(date, grace);
}

/** The bill's missed or waiting date on `today`, or null when it has neither. */
export function missedPayment(input: MissedInput): MissedPayment | null {
  const { bill, payments, today } = input;
  if (paused(bill.is_active)) return null;
  const grace = graceDays(bill);
  const imports = input.imports ?? input.importedThrough !== null;
  // An account whose last import is more than a period and its grace old is kept by hand now:
  // waiting for its next import would wait for good.
  const importedThrough =
    input.importedThrough !== null &&
    addDays(input.importedThrough, periodDays(bill) + grace) >= today
      ? input.importedThrough
      : null;
  const autopayed = autopayDone(bill);
  // The latest date a payment pays: the one it is filed under, or the one its paid day covers
  // (shared/billSchedule.ts paymentCovers, the rule the matcher and the calendar read too).
  const latestFiled = payments.reduce<string | null>((latest, row) => {
    const covers = paymentCovers(bill, { occurrence: row.occurrence, paid_date: row.paid_date });
    const pays = covers !== null && covers > row.occurrence ? covers : row.occurrence;
    return latest === null || pays > latest ? pays : latest;
  }, null);
  // The bill's paid date counts too: a payment an older client or an import from before
  // bill_payments recorded there, with no row, still pays the date it covers.
  // Only when no row carries that day: a row's paid date is the row's own, already counted.
  const paidDay = dayOf(bill.last_paid_date);
  const coveredByPaidDate =
    paidDay === null || payments.some((row) => dayOf(row.paid_date) === paidDay)
      ? null
      : coveredDate(bill, paidDay);
  // A date before the resume went by while the bill was paused: it is no question.
  const resumed = dayOf(bill.resumed_on);
  const paidFrom = (date: string) =>
    (resumed !== null && date < resumed) ||
    (latestFiled !== null && latestFiled >= date) ||
    (coveredByPaidDate !== null && coveredByPaidDate >= date) ||
    (autopayed !== null && autopayed >= date);
  const caughtUp = (date: string) =>
    importedThrough === null || importedThrough >= addDays(date, IMPORT_LAG_DAYS);
  const since =
    payments.reduce<string | null>((latest, row) => {
      const day = dayOf(row.paid_date);
      return day !== null && (latest === null || day > latest) ? day : latest;
    }, null) ?? dayOf(bill.last_paid_date);

  // The latest date past its grace: missed when unpaid and the import has reached it.
  const [due] = datesOnOrBefore(bill, addDays(today, -(grace + 1)), 1);
  if (due !== undefined && !paidFrom(due) && caughtUp(due)) {
    return {
      state: 'missed',
      occurrence: due,
      misses: missesUpTo(input, due, grace),
      since,
      imports,
    };
  }

  // The latest date gone by: waiting while unpaid and the import hasn't reached it.
  const [gone] = datesOnOrBefore(bill, addDays(today, -1), 1);
  if (gone !== undefined && !paidFrom(gone) && !caughtUp(gone)) {
    return { state: 'waiting', occurrence: gone, misses: 0, since, imports };
  }
  return null;
}

/**
 * Whether the bill's paid date covers `date` or a later one, when no payment row carries that
 * day, or autopay answers for it.
 */
function paidByDate(input: MissedInput, date: string): boolean {
  const done = autopayDone(input.bill);
  if (done !== null && done >= date) return true;
  const paid = dayOf(input.bill.last_paid_date);
  if (paid === null || input.payments.some((row) => dayOf(row.paid_date) === paid)) return false;
  return coveredDate(input.bill, paid) >= date;
}

/** This miss and the earlier ones the app can tell (see the header). */
function missesUpTo(input: MissedInput, due: string, grace: number): number {
  const read = input.dayOfInstant ?? dayOfMoment;
  const added = instantDay(input.bill.created_at, read);
  const resumed = dayOf(input.bill.resumed_on);
  const from = addDays(input.today, -LOOKBACK_DAYS);
  // Each date's payment: the one filed under it, else one whose paid day covers it.
  const filed = new Map<string, MissedPaymentRow>();
  for (const row of input.payments) {
    // Only forward: an early payment of a date counts for that date, not the one before it.
    const covers = paymentCovers(input.bill, {
      occurrence: row.occurrence,
      paid_date: row.paid_date,
    });
    if (covers !== null && covers > row.occurrence && !filed.has(covers)) filed.set(covers, row);
  }
  for (const row of input.payments) filed.set(row.occurrence, row);
  let misses = 1;
  const earlier = datesOnOrBefore(input.bill, addDays(due, -1), LOOKBACK_DAYS + 1);
  for (const [i, date] of earlier.entries()) {
    if (date < from || (added !== null && date < added) || (resumed !== null && date < resumed)) {
      break;
    }
    const row = filed.get(date);
    if (row ? answeredLate(row, date, grace, read) : i === 0 && !paidByDate(input, date)) misses++;
  }
  return misses;
}
