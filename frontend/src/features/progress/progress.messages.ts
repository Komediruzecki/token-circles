/**
 * Progress: its years, its badges and its articles, and the figures beside a year. The circles are in
 * core/guidance.messages.ts, a print's own words in core/prints/prints.messages.ts, Worth a look in
 * core/achievements/advice.messages.ts, and each badge in core/achievements/badges.messages.ts.
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  // What a year kept: a large figure over its caption, and the same in a row.
  over: 'more out than in',
  keptOf: 'kept of {income}',
  keptCaption: 'kept',
  spentCaption: 'spent',
  keptAmount: '{amount} kept',
  overAmount: '{amount} more out than in',

  // The figures beside it.
  streak: 'Streak',
  cameIn: 'Came in',
  spent: 'Spent',
  bestMonth: 'Best month',
  bestMonthKept: '{month}, {amount} kept',
  topCategory: 'Top category',
  categorySpent: '{category}, {amount}',
  uncategorised: 'Uncategorised',

  // Its months, one line each.
  monthByMonth: 'Month by month',
  month: 'Month',
  /** Over the months, where the currency is written in letters: "In HUF". */
  inCurrency: 'In {currency}',
  in: 'In',
  kept: 'Kept',
  entries: plural({ one: '{n} entry', other: '{n} entries' }),

  // A calendar year.
  soFar: '{year} so far',
  inReview: '{year} in review',
  review: 'Year in review',
  trackedMonths: 'Tracked months',
  entriesHeading: 'Entries',

  // The line of all of them.
  keptEachYear: 'Kept each year',
  aboutLine: 'About this line',
  aboutLineText: 'What came in, less what went out. A month counts once it holds three entries.',
  year: 'Year',
  yearRead: '{year}, {kept}',

  // The badges, one badge, and all of them.
  badges: 'Badges',
  badge: 'Badge',
  aboutBadges: 'About badges',
  badgesText:
    "Badges are worked out from this profile's data, on this device. Nothing leaves it unless you tap Share.",
  earned: '{n} of {total} earned',
  album: '{n} of {total} badges',
  inBand: '{n} of {total}',
  badgeEarned: '{badge}, earned {month}',
  badgeNotEarned: '{badge}, not earned yet',
  earnedIn: 'Earned in {month}',
  notEarned: 'Not earned yet',
  monthsLeft: plural({ one: '{n} more tracked month', other: '{n} more tracked months' }),
  share: 'Share',
  cardSaved: 'Share card saved as a PNG.',
  cardNotBuilt: 'Could not build the share card.',

  // The articles on the about site.
  articles: 'Articles',
  lesson: 'Lesson',
  newTab: '(opens in a new tab)',
} as const

export type ProgressMessages = typeof EN
export const PROGRESS = /* @__PURE__ */ defineCopy('i18n:progress', EN)
