import { parseMoment } from '../../../shared/dateFormat'
import { isoDate } from './period'

/**
 * The day an instant falls on in the person's calendar, `YYYY-MM-DD`: a created_at, an
 * accepted_at, a log stamp. Its first ten characters are UTC's date, a day early or late for
 * anyone far from UTC: an invite sent at 00:30 in Zagreb is on the 8th, and its stamp says the
 * 7th. D1's 'YYYY-MM-DD HH:MM:SS' is UTC (shared/dateFormat.ts parseMoment). A bare `YYYY-MM-DD`
 * is a date already and comes back as it is; '' for what is not a moment.
 *
 * Its own module, beside utils/period.ts, so the first screen does not load the date formatter.
 */
export function localDayOf(stamp: unknown): string {
  if (typeof stamp === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(stamp)) return stamp
  const at = parseMoment(stamp)
  return Number.isNaN(at.getTime()) ? '' : isoDate(at)
}
