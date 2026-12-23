/**
 * When a bill is paid up, and when it falls due next: one rule for the Bills page, its calendar,
 * the Dashboard's Upcoming Bills, GET /api/bills/upcoming and marking a bill paid, in both
 * runtimes. Dates are YYYY-MM-DD on the person's calendar, with no clock and no time zone in here.
 *
 * What it replaces:
 *
 * - The Dashboard listed the bills whose stored due date fell in the next 30 days. Marking a bill
 *   paid never moves that date, so a monthly bill stayed on the date it was set up with: once it
 *   was past, the bill left the card for good. Local-first listed none at all.
 * - GET /api/bills/upcoming worked from the day of the month alone, 1 when it was blank, which it
 *   is for every bill the Bills form saves; and it read `last_paid`, a column nothing writes, so a
 *   payment never moved it either. Local-first answered the stored rows.
 * - Local-first asked "is the payment in this month?" where the Worker asks "on or after the start
 *   of this period?", the question that holds across two calendars (bills-paid-across-zones).
 * - A weekly bill counted a payment from 7 days back, 14 for a biweekly one, as paying it up, so on
 *   the day it fell due again it could not be paid: only once it was overdue. And it fell due a
 *   week after each payment, so a Monday bill paid on a Wednesday became a Wednesday bill.
 *
 * A bill's day of the month is its due date's day: the Bills form saves no other. `day_of_month`
 * counts only for a bill with no due date the calendar can read. Monthly and yearly bills fall
 * due on that day (or the month's last, when it is shorter), weekly and biweekly ones every seven
 * or fourteen days from their first due date, whenever they are paid, and a daily one every day.
 *
 * Paid up means a payment on or after the start of the current period: the first of this month
 * for a monthly bill, 30 days before the anniversary of this year for a yearly one, the date a
 * daily, weekly or biweekly one last fell due. One of those paid up to a step before its first due
 * date has paid that date. The next due date is the current period's when the bill is not paid up
 * (in the past, it is overdue until the period ends), and the next period's when it is. Never
 * before the bill's own first due date.
 *
 * A yearly bill's year runs from one anniversary to the next, and opens YEAR_WINDOW_DAYS before
 * each, the window a renewal can come early in. A payment pays the anniversary that falls within
 * that many days after it, or else the one before it, so a renewal paid on the day pays the bill
 * until the same day next year. Its year was the calendar year: a payment made in December stopped
 * counting on 1 January, the bill read unpaid again, and Mark paid took a second year.
 *
 * GET /api/bills/upcoming answers every active bill this way, the most overdue first; the
 * Dashboard lists the ones due from today through the next 30 days.
 */
import { addCalendarMonths, addDays, daysBetween, daysInMonth } from './calendarMonths';
import { compareText } from './i18n/format';

/**
 * The frequencies that fall due every so many days. Monthly and yearly go by the calendar, and
 * anything else is read as monthly. The Bills dialog no longer offers daily, but local-first stored
 * it before it checked one, and such a bill still falls due every day: read as monthly, it fell due
 * once a month.
 */
const STEP_DAYS: ReadonlyMap<string, number> = new Map([
  ['daily', 1],
  ['weekly', 7],
  ['biweekly', 14],
]);

/**
 * What these rules read of a bill, as either runtime stores it. Any value is read: a row an older
 * version or an import stored can hold anything, and what the rules cannot read they treat as
 * missing.
 */
export interface BillTiming {
  frequency?: unknown;
  day_of_month?: unknown;
  due_date?: unknown;
  last_paid_date?: unknown;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})/;

