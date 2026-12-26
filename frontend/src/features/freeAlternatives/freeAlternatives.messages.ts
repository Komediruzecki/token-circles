/**
 * The free alternatives to a subscription (FreeAlternativesList.tsx, FreeAlternativesRow.tsx). What
 * is said of each program is in the index itself (shared/freeAlternatives.json).
 */
import { defineCopy, select } from '../../../../shared/i18n/copy'

const EN = {
  row: 'Free alternatives',
  /** {to} is the part in a lighter colour: "to Example Music". */
  title: 'Free alternatives {to}',
  to: 'to {name}',
  back: 'Back to {name}',
  verdict: select({
    replaces: 'Replaces it',
    part: 'Replaces part of it',
    none: 'No real replacement',
  }),
  youPay: 'You pay',
  aYear: '{amount} a year',
  paused: 'Paused, so you pay nothing now',
  freePlan: 'Its own free plan',
  instead: 'Instead of it',
  /** How long the move to a program takes. */
  move: select({ easy: 'Under an hour', evening: 'An evening', project: 'A project' }),
  giveUp: 'You give up',
  toSwitch: 'To switch',
  // What a program runs on. The names of systems and devices stay as they are.
  runsOn: select({ browser: 'browser', 'e-readers': 'e-readers', TV: 'TV' }),
  openSource: 'Open source',
  needsServer: 'needs a server',
  opens: '(website, opens in a new tab)',
  checked: 'Checked {day}',
} as const

export type FreeAlternativesMessages = typeof EN
export const FREE_WAYS = /* @__PURE__ */ defineCopy('i18n:freeAlternatives', EN)
