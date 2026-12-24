/**
 * What a screen says when the thing it made was saved but can't be shown: the answer and the list
 * failed. A sentence for each thing, because "saved" goes by the thing in other languages.
 */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  account:
    'The account "{name}" was saved, but Token Circles didn\'t send it back, so this screen can\'t show it yet. Reload to see it.',
  cashAccount:
    "The Cash account was saved, but Token Circles didn't send it back, so this screen can't show it yet. Reload to see it.",
  category:
    'The category "{name}" was saved, but Token Circles didn\'t send it back, so this screen can\'t show it yet. Reload to see it.',
  loan: 'The loan "{name}" was saved, but Token Circles didn\'t send it back, so this screen can\'t show it yet. Reload to see it.',
  loanBill:
    'The bill for "{loan}" was saved, but Token Circles didn\'t send it back, so this screen can\'t show it yet. Reload to see it.',
  person:
    '"{name}" was saved, but Token Circles didn\'t send it back, so this screen can\'t show it yet. Reload to see it.',
  profile:
    'The profile "{name}" was saved, but Token Circles didn\'t send it back, so this screen can\'t show it yet. Reload to see it.',
  sheet:
    "The sheet was saved, but Token Circles didn't send it back, so this screen can't show it yet. Reload to see it.",
  space:
    'The space "{name}" was saved, but Token Circles didn\'t send it back, so this screen can\'t show it yet. Reload to see it.',
  tag: 'The tag "{name}" was saved, but Token Circles didn\'t send it back, so this screen can\'t show it yet. Reload to see it.',
} as const

export type SavedNotShownMessages = typeof EN
export const SAVED_NOT_SHOWN = /* @__PURE__ */ defineCopy('i18n:saved-not-shown', EN)
