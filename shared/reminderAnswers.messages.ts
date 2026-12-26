/**
 * What the API answers when reminder mails cannot be turned on again, or a test of one not sent
 * (worker/src/routes/notifications.ts).
 */
import { defineCopy } from './i18n/copy';

const EN = {
  turnOnFirst: 'Turn on email notifications and at least one reminder, save, then try again.',
  noEmail: 'No email on your account',
  // What a test of a reminder has nothing to show of.
  noSpending: 'No spending data to build a report from yet',
  noBills: 'No bills due within the next week',
  noBudgets: 'No budgets with spending to build an alert from yet',
} as const;

export type ReminderAnswers = typeof EN;
export const REMINDER_ANSWERS = /* @__PURE__ */ defineCopy('i18n:reminder-answers', EN);
