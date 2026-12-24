/** The two mails of an account's first week: their switch in Settings. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'First-week mails',
  description:
    'Up to two in your first week: how to export statements from your bank, and what your first import found.',
  unsubscribed:
    'You unsubscribed from reminder mails with a link in one of them, which stops these two as well. Sign-in and billing mail still arrive.',
  turnedOn: 'First-week mails are on.',
  turnedOff: 'First-week mails are off.',
  notSaved: "Couldn't save that. Try again.",
} as const

export type WeekOneMessages = typeof EN
export const WEEK_ONE = /* @__PURE__ */ defineCopy('i18n:week-one', EN)
