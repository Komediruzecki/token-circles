/**
 * What a loan payment is told in, picked from loanPayment.messages.ts: on the Loans page, in "Which
 * loan does it pay?" and in the Add loan form it opens. Amounts are written to the cent with no
 * currency sign ("640.00"), as the bank's statement line reads.
 */
import { formatAmount, formatList } from '../../../../shared/i18n/format'
import { formatDate } from '../../core/api'
import { LOAN_PAYMENT } from './loanPayment.messages'
import type { LoanPaymentRole } from '../../../../shared/loanHistory/types'
import type { LoanPaymentRow, ScheduleCheck } from '../../../../shared/loanPayments'
import type { BindResult } from './loanPaymentBinding'
import type { PaymentAnswer, PaymentQuestion } from './loanPaymentLater'
import type { DueChoice } from './loanPaymentPlace'

/** 640 as "640.00", 1250.5 as "1,250.50". */
export function plainAmount(amount: number): string {
  return formatAmount(amount)
}

/** "Your bank takes 640.00 a month." */
export function bankTakesLine(amount: number): string {
  return LOAN_PAYMENT.bankTakes({ amount: plainAmount(amount) })
}

/** "15.00 on 17 Jun 2026": one payment, by what the person knows it by. */
export function paymentLine(amount: number, date: string): string {
  return LOAN_PAYMENT.payment({ amount: plainAmount(amount), day: formatDate(date) })
}

/** What a month offered for the payment says: when it was paid, or when it is due. */
function dueLine(due: DueChoice): string {
  if (due.paid === null) return LOAN_PAYMENT.due({ day: formatDate(due.due_date) })
  return due.paid.on === null
    ? LOAN_PAYMENT.paidAnotherWay
    : LOAN_PAYMENT.paidOn({ day: formatDate(due.paid.on) })
}

/** One answer to "What was it?". */
export interface AnswerChoice {
  label: string
  /** The month's own line, under its name. */
  line?: string
  answer: PaymentAnswer
}

/** The answers to "What was it?": the months it can have paid, then what else a loan takes. */
export function answerChoices(ask: PaymentQuestion['ask']): AnswerChoice[] {
  const others: LoanPaymentRole[] = ask.before
    ? ['extra', 'fee', 'interim', 'insurance']
    : ['extra', 'fee', 'insurance']
  return [
    ...ask.dues.map((due) => ({
      label: LOAN_PAYMENT.paymentFor({ month: formatDate(due.due_date, 'month') }),
      line: dueLine(due),
      answer: { role: 'installment' as const, due_date: due.due_date },
    })),
    ...others.map((role) => ({ label: LOAN_PAYMENT.role(role), answer: { role } })),
  ]
}

/** "Paid this month · 10 Jan", from the payment covering this month. */
export function paidThisMonthLine(payment: Pick<LoanPaymentRow, 'paid_date'>): string {
  return LOAN_PAYMENT.paidThisMonth({ day: formatDate(payment.paid_date, 'dayMonth') })
}

/**
 * "Your bank takes 640.00 a month. This schedule expects 646.40. Check the rate or the balance."
 * Null when the two are within 1%.
 */
export function amountMismatchLine(check: ScheduleCheck): string | null {
  if (!check.amountDiffers) return null
  return `${bankTakesLine(check.bankAmount)} ${LOAN_PAYMENT.scheduleExpects({ amount: plainAmount(check.scheduleAmount) })}`
}

/** "Your bank takes it on the 10th. The schedule says the 6th." Null when the days agree. */
export function dayMismatchLine(check: ScheduleCheck): string | null {
  if (!check.dayDiffers || check.bankDay === null || check.scheduleDay === null) return null
  return `${LOAN_PAYMENT.bankDay(check.bankDay)} ${LOAN_PAYMENT.scheduleDay(check.scheduleDay)}`
}

/** "14 payments seen · last on 10 Dec 2026": the payments list's line, from the newest payment. */
export function paymentsSeenLine(count: number, lastPaidDate: string): string {
  return LOAN_PAYMENT.paymentsSeen(count, { day: formatDate(lastPaidDate) })
}

/** "Use the 10th". */
export function dayToUse(day: number): string {
  return LOAN_PAYMENT.useDay(day)
}

/** What a binding did, as its toast says it, and the toast's kind. */
export function boundToast(
  loanName: string,
  result: Pick<BindResult, 'linked' | 'leftOut' | 'toCheck'> & Partial<BindResult> = {
    linked: 0,
    leftOut: 0,
    toCheck: 0,
  }
): { message: string; kind: 'success' | 'warning' } {
  const { linked, leftOut, toCheck, as } = result
  if (result.already) {
    return { message: LOAN_PAYMENT.hasItAlready({ loan: loanName }), kind: 'success' }
  }
  if (as) {
    const message =
      as.role === 'installment'
        ? LOAN_PAYMENT.linkedFor({ loan: loanName, month: formatDate(as.due_date, 'month') })
        : LOAN_PAYMENT.linkedAs(as.role, { loan: loanName })
    return { message, kind: 'success' }
  }
  const count =
    linked > 0
      ? LOAN_PAYMENT.linked(linked, { loan: loanName })
      : LOAN_PAYMENT.noneLinked({ loan: loanName })
  const early = result.early ?? 0
  const otherwise = leftOut - early
  if (result.unclear === undefined && leftOut === 0 && toCheck === 0) {
    return { message: LOAN_PAYMENT.linkedShown({ loan: loanName }), kind: 'success' }
  }
  const parts = [count]
  // Several: those left out are no month's payment by their day and amount, or something else has them.
  const taken = result.taken ?? 0
  const unclear = result.unclear ?? 0
  if (unclear === 1) parts.push(LOAN_PAYMENT.unclear(unclear))
  if (taken > 0) parts.push(LOAN_PAYMENT.taken(taken))
  if (unclear > 1) parts.push(LOAN_PAYMENT.unclear(unclear))
  if (otherwise > 0) parts.push(LOAN_PAYMENT.leftOut(otherwise))
  if (early > 0) parts.push(LOAN_PAYMENT.early(early))
  if (toCheck > 0) parts.push(LOAN_PAYMENT.toCheck(toCheck))
  return { message: parts.join(' '), kind: linked > 0 ? 'success' : 'warning' }
}

/** The charges belong to more than one bill: which one becomes the loan's is the person's call. */
export function onManyBillsLine(names: readonly string[]): string {
  return LOAN_PAYMENT.onManyBills(names.length, { bills: formatList(names) })
}

/** The charges pay another loan's bill: the binding stops rather than take it over. */
export function onOtherLoanLine(loanName: string): string {
  return LOAN_PAYMENT.onOtherLoan({ loan: loanName })
}

/** The payment is linked to another loan itself: it is taken back there first. */
export function onOtherLoansHistoryLine(loanName: string): string {
  return LOAN_PAYMENT.onOtherLoansHistory({ loan: loanName })
}

/** Under a loan in "Which loan does it pay?" that has its payment bill. */
export function loanHasBillLine(billName: string): string {
  return LOAN_PAYMENT.hasBill({ bill: billName })
}
