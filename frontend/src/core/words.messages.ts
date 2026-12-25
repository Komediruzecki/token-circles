/** Words on buttons and beside fields that mean the same on every screen. A word with a second meaning ("Clear", "Open") is a text of its own screen. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  save: 'Save',
  // The button of a form that makes a new one, and what it reads while it does. Its title says of what.
  add: 'Add',
  adding: 'Adding…',
  edit: 'Edit',
  cancel: 'Cancel',
  close: 'Close',
  dismiss: 'Dismiss',
  tryAgain: 'Try again',
  reload: 'Reload',
  previous: 'Previous',
  next: 'Next',
  // What a dash says to a screen reader, in place of a figure that could not be read.
  notLoaded: 'Not loaded',
} as const

export type WordsMessages = typeof EN
export const WORDS = /* @__PURE__ */ defineCopy('i18n:words', EN)