/** The YYYY-MM-DD at the start of `text`, when it is one: a stored date may carry a time. */
function dateOf(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const match = DATE.exec(text.trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** The frequency the rules use: monthly for one they do not know. */
function frequencyOf(bill: BillTiming): string {
  const frequency = typeof bill.frequency === 'string' ? bill.frequency.trim().toLowerCase() : '';
  return STEP_DAYS.has(frequency) || frequency === 'yearly' ? frequency : 'monthly';
}

/** The day of the month the bill falls on: its due date's, else `day_of_month`, else the 1st. */
export function billDay(bill: BillTiming): number {
  const due = dateOf(bill.due_date);
  if (due) return Number(due.slice(8, 10));
  const day = Number(bill.day_of_month);
  return Number.isInteger(day) && day >= 1 && day <= 31 ? day : 1;
}

/**
 * Where a daily, weekly or biweekly bill's dates count from: its first due date, else its last
 * payment (a row an older version stored without a date), else today.
 */
function anchorOf(bill: BillTiming, today: string): string {
  return dateOf(bill.due_date) ?? dateOf(bill.last_paid_date) ?? today;
}

/** The daily, weekly or biweekly bill's date on or before `date`: `anchor` plus whole steps. */
function stepOnOrBefore(anchor: string, step: number, date: string): string {
  return addDays(anchor, Math.floor(daysFrom(anchor, date) / step) * step);
}

/**
 * How many days before a yearly bill's anniversary its year opens: a payment that early pays it.
 * The same 30 days either way the bill-payment matcher allows a yearly bill.
 */
export const YEAR_WINDOW_DAYS = 30;

/** The month a yearly bill falls due in: its due date's, or January for one with only a day. */
function monthOf(bill: BillTiming): string {
  return dateOf(bill.due_date)?.slice(5, 7) ?? '01';
}

/** The yearly bill's anniversary in `year`: its month and day, or the month's last day. */
function anniversaryIn(bill: BillTiming, year: number): string {
  return addCalendarMonths(
    `${String(year).padStart(4, '0')}-${monthOf(bill)}-01`,
    0,
    billDay(bill)
  );
}

/**
 * The anniversary whose year `date` falls in: the latest on or before YEAR_WINDOW_DAYS after it. A
 * payment on `date` pays this one.
 */
function yearOccurrence(bill: BillTiming, date: string): string {
  const reach = addDays(date, YEAR_WINDOW_DAYS);
  const year = Number(reach.slice(0, 4));
  const thisYear = anniversaryIn(bill, year);
  return thisYear <= reach ? thisYear : anniversaryIn(bill, year - 1);
}

/**
 * The first day of the period `today` is in, for the bill: a payment dated on or after it has
 * paid the bill up. The first of the month, 30 days before this year's anniversary, or the date a
 * daily, weekly or biweekly bill last fell due. Two clients on different calendars agree on it,
 * whichever stamped the payment (worker/test/bills-paid-across-zones.test.ts).
 */
export function paidFrom(bill: BillTiming, today: string): string {
  const frequency = frequencyOf(bill);
  const step = STEP_DAYS.get(frequency);
  if (step !== undefined) {
    const anchor = anchorOf(bill, today);
    // From a step before the first due date until the second one, any payment made since that step
    // began has paid the first date. Earlier still, the steps count back from the first due date,
    // so a payment there pays up only the step it was made in, and pays no date of the bill.
    const early = addDays(anchor, -step);
    if (today >= early && today < addDays(anchor, step)) return early;
    return stepOnOrBefore(anchor, step, today);
  }
  if (frequency === 'yearly') return addDays(yearOccurrence(bill, today), -YEAR_WINDOW_DAYS);
  return `${today.slice(0, 7)}-01`;
}

/** Whether the bill is paid up for the period `today` is in. */
export function isPaidUp(bill: BillTiming, today: string): boolean {
  const paid = dateOf(bill.last_paid_date);
  return paid !== null && paid >= paidFrom(bill, today);
}

/** The date a monthly or yearly bill falls due in the month of `date`. */
function inMonthOf(date: string, day: number): string {
  return addCalendarMonths(`${date.slice(0, 7)}-01`, 0, day);
}

/**
 * The next date the bill falls due, YYYY-MM-DD, on `today` (the person's date). In the past when
 * the bill is overdue, `today` when it is due today.
 */
export function nextDueDate(bill: BillTiming, today: string): string {
  const frequency = frequencyOf(bill);
  const first = dateOf(bill.due_date);
  const paidUp = isPaidUp(bill, today);
  let next: string;

  const step = STEP_DAYS.get(frequency);
  if (step !== undefined) {
    const anchor = anchorOf(bill, today);
    const paid = dateOf(bill.last_paid_date);
    if (paidUp && paid !== null) {
      // The date after the one the payment paid, on the bill's own weekday: paid two days late,
      // a Monday bill is still due next Monday, not next Wednesday. A payment up to a step before
      // the first due date paid that one; one further back paid none.
      const covered =
        paid >= anchor
          ? stepOnOrBefore(anchor, step, paid)
          : paid >= addDays(anchor, -step)
            ? anchor
            : null;
      next = covered === null ? anchor : addDays(covered, step);
    } else {
      // Not paid since its last date: that date, overdue once it has passed. Before its first
      // due date, that one.
      next = today >= anchor ? stepOnOrBefore(anchor, step, today) : anchor;
    }
  } else if (frequency === 'yearly') {
    // Paid up: the anniversary after the one the payment paid. Not: the anniversary of this year,
    // overdue once it has passed until the next year opens.
    const paid = dateOf(bill.last_paid_date);
    next =
      paidUp && paid !== null
        ? addCalendarMonths(yearOccurrence(bill, paid), 12, billDay(bill))
        : yearOccurrence(bill, today);
  } else {
    const thisMonth = inMonthOf(today, billDay(bill));
    next = paidUp ? addCalendarMonths(thisMonth, 1, billDay(bill)) : thisMonth;
  }

  return first !== null && first > next ? first : next;
}

/**
 * The bill's latest date on or before `today`, paid or not, or null while its first due date is
 * still ahead. Unlike nextDueDate, a monthly bill's date last month stays the latest until this
 * month's comes: due on the 31st, it is 30 November on 2 December, where nextDueDate already
 * answers 31 December.
 */
export function lastDueOnOrBefore(bill: BillTiming, today: string): string | null {
  const first = dateOf(bill.due_date);
  if (first !== null && first > today) return null;
  const frequency = frequencyOf(bill);
  const step = STEP_DAYS.get(frequency);
  if (step !== undefined) {
    const anchor = anchorOf(bill, today);
    return anchor > today ? null : stepOnOrBefore(anchor, step, today);
  }
  if (frequency === 'yearly') {
    const year = Number(today.slice(0, 4));
    const thisYear = anniversaryIn(bill, year);
    return thisYear <= today ? thisYear : anniversaryIn(bill, year - 1);
  }
  const thisMonth = inMonthOf(today, billDay(bill));
  return thisMonth <= today
    ? thisMonth
    : addCalendarMonths(`${today.slice(0, 7)}-01`, -1, billDay(bill));
}

/**
 * The date a payment made on `date` pays, the one nextDueDate moves past once it is recorded: the
 * month's date for a monthly bill, the anniversary for a yearly one, the date a daily, weekly or
 * biweekly one last fell due. Null for a payment more than a step before a stepped bill's first
 * due date, which pays none of its dates. A bill_payments row covers this date (its `occurrence`).
 */
export function occurrenceOf(bill: BillTiming, date: string): string | null {
  const day = dateOf(date);
  if (day === null) return null;
  const frequency = frequencyOf(bill);
  const step = STEP_DAYS.get(frequency);
  if (step !== undefined) {
    const anchor = anchorOf(bill, day);
    if (day >= anchor) return stepOnOrBefore(anchor, step, day);
    return day >= addDays(anchor, -step) ? anchor : null;
  }
  if (frequency === 'yearly') return yearOccurrence(bill, day);
  return inMonthOf(day, billDay(bill));
}

/**
 * The dates the bill falls due from `from` through `to`, oldest first, as the Bill Calendar draws
 * them: each day a payment on which pays that very day (occurrenceOf), from its first due date on.
 * A monthly bill falls due on its day (or the month's last), a yearly one on its anniversary, a
 * weekly or biweekly one every seven or fourteen days from its first due date, a daily one every
 * day. `today` places a stepped bill with no due date, as nextDueDate does.
 */
export function dueDatesBetween(
  bill: BillTiming,
  from: string,
  to: string,
  today: string
): string[] {
  const first = dateOf(bill.due_date);
  const step = STEP_DAYS.get(frequencyOf(bill));
  const anchor = anchorOf(bill, today);
  const dates: string[] = [];
  for (let day = from; day !== '' && day <= to; day = addDays(day, 1)) {
    if (first !== null && day < first) continue;
    const due =
      step !== undefined
        ? day >= anchor && stepOnOrBefore(anchor, step, day) === day
        : occurrenceOf(bill, day) === day;
    if (due) dates.push(day);
  }
  return dates;
}

/**
 * The date a payment made on `day` is filed under (bill_payments.occurrence): the date it pays
 * (occurrenceOf), or, for one that pays none, the first day of the step it was made in, which it
 * pays up as paidFrom says. A weekly bill first due on 31 October, paid on 1 and again on 9
 * October, has a payment filed under 26 September and one under 3 October.
 */
export function coveredDate(bill: BillTiming, day: string): string {
  return occurrenceOf(bill, day) ?? paidFrom(bill, day);
}

/**
 * The date Mark paid files its payment under on `today` (coveredDate), or null when the bill is
 * paid up. For a bill already past its first due date, the date it is due.
 */
export function openOccurrence(bill: BillTiming, today: string): string | null {
  return isPaidUp(bill, today) ? null : coveredDate(bill, today);
}

/**
 * Whether the period of `occurrence` (paidFrom) has begun by `today`. A charge is linked to a date
 * only from then on: linked sooner, its paid date would fall in the period before, which would
 * read paid while the date it pays read due. Rent due on the 1st, charged on 29 December, pays
 * 1 January once January begins; until then December stays as it was.
 */
export function periodBegun(bill: BillTiming, occurrence: string, today: string): boolean {
  return paidFrom(bill, occurrence) <= today;
}

/**
 * The last day of `occurrence`'s period: the day before the period of the bill's next date begins.
 * The month's last day for a monthly bill, the day before the next date for a weekly one.
 */
export function periodEnd(bill: BillTiming, occurrence: string): string {
  const frequency = frequencyOf(bill);
  const step = STEP_DAYS.get(frequency);
  const next =
    step !== undefined
      ? addDays(occurrence, step)
      : frequency === 'yearly'
        ? anniversaryIn(bill, Number(occurrence.slice(0, 4)) + 1)
        : addCalendarMonths(`${occurrence.slice(0, 7)}-01`, 1, billDay(bill));
  return addDays(paidFrom(bill, next), -1);
}

/**
 * The bill's date a payment pays by the day it counts on: the date of the period its paid day ran
 * in, read on the bill's schedule as it is now, so a payment filed under the bill's old day still
 * pays the date its day covers once the due day moved. A paid day past the end of the payment's
 * own date's period counts as that end: a late payment pays only its own period. Null for a
 * payment with no readable day. The bill payments matcher and the calendar read a date with such
 * a payment as paid (the missed-payment rule reads it the same way). Payments are never filed
 * again under the new date: the unique (bill, occurrence) key makes moving them unsafe.
 */
export function paymentCovers(
  bill: BillTiming,
  payment: { occurrence: string; paid_date: unknown }
): string | null {
  const day = dateOf(payment.paid_date);
  if (day === null) return null;
  const end = periodEnd(bill, payment.occurrence);
  return coveredDate(bill, day > end ? end : day);
}

/**
 * The date a payment of `occurrence`, made on `day`, is recorded as paid on (last_paid_date): `day`
 * itself, or the first day of the occurrence's period when `day` falls before it and that period
 * has begun by `today`, so the bill reads paid for it. A charge on 29 December that pays the bill
 * due on 1 January counts from 1 January. A charge is only linked once that period has begun
 * (periodBegun); a payment made before it keeps its day. A late one stops at the end of the
 * occurrence's period (periodEnd): the 2 December charge that pays the bill due on 25 November
 * counts on 30 November, so December is still open.
 */
export function paidDateFor(
  bill: BillTiming,
  occurrence: string,
  day: string,
  today: string
): string {
  const end = periodEnd(bill, occurrence);
  if (day > end) return end;
  const start = paidFrom(bill, occurrence);
  return day < start && start <= today ? start : day;
}

/**
 * How many days either side of a due date a charge can have paid it: 3 for a weekly bill, 5 for a
 * biweekly one, 10 for a monthly one and YEAR_WINDOW_DAYS for a yearly one; a daily bill takes the
 * day itself.
 */
export function chargeWindowDays(bill: BillTiming): number {
  switch (frequencyOf(bill)) {
    case 'daily':
      return 0;
    case 'weekly':
      return 3;
    case 'biweekly':
      return 5;
    case 'yearly':
      return YEAR_WINDOW_DAYS;
    default:
      return 10;
  }
}

/** The first and last day a charge can have paid `occurrence` on: chargeWindowDays either side. */
export function chargeWindow(bill: BillTiming, occurrence: string): { from: string; to: string } {
  const days = chargeWindowDays(bill);
  return { from: addDays(occurrence, -days), to: addDays(occurrence, days) };
}

/**
 * The bill's dates around `day`, in order: two before the one on or before it, that one and the
 * one after it (for a monthly bill, the months before and after; for a yearly one, the
 * anniversaries). A date before the bill's first due date is listed all the same.
 */
function datesAround(bill: BillTiming, day: string): string[] {
  const frequency = frequencyOf(bill);
  const step = STEP_DAYS.get(frequency);
  if (step !== undefined) {
    const before = stepOnOrBefore(anchorOf(bill, day), step, day);
    return [-2, -1, 0, 1].map((n) => addDays(before, n * step));
  }
  if (frequency === 'yearly') {
    const year = Number(day.slice(0, 4));
    return [-2, -1, 0, 1].map((n) => anniversaryIn(bill, year + n));
  }
  const month = `${day.slice(0, 7)}-01`;
  return [-2, -1, 0, 1].map((n) => addCalendarMonths(month, n, billDay(bill)));
}

/** How occurrenceNear reads a bill's dates. */
export interface NearOptions {
  /**
   * Count the dates before the bill's first due date as its dates too. The subscription scan asks
   * whether charges from before a bill was added keep to its schedule: a bill set up today with
   * next month's date has none of its dates where its past charges are.
   */
  beforeFirstDue?: boolean;
}

/**
 * The bill's date whose charge window (chargeWindow) holds `day`, or null when none does: a charge
 * on `day` can only have paid this one. Every window is shorter than half the bill's period, so at
 * most one holds a day. A date before the bill's first due date is none of its dates, unless
 * `beforeFirstDue` says otherwise.
 */
export function occurrenceNear(
  bill: BillTiming,
  day: string,
  options: NearOptions = {}
): string | null {
  const date = dateOf(day);
  if (date === null) return null;
  const reach = chargeWindowDays(bill);
  const first = options.beforeFirstDue ? null : dateOf(bill.due_date);
  let nearest: string | null = null;
  for (const candidate of datesAround(bill, date)) {
    const apart = Math.abs(daysFrom(candidate, date));
    if (apart > reach || (first !== null && candidate < first)) continue;
    if (nearest === null || apart < Math.abs(daysFrom(nearest, date))) nearest = candidate;
  }
  return nearest;
}

/**
 * The first day the payments matcher looks at a bill's charges from on `today`: the start of the
 * window of the date before the current one, the current one being the latest whose window has
 * begun. A monthly bill due on the 15th, on 20 November: 5 October.
 */
export function matchFrom(bill: BillTiming, today: string): string {
  const reach = chargeWindowDays(bill);
  const dates = datesAround(bill, today);
  let current = 0;
  dates.forEach((date, i) => {
    if (addDays(date, -reach) <= today) current = i;
  });
  return addDays(dates[Math.max(0, current - 1)], -reach);
}

/**
 * The frequency the schedule reads the bill as: daily, weekly, biweekly, yearly, or monthly for any
 * other (blank, or one no screen offers).
 */
export function billFrequency(
  bill: BillTiming
): 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'yearly' {
  return frequencyOf(bill) as 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'yearly';
}

/**
 * The bill's dates on or before `day`, the latest first, at most `count` of them, none before its
 * first due date: the dates a payment was due on so far. A monthly bill due on the 31st falls on
 * each month's last day when the month is shorter.
 */
export function datesOnOrBefore(bill: BillTiming, day: string, count: number): string[] {
  const date = dateOf(day);
  if (date === null || count <= 0) return [];
  const first = dateOf(bill.due_date);
  const frequency = frequencyOf(bill);
  const step = STEP_DAYS.get(frequency);
  let nth: (n: number) => string;
  if (step !== undefined) {
    const anchor = anchorOf(bill, date);
    const latest = stepOnOrBefore(anchor, step, date);
    nth = (n) => addDays(latest, -n * step);
  } else if (frequency === 'yearly') {
    const year = Number(date.slice(0, 4));
    const latestYear = anniversaryIn(bill, year) <= date ? year : year - 1;
    nth = (n) => anniversaryIn(bill, latestYear - n);
  } else {
    const thisMonth = inMonthOf(date, billDay(bill));
    const back = thisMonth <= date ? 0 : 1;
    nth = (n) => addCalendarMonths(`${date.slice(0, 7)}-01`, -(n + back), billDay(bill));
  }
  const dates: string[] = [];
  for (let n = 0; dates.length < count; n++) {
    const candidate = nth(n);
    if (first !== null && candidate < first) break;
    dates.push(candidate);
  }
  return dates;
}

/** Whole days from `today` to `date`: negative when it is past. A time after the date is ignored. */
export function daysFrom(today: string, date: string): number {
  return daysBetween(today.slice(0, 10), date.slice(0, 10));
}

/** When a bill falls due next, as GET /api/bills/upcoming and the Dashboard answer it. */
export interface DueNext {
  next_due_date: string;
  days_until: number;
  is_overdue: boolean;
  paid: boolean;
}

/** What `comingUp` reads of a bill: its timing, whether it is active, and its name for ties. */
export interface ScheduledBill extends BillTiming {
  is_active?: unknown;
  name?: unknown;
}

const nameOf = (bill: ScheduledBill): string => (typeof bill.name === 'string' ? bill.name : '');

/**
 * Every active bill with when it falls due next, the most overdue first, then the soonest, then
 * by name. A paused bill (is_active 0) falls due on no date.
 */
export function comingUp<T extends ScheduledBill>(
  bills: readonly T[],
  today: string
): (T & DueNext)[] {
  return bills
    .filter((bill) => bill.is_active !== 0 && bill.is_active !== false)
    .map((bill) => {
      const next = nextDueDate(bill, today);
      const days = daysFrom(today, next);
      return {
        ...bill,
        next_due_date: next,
        days_until: days,
        is_overdue: days < 0,
        paid: isPaidUp(bill, today),
      };
    })
    .sort((a, b) => a.days_until - b.days_until || compareText(nameOf(a), nameOf(b)));
}

/**
 * The Dashboard's Upcoming Bills: the active bills that fall due from today through `days` days
 * on, soonest first. One overdue is not upcoming: the Bills page lists it as unpaid.
 */
export function dueWithin<T extends ScheduledBill>(
  bills: readonly T[],
  today: string,
  days: number
): (T & DueNext)[] {
  return comingUp(bills, today).filter((bill) => bill.days_until >= 0 && bill.days_until <= days);
}

/** What `inHouseholdOrder` reads of a bill. */
export interface OrderedBill {
  id?: unknown;
  profile_id?: unknown;
  name?: unknown;
  is_active?: unknown;
}

/**
 * Bills in the order both runtimes list them with several profiles selected: profile by profile
 * in the order `profileIds` names them, the active ones first, then by name (by code unit, as D1
 * sorts text), then by id. GET /api/bills and its calendar answer in this order in both runtimes.
 */
export function inHouseholdOrder<T extends OrderedBill>(
  bills: readonly T[],
  profileIds: readonly number[]
): T[] {
  const rank = new Map(profileIds.map((id, i) => [id, i]));
  const at = (b: T) => rank.get(Number(b.profile_id)) ?? profileIds.length;
  const off = (b: T) => (b.is_active === 0 || b.is_active === false ? 1 : 0);
  const name = (b: T) => (typeof b.name === 'string' ? b.name : '');
  return [...bills].sort(
    (a, b) =>
      at(a) - at(b) ||
      off(a) - off(b) ||
      (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0) ||
      Number(a.id) - Number(b.id)
  );
}
