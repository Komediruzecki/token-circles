/**
 * The few words that fit inside a circle as Progress draws it, and how long the rest of it takes
 * (path.ts). A figure stands over its line: "€24,000", and "21% of €110,546" under it.
 */
import { defineCopy, plural, select } from '../i18n/copy';

const EN = {
  // Under a reached circle's name.
  months: plural({ one: '{n} month', other: '{n} months' }),
  left: '{amount} left a month',
  leftShort: '{amount} left',
  covered: 'Spending covered',
  inReach: '{amount} in reach',
  nothingNeeded: 'Nothing needed',
  putBy: plural({ one: '{n} month put by', other: '{n} months put by' }),
  twoYears: '2 years set aside',
  amountReached: '{amount} reached',

  // Under the figure of the circle being worked on.
  ofAYear: 'of 12 months',
  sorted: 'of spending sorted',
  // Against what it asks for: money there is once, or each month.
  short: select({ once: 'short of {target}', monthly: 'short of {target} a month' }),
  of: select({ once: 'of {target}', monthly: 'of {target} a month' }),
  shareOf: select({ once: '{share} of {target}', monthly: '{share} of {target} a month' }),
  // Beside the share, where that is the large one.
  amountOf: select({ once: '{amount} of {target}', monthly: '{amount} of {target} a month' }),
  days: plural({ one: '{n} day', other: '{n} days' }),
  ofAMonth: 'of a month',
  ofMonths: plural({ one: 'of {n} month', other: 'of {n} months' }),
  owed: 'owed at {rate}',
  owedNoRate: 'owed, no rate set',
  // Under the number of them.
  monthsPutBy: plural({ one: 'months put by', other: 'months put by' }),

  // How long the rest takes if the person keeps what they kept lately.
  underAMonth: 'Less than a month at your pace',
  aMonth: 'About a month at your pace',
  aboutMonths: plural({
    one: 'About {n} month at your pace',
    other: 'About {n} months at your pace',
  }),
  // {n} can be a half: 7½.
  aboutYears: plural({
    one: 'About {n} year at your pace',
    other: 'About {n} years at your pace',
  }),
} as const;

export type PathMessages = typeof EN;
export const PATH = /* @__PURE__ */ defineCopy('i18n:circle-path', EN);
