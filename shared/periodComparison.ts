/**
 * What a month or a year is compared with, so a change line compares like with like.
 *
 * A change line set the days of a month so far against the whole of the month before. A period
 * still running is now compared with the same days of the one before (1 to 14 October, on
 * 14 November), cut at the end of a shorter month (31 March against 1 to 28 February) or, for a
 * year, on 28 February for the 29th. A finished period is compared whole with
 * whole. A period that has not started is compared with nothing.
 *
 * Calendar dates only (YYYY-MM-DD, the person's own calendar): no Date, so no clock and no time
 * zone. `today` is the person's date, which each runtime works out (localToday in the Worker, the
 * browser's own date in local-first).
 */
import { addCalendarMonths, daysInMonth } from './calendarMonths';
import { monthName } from './dateFormat';
import { COMPARED } from './periodComparison.messages';

export type ComparedKind = 'month' | 'year';

export interface DayRange {
  from: string;
  to: string;
}

export interface PeriodComparison {
  /** The days of the period that count for the change: to today while it runs, else all of it. */
  current: DayRange;
  /** The same days of the period before. */
  previous: DayRange;
  /** True when `previous` is only part of the period before. */
  partial: boolean;
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/**
 * The comparison for the month or year that runs `from` to `to`, on `today`: null when the period
 * has not started. `from` is the period's first day and `to` its last.
 */
export function periodComparison(
  kind: ComparedKind,
  period: DayRange,
  today: string
): PeriodComparison | null {
  if (today < period.from) return null;
  const year = Number(period.from.slice(0, 4));
  const previous: DayRange =
    kind === 'month'
      ? (() => {
          const start = addCalendarMonths(period.from, -1);
          const py = Number(start.slice(0, 4));
          const pm = Number(start.slice(5, 7));
          return { from: start, to: `${pad(py, 4)}-${pad(pm)}-${pad(daysInMonth(py, pm))}` };
        })()
      : { from: `${pad(year - 1, 4)}-01-01`, to: `${pad(year - 1, 4)}-12-31` };
  if (today > period.to) return { current: { ...period }, previous, partial: false };

  // Still running: the days up to today, and as many days of the period before, ending at its end.
  const current = { from: period.from, to: today };
  let to: string;
  if (kind === 'month') {
    const py = Number(previous.from.slice(0, 4));
    const pm = Number(previous.from.slice(5, 7));
    to = `${previous.from.slice(0, 8)}${pad(Math.min(Number(today.slice(8, 10)), daysInMonth(py, pm)))}`;
  } else {
    const tm = Number(today.slice(5, 7));
    const td = Number(today.slice(8, 10));
    to = `${pad(year - 1, 4)}-${pad(tm)}-${pad(Math.min(td, daysInMonth(year - 1, tm)))}`;
  }
  return { current, previous: { from: previous.from, to }, partial: to < previous.to };
}

/**
 * What the change line names as compared with: "Nov" or "2025" for a whole period, "1–14 Oct" or
 * "1 Jan–14 Nov 2025" for part of one. `withYear` adds the year to a month ("Nov 2026"), for a page
 * whose period may be any month.
 */
export function comparedLabel(
  kind: ComparedKind,
  comparison: Pick<PeriodComparison, 'previous' | 'partial'>,
  withYear = false
): string {
  const { previous, partial } = comparison;
  const year = previous.from.slice(0, 4);
  const month = monthName(previous.from);
  const from = Number(previous.from.slice(8, 10));
  const to = Number(previous.to.slice(8, 10));
  if (kind === 'month') {
    if (!partial) return withYear ? COMPARED.monthOf({ month, year }) : month;
    if (to === from) {
      return withYear
        ? COMPARED.dayOf({ day: from, month, year })
        : COMPARED.day({ day: from, month });
    }
    return withYear
      ? COMPARED.daysOf({ from, to, month, year })
      : COMPARED.days({ from, to, month });
  }
  if (!partial) return year;
  return COMPARED.yearSoFar({
    from,
    fromMonth: month,
    to,
    toMonth: monthName(previous.to),
    year,
  });
}
