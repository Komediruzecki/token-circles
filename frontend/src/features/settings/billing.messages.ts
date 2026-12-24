/** Settings, Account, Plan & billing. */
import { defineCopy, select } from '../../../../shared/i18n/copy'

const EN = {
  yourPlan: 'Your plan',
  planNotLoaded: "Your plan didn't load.",
  redirecting: 'Redirecting…',
  manage: 'Manage or cancel your subscription',
  portalFailed: "Couldn't open the billing portal. Try again.",
  confirmEmailFirst:
    'Confirm your email address before subscribing. Receipts, renewal notices and the way back into your account all go there.',
  upgradeNeedsEmail: 'Upgrading is available once your email address is confirmed.',
  basic: 'Basic',
  advanced: 'Advanced',
  ultimate: 'Ultimate',
  free: 'Free',
  onFree: "You're on the Free plan.",
  canceled: 'Your {plan} plan is canceled. You keep access until {date}, then move to Free.',
  pastDue: 'Your {plan} plan payment is past due. Update your card to keep access.',
  updating: 'Updating your plan…',
  switchedTo: 'Switched to the {plan} plan.',
  nextStepLost:
    "Token Circles didn't send the next step back. If your plan doesn't show here in a minute, reload and choose it again.",
  alreadyOn: "You're already on the {plan} plan.",
  restarting: 'Restarting your plan…',
  resumed: 'Back on the {plan} plan. It will renew, not end.',
  changedSoon: 'Plan changed. It will show here once Stripe confirms it. Reload if it does not.',
  confirming: 'Confirming your subscription with Stripe…',
  activated: '{plan} plan activated.',
  paymentReceived:
    'Payment received. Your plan will appear here once Stripe confirms it. Reload if it does not.',
  checkoutCanceled: 'Checkout canceled.',
  checkoutFailed: "Couldn't start checkout. Try again.",
  onPlan: select({
    annual: "You're on the {plan} plan, billed annually.",
    monthly: "You're on the {plan} plan, billed monthly.",
    other: "You're on the {plan} plan.",
  }),
  renews: 'It renews on {date}.',
  granted: "You're on the {plan} plan, granted. No payment method is attached.",
  grantedUntil: "You're on the {plan} plan, granted until {date}. No payment method is attached.",
} as const

export type BillingMessages = typeof EN
export const BILLING = /* @__PURE__ */ defineCopy('i18n:settings-billing', EN)
