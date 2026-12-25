/**
 * The prints in words: the twelve months a seal is drawn of, the one filling in, and what a year
 * kept (copy.ts, money.ts, and the page's parts in features/progress).
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  about: 'About prints',
  /** Behind the (i) beside a print: what a print is, how to read one and what it leaves out. */
  info: 'One print for every twelve months in a row. Read it like a clock, from the top: one petal for each month, longer the more that month spent. The woven band swells where a month kept money and turns copper where it spent more than came in. Only the shape of your year is on a print.',
  first: 'Your first print',
  next: 'Next print',
  place: 'Print {n} of {total}',
  shareOf: 'Share the print for {year}',
  openOf: 'Open the print for {year}',

  // Twelve months that start in another month than January: "June 2025 to May 2026".
  span: '{from} to {to}',

  // The one filling in.
  /** Under a plate with nothing on it yet. */
  empty:
    'It fills in here, one petal for each month you track. A month counts once it holds three entries.',
  months: '{n} of 12 months',
  monthsUpTo: '{n} of 12 months, up to {month}',
  noEntries: '{month} has no entries yet; a month counts once it holds three.',
  tooFew: plural({
    one: '{month} has {n} entry; a month counts once it holds three.',
    other: '{month} has {n} entries; a month counts once it holds three.',
  }),
  /** By how many months are left. */
  finish: select({
    1: 'One more tracked month finishes it.',
    2: 'Two more tracked months in a row finish it.',
    3: 'Three more tracked months in a row finish it.',
    4: 'Four more tracked months in a row finish it.',
    5: 'Five more tracked months in a row finish it.',
    6: 'Six more tracked months in a row finish it.',
    7: 'Seven more tracked months in a row finish it.',
    8: 'Eight more tracked months in a row finish it.',
    9: 'Nine more tracked months in a row finish it.',
    10: 'Ten more tracked months in a row finish it.',
    11: 'Eleven more tracked months in a row finish it.',
  }),
  startsWith: 'Starts with {month}.',
  startsNext: 'Starts with your next tracked month.',
  running: '{month} is still running, so its petal can still change.',

  // What stands out on it, and a month read off it.
  mostBoth: 'Most kept in {kept}, most spent in {spent}.',
  mostKept: 'Most kept in {month}.',
  mostSpent: 'Most spent in {month}.',
  monthKept: '{month}: {income} in, {spent} spent, {kept} kept',
  monthOver: '{month}: {income} in, {spent} spent, {over} more out than in',

  // Shared as a picture.
  share: 'Share',
  shareText: 'Twelve months of my money, drawn as a seal by Token Circles.',
  shareTitle: select({ first: 'My first print', other: 'My print' }),
  saved: 'Print saved as a PNG.',
  notDrawn: 'Could not draw the print as an image.',
} as const

export type PrintsMessages = typeof EN
export const PRINTS = /* @__PURE__ */ defineCopy('i18n:prints', EN)
