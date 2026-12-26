/** Dashboard's Progress: the streak, the circles, the badges, and the strip of badges on the overview. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  showingFor: 'Showing progress for {name}.',
  open: 'Open Progress',

  streak: 'Streak',
  // Under the count in the ring.
  months: plural({ one: 'month', other: 'months' }),
  everyMark: 'Every streak mark reached.',
  counts: 'A streak counts consecutive months with three or more recorded entries.',
  countsYours:
    'A streak counts consecutive months with three or more recorded entries. Nothing expires if you miss a month.',
  // {label} is the text below it, in bold.
  nextMark: plural({ one: '{label} {n} month ({toGo}).', other: '{label} {n} months ({toGo}).' }),
  nextMarkLabel: 'Next mark:',
  toGo: plural({ one: '{n} month to go', other: '{n} months to go' }),

  circles: 'Seven circles',
  yours: 'Your seven circles.',
  yoursFor: 'Your seven circles for {name}.',
  allReached: 'All 7 circles reached.',
  allReachedFor: 'All 7 circles reached for {name}.',
  at: 'Circle {n} of 7: {circle}.',
  atFor: 'Circle {n} of 7: {circle} for {name}.',
  reached: '{n} of 7 reached',
  circle: select({ reached: 'Reached', current: 'Current', upcoming: 'Ahead' }),

  badges: 'Badges',
  badgesEarned: 'Earned {n} of {all}.',
  filter: 'Filter badges',
  all: 'All ({n})',
  earned: 'Earned ({n})',
  remaining: 'Remaining ({n})',

  // The strip on the overview.
  strip: 'Badges and streak',
  streakOpens: '{streak}. Open Progress',
  noBadges: 'No badges earned yet.',
  firstBadge: 'Your first badge lands after three entries in a month.',
  seeAll: 'See all',
  seeAllOf: 'See all ({n}/{all})',
  seeAllBadges: 'See all badges',
  seeAllBadgesOf: 'See all badges ({n} of {all})',
} as const

export type ProgressViewMessages = typeof EN
export const PROGRESS_VIEW = /* @__PURE__ */ defineCopy('i18n:progressView', EN)
