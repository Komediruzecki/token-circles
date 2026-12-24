/** The screen a password account has in place of the app until its address is confirmed. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Confirm your email',
  lead: "Open the link we sent to {email} in this browser and you're in, or {again}. Opening it in another browser or on another device? Sign in there with your password, then come back to this tab.",
  // The button inside that sentence.
  again: 'send it again',
  sent: 'Sent. Open the newest email: the links before it no longer work.',
  notSent: "Couldn't send the link. Try again in a moment.",
  subscription: 'Manage or cancel your subscription',
  openingBilling: 'Opening the billing page…',
  billingNotOpened: "Couldn't open the billing page. Try again in a moment.",
  signOut: 'Sign out',
} as const

export type ConfirmEmailMessages = typeof EN
export const CONFIRM_EMAIL = /* @__PURE__ */ defineCopy('i18n:confirm-email', EN)
