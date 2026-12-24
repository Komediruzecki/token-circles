/** Settings, General: installing the app, the base currency, about this space and email reminders. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  install: 'Install as an app',
  baseCurrency: 'Base currency',
  aboutSpace: 'About this space',
  aboutSpaceInfo: 'Each space keeps its own answers.',
  answersTotalsOnly:
    'The owner shares totals only for this profile, so its answers stay with them.',
  answersViewOnly:
    'The owner shares this profile as View only, so its answers are theirs to change.',
  reminders: 'Email reminders',
  alertsArePremium:
    'Email alerts are a Premium feature. {plans} to enable budget alerts and spending reports.',
  seePlans: 'See plans',
  mailsGoTo: 'Mails go to {email}',
  change: 'Change',
  unsubscribed: 'You turned reminder mails off with the unsubscribe link in one of them.',
  resubscribeHint:
    'Start budget alerts, spending reports and bill reminders again, as your switches are saved',
  resubscribe: 'Send me reminders again',
  notifications: 'Enable email notifications',
  budgetAlerts: 'Budget alerts (weekly)',
  spendingReport: 'Spending report (biweekly)',
  upcomingBills: 'Upcoming bills (daily)',
  withSubscriptions: 'Subscriptions too, and ask when one stops charging',
  subscriptionsInMail: 'Subscriptions in the bills email',
  saveNotifications: 'Save notification settings',
  testMailHint: 'Send a test email to check delivery',
  testMail: 'Test',
  testSpendingHint: 'Emails you the real spending report, built from your data, right now',
  testSpending: 'Spending',
  testBudgetHint: 'Emails you the real budget alert, built from your data, right now',
  testBudget: 'Budget',
  testBillsHint: 'Emails you the real upcoming-bills reminder, built from your data, right now',
  testBills: 'Bills',
  remindersBack: 'Reminder mails are back on.',
  remindersNotBack: "Couldn't turn reminder mails back on. Try again.",
  mailNotSetUp: 'Email is not configured on the server yet (no-op in dev).',
  spendingSent: 'Spending-report preview sent. Check your inbox.',
  budgetSent: 'Budget-alert preview sent. Check your inbox.',
  billsSent: 'Bills-reminder preview sent. Check your inbox.',
  testSent: 'Test email sent. Check your inbox.',
  testMailFailed: "Couldn't send the test email. Try again.",
  currencySet: 'Base currency set to {code}.',
  currencyNotChanged: "Couldn't change the base currency. Try again.",
} as const

export type GeneralMessages = typeof EN
export const GENERAL = /* @__PURE__ */ defineCopy('i18n:settings-general', EN)
