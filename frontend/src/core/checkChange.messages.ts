/** The question before a change inside a checked period (checkChange.ts). What it changes comes with it. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Change a checked period?',
  change: 'Change it anyway',
  keep: 'Keep my check',
  kept: 'Not saved. Your balance check stays as it was.',
} as const

export type CheckChangeMessages = typeof EN
export const CHECK_CHANGE = /* @__PURE__ */ defineCopy('i18n:check-change', EN)
