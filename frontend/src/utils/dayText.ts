import { formatDate } from '../../../shared/dateFormat'

/**
 * A day as setup writes one: "15 Oct" in this year, "28 Dec 2025" in another; ISO dates in. The
 * words are the app's own (shared/dateFormat), so September reads "Sep" here as on every page;
 * en-GB's own short form is "Sept". The spaces do not break, so a narrow row wraps around a day,
 * never inside one.
 */
export function dayText(
  iso: string,
  withYear = Number(iso.slice(0, 4)) !== new Date().getFullYear()
): string {
  return formatDate(iso.slice(0, 10), withYear ? 'day' : 'dayMonth').replace(/ /g, '\u00a0')
}
