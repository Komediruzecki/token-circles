/** The question before something happens: its button, and what it says while the work runs. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  confirm: 'Confirm',
  wentWrong: 'Something went wrong. Please try again.',
  working: 'Working…',
  mayClose:
    'This is taking longer than usual. You can close this: the action may still finish on its own.',
  keepOpen: 'This can take a few minutes. Keep this page open.',
} as const

export type ConfirmMessages = typeof EN
export const CONFIRM = /* @__PURE__ */ defineCopy('i18n:confirm', EN)
