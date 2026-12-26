/**
 * The words for a missed payment (shared/billMissed.ts), the same on the Bills page, in Activity,
 * on the Dashboard and in the bills email. Bills and loan payments ask whether they were paid;
 * subscriptions ask whether they were cancelled, as a missing charge usually means a cancelled plan
 * or an expired card. Dates read as "10 Jan".
 */
import { BILL_MISSED } from './billMissed.messages';
import { addDays, weekdayOf } from './calendarMonths';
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

/** When a date was, seen from today: this month or the last, by the bill's own period. */
function whenDue(bill: BillTiming, occurrence: string, today: string) {
  switch (billFrequency(bill)) {
    case 'monthly':
      return (['thisMonth', 'lastMonth'] as const)[monthsApart(occurrence, today)];
    case 'yearly':
      return (['thisYear', 'lastYear'] as const)[
        Number(today.slice(0, 4)) - Number(occurrence.slice(0, 4))
      ];
    case 'weekly':
      return (['thisWeek', 'lastWeek'] as const)[Math.floor(daysFrom(occurrence, today) / 7)];
    default:
      return undefined;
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
      ? BILL_MISSED.noChargeSince({ bill: bill.name, day: day(missed.since) })
      : BILL_MISSED.chargeNotSeen({ bill: bill.name, day: day(missed.occurrence) });
  }
  return BILL_MISSED.didYouPay(whenDue(bill, missed.occurrence, today) ?? 'before', {
    bill: bill.name,
    day: day(missed.occurrence),
  });
}

/** By `weekdayOf`: 0 is Sunday. */
const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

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
  const frequency = billFrequency(bill);
  if (frequency === 'daily') return null;
  // A profile that doesn't import has no next import to show it.
  const pays = (imports ? BILL_MISSED.bankPaysAndImport : BILL_MISSED.bankPays)(frequency);
  const weekday = WEEKDAYS[weekdayOf(before)]!;
  switch (frequency) {
    case 'weekly':
      return `${BILL_MISSED.orderWeekly(weekday)} ${pays}`;
    case 'biweekly':
      return `${BILL_MISSED.orderBiweekly(weekday)} ${pays}`;
    case 'yearly':
      return `${BILL_MISSED.orderYearly({ day: day(before) })} ${pays}`;
    default:
      return `${BILL_MISSED.orderMonthly(Number(before.slice(8, 10)))} ${pays}`;
  }
}

/**
 * What the Bills row reads while the import has not reached the bill's date. It moves with the rest of
 * Bills (docs/plans/languages.md).
 */
export const WAITING_FOR_IMPORT = 'Waiting for your next import';
