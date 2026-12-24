/** What a link from an email did to the account's address, or why it did nothing. */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  confirmed: 'Email confirmed. Your account is all set.',
  expired: 'That link has expired.',
  gone: "That link doesn't work anymore.",
  // The same on a screen that can send the link again.
  problem: select({
    expired: 'That link has expired. Send the link again for a fresh one.',
    gone: "That link doesn't work anymore. Send the link again for a fresh one.",
  }),

  // The link that moves the account to a new address.
  changed: 'Email changed. Your account uses the new address from now on.',
  // It no longer waits in Settings then, so there is nothing to send again.
  changeExpired:
    'That email change link has expired. Save the new address in Settings to get a fresh one.',
  changeTaken: 'Another account uses that address now, so your email stays as it was.',

  // Opened while another account is signed in.
  otherAccount: select({
    confirm:
      'That link is for another account. Sign out, then sign in to that account, and its address is confirmed as soon as you do.',
    change:
      'That link is for another account. Sign out, then sign in to that account, and the change is made as soon as you do.',
  }),
} as const

export type EmailLinkMessages = typeof EN
export const EMAIL_LINK = /* @__PURE__ */ defineCopy('i18n:email-link', EN)
