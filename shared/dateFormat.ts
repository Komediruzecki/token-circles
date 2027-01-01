/**
 * Dates as the app writes them: day first, with the month's name, "4 Nov 2026". The same words in
 * every browser and on the Worker, whatever language the browser is set to. In another language of
 * the app's (i18n/languages.ts) they are as that language writes them: "4. stu 2026." in Croatian.
 *
 * Every page used to format its own: Goals and the bill calendar wrote "Nov 4, 2026" (en-US),
 * Accounts and Analytics the browser's own numeric form ("11/4/2026" in an English (US)
 * browser), Housing's month names followed the browser's language. They all come here now. The
 * month names are written out rather than asked of Intl, so September is "Sep" everywhere: en-GB
 * writes "Sept", and the period bar, the charts and the loan schedule already write "Sep".
 *
 * A stored date is a calendar day, 'YYYY-MM-DD', and is read without a clock:
 * `new Date('2026-11-04')` is midnight UTC, which anywhere west of Greenwich is still 3 November,
 * so a page that formatted it in the local zone showed every date a day early there.
 */

import { daysInMonth } from './daysInMonth.ts';
import { intlTag, language, testWriterNow, type Language } from './i18n/languages.ts';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** A day on the calendar. `month` counts from 1. */
export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

/**
 * The calendar day a stored value names, or null.
 *
 * - 'YYYY-MM-DD', read as written. Anything after the tenth character is ignored, so a legacy row
 *   that stored a full `toISOString()` lands on the date it was written with.
 * - 'YYYY-MM', a month: its 1st.
 * - A Date: its own day in this runtime's zone (the browser's zone is the person's).
 *
 * Nothing else is a date here: a day that does not exist (2026-02-30), a numeric form whose order
 * is a guess (04/11/2026), Google Sheets' Date(2026,10,4). Imports turn all of those into
 * 'YYYY-MM-DD' before they are stored.
 */
export function calendarDay(value: unknown): CalendarDay | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return { year: value.getFullYear(), month: value.getMonth() + 1, day: value.getDate() };
  }
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(value);
  if (!m) return null;
  // A month alone is 'YYYY-MM' and nothing more; '2026-11-04' is never read as a month.
  if (m[3] === undefined && value.length !== 7) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = m[3] === undefined ? 1 : Number(m[3]);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/**
 * - `day`: 4 Nov 2026
 * - `dayLong`: 4 November 2026
 * - `dayMonth`: 4 Nov, where the year goes without saying
 * - `dayMonthLong`: 4 November, the same with room for it
 * - `monthDay`: November 4, a day of a month's chart
 * - `month`: Nov 2026
 * - `monthLong`: November 2026
 */
export type DateStyle =
  'day' | 'dayLong' | 'dayMonth' | 'dayMonthLong' | 'monthDay' | 'month' | 'monthLong';

/** The same styles for `Intl`, which writes every language but English. */
const STYLES: Readonly<Record<DateStyle, Intl.DateTimeFormatOptions>> = {
  day: { day: 'numeric', month: 'short', year: 'numeric' },
  dayLong: { day: 'numeric', month: 'long', year: 'numeric' },
  dayMonth: { day: 'numeric', month: 'short' },
  dayMonthLong: { day: 'numeric', month: 'long' },
  monthDay: { day: 'numeric', month: 'long' },
  month: { month: 'short', year: 'numeric' },
  monthLong: { month: 'long', year: 'numeric' },
};

/** What stands between a day and its clock. */
const BEFORE_TIME: Readonly<Record<Language, string>> = { en: ', ', hr: ' ' };

const formats = new Map<string, Intl.DateTimeFormat>();

