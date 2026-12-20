/**
 * Days and whole calendar months on YYYY-MM-DD dates. There is no Date in here, so no clock and no
 * time zone: the browser, the Worker and a test all get the same answer. A date is a day on the
 * person's calendar, and the arithmetic is on its year, month and day.
 *
 * Date.setMonth() overflows instead: 31 January plus one month is 3 March, because February has no
 * 31st. A monthly rule on the 31st skipped February that way, and stayed on the 3rd from then on.
 * Adding 86,400,000 ms to a local midnight is no better: across the night the clocks change it
 * lands an hour off, on the day before or at 01:00, and a count of days divides into a fraction.
 */

const DATE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** The number of days in `month` (1-12) of `year`. */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/**
 * The date `months` calendar months after `date` (before it, for a negative count), on `day` of
 * that month, or on its last day when the month is shorter. `day` defaults to the day of `date`:
 * 2027-01-31 plus one month is 2027-02-28, and 2027-02-28 plus one month on day 31 is 2027-03-31.
 * '' when `date` cannot be read.
 */
export function addCalendarMonths(date: string, months: number, day?: number): string {
  const match = DATE.exec(date);
  if (!match || !Number.isInteger(months)) return '';
  const index = Number(match[1]) * 12 + Number(match[2]) - 1 + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  const wanted = day !== undefined && Number.isInteger(day) && day >= 1 ? day : Number(match[3]);
  const landed = Math.min(wanted, daysInMonth(year, month));
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(landed).padStart(2, '0')}`;
}

/**
 * The next date of a monthly rule that fell on `date`. The rule keeps its own day; a short month
 * moves it to that month's last day, and `dayOfMonth`, the day the rule was set up for, brings it
 * back the month after. Without one, a date a short month moved stays where it was moved to: the
 * date alone cannot say it was ever the 31st. `dayOfMonth` never moves a date the rule did not
 * clamp, so a rule whose stored day disagrees with its dates keeps the dates.
 */
export function nextMonthlyDate(date: string, dayOfMonth?: number | null): string {
  const match = DATE.exec(date);
  if (!match) return '';
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const clamped =
    dayOfMonth != null && dayOfMonth > day && day === daysInMonth(year, month) ? dayOfMonth : day;
  return addCalendarMonths(date, 1, clamped);
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/**
 * The day `date` is, counted from 1 January 1970 (day 0): the day before it is one less, a week
 * later seven more, whatever the clocks do. NaN when `date` cannot be read. The count is the
 * civil-from-days arithmetic of the proleptic Gregorian calendar (Howard Hinnant's), in integers.
 */
export function dayNumber(date: string): number {
  const match = DATE.exec(date);
  if (!match) return NaN;
  const month = Number(match[2]);
  const year = Number(match[1]) - (month <= 2 ? 1 : 0);
  const era = Math.floor(year / 400);
  const yearOfEra = year - era * 400;
  const dayOfYear = Math.floor((153 * ((month + 9) % 12) + 2) / 5) + Number(match[3]) - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

/** The YYYY-MM-DD of day `day` as dayNumber counts it. '' when `day` is not a whole number. */
export function dateOfDayNumber(day: number): string {
  if (!Number.isInteger(day)) return '';
  const z = day + 719468;
  const era = Math.floor(z / 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36524) -
      Math.floor(dayOfEra / 146096)) /
      365
  );
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const shifted = Math.floor((5 * dayOfYear + 2) / 153);
  const month = shifted < 10 ? shifted + 3 : shifted - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  const dayOfMonth = dayOfYear - Math.floor((153 * shifted + 2) / 5) + 1;
  return `${pad(year, 4)}-${pad(month)}-${pad(dayOfMonth)}`;
}

/** `date` moved by `days` days. '' when `date` cannot be read. */
export function addDays(date: string, days: number): string {
  const day = dayNumber(date);
  if (Number.isNaN(day) || !Number.isInteger(days)) return '';
  return dateOfDayNumber(day + days);
}

/** The days from `from` to `to`: 1 for the next day, negative before it. NaN for an unreadable one. */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** 0 for a Sunday to 6 for a Saturday; NaN when `date` cannot be read. 1 January 1970 was a Thursday. */
export function weekdayOf(date: string): number {
  const day = dayNumber(date);
  return Number.isNaN(day) ? NaN : (((day + 4) % 7) + 7) % 7;
}

/** The month (YYYY-MM) `months` calendar months after `month`, before it when negative. '' when unreadable. */
export function shiftMonth(month: string, months: number): string {
  return addCalendarMonths(`${month}-01`, months).slice(0, 7);
}

const DAY_STEPS: ReadonlyMap<string, number> = new Map([
  ['daily', 1],
  ['weekly', 7],
  ['biweekly', 14],
]);

/**
 * The date after `date` for a rule that repeats `frequency`: a day, a week or two weeks later, the
 * same day next year (28 February for the 29th), or the next month as nextMonthlyDate counts it.
 * Monthly is also the answer for a frequency this does not know, so a rule always moves forward.
 * '' when `date` cannot be read.
 */
export function nextOccurrence(
  date: string,
  frequency: string,
  dayOfMonth?: number | null
): string {
  const days = DAY_STEPS.get(frequency);
  if (days !== undefined) return addDays(date, days);
  if (frequency === 'yearly') return addCalendarMonths(date, 12);
  return nextMonthlyDate(date, dayOfMonth);
}
