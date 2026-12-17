/**
 * A window of days a read can ask for, as ?from=YYYY-MM-DD&to=YYYY-MM-DD: the period a page shows,
 * whatever its shape (a month, a year, a custom range). The Worker and local-first read it the same
 * way, so both answer for the same days. No Date in here: no clock and no time zone.
 */

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** The window `from` to `to`, or null when either is missing, not a YYYY-MM-DD day, or they are reversed. */
export function dateWindow(
  from: string | null | undefined,
  to: string | null | undefined
): { from: string; to: string } | null {
  if (!from || !to || !DAY.test(from) || !DAY.test(to) || from > to) return null;
  return { from, to };
}

/** Every month from the one `from` is in to the one `to` is in, as YYYY-MM, first to last. */
export function monthsSpanned(from: string, to: string): string[] {
  const months: string[] = [];
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const lastYear = Number(to.slice(0, 4));
  const lastMonth = Number(to.slice(5, 7));
  if (!year || !month || !lastYear || !lastMonth) return months;
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    months.push(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}
