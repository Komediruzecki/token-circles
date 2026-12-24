/** The button that sends the link to confirm an address again. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  resend: 'Resend',
  sending: 'Sending...',
  sent: 'Sent. Check your inbox.',
  notSent: 'Could not resend the email',
} as const

export type ResendMessages = typeof EN
export const RESEND = /* @__PURE__ */ defineCopy('i18n:resend-verification', EN)
