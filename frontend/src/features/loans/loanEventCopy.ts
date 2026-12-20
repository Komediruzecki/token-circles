/**
 * What a rate change or an extra payment did to the rest of the loan, in plain words and numbers,
 * for the "i" beside it in Month by month: what was owed before and after, any day interest, which
 * rule chose the new installment or end date, and the installment and last payment before and
 * after. The interim interest gets its own. The engine (shared/loanSchedule.ts) says what happened
 * (`LoanEvent`); this only words it.
 */
import { calendarDay, formatDate } from '../../../../shared/dateFormat'
import { addCalendarMonths, MAX_TERM_MONTHS } from '../../../../shared/loanSchedule'
import type { InterimInterest, LoanEvent, LoanTerms } from '../../../../shared/loanSchedule'
import type { Formats } from './loanCopy'

export interface EventCopy {
  /** The first line: what happened. */
  title: string
  /** One fact each, in order. */
  lines: string[]
}

/** A YYYY-MM-DD as written, "15 Mar 2027". */
const day = (date: string): string => (calendarDay(date) ? formatDate(date) : '')

/** The rate as the schedule shows it. */
const rate = (annual: number): string => `${annual}%`

/** "payments" with its count, 1 alone. */
const payments = (n: number): string => (n === 1 ? '1 payment' : `${n} payments`)

/** When the loan's payment `month` falls due: its date, or the payment's number without one. */
function dueOf(startDate: string, month: number): string {
  const date = addCalendarMonths(startDate, month - 1)
  return date ? day(date) : `payment ${month}`
}

/** The last payment of terms ending in `endMonth`, or that none comes. */
function lastOf(startDate: string, endMonth: number): string {
  // Out of reach is past MAX_TERM_MONTHS, Infinity included.
  if (endMonth > MAX_TERM_MONTHS) return 'none: the installment no longer covers the interest'
  return dueOf(startDate, endMonth)
}

/** "Installment" or, on an equal-principal loan, what stays the same each month. */
const amountName = (event: LoanEvent): string =>
  event.basis === 'principal' ? 'Principal each month' : 'Installment'

/** The installment (or principal) and the last payment, before and after. */
function termLines(event: LoanEvent, startDate: string, f: Formats): string[] {
  const { before, after } = event
  const lines: string[] = []
  if (before && after) {
    lines.push(
      before.amount === after.amount
        ? `${amountName(event)}: ${f.money(after.amount)}, unchanged.`
        : `${amountName(event)}: ${f.money(before.amount)} before, ${f.money(after.amount)} after.`
    )
  } else if (after) {
    lines.push(`${amountName(event)} from then: ${f.money(after.amount)}.`)
  }
  const endBefore = before?.endMonth
  const endAfter = after?.endMonth
  if (endBefore !== undefined && endAfter !== undefined) {
    lines.push(
      endBefore === endAfter
        ? `Last payment: ${lastOf(startDate, endAfter)}, unchanged.`
        : `Last payment: ${lastOf(startDate, endBefore)} before, ${lastOf(startDate, endAfter)} after.`
    )
  }
  return lines
}

/** Rule 8's choice, said with what one month fewer would have needed. */
function shortestClause(event: LoanEvent, before: LoanTerms, after: LoanTerms, f: Formats): string {
  const term = event.term ?? 0
  const name = event.basis === 'principal' ? 'principal' : 'installment'
  const chose = `the shortest term whose ${name} is no higher than ${f.money(before.amount)} is ${payments(term)}, at ${f.money(after.amount)}.`
  const shorter =
    event.shorter !== null && event.shorter !== undefined && term > 1
      ? ` ${payments(term - 1)} would need ${f.money(event.shorter)}, more than before.`
      : ''
  return chose + shorter
}

/** What the rule did, in a sentence. */
function ruleLine(event: LoanEvent, startDate: string, f: Formats): string | null {
  const { before, after } = event
  switch (event.rule) {
    case 'keep-term':
      if (!after) return null
      if (event.basis === 'principal') {
        return `The principal stays ${f.money(after.amount)} a month: only the interest changes.`
      }
      return `The installment is worked out again at the new rate for the ${payments(after.endMonth - event.month + 1)} left, so the last payment stays on ${lastOf(startDate, after.endMonth)}.`
    case 'keep-installment':
      return before
        ? `The installment stays ${f.money(before.amount)}, and the last payment moves to where the balance runs out at it.`
        : null
    case 'shortest-term':
      if (!before || !after) return null
      return event.kind === 'rate'
        ? `The installment may not rise: ${shortestClause(event, before, after, f)}`
        : `Finish sooner, as banks do it: ${shortestClause(event, before, after, f)}`
    case 'shorten':
      return before
        ? `Finish sooner: the installment stays ${f.money(before.amount)}, and the loan ends when the balance runs out at it.`
        : null
    case 'lower':
      return after
        ? `Pay less each month: the last payment stays on ${lastOf(startDate, after.endMonth)}, and the installment is worked out again for the ${payments(after.endMonth - event.month)} left.`
        : null
    case 'interest-only':
      return event.kind === 'rate'
        ? 'It comes in the interest-only months, so only the interest changes for now.'
        : 'It comes in the interest-only months: the installments after them are worked out from the lower balance.'
    case 'paid-off':
      return 'It pays off all that was left, so no payments come after it.'
    default:
      return null
  }
}

/** The words for one rate change or extra payment of a loan whose first payment is due on `startDate`. */
export function eventCopy(event: LoanEvent, startDate: string, f: Formats): EventCopy {
  const lines: string[] = []
  let title: string
  if (event.kind === 'rate') {
    const when = event.date ? ` on ${day(event.date)}` : ` with payment ${event.month}`
    title = `Rate change${when}: ${rate(event.rateBefore)} to ${rate(event.rateAfter)}`
    lines.push(`Owed then: ${f.money(event.balanceBefore)}.`)
  } else {
    const dated = event.date !== '' && event.date !== addCalendarMonths(startDate, event.month - 1)
    title = dated
      ? `Extra payment of ${f.money(event.amount)} on ${day(event.date)}`
      : `Extra payment of ${f.money(event.amount)} with payment ${event.month}`
    lines.push(
      `Owed: ${f.money(event.balanceBefore)} before, ${f.money(event.balanceAfter)} after.`
    )
    if (event.days > 0) {
      const paidWith = event.balanceAfter > 0 ? 'the next installment' : 'it'
      lines.push(
        `Day interest: ${f.money(event.dayInterest)}, for the ${event.days === 1 ? '1 day' : `${event.days} days`} since payment ${event.month} (${dueOf(startDate, event.month)}) at ${rate(event.rateAfter)}, paid with ${paidWith}.`
      )
    } else if (event.rule === 'shortest-term' || event.rule === 'lower') {
      lines.push(`Paid on payment ${event.month}'s due date, so it owes no day interest.`)
    }
  }
  const rule = ruleLine(event, startDate, f)
  if (rule) lines.push(rule)
  lines.push(...termLines(event, startDate, f))
  return { title, lines }
}

/** The words for the interim interest (rule 5). */
export function interimCopy(interim: InterimInterest, f: Formats): EventCopy {
  return {
    title: `Interim interest: ${f.money(interim.amount)}`,
    lines: [
      `For the ${interim.days === 1 ? '1 day' : `${interim.days} days`} from the payout on ${day(interim.from)} to ${day(interim.to)}, when the first installment period starts.`,
      `${f.money(interim.principal)} at ${rate(interim.rate)} a year, for ${interim.days} of a 360-day year. Paid once, on ${day(interim.to)}.`,
    ],
  }
}
