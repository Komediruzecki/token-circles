/** What a payment that hasn't shown up asks (billMissedCopy.ts), in the app and in the bills mail. */
import { defineCopy, ordinal, select } from './i18n/copy';

const EN = {
  noChargeSince: 'No {bill} charge since {day}. Did you cancel it?',
  chargeNotSeen: "The {bill} charge due {day} hasn't shown up. Did you cancel it?",
  // By when its date was, from today. Further back, or for another period, it names none.
  didYouPay: select({
    thisWeek: "Did you pay {bill} this week? The payment due {day} hasn't shown up.",
    lastWeek: "Did you pay {bill} last week? The payment due {day} hasn't shown up.",
    thisMonth: "Did you pay {bill} this month? The payment due {day} hasn't shown up.",
    lastMonth: "Did you pay {bill} last month? The payment due {day} hasn't shown up.",
    thisYear: "Did you pay {bill} this year? The payment due {day} hasn't shown up.",
    lastYear: "Did you pay {bill} last year? The payment due {day} hasn't shown up.",
    before: "Did you pay {bill}? The payment due {day} hasn't shown up.",
  }),

  // A standing order, two days before the bill's date: when to ask for one, and what it does.
  orderWeekly: select({
    sunday: 'Ask your bank for a standing order on Sundays, two days before the payment is due.',
    monday: 'Ask your bank for a standing order on Mondays, two days before the payment is due.',
    tuesday: 'Ask your bank for a standing order on Tuesdays, two days before the payment is due.',
    wednesday:
      'Ask your bank for a standing order on Wednesdays, two days before the payment is due.',
    thursday:
      'Ask your bank for a standing order on Thursdays, two days before the payment is due.',
    friday: 'Ask your bank for a standing order on Fridays, two days before the payment is due.',
    saturday:
      'Ask your bank for a standing order on Saturdays, two days before the payment is due.',
  }),
  orderBiweekly: select({
    sunday:
      'Ask your bank for a standing order on every other Sunday, two days before the payment is due.',
    monday:
      'Ask your bank for a standing order on every other Monday, two days before the payment is due.',
    tuesday:
      'Ask your bank for a standing order on every other Tuesday, two days before the payment is due.',
    wednesday:
      'Ask your bank for a standing order on every other Wednesday, two days before the payment is due.',
    thursday:
      'Ask your bank for a standing order on every other Thursday, two days before the payment is due.',
    friday:
      'Ask your bank for a standing order on every other Friday, two days before the payment is due.',
    saturday:
      'Ask your bank for a standing order on every other Saturday, two days before the payment is due.',
  }),
  orderMonthly: ordinal({
    one: 'Ask your bank for a standing order on the {n}st, two days before the payment is due.',
    two: 'Ask your bank for a standing order on the {n}nd, two days before the payment is due.',
    few: 'Ask your bank for a standing order on the {n}rd, two days before the payment is due.',
    other: 'Ask your bank for a standing order on the {n}th, two days before the payment is due.',
  }),
  orderYearly: 'Ask your bank for a standing order on {day}, two days before the payment is due.',
  bankPays: select({
    weekly: 'The bank pays it every week.',
    biweekly: 'The bank pays it every two weeks.',
    monthly: 'The bank pays it every month.',
    yearly: 'The bank pays it every year.',
  }),
  bankPaysAndImport: select({
    weekly: 'The bank pays it every week, and your next import shows it here.',
    biweekly: 'The bank pays it every two weeks, and your next import shows it here.',
    monthly: 'The bank pays it every month, and your next import shows it here.',
    yearly: 'The bank pays it every year, and your next import shows it here.',
  }),
} as const;

export type BillMissedMessages = typeof EN;
export const BILL_MISSED = /* @__PURE__ */ defineCopy('i18n:bill-missed', EN);
