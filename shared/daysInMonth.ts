/**
 * The number of days in `month` (1-12) of `year`. Everything else about months and days is in
 * calendarMonths.ts, which hands this on. It has a file of its own for the first screen: the dates
 * there need this, and would bring all of that file into the first download.
 */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}
