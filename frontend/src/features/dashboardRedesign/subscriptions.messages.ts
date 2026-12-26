/** Dashboard's Subscriptions (SubscriptionsView.tsx). An amount comes written, as "€1,234.50". */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  // One of the view's two reads failed. The reason, where there is one, stands after it.
  noBills: "Your bills didn't load, so this shows your recurring charges only.",
  noRecurring: "Your recurring charges didn't load, so this shows your bills only.",

  next30: 'Next 30 days',
  due: plural({
    one: '{amount} due across {n} charge between {from} and {to}.',
    other: '{amount} due across {n} charges between {from} and {to}.',
  }),
  noneDue: 'No recurring charges due in the next 30 days.',
  noItems: 'No recurring items yet.',
  addItems: 'Add bills or recurring expenses to see upcoming charges here.',
  nothingBetween: 'Nothing scheduled between {from} and {to}.',
  inNext30: plural({
    one: '{n} charge in the next 30 days',
    other: '{n} charges in the next 30 days',
  }),
  lineLabel: 'Charges in the next 30 days',
  today: 'Today',
  tomorrow: 'Tomorrow',
  // A day on the line, for a screen reader: one charge, or several with their names.
  charge: '{name}, {amount} on {date}',
  charges: plural({
    one: '{n} charge on {date}, totalling {amount}: {names}',
    other: '{n} charges on {date}, totalling {amount}: {names}',
  }),
  chargesOn: 'Charges on {date}',
  dayTotal: plural({
    one: '{date} · {n} charge · {amount}',
    other: '{date} · {n} charges · {amount}',
  }),

  everyMonth: 'Every month',
  noMonthly: 'No recurring bills or subscriptions yet.',
  aYear: plural({ one: '{amount} a year · {n} item', other: '{amount} a year · {n} items' }),
  byCategory: 'Monthly recurring spend by category ({amount} a month).',

  items: 'Recurring items',
  itemsInfo: 'Yearly plans show their monthly share.',
  trackBills: 'Track regular bills on the Bills page to plan the month ahead.',
  openBills: 'Open Bills',
  // The table's columns.
  name: 'Name',
  category: 'Category',
  cadence: 'Cadence',
  nextDue: 'Next due',
  monthlyShare: 'Monthly share',
  charged: 'Charge',
  aMonth: '{amount}/mo',
  // A charge by how often it comes. A monthly one is the amount alone.
  each: select({
    yearly: '{amount}/yr',
    annual: '{amount}/yr',
    weekly: '{amount}/wk',
    biweekly: '{amount}/2wk',
  }),
  frequency: select({
    daily: 'Daily',
    weekly: 'Weekly',
    biweekly: 'Biweekly',
    monthly: 'Monthly',
    yearly: 'Yearly',
    annual: 'Annual',
  }),
  // What the app files a charge under that has no category of the person's.
  filedUnder: select({
    Bills: 'Bills',
    Subscriptions: 'Subscriptions',
    AI: 'AI',
    Books: 'Books',
    Cloud: 'Cloud',
    Communication: 'Communication',
    Development: 'Development',
    Fitness: 'Fitness',
    Gaming: 'Gaming',
    Music: 'Music',
    News: 'News',
    Other: 'Other',
    Security: 'Security',
    Shopping: 'Shopping',
    Software: 'Software',
    Streaming: 'Streaming',
  }),
} as const

export type SubscriptionsMessages = typeof EN
export const SUBSCRIPTIONS = /* @__PURE__ */ defineCopy('i18n:dashboard-subscriptions', EN)
