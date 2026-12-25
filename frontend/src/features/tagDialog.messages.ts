/** Adding a tag, and changing one (TagDialog.tsx). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  add: 'Add tag',
  edit: 'Edit tag',
  close: 'Close tag dialog',
  submit: 'Add',
  adding: 'Adding…',
  name: 'Name',
  color: 'Color',
} as const

export type TagDialogMessages = typeof EN
export const TAG_DIALOG = /* @__PURE__ */ defineCopy('i18n:tagDialog', EN)