/** A day in the language of the moment: `english` in English, else as `Intl` has it. */
function inLanguage(day: CalendarDay, options: Intl.DateTimeFormatOptions, english: string) {
  const now = intlTag(language());
  if (now === 'en') return testWriterNow()?.mark(english) ?? english;
  const key = `${now}${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(now, { ...options, timeZone: 'UTC' });
    formats.set(key, format);
  }
  return format.format(new Date(0).setUTCFullYear(day.year, day.month - 1, day.day));
}

/** A date in the app's words, see `DateStyle`. What is not a date comes back as it was. */
export function formatDate(value: unknown, style: DateStyle = 'day'): string {
  const d = calendarDay(value);
  if (!d) return typeof value === 'string' ? value : '';
  return inLanguage(d, STYLES[style], englishDate(d, style));
}

function englishDate(d: CalendarDay, style: DateStyle): string {
  const short = MONTHS_SHORT[d.month - 1];
  const long = MONTHS_LONG[d.month - 1];
  switch (style) {
    case 'dayLong':
      return `${d.day} ${long} ${d.year}`;
    case 'dayMonth':
      return `${d.day} ${short}`;
    case 'dayMonthLong':
      return `${d.day} ${long}`;
    case 'monthDay':
      return `${long} ${d.day}`;
    case 'month':
      return `${short} ${d.year}`;
    case 'monthLong':
      return `${long} ${d.year}`;
    default:
      return `${d.day} ${short} ${d.year}`;
  }
}

type NameForm = 'short' | 'long';

/**
 * The month's name alone, "Nov" or "November", for a chart's axis or a list of months: of a date, or
 * of the month by its number, counted from 1.
 */
export function monthName(value: unknown, form: NameForm = 'short'): string {
  const d =
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12
      ? { year: 2026, month: value, day: 1 }
      : calendarDay(value);
  if (!d) return typeof value === 'string' ? value : '';
  return inLanguage(
    d,
    { month: form },
    (form === 'long' ? MONTHS_LONG : MONTHS_SHORT)[d.month - 1]
  );
}

/** All twelve, January first. */
export const monthNames = (form: NameForm = 'short'): string[] =>
  MONTHS_LONG.map((_, index) => monthName(index + 1, form));

/** "Wed" or "Wednesday". `day` counts from Sunday, 0, as `Date` does. */
export function weekdayName(day: number, form: NameForm = 'short'): string {
  const long = WEEKDAYS[day] ?? '';
  // 1 November 2026 is a Sunday.
  const of = { year: 2026, month: 11, day: day + 1 };
  return inLanguage(of, { weekday: form }, form === 'long' ? long : long.slice(0, 3));
}

/**
 * A moment: when something happened, not a calendar day. Stamps with no zone are UTC, as D1's
 * `datetime('now')` writes them ('2026-11-04 23:30:00'); an ISO stamp keeps its own zone. Invalid
 * Date for anything else.
 */
export function parseMoment(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  if (typeof value !== 'string' || value === '') return new Date(NaN);
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value)) {
    return new Date(`${value.replace(' ', 'T')}Z`);
  }
  return new Date(value);
}

/**
 * The day a moment falls on in this runtime's zone, YYYY-MM-DD: a created_at as D1 writes it
 * ('YYYY-MM-DD HH:MM:SS', UTC), an ISO stamp with its offset, epoch milliseconds or a Date. In the
 * app that zone is the device's, the person's; its first ten characters are UTC's date, a day early
 * or late for anyone far from UTC. A bare YYYY-MM-DD is a date already and comes back as it is; ''
 * for what is not a moment. The Worker's zone is UTC: there, read an instant with
 * dayOfInstant(value, timeZone) from shared/calendarDate.ts, in the person's zone.
 */
export function dayOfMoment(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : value;
  if (typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const at = parseMoment(text);
  if (Number.isNaN(at.getTime())) return '';
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(at.getFullYear(), 4)}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/**
 * A moment's clock time in this runtime's zone: "15:30", or "15:30:04" with `{ seconds: true }`.
 * What is not a moment comes back as it was.
 */
export function formatTime(value: unknown, opts: { seconds?: boolean } = {}): string {
  const at = parseMoment(value);
  if (Number.isNaN(at.getTime())) return typeof value === 'string' ? value : '';
  const hh = String(at.getHours()).padStart(2, '0');
  const mm = String(at.getMinutes()).padStart(2, '0');
  if (!opts.seconds) return `${hh}:${mm}`;
  const ss = String(at.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * A moment on this runtime's calendar and clock: "4 Nov 2026, 15:30", or the day alone with
 * `{ time: false }`. The browser's zone is the person's. What is not a moment comes back as it was.
 */
export function formatMoment(value: unknown, opts: { time?: boolean } = {}): string {
  // A day without a clock is a calendar day: '2026-11-04' would parse as midnight UTC.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDate(value);
  const at = parseMoment(value);
  if (Number.isNaN(at.getTime())) return typeof value === 'string' ? value : '';
  const day = formatDate(at);
  if (opts.time === false) return day;
  return `${day}${BEFORE_TIME[intlTag(language())]}${formatTime(at)}`;
}
