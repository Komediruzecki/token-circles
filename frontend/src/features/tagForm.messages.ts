/** What saving a tag says (tagForm.ts). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  added: 'Added "{name}" to your tags.',
  saved: 'Saved your changes to "{name}".',
  failure: "Couldn't save the tag. Try again.",
} as const

export type TagFormMessages = typeof EN
export const TAG_FORM = /* @__PURE__ */ defineCopy('i18n:tagForm', EN)
