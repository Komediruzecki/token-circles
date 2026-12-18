/**
 * The words for a missed payment (shared/billMissed.ts), the same on the Bills page, in Activity,
 * on the Dashboard and in the bills email. Bills and loan payments ask whether they were paid;
 * subscriptions ask whether they were cancelled, as a missing charge usually means a cancelled plan
 * or an expired card. Dates read as "10 Jan".
 */
import { addDays } from './calendarMonths';
import { billFrequency, daysFrom } from './billSchedule';
import { formatDate } from './dateFormat';
import type { BillTiming } from './billSchedule';
import type { MissedPayment } from './billMissed';

/** What the words read of a bill. */
export interface MissedCopyBill extends BillTiming {
  name: string;
  type?: string | null;
}

const day = (date: string) => formatDate(date, 'dayMonth');

/** Whether the bill is a subscription: it is asked whether it was cancelled. */
export function isSubscription(bill: { type?: string | null }): boolean {
  return bill.type === 'subscription';
}

/** Months from `from` to `to`, by the calendar: 30 Nov to 2 Jan is 2. */
const monthsApart = (from: string, to: string) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
  Number(to.slice(5, 7)) -
  Number(from.slice(5, 7));

/**
 * "this month" or "last month", "this year" or "last year", "this week" or "last week", or '' for
 * a date further back and for a period with no word.
 */
function periodWords(bill: BillTiming, occurrence: string, today: string): string {
  const pick = (apart: number, unit: string) =>
    apart === 0 ? `this ${unit}` : apart === 1 ? `last ${unit}` : '';
  switch (billFrequency(bill)) {
    case 'monthly':
      return pick(monthsApart(occurrence, today), 'month');
    case 'yearly':
      return pick(Number(today.slice(0, 4)) - Number(occurrence.slice(0, 4)), 'year');
    case 'weekly':
      return pick(Math.floor(daysFrom(occurrence, today) / 7), 'week');
    default:
      return '';
  }
}

/**
 * The question a missed payment asks: "Did you pay Example Home Loan this month? The payment due
 * 10 Jan hasn't shown up." for a bill or loan payment; "No Example Streaming charge since 8 Oct.
 * Did you cancel it?" for a subscription, from the day of its last payment.
 */
export function missedQuestion(
  bill: MissedCopyBill,
  missed: Pick<MissedPayment, 'occurrence' | 'since'>,
  today: string
): string {
  if (isSubscription(bill)) {
    return missed.since
      ? `No ${bill.name} charge since ${day(missed.since)}. Did you cancel it?`
      : `The ${bill.name} charge due ${day(missed.occurrence)} hasn't shown up. Did you cancel it?`;
  }
  const period = periodWords(bill, missed.occurrence, today);
  return `Did you pay ${bill.name}${period ? ` ${period}` : ''}? The payment due ${day(missed.occurrence)} hasn't shown up.`;
}

/** 1st, 2nd, 3rd, 4th... 11th, 12th, 13th, 21st. */
function ordinal(n: number): string {
  const tens = n % 100;
  const ones = n % 10;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${ones === 1 ? 'st' : ones === 2 ? 'nd' : ones === 3 ? 'rd' : 'th'}`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * "Set up a standing order": advice only, two days before the bill's date. "Ask your bank for a
 * standing order on the 8th, two days before the payment is due. The bank pays it every month, and
 * your next import shows it here." The import goes unsaid on a profile that doesn't import
 * (`imports` false). Null for a daily bill, which no standing order suits.
 */
export function standingOrderAdvice(
  bill: BillTiming,
  occurrence: string,
  imports = true
): string | null {
  const before = addDays(occurrence, -2);
  if (before === '') return null;
  // A profile that doesn't import has no next import to show it.
  const tail = (every: string) =>
    `, two days before the payment is due. The bank pays it ${every}${imports ? ', and your next import shows it here' : ''}.`;
  const weekday = WEEKDAYS[new Date(`${before}T00:00:00Z`).getUTCDay()]!;
  switch (billFrequency(bill)) {
    case 'daily':
      return null;
    case 'weekly':
      return `Ask your bank for a standing order on ${weekday}s${tail('every week')}`;
    case 'biweekly':
      return `Ask your bank for a standing order on every other ${weekday}${tail('every two weeks')}`;
    case 'yearly':
      return `Ask your bank for a standing order on ${day(before)}${tail('every year')}`;
    default:
      return `Ask your bank for a standing order on the ${ordinal(Number(before.slice(8, 10)))}${tail('every month')}`;
  }
}

/** What the Bills row reads while the import has not reached the bill's date. */
export const WAITING_FOR_IMPORT = 'Waiting for your next import';
