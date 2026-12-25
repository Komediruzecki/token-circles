/** Words on buttons and beside fields that mean the same on every screen. A word with a second meaning ("Clear", "Open") is a text of its own screen. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  save: 'Save',
  edit: 'Edit',
  cancel: 'Cancel',
  close: 'Close',
  dismiss: 'Dismiss',
  tryAgain: 'Try again',
  reload: 'Reload',
  previous: 'Previous',
  next: 'Next',
} as const

export type WordsMessages = typeof EN
export const WORDS = /* @__PURE__ */ defineCopy('i18n:words', EN)
