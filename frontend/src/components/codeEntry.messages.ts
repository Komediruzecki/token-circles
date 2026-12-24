/** The button beside a code field that pastes the code. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  paste: 'Paste code',
  blocked: 'Paste was blocked. Press and hold the field to paste instead.',
  noCode: 'No code on the clipboard. Copy it from your app first.',
} as const

export type CodeEntryMessages = typeof EN
export const CODE_ENTRY = /* @__PURE__ */ defineCopy('i18n:code-entry', EN)
