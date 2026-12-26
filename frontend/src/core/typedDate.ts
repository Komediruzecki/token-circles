/**
 * Reading a day as people type one: "15", "15.12.", "15 Dec", "12/25/26", "tomorrow", "2026-12-15".
 *
 * - The day comes before the month, as in an imported file (shared/importDate.ts), unless the second
 *   number can only be a day.
 * - A day alone is one of the month of the day it stands in for. In today's month it is the next one
 *   there is, for what is due, or the last one there was, for what happened: on 28 December a bill due
 *   on "15" is January's, and something bought on "30" was in November.
 * - Without a year it is the one that puts the day nearest to today: on 28 December "3 1" is next
 *   week, not eleven months ago. For what happened "12 feb" is last February, and only the week ahead
 *   is not in the past. Two digits are a year from 1980 to 2079.
 * - A day that does not exist, or words that name none, are ''. Nothing is guessed at.
 */
import { daysBetween, daysInMonth, shiftMonth } from '../../../shared/calendarMonths'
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

/** Half a year: only a 29 February can be further back than this and still be the nearest there is. */
const DAYS_BACK = 183

/**
 * The year that puts a day and a month nearest to today. 29 February is the next one, or for what happened
 * the last one, which can be eight years away (2096 and 2104).
 */
function nearest(day: number, month: number, { today, looks }: TypedDateOptions): string {
  const behind = looks === 'behind'
  const first = Number(today.slice(0, 4)) - (behind ? 8 : 1)
  return Array.from({ length: 10 }, (_, index) => dayOf(first + index, month, day))
    .filter((date) => {
      if (date === '') return false
      const ahead = daysBetween(today, date)
      return behind ? ahead <= DAYS_AHEAD : ahead >= -DAYS_BACK
    })
    .reduce(
      (best, date) =>
        best === '' || Math.abs(daysBetween(today, date)) < Math.abs(daysBetween(today, best))
          ? date
          : best,
      ''
    )
}

const monthOf = (date: string) => date.slice(0, 7)

/** A day of one month, YYYY-MM. */
function dayIn(month: string, day: number): string {
  return dayOf(Number(month.slice(0, 4)), Number(month.slice(5, 7)), day)
}

/** A day with no month beside it. */
function dayAlone(day: number, { today, insteadOf, looks }: TypedDateOptions): string {
  const from = insteadOf ?? today
  const here = dayIn(monthOf(from), day)
  if (monthOf(from) !== monthOf(today)) return here
  const fits = (date: string) => (looks === 'behind' ? date <= today : date >= today)
  // An overdue bill that was due on another day stays as late as it is.
  if (here !== '' && (fits(here) || !fits(from))) return here
  const step = looks === 'behind' ? -1 : 1
  // Of two months in a row one has a 31st.
  return (
    dayIn(shiftMonth(monthOf(today), step), day) || dayIn(shiftMonth(monthOf(today), step * 2), day)
  )
}

const wholeYear = (year: number) => (year > 99 ? year : year + (year < 80 ? 2000 : 1900))

export interface TypedDateOptions {
  /** The person's today, YYYY-MM-DD. */
  today: string
  /** Which way the question looks: ahead for what falls due, behind for what happened, far for years. */
  looks: 'ahead' | 'behind' | 'far'
  /** The day that is typed over, YYYY-MM-DD: a day alone is one of its month. Today when left out. */
  insteadOf?: string
  /** Words that name a day, lower case: { tomorrow: '2026-12-26' }. */
  words?: Readonly<Record<string, string>>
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
  if (second === undefined) return dayAlone(first, options)
  const [day, month] = second > 12 && first <= 12 ? [second, first] : [first, second]
  return third === undefined ? nearest(day, month, options) : dayOf(wholeYear(third), month, day)
}
