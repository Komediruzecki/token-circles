/** The frame around the changelog (ChangelogModal.tsx). What is in it is written in English. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Changelog',
  close: 'Close changelog',
  latest: 'Latest',
} as const

export type ChangelogMessages = typeof EN
export const CHANGES = /* @__PURE__ */ defineCopy('i18n:changelog', EN)
