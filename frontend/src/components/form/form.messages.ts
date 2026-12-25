/** What every form says: its button while it saves, and the eye on a password. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  saving: 'Saving…',
  stillSaving: 'Still saving…',
  waitingForEarlier: 'Waiting for your earlier change…',
  showPassword: 'Show password',
  hidePassword: 'Hide password',
} as const

export type FormMessages = typeof EN
export const FORM = /* @__PURE__ */ defineCopy('i18n:form', EN)
