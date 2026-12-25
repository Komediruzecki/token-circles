/** What a form on a line says itself: its dates, its lists of choices, and the way out of it. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  /** The first choice of a list that may stay empty. */
  none: 'None',
  /** The last of a list a person can add to. */
  add: 'New',
  find: 'Find',
  nothingFound: 'Nothing by that name',
  addIt: 'Add',
  adding: 'Adding…',
  date: 'Date',
  month: 'Month',
  year: 'Year',
  monthBefore: 'The month before',
  monthAfter: 'The next month',
  today: 'Today',
  yesterday: 'Yesterday',
  tomorrow: 'Tomorrow',
  lastDay: 'Last day',
  halfYear: 'In 6 months',
  oneYear: 'In a year',
  twoYears: 'In 2 years',
} as const

export type LineFormMessages = typeof EN
export const LINE = /* @__PURE__ */ defineCopy('i18n:lineForm', EN)
