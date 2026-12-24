/**
 * The words a loan payment is told in: on the Loans page, in "Which loan does it pay?" and in the
 * Add loan form it opens. Amounts are written to the cent with no currency sign ("640.00"), as the
 * bank's statement line reads.
 */
import { formatAmount } from '../../../../shared/i18n/format'
import { dayOrdinal } from '../../../../shared/loanPayments'
import { formatDate } from '../../core/api'
import { ROLE_TITLES } from './loanReview'
import type { LoanPaymentRole } from '../../../../shared/loanHistory/types'
import type { LoanPaymentRow, ScheduleCheck } from '../../../../shared/loanPayments'
import type { BindResult } from './loanPaymentBinding'
import type { PaymentAnswer, PaymentQuestion } from './loanPaymentLater'
import type { DueChoice } from './loanPaymentPlace'

/** 640 as "640.00", 1250.5 as "1,250.50". */
export function plainAmount(amount: number): string {
  return formatAmount(amount)
}

export const LOAN_PAYMENT_ACTION = 'This is a loan payment'
export const WHICH_LOAN = 'Which loan does it pay?'
export const ADD_NEW_LOAN = 'Add a new loan'
export const WHAT_WAS_IT = 'What was it?'
export const ANOTHER_LOAN = 'Another loan'
export const NOT_SEEN_YET = 'Not seen yet'
export const LOAN_BADGE = 'Loan'
export const LOAN_PAYMENTS_HEADING = 'Loan payments'
export const BIND_FAILED = "Couldn't link the payment to the loan. Try again."
export const LOANS_FAILED = "Your loans didn't load. Try again."

/** "Your bank takes 640.00 a month." */
export function bankTakesLine(amount: number): string {
  return `Your bank takes ${plainAmount(amount)} a month.`
}

/** "15.00 on 17 Jun 2026": one payment, by what the person knows it by. */
export function paymentLine(amount: number, date: string): string {
  return `${plainAmount(amount)} on ${formatDate(date)}`
}

/** What a month offered for the payment says: when it was paid, or when it is due. */
function dueLine(due: DueChoice): string {
  if (due.paid === null) return `Due ${formatDate(due.due_date)}`
  return due.paid.on === null ? 'Paid another way' : `Paid ${formatDate(due.paid.on)}`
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
      label: `Payment for ${formatDate(due.due_date, 'month')}`,
      line: dueLine(due),
      answer: { role: 'installment' as const, due_date: due.due_date },
    })),
    ...others.map((role) => ({ label: ROLE_TITLES[role], answer: { role } })),
  ]
}

/** What the one payment linked to the loan itself was taken for, in its toast. */
const LINKED_AS: Record<Exclude<LoanPaymentRole, 'installment'>, string> = {
  extra: 'as an extra payment',
  fee: 'as a fee',
  interim: 'as interim interest',
  insurance: 'as insurance',
  payout: 'as money paid out',
}

/** "Paid this month · 10 Jan", from the payment covering this month. */
export function paidThisMonthLine(payment: Pick<LoanPaymentRow, 'paid_date'>): string {
  return `Paid this month · ${formatDate(payment.paid_date, 'dayMonth')}`
}

/**
 * "Your bank takes 640.00 a month. This schedule expects 646.40. Check the rate or the balance."
 * Null when the two are within 1%.
 */
export function amountMismatchLine(check: ScheduleCheck): string | null {
  if (!check.amountDiffers) return null
  return `${bankTakesLine(check.bankAmount)} This schedule expects ${plainAmount(check.scheduleAmount)}. Check the rate or the balance.`
}

/** "Your bank takes it on the 10th. The schedule says the 6th." Null when the days agree. */
export function dayMismatchLine(check: ScheduleCheck): string | null {
  if (!check.dayDiffers || check.bankDay === null || check.scheduleDay === null) return null
  return `Your bank takes it on the ${dayOrdinal(check.bankDay)}. The schedule says the ${dayOrdinal(check.scheduleDay)}.`
}

