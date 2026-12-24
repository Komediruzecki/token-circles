/** Why the confirm link was not sent again, where the answer brought no words of its own. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  tooMany: 'Too many requests. Try again a little later.',
  // {status} is the answer's number, 502.
  failed: 'Could not resend the email ({status})',
} as const

export type NotResentMessages = typeof EN
export const NOT_RESENT = /* @__PURE__ */ defineCopy('i18n:confirm-link-not-resent', EN)
