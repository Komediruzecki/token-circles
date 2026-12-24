/** Setting a new password from the link in a reset email. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  checking: 'Checking your reset link…',
  gone: 'This reset link is invalid or has expired. Request a new one from the sign-in screen.',
  // The reason follows it.
  unchecked: "Your reset link wasn't checked, so it may still work.",
  done: 'Password updated. Redirecting to sign in…',
  lead: 'Choose a new password.',
  password: 'New password',
  confirm: 'Confirm new password',
  set: 'Set new password',
  setting: 'Setting your password…',
  backToSignIn: 'Back to sign in',
  support: "Didn't get the email? Contact support",
} as const

export type ResetPasswordMessages = typeof EN
export const RESET_PASSWORD = /* @__PURE__ */ defineCopy('i18n:reset-password', EN)