/** "14 payments seen · last on 10 Dec 2026": the payments list's line, from the newest payment. */
export function paymentsSeenLine(count: number, lastPaidDate: string): string {
  return `${String(count)} ${count === 1 ? 'payment' : 'payments'} seen · last on ${formatDate(lastPaidDate)}`
}

/** "Use the 10th". */
export function useDayLabel(day: number): string {
  return `Use the ${dayOrdinal(day)}`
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
    return { message: `"${loanName}" has this payment already.`, kind: 'success' }
  }
  if (as) {
    const what =
      as.role === 'installment' ? `for ${formatDate(as.due_date, 'month')}` : LINKED_AS[as.role]
    return { message: `Linked to "${loanName}" ${what}.`, kind: 'success' }
  }
  const count =
    linked > 0
      ? `Linked ${String(linked)} payment${linked === 1 ? '' : 's'} to "${loanName}".`
      : `Nothing new was linked to "${loanName}".`
  const early = result.early ?? 0
  const otherwise = leftOut - early
  if (result.unclear === undefined && leftOut === 0 && toCheck === 0) {
    return {
      message: `Linked to "${loanName}". Its payments show on the Loans page.`,
      kind: 'success',
    }
  }
  const parts = [count]
  // Several: those left out are no month's payment by their day and amount, or something else has them.
  if (result.unclear === 1) parts.push("1 wasn't linked: open it to say what it was.")
  const taken = result.taken ?? 0
  if (taken === 1) parts.push('1 is on another bill or loan already.')
  if (taken > 1) parts.push(`${String(taken)} are on another bill or loan already.`)
  if (result.unclear !== undefined && result.unclear > 1)
    parts.push(`${String(result.unclear)} weren't linked: open each one to say what it was.`)
  if (otherwise === 1)
    parts.push("1 wasn't linked: it's on another bill, or its date is paid already.")
  if (otherwise > 1) {
    parts.push(
      `${String(otherwise)} weren't linked: they're on another bill, or their dates are paid already.`
    )
  }
  if (early === 1) parts.push("1 pays the next period's bill: link it once that period starts.")
  if (early > 1) {
    parts.push(`${String(early)} pay a later period's bill: link them once that period starts.`)
  }
  if (toCheck > 0) parts.push(`Bills asks about ${String(toCheck)} under Payments to check.`)
  return { message: parts.join(' '), kind: linked > 0 ? 'success' : 'warning' }
}

/** The bills read missed a bill the charges pay: the binding stops rather than add a second. */
export const BILLS_INCOMPLETE = "Your bills didn't load in full. Try again."

/** The charges belong to more than one bill: which one becomes the loan's is the person's call. */
export function onManyBillsLine(names: readonly string[]): string {
  const list =
    names.length === 2
      ? `${names[0]} and ${names[1]}`
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `These payments are on ${String(names.length)} bills: ${list}. Pick the payments of one of them and try again.`
}

/** The charges pay another loan's bill: the binding stops rather than take it over. */
export function onOtherLoanLine(loanName: string): string {
  return `These payments pay the bill for "${loanName}". Pick that loan, or open the bill and choose Not a loan payment first.`
}

/** The payment is linked to another loan itself: it is taken back there first. */
export function onOtherLoansHistoryLine(loanName: string): string {
  return `It's linked to "${loanName}" already. Take it back there first.`
}

/** The bill editor's button that takes a bill off its loan. */
export const NOT_A_LOAN_PAYMENT = 'Not a loan payment'

/** The toast once a bill is off its loan. */
export const UNBOUND_TOAST = "It's a plain bill again. Its payments stay on it."

/** Under a loan in "Which loan does it pay?" that has its payment bill. */
export function loanHasBillLine(billName: string): string {
  return `Linked to ${billName} already`
}
