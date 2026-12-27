/** Settings, Account: the address, how it signs in, and the way out. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  linkNotSent: "Couldn't send the link. Try again.",
  sending: 'Sending…',
  sendLinkForNewPassword: 'Send a link to set a new password',
  sendLinkForPassword: 'Send a link to set a password',
  linkSent: 'We sent a link to {email}.',
  emailAndSignIn: 'Email and sign-in',
  emailAddress: 'Email address',
  addressTaken:
    "Another account uses {email} now, so this change can't finish. Cancel it, or save a different address.",
  linkSentToNew: 'We sent a link to {email}. Your sign-in address changes when you open it.',
  sendLinkAgain: 'Send the link to {email} again',
  sendAgain: 'Send again',
  cancelChangeHint: 'Keep your current address and stop the link from working',
  cancelChange: 'Cancel change',
  saving: 'Saving…',
  changeAddress: 'Change address',
  signsInWith: 'Signs in with',
  plan: 'Plan',
  security: 'Security',
  signOut: 'Sign out',
  googleOrPassword: 'Google or password',
  emailAndPassword: 'Email and password',
  linkSentAgain: 'Link sent again to {email}.',
  linkNotSentAgain: 'Could not send the link. Try again.',
  changeCanceledKeeps: 'Email change canceled. Your account keeps {email}.',
  changeCanceled: 'Email change canceled.',
  changeNotCanceled: 'Could not cancel the change. Try again.',
} as const

export type AccountMessages = typeof EN
export const ACCOUNT = /* @__PURE__ */ defineCopy('i18n:settings-account', EN)
