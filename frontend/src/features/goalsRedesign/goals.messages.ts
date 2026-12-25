/** Goals: its section lines. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  yourGoals: 'Your goals',
  lookingAhead: 'Looking ahead',
} as const

export type GoalsMessages = typeof EN
export const GOALS = /* @__PURE__ */ defineCopy('i18n:goals', EN)
