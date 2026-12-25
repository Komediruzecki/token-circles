/**
 * What a rate change or an extra payment did to the rest of the loan, in plain words and numbers,
 * for the "i" beside it in Month by month: what was owed before and after, any day interest, which
 * rule chose the new installment or end date, and the installment and last payment before and
 * after. The interim interest gets its own. The engine (shared/loanSchedule.ts) says what happened
 * (`LoanEvent`); this only words it.
 */
import { calendarDay, formatDate } from '../../../../shared/dateFormat'
import { addCalendarMonths, MAX_TERM_MONTHS } from '../../../../shared/loanSchedule'
import { yearlyRate } from './loanCopy'
import { LOAN_EVENT } from './loanEvent.messages'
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

/** When the loan's payment `month` falls due: its date, or the payment's number without one. */
function dueOf(startDate: string, month: number): string {
  const date = addCalendarMonths(startDate, month - 1)
  return date ? day(date) : LOAN_EVENT.payment({ n: month })
}

/** The last payment of terms ending in `endMonth`, or that none comes. */
function lastOf(startDate: string, endMonth: number): string {
  // Out of reach is past MAX_TERM_MONTHS, Infinity included.
  if (endMonth > MAX_TERM_MONTHS) return LOAN_EVENT.never
  return dueOf(startDate, endMonth)
}

/** The installment or, on an equal-principal loan, what stays the same each month. */
const amountOf = (event: LoanEvent) =>
  event.basis === 'principal' ? ('principal' as const) : ('installment' as const)

/** The installment (or principal) and the last payment, before and after. */
function termLines(event: LoanEvent, startDate: string, f: Formats): string[] {
  const { before, after } = event
  const lines: string[] = []
  if (before && after) {
    lines.push(
      before.amount === after.amount
        ? LOAN_EVENT.amountSame(amountOf(event), { amount: f.money(after.amount) })
        : LOAN_EVENT.amountMoved(amountOf(event), {
            before: f.money(before.amount),
            after: f.money(after.amount),
          })
    )
  } else if (after) {
    lines.push(LOAN_EVENT.amountFrom(amountOf(event), { amount: f.money(after.amount) }))
  }
  const endBefore = before?.endMonth
  const endAfter = after?.endMonth
  if (endBefore !== undefined && endAfter !== undefined) {
    lines.push(
      endBefore === endAfter
        ? LOAN_EVENT.lastSame({ last: lastOf(startDate, endAfter) })
        : LOAN_EVENT.lastMoved({
            before: lastOf(startDate, endBefore),
            after: lastOf(startDate, endAfter),
          })
    )
  }
  return lines
}

/** Rule 8's choice, said with what one month fewer would have needed. */
function shortestLine(event: LoanEvent, before: LoanTerms, after: LoanTerms, f: Formats): string {
  const term = event.term ?? 0
  const principal = event.basis === 'principal'
  const chose =
    event.kind === 'rate'
      ? principal
        ? LOAN_EVENT.mayNotRisePrincipal
        : LOAN_EVENT.mayNotRise
      : principal
        ? LOAN_EVENT.soonerPrincipal
        : LOAN_EVENT.sooner
  const lines = [chose(term, { before: f.money(before.amount), after: f.money(after.amount) })]
  if (event.shorter !== null && event.shorter !== undefined && term > 1) {
    lines.push(LOAN_EVENT.oneFewer(term - 1, { amount: f.money(event.shorter) }))
  }
  return lines.join(' ')
}

/** What the rule did, in a sentence. */
function ruleLine(event: LoanEvent, startDate: string, f: Formats): string | null {
  const { before, after } = event
  switch (event.rule) {
    case 'keep-term':
      if (!after) return null
      if (event.basis === 'principal') {
        return LOAN_EVENT.principalStays({ amount: f.money(after.amount) })
      }
      return LOAN_EVENT.workedOutAgain(after.endMonth - event.month + 1, {
        last: lastOf(startDate, after.endMonth),
      })
    case 'keep-installment':
      return before ? LOAN_EVENT.installmentStays({ amount: f.money(before.amount) }) : null
    case 'shortest-term':
      return before && after ? shortestLine(event, before, after, f) : null
    case 'shorten':
      return before ? LOAN_EVENT.shorten({ amount: f.money(before.amount) }) : null
    case 'lower':
      return after
        ? LOAN_EVENT.lower(after.endMonth - event.month, {
            last: lastOf(startDate, after.endMonth),
          })
        : null
    case 'interest-only':
      return event.kind === 'rate' ? LOAN_EVENT.interestOnlyRate : LOAN_EVENT.interestOnlyExtra
    case 'paid-off':
      return LOAN_EVENT.paidOff
    default:
      return null
  }
}

/** The words for one rate change or extra payment of a loan whose first payment is due on `startDate`. */
export function eventCopy(event: LoanEvent, startDate: string, f: Formats): EventCopy {
  const lines: string[] = []
  let title: string
  if (event.kind === 'rate') {
    const rates = { before: yearlyRate(event.rateBefore), after: yearlyRate(event.rateAfter) }
    title = event.date
      ? LOAN_EVENT.rateOn({ day: day(event.date), ...rates })
      : LOAN_EVENT.rateWith({ n: event.month, ...rates })
    lines.push(LOAN_EVENT.owedThen({ amount: f.money(event.balanceBefore) }))
  } else {
    const dated = event.date !== '' && event.date !== addCalendarMonths(startDate, event.month - 1)
    title = dated
      ? LOAN_EVENT.extraOn({ amount: f.money(event.amount), day: day(event.date) })
      : LOAN_EVENT.extraWith({ amount: f.money(event.amount), n: event.month })
    lines.push(
      LOAN_EVENT.owed({ before: f.money(event.balanceBefore), after: f.money(event.balanceAfter) })
    )
    if (event.days > 0) {
      const line = event.balanceAfter > 0 ? LOAN_EVENT.dayInterest : LOAN_EVENT.dayInterestInIt
      lines.push(
        line(event.days, {
          interest: f.money(event.dayInterest),
          payment: event.month,
          due: dueOf(startDate, event.month),
          rate: yearlyRate(event.rateAfter),
        })
      )
    } else if (event.rule === 'shortest-term' || event.rule === 'lower') {
      lines.push(LOAN_EVENT.noDayInterest({ n: event.month }))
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
    title: LOAN_EVENT.interim({ amount: f.money(interim.amount) }),
    lines: [
      LOAN_EVENT.interimDays(interim.days, { from: day(interim.from), to: day(interim.to) }),
      LOAN_EVENT.interimSum(interim.days, {
        principal: f.money(interim.principal),
        rate: yearlyRate(interim.rate),
        day: day(interim.to),
      }),
    ],
  }
}
