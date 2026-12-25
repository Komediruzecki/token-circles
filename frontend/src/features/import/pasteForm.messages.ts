/** What the paste field says of what is pasted into it (pasteForm.ts). */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  text: 'Paste a header row and at least one row of data under it, like "date,description,amount".',
  unread: "Couldn't read the pasted rows. Try again.",
} as const

export type PasteMessages = typeof EN
export const PASTE_MESSAGES = /* @__PURE__ */ defineCopy('i18n:paste', EN)
