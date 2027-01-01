/** The plans side by side: what each one adds, and its button. */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  notLoaded: "The plans didn't load.",
  monthly: 'Monthly',
  annual: 'Annual',
  monthsFree: '≈ 2 months free',
  yourPlan: 'Your plan',
  recommended: 'Recommended',
  aMonth: '/mo',
  aYear: '/yr',
  // In Croatian: "Cijena na {date}: {price}", the wording the Ministry of the Economy recommends.
  priceOn: 'Price on {date}: {price}',
  priceList: 'Price list (CSV)',
  priceListOf: 'Price list of {date} (CSV)',
  everythingIn: 'Everything in {plan}, plus',
  unlimitedProfiles: 'Unlimited profiles',
  profiles: plural({ one: '{n} profile', other: '{n} profiles' }),
  reminders: 'Email reminders',
  unlimitedReminders: 'Unlimited email reminders',
  remindersAMonth: 'Email reminders ({count}/mo)',
  // Without an account they are free and stay in the browser, so the line says what a plan adds.
  receipts: 'Receipts kept on your account',
  unlimitedReceipts: 'Unlimited receipts kept on your account',
  receiptsUpTo: 'Receipts kept on your account ({count} a profile)',
  uploadsUpTo: 'Uploads up to {size} MB',
  reports: 'Advanced reports (tax & P&L)',
  unlimitedTokens: 'API & MCP access (unlimited tokens)',
  tokens: plural({
    one: 'API & MCP access ({n} token)',
    other: 'API & MCP access ({n} tokens)',
  }),
  imports: 'Automated imports on a schedule',
  // A promise that also goes to Stripe and onto the invoice (worker/src/plans.ts).
  support: 'Priority support (reply in 1-3 working days)',
  freeForever: 'Free forever',
  granted: 'Granted, nothing to manage',
  switchToAnnual: 'Switch to annual billing',
  switching: 'Switching…',
  differenceAdded: 'The difference is added to your next invoice',
  manage: 'Manage subscription',
  redirecting: 'Redirecting…',
  manageMeans: 'Change plan, update your card, or cancel',
  billedAnnually: "You're billed annually. Get in touch to move to monthly.",
  comingSoon: 'Coming soon',
  upgrade: 'Upgrade',
  downgrade: 'Downgrade',
  notConfigured: "Billing isn't configured on the server yet, so upgrading is off.",
} as const

export type PlansMessages = typeof EN
export const PLANS = /* @__PURE__ */ defineCopy('i18n:plans', EN)
