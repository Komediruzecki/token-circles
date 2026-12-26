/**
 * What the API answers for what a plan doesn't hold, for API tokens, and for a payment that could not
 * start (worker/src/plan.ts, routes/billing.ts, routes/api-tokens.ts).
 */
import { defineCopy, plural } from './i18n/copy';

const EN = {
  receipts: 'Receipt storage is a paid feature. Upgrade to upload receipts.',
  reports:
    'Advanced reporting (tax & P&L) is a paid feature. Upgrade to Basic or higher to unlock it.',
  api: 'API access is a paid feature. Upgrade to Basic or higher to use API tokens.',
  apiTokens: 'API access is a paid feature. Upgrade to Basic or higher to create API tokens.',
  reminderMails: 'Email alerts are a premium feature. Upgrade to get reminder mails.',
  testMails: 'Email alerts are a premium feature. Upgrade to send or preview them.',
  scheduledImports:
    'Scheduled imports are an Advanced feature. Upgrade, or set this source to Manual.',
  // API tokens.
  tokenLimit: plural({
    one: 'Your plan allows {n} API token. Revoke one, or upgrade for more.',
    other: 'Your plan allows {n} API tokens. Revoke one, or upgrade for more.',
  }),
  tokenName: 'A token name is required.',
  tokenGone: 'Token not found.',
  // Paying.
  confirmEmailFirst: 'Confirm your email address before subscribing',
  noBillingYet: 'No billing account yet',
  billingDown: 'Billing is temporarily unavailable. Please try again shortly.',
  checkoutFailed:
    'Could not start checkout. Something is wrong on our side, and it has been logged.',
} as const;

export type PlanAnswers = typeof EN;
export const PLAN_ANSWERS = /* @__PURE__ */ defineCopy('i18n:plan-answers', EN);
