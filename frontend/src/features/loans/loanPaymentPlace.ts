/**
 * Where one payment the person names ("This is a loan payment") stands on a loan, from what the
 * loan's history answers (GET /api/loans/:id/history): the due dates it can have paid, whether it
 * plainly is one of them, and whether it is one a loan gets its bill from. The windows and shares
 * are the matcher's own (shared/loanHistory/match.ts), so what it would never take for an
 * installment is asked about here too. Pure.
 */
import { addCalendarMonths, addDays, dayNumber } from '../../../../shared/calendarMonths'
import {
  INSTALLMENT_LEAST,
  INSTALLMENT_MOST,
  LATE_DAYS,
  PAYEE_WINDOW_DAYS,
} from '../../../../shared/loanHistory/types'
import { outsideAmount } from './loanReview'
import type { LinkedPayment, LoanHistoryProposal } from '../../../../shared/loanHistory/types'

/** A due date the payment can have paid. */
export interface DueChoice {
  due_date: string
  /**
   * What pays it already, null while it is open: the day of the latest payment, null for one paid
   * another way, and whether the loan itself holds it or only its bill.
   */
  paid: { on: string | null; by: 'loan' | 'bill' } | null
}

export interface Standing {
  /** The loan has this payment already. */
  linked: boolean
  /** The due dates it can have paid, the nearest first, two at most. None for a loan with no plan. */
  dues: DueChoice[]
  /** Its amount can be an installment's: the matcher's shares, or no amount to measure against. */
  sized: boolean
  /** Its amount and day are an installment's, for the first of `dues`. */
  fits: boolean
  /** Nothing pays the first of `dues`, and the plan has it, or has nothing due yet. */
  open: boolean
  /** It plainly is the first of `dues`: open, and about its amount. */
  plain: boolean
  /** It is from before the first due date: interim interest is paid then. */
  before: boolean
  /** The first of `dues` has a row on the loan's schedule. */
  scheduled: boolean
  /** Its share of the installment of the first of `dues`; 1 when no amount is known for it. */
  share: number
  /** How far it is from that installment: in money, then in days. */
  off: number
  apart: number
}

/** Within this share of the installment a payment the person names plainly is one. */
export const ABOUT_SHARE = 0.25

const paidBy = (rows: readonly LinkedPayment[]): DueChoice['paid'] => {
  if (rows.length === 0) return null
  const days = rows.flatMap((l) => (l.charge ? [l.charge.date] : [])).sort()
  return {
    on: days.at(-1) ?? null,
    by: rows.some((l) => l.source === 'loan') ? 'loan' : 'bill',
  }
}

/** The day of the month the loan is due on: a short month moves a date, so the latest day of all. */
const loanDayOf = (p: LoanHistoryProposal) =>
  Math.max(
    ...[...p.due, ...(p.next ? [p.next] : [])].map((due) => Number(due.due_date.slice(8, 10)))
  )

/** Whether the loan's schedule has a row for `date`: a month off the plan has none. */
export function onSchedule(p: LoanHistoryProposal, date: string): boolean {
  return (
    p.next?.due_date === date || p.due.some((due) => due.due_date === date && due.month !== null)
  )
}

/**
 * The plan's dates are the due dates so far and the next one, while the plan has one. A payment more
 * than PAYEE_WINDOW_DAYS from all of them is from before the plan (a loan entered from today's
 * balance) or from after its end: the months around it are offered too, on the loan's day, and it is
 * asked about. So is one in a month after the plan's last. While nothing is due yet, a payment of
 * the last two months is the one the loan gets its bill from.
 */
export function standingOf(
  p: LoanHistoryProposal,
  payment: { id: number; date: string; amount: number }
): Standing {
  const linked = p.linked.some((l) => l.transaction_id === payment.id)
  const { next } = p
  const plan = [...p.due.map((d) => d.due_date), ...(next ? [next.due_date] : [])]
  const [first, last] = [plan.at(0), plan.at(-1)]
  if (first === undefined || last === undefined) {
    const nowhere = {
      dues: [],
      sized: true,
      fits: false,
      open: false,
      plain: false,
      scheduled: false,
    }
    return { linked, ...nowhere, before: false, share: 1, off: 0, apart: 0 }
  }
  const day = dayNumber(payment.date)
  const apart = (date: string) => Math.abs(dayNumber(date) - day)
  const onPlan = plan.some((date) => apart(date) <= PAYEE_WINDOW_DAYS)
  const around = onPlan
    ? []
    : [-1, 0, 1]
        .map((months) => addCalendarMonths(payment.date, months, loanDayOf(p)))
        .filter((date) => date < first || date > last)
  const dues = [...plan, ...around]
    .filter((date) => apart(date) <= LATE_DAYS)
    .sort((date, other) => apart(date) - apart(other) || date.localeCompare(other))
    .slice(0, 2)
    .map((due_date) => ({
      due_date,
      paid: paidBy(p.linked.filter((l) => l.role === 'installment' && l.due_date === due_date)),
    }))
  const month = dues.at(0)?.due_date ?? last
  const early = p.due.length === 0
  const amountOf = (date: string) =>
    next?.due_date === date ? next.expected : outsideAmount(p, date)
  // A month off the plan is measured against the plan's nearer end.
  const installment =
    amountOf(month) || (onPlan ? 0 : amountOf(payment.date < first ? first : last))
  const off = Math.abs(payment.amount - installment)
  const sized =
    installment === 0 ||
    (payment.amount >= installment * INSTALLMENT_LEAST &&
      payment.amount <= installment * INSTALLMENT_MOST)
  const planned = p.due.filter((due) => due.month !== null).at(-1)
  const ended = !next && planned !== undefined && month > planned.due_date
  const open = dues.at(0)?.paid === null && (early || (onPlan && !ended))
  return {
    linked,
    dues,
    sized,
    fits: onPlan && installment > 0 && sized,
    open,
    plain:
      open && off <= installment * ABOUT_SHARE && (!early || billMonths(p, [month]).length > 0),
    before: payment.date < first,
    scheduled: onSchedule(p, month),
    share: installment === 0 ? 1 : payment.amount / installment,
    off,
    apart: apart(month),
  }
}

/**
 * Of the months `dates` that payments pay, those that give a loan without a bill its bill. A bill is
 * what the bank takes every month from its first date on. So the plan has to go on, they have to be
 * newer than every month linked, and one of the last LATE_DAYS has to be among them. From there they
 * go back month by month: past a gap, the bill would start with a month nobody paid.
 */
export function billMonths(p: LoanHistoryProposal, dates: readonly string[]): string[] {
  if (!p.next) return []
  const paid = p.linked.filter((l) => l.role === 'installment').map((l) => l.due_date)
  const newest = paid.sort().at(-1) ?? ''
  const months = [...new Set(dates)].filter((date) => date > newest).sort()
  const latest = months.at(-1)
  if (latest === undefined || latest < addDays(p.today, -LATE_DAYS)) return []
  const day = loanDayOf(p)
  const run = [latest]
  for (const date of months.slice(0, -1).reverse()) {
    if (addCalendarMonths(date, 1, day) !== run[0]) break
    run.unshift(date)
  }
  return run
}
