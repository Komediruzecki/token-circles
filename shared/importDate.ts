/**
 * The calendar day of an imported date cell, read the same way by both runtimes.
 *
 * The Worker (parseDateString) and local-first (normalizeDate) each had a reader, and they
 * disagreed: local-first stored a cell it could not read verbatim as the date (a Visualization
 * API datetime, `Date(2026,11,13,10,30,0)`, became a transaction dated that string), took
 * `2026-13-01` as it came, and bounded years at 1971-2100; the Worker gave unreadable cells
 * today's date without a word and did not read a gviz cell, a space-separated date or an Excel
 * serial. This reads everything either read, checks every month and day, and answers '' for a
 * cell it cannot read, so the caller decides what an unreadable date becomes and says so.
 *
 * Rules:
 *   - `yyyy-m-d` and `yyyy/m/d`, parts taken verbatim.
 *   - `d/m/yyyy` with `/`, `-`, `.` or a space between the parts. A part above 12 can only be the
 *     day; when both are 12 or less the day comes first (the app is built around EU banks).
 *   - Google Visualization `Date(y, m, d)` with or without time parts; the month counts from 0.
 *   - An Excel serial number (a number cell), read as a calendar day in UTC.
 *   - An ISO date and time with its offset (`2026-12-19T23:30:00Z`, `+01:00`) is an instant: the
 *     day it falls on in the importing person's zone. The app reads it in the device's zone, which
 *     is the person's, as it always has, so a file imported again finds the rows it brought in.
 *     The Worker's own clock is UTC, so it passes the person's zone (`timeZone`); without one it
 *     reads UTC's day.
 *   - Anything else the JS date parser reads, from its local parts (a date-only string parses as
 *     local midnight; the Worker runs in UTC, where local and UTC parts are the same), and only
 *     for a plausible ledger year: `new Date('REF-88213')` is the first of January 88213. A date
 *     and time with no offset is the wall clock as written, the same day in both runtimes.
 */

import { calendarDateIn, isTimeZone } from './calendarDate';
import { daysInMonth } from './calendarMonths';

/** Plausible ledger years. Older or later is a parse artefact, not a date. */
export const IMPORT_MIN_YEAR = 1900;
export const IMPORT_MAX_YEAR = 2200;

const pad2 = (n: number): string => String(n).padStart(2, '0');

function isDay(y: number, m: number, d: number): boolean {
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

function format(y: number, m: number, d: number): string {
  return isDay(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : '';
}

/** An ISO date and time with an offset: an instant, not a wall-clock date. */
// eslint-disable-next-line security/detect-unsafe-regex -- anchored, fixed-width parts and one optional fraction: linear
const ISO_INSTANT =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * The day `value` names as `yyyy-mm-dd`, or '' when it names none. `timeZone` is the importing
 * person's IANA zone, for a cell that is an instant; left out, the runtime's own zone, which in
 * the app is the person's.
 */
export function readImportDate(value: unknown, timeZone?: string): string {
  if (value === null || value === undefined) return '';
  if (value === 0 || value === '0') return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 1 || value >= 200000) return '';
    // Days since 1900-01-00 with Excel's 1900 leap-year bug; a calendar day, so UTC parts.
    const date = new Date(Math.round((value - 25569) * 86400 * 1000));
    if (Number.isNaN(date.getTime())) return '';
    return format(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  if (typeof value !== 'string') return '';
  const s = value.trim();
  if (!s) return '';

  const gviz = s.match(/^Date\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})(?:,\s*\d{1,2}){0,4}\)$/);
  if (gviz) return format(Number(gviz[1]), Number(gviz[2]) + 1, Number(gviz[3]));

  const ymd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (ymd) return format(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));

  const dmy = s.match(/^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4})$/);
  if (dmy) {
    const a = Number(dmy[1]);
    const b = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (a > 12 && b <= 12) return format(y, b, a);
    if (b > 12 && a <= 12) return format(y, a, b);
    if (a <= 12 && b <= 12) return format(y, b, a);
    return '';
  }

  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return '';
  if (timeZone !== undefined && isTimeZone(timeZone) && ISO_INSTANT.test(s)) {
    const day = calendarDateIn(timeZone, parsed);
    const year = Number(day.slice(0, 4));
    return year < IMPORT_MIN_YEAR || year > IMPORT_MAX_YEAR ? '' : day;
  }
  const y = parsed.getFullYear();
  if (y < IMPORT_MIN_YEAR || y > IMPORT_MAX_YEAR) return '';
  return format(y, parsed.getMonth() + 1, parsed.getDate());
}

/** The warning for a row whose date cell could not be read, so it was given today's date. */
export function unreadableDateWarning(raw: unknown): string {
  return `Could not read the date "${String(raw).trim()}", so the row imports with today's date. Fix the date in the sheet, or open the transaction to set it.`;
}
