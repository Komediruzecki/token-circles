/**
 * Reading a day as people type one: "15", "15.12.", "15 Dec", "12/25/26", "tomorrow", "2026-12-15".
 *
 * - The day comes before the month, as in an imported file (shared/importDate.ts), unless the second
 *   number can only be a day.
 * - A day alone is a day of `month`, the one a calendar beside the field shows.
 * - Without a year it is the one that puts the day nearest to today: on 28 December "3 1" is next
 *   week, not eleven months ago. Asked for a day something `happened`, "12 feb" is last February, and
 *   only the week ahead is not in the past. Two digits are a year from 1980 to 2079.
 * - A day that does not exist, or words that name none, are ''. Nothing is guessed at.
 */
import { daysBetween, daysInMonth } from '../../../shared/calendarMonths'
import { monthNames } from '../../../shared/dateFormat'

const MIN_YEAR = 1900
const MAX_YEAR = 2200

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const two = (n: number) => String(n).padStart(2, '0')

function dayOf(year: number, month: number, day: number): string {
  if (year < MIN_YEAR || year > MAX_YEAR || month < 1 || month > 12) return ''
  if (day < 1 || day > daysInMonth(year, month)) return ''
  return `${year}-${two(month)}-${two(day)}`
}

/** The month a word names, 1 to 12, by its first three letters or more. 0 for none. */
function monthNamed(word: string): number {
  if (word.length < 3 || /\d/.test(word)) return 0
  return monthNames('long').findIndex((name) => fold(name).startsWith(word)) + 1
}

/** A payment can be dated some days ahead. */
const DAYS_AHEAD = 7

/** The year that puts a day and a month nearest to today, skipping a 29 February it does not have. */
function nearest(day: number, month: number, { today, happened }: TypedDateOptions): string {
  const year = Number(today.slice(0, 4))
  const years = happened
    ? [year - 3, year - 2, year - 1, year, year + 1]
    : [year - 1, year, year + 1]
  return years
    .map((y) => dayOf(y, month, day))
    .filter((date) => date !== '' && !(happened && daysBetween(today, date) > DAYS_AHEAD))
    .reduce(
      (best, date) =>
        best === '' || Math.abs(daysBetween(today, date)) < Math.abs(daysBetween(today, best))
          ? date
          : best,
      ''
    )
}

const wholeYear = (year: number) => (year > 99 ? year : year + (year < 80 ? 2000 : 1900))

export interface TypedDateOptions {
  /** The person's today, YYYY-MM-DD. */
  today: string
  /** The month a day alone belongs to, YYYY-MM: today's when left out. */
  month?: string
  /** Words that name a day, lower case: { tomorrow: '2026-12-26' }. */
  words?: Readonly<Record<string, string>>
  /** The day is of something in the past: a payment, a purchase. */
  happened?: boolean
}

export function readTypedDate(typed: string, options: TypedDateOptions): string {
  const text = fold(typed).trim()
  const word = options.words?.[text]
  if (word !== undefined) return word
  const iso = /^(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})$/.exec(text)
  if (iso) return dayOf(Number(iso[1]), Number(iso[2]), Number(iso[3]))

  const parts = text.split(/[\s,./-]+/).filter((part) => part !== '')
  if (parts.length === 0 || parts.length > 3) return ''
  const at = parts.findIndex((part) => monthNamed(part) > 0)
  const numbers = parts.filter((_, index) => index !== at)
  if (!numbers.every((part) => /^\d{1,4}$/.test(part))) return ''
  const [first = 0, second, third] = numbers.map(Number)
  if (at >= 0) {
    const month = monthNamed(parts[at]!)
    if (first === 0 || third !== undefined) return ''
    return second === undefined
      ? nearest(first, month, options)
      : dayOf(wholeYear(second), month, first)
  }
  if (second === undefined) {
    const [year, month] = (options.month ?? options.today).split('-').map(Number)
    return dayOf(year!, month!, first)
  }
  const [day, month] = second > 12 && first <= 12 ? [second, first] : [first, second]
  return third === undefined ? nearest(day, month, options) : dayOf(wholeYear(third), month, day)
}
