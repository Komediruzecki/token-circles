/**
 * "This is a loan payment": binding a payment the bank takes to one of the person's loans.
 *
 * A loan's payment is a bill that names its loan (bills.loan_id); its type stays 'bill'. Binding
 * adds that bill, or converts one, and then links the charges to it through Mark paid, in the
 * loan's own profile: the bill, its loan and its charges are always of one profile, and a charge of
 * another is never sent. The charges keep their own category, and no transaction is written here at
 * all, so none gets the People ledger's loan category or a loan role.
 *
 * Which bill:
 *
 * 1. The bill the person converts (the bill editor), when it names no loan yet.
 * 2. Else the loan's own payment bill, when it has one: the charges are only linked to it, so its
 *    amount, day and history stay. A loan has one payment bill; both runtimes refuse a second.
 * 3. Else the one bill the charges are on (any of them, not only the one picked), else the one
 *    active bill whose payee words find them: it becomes the loan payment, rather than a second
 *    bill for the same charges. Charges on two bills stop the binding, naming both.
 * 4. Else a new bill, named after the loan: the amount and day most charges show, the latest
 *    charge's account, the payee words, first due on that day near the earliest charge
 *    (shared/loanPayments.ts firstDueDate), so Mark paid can place every one of them.
 *
 * A charge on a bill of another loan stops the binding: that bill is never taken over. A link to a
 * bill the bills read lacks stops it too: that read failed, which is never "no bills".
 *
 * Then each charge on no bill yet is linked with POST /api/bills/:id/mark-paid { transactionId },
 * each date's charge nearest the bill's amount first (linkOrder). A 409 (the date is paid, the
 * charge pays another bill, or it is too far from any date) or a 404 (not the bill's profile's)
 * leaves that charge out, unless it is on this bill by then; anything else is the binding's failure.
 */
import { BILL_PAYMENT_MESSAGES } from '../../../../shared/billPayments'
import { occurrenceNear } from '../../../../shared/billSchedule'
import {
  billConversion,
  firstDueDate,
  paymentBillOf,
  paymentShapeOf as sharedPaymentShapeOf,
} from '../../../../shared/loanPayments'
import { matchesPayeePattern, payeePatternOf, payeeText } from '../../../../shared/payeeText'
import { keptPattern } from '../../../../shared/payeeWords'
import { createdRow } from '../../core/afterLostAnswer'
import { SAVED_NOT_SHOWN } from '../../core/afterLostAnswer.messages'
import { apiGet, apiPost, apiPut, listRows } from '../../core/api'
import { ApiError } from '../../core/apiError'
import { LOAN_PAYMENT } from './loanPayment.messages'
import { onManyBillsLine, onOtherLoanLine } from './loanPaymentCopy'
import type { LoanPaymentRole } from '../../../../shared/loanHistory/types'
import type { PaymentCharge } from './loanPaymentCharges'
import type { PaymentAnswer, PaymentQuestion } from './loanPaymentLater'
import type { ShownPayments } from './loanRoute'

export type { PaymentCharge } from './loanPaymentCharges'
export { bulkCharges, chargeOfTransaction } from './loanPaymentCharges'

/** A loan the picker offers. */
export interface PickedLoan {
  id: number
  name: string
  profile_id: number
}

/** A bill as the binding reads it. */
export interface BindableBill {
  id: number
  profile_id: number
  name: string
  amount: number
  due_date?: string | null
  day_of_month?: number | null
  frequency?: string | null
  account_id?: number | null
  payee_pattern?: string | null
  /** The runtime's verdict that the saved words name no payee (shared/payeeWords.ts). */
  payee_words_inert?: boolean | number | null
  loan_id?: number | null
  is_active?: number | boolean | null
}

export interface BindRequest {
  loan: PickedLoan
  /** The charge the person picked: the payment's amount, day, account and payee come from it. */
  charge: PaymentCharge
  /** The same payment's other charges (the scan's evidence), linked too. */
  others?: readonly PaymentCharge[]
  /** Whether a plain bill of this amount can be the loan's payment; any can when not said. */
  billFits?: (amount: number) => boolean
}

export interface BindResult {
  /** The bill the charges are on; null when they went to the loan itself (loanPaymentLater.ts). */
  billId: number | null
  /** The charges linked now. */
  linked: number
  /** Charges not linked: on another bill, a date paid already, or too far from any date. */
  leftOut: number
  /** Charges on a date where the app wrote the expense: Payments to check asks about them. */
  toCheck: number
  /**
   * Of those left out, the charges for a date whose period has not begun (Mark paid's 409
   * chargeTooEarly): one can be linked once that period starts.
   */
  early: number
  /** The charges linked now, and those left out that the bill has no open date for, by id. */
  done?: number[]
  left?: number[]
  /** The run they were linked in on the loan itself, for Undo. */
  runId?: string
  /** What the one payment linked to the loan itself was taken for. */
  as?: { role: LoanPaymentRole; due_date: string }
  /** The loan had the payment already: nothing was written. */
  already?: boolean
  /** Of several, those that are plainly no month's payment, left for their own details. */
  unclear?: number
  /** Of several, those another loan or bill has. */
  taken?: number
  /** What "Show" opens on the loan's Month by month. */
  show?: ShownPayments
}

/** A payment of the bill, as GET /api/bills/:id/payments answers it. */
interface PaymentOnBill {
  id: number
  occurrence: string
  kind: string
  transaction_id: number | null
}

/** The charges of `loan`'s profile among `charges`, each once, oldest first. */
export function chargesOfLoan(
  loan: PickedLoan,
  charges: readonly PaymentCharge[]
): PaymentCharge[] {
  const seen = new Set<number>()
  return charges
    .filter((c) => {
      if (c.profile_id !== loan.profile_id || seen.has(c.id)) return false
      seen.add(c.id)
      return true
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
}

/** What the bank takes, as most of the charges show it (shared/loanPayments.ts). */
export function paymentShapeOf(charges: readonly PaymentCharge[]): { amount: number; day: number } {
  return sharedPaymentShapeOf(charges)
}

/**
 * The order the charges are linked in: by the bill date each falls near, oldest first, and within
 * one date the charge nearest the bill's amount first. So the month's payment takes its date, and
 * an extra payment the same month is the one Mark paid leaves out.
 */
export function linkOrder(
  bill: Pick<BindableBill, 'amount' | 'due_date' | 'day_of_month' | 'frequency'>,
  charges: readonly PaymentCharge[]
): PaymentCharge[] {
  const timing = {
    frequency: bill.frequency ?? 'monthly',
    due_date: bill.due_date,
    day_of_month: bill.day_of_month,
  }
  const placed = charges.map((charge) => ({
    charge,
    occurrence: occurrenceNear(timing, charge.date) ?? '9999-12-31',
    off: Math.abs(Math.round(charge.amount * 100) - Math.round(bill.amount * 100)),
  }))
  return placed
    .sort(
      (a, b) =>
        a.occurrence.localeCompare(b.occurrence) ||
        a.off - b.off ||
        a.charge.date.localeCompare(b.charge.date) ||
        a.charge.id - b.charge.id
    )
    .map((p) => p.charge)
}

/** The payee words the charges carry, as the bill keeps them for the matcher. */
export function payeeWordsOf(charges: readonly PaymentCharge[]): string | null {
  return payeePatternOf(charges.map((c) => payeeText(c)).filter((text) => text !== ''))
}

/** The loans of `profileId`: the list in that profile, of its own rows only. */
export async function loansOf(profileId: number): Promise<PickedLoan[]> {
  const rows = listRows<PickedLoan>(await apiGet('/api/loans', 'active', { profileId }))
  return rows
    .filter((loan) => loan.profile_id === undefined || loan.profile_id === profileId)
    .map((loan) => ({ id: loan.id, name: loan.name, profile_id: profileId }))
}

/**
 * The name of each loan's payment bill in `profileId`, by loan id: "Which loan does it pay?" marks
 * a loan that has one, where a charge is linked to that bill.
 */
export async function paymentBillNames(profileId: number): Promise<Map<number, string>> {
  const bills = await billsOf(profileId)
  const names = new Map<number, string>()
  for (const bill of bills) {
    const loanId = bill.loan_id ?? null
    if (loanId === null) continue
    const own = paymentBillOf(bills, loanId)
    if (own) names.set(loanId, own.name)
  }
  return names
}

/** The bills of `profileId`, read there. */
async function billsOf(profileId: number): Promise<BindableBill[]> {
  const rows = listRows<BindableBill>(await apiGet('/api/bills', 'active', { profileId }))
  return rows.filter((bill) => bill.profile_id === undefined || bill.profile_id === profileId)
}

/** What the charges of a profile pay. */
export interface Paying {
  bills: BindableBill[]
  /** Each charge that pays a bill, and that bill's id. */
  bill: ReadonlyMap<number, number>
  /** Each charge linked to a loan itself, and that loan. */
  loan: ReadonlyMap<number, { id: number; name: string }>
}

/** The bills of `profileId` and what each of its charges pays, read there. */
export async function payingOf(profileId: number): Promise<Paying> {
  const [bills, reply] = await Promise.all([
    billsOf(profileId),
    apiGet<{
      links?: { bill_id: number; transaction_id: number }[]
      loans?: { loan_id: number; name: string; transaction_id: number }[]
    }>('/api/bills/linked-transactions', 'active', { profileId }),
  ])
  return {
    bills,
    bill: new Map((reply.links ?? []).map((link) => [link.transaction_id, link.bill_id])),
    loan: new Map(
      (reply.loans ?? []).map((l) => [l.transaction_id, { id: l.loan_id, name: l.name }])
    ),
  }
}

/**
 * Why a binding stopped before writing anything, in words for the person: an ApiError of 409, so
 * plainMessage says its words as it says the runtime's, in the language of the moment.
 */
export class BindRefusal extends ApiError {
  constructor(message: () => string) {
    super(409, message)
  }
}

const isActive = (bill: BindableBill) => bill.is_active !== 0 && bill.is_active !== false

/**
 * The bill already there that the charges belong to, or null when there is none and a new bill is
 * added. The bills the charges pay come first: the one bill they are on is converted (the charge
 * picked may pay none, its waiting in Payments to check). With none, the one active bill whose
 * payee words find the charges and whose amount `fits`: a bank writes its fee and the installment in
 * the same words. Charges on two bills, or two bills whose words find them, stop
 * the binding: which one is the person's call. A link to a bill the list lacks means the bills
 * did not load in full, never that there are none.
 */
export function existingBillOf(
  bills: readonly BindableBill[],
  paidBy: ReadonlyMap<number, number>,
  charges: readonly PaymentCharge[],
  fits: (amount: number) => boolean = () => true
): BindableBill | null {
  const byId = new Map(bills.map((bill) => [bill.id, bill]))
  const paying = new Set<number>()
  for (const charge of charges) {
    const billId = paidBy.get(charge.id)
    if (billId === undefined) continue
    if (!byId.has(billId)) throw new BindRefusal(() => LOAN_PAYMENT.billsIncomplete)
    paying.add(billId)
  }
  const named = (ids: readonly number[]) => ids.map((id) => byId.get(id)!)
  if (paying.size > 1) {
    const names = named([...paying]).map((b) => b.name)
    throw new BindRefusal(() => onManyBillsLine(names))
  }
  if (paying.size === 1) return byId.get([...paying][0]!)!
  const finding = bills.filter(
    (bill) =>
      isActive(bill) &&
      (bill.loan_id ?? null) === null &&
      keptPattern(bill) !== '' &&
      fits(bill.amount) &&
      charges.some((charge) => matchesPayeePattern(keptPattern(bill), charge))
  )
  if (finding.length > 1) {
    const names = finding.map((b) => b.name)
    throw new BindRefusal(() => onManyBillsLine(names))
  }
  return finding[0] ?? null
}

/**
 * Link each charge to the bill (linkOrder), in the bill's profile. A date autopay paid, or one
 * paid outside the app, takes the bank's charge in its place (`replaces`), as Payments to check
 * does. A date where Mark paid wrote the expense is left to Payments to check, which asks before
 * removing the person's own entry.
 */
async function linkCharges(
  bill: { id: number; profile_id: number } & Parameters<typeof linkOrder>[0],
  charges: readonly PaymentCharge[],
  existing: readonly PaymentOnBill[]
): Promise<Pick<BindResult, 'linked' | 'leftOut' | 'toCheck' | 'early' | 'done' | 'left'>> {
  const timing = timingOf(bill)
  const byDate = new Map(existing.map((p) => [p.occurrence, p]))
  const replaced = new Set<number>()
  const counts = { linked: 0, leftOut: 0, toCheck: 0, early: 0 }
  const [done, left]: [number[], number[]] = [[], []]
  for (const charge of linkOrder(bill, charges)) {
    const occurrence = occurrenceNear(timing, charge.date)
    const there = occurrence === null ? undefined : byDate.get(occurrence)
    if (there?.kind === 'recorded') {
      counts.toCheck += 1
      continue
    }
    const takesPlace =
      there !== undefined &&
      (there.kind === 'autopay' || there.kind === 'outside') &&
      !replaced.has(there.id)
    try {
      await apiPost(
        `/api/bills/${String(bill.id)}/mark-paid`,
        takesPlace
          ? { transactionId: charge.id, replaces: there.id }
          : { transactionId: charge.id },
        { profileId: bill.profile_id }
      )
      if (takesPlace) replaced.add(there.id)
      counts.linked += 1
      done.push(charge.id)
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        counts.leftOut += 1
        if (err.message === BILL_PAYMENT_MESSAGES.chargeTooEarly) counts.early += 1
        else left.push(charge.id)
        continue
      }
      throw err
    }
  }
  // Every read of the bills links charges by itself (worker/src/billMatching.ts), another tab's or
  // device's too. One refused above may be on this bill since, which is what was asked. Not known
  // when the read fails: the charge counts as left out.
  const now = left.length > 0 ? await paymentsOnBill(bill).catch(() => []) : []
  const matched = left.filter((id) => now.some((p) => p.transaction_id === id))
  counts.linked += matched.length
  counts.leftOut -= matched.length
  done.push(...matched)
  const open = left.filter((id) => !matched.includes(id))
  return { ...counts, ...(done.length > 0 && { done }), ...(open.length > 0 && { left: open }) }
}

const timingOf = (bill: Parameters<typeof linkOrder>[0]) => ({
  frequency: bill.frequency ?? 'monthly',
  due_date: bill.due_date,
  day_of_month: bill.day_of_month,
})

/** What gives way to the bank's own payment, or is asked about under Payments to check. */
const GIVES_WAY: readonly string[] = ['autopay', 'outside', 'recorded']

/** Whether the plain bill `charge` would go to has its date from another of the bank's payments. */
export async function plainBillHasDate(
  { bills, bill }: Paying,
  charge: PaymentCharge,
  fits: (amount: number) => boolean
): Promise<boolean> {
  const plain = existingBillOf(bills, bill, [charge], fits)
  if (!plain) return false
  const date = occurrenceNear(timingOf(plain), charge.date)
  const payments = await paymentsOnBill(plain)
  return payments.some((p) => p.occurrence === date && !GIVES_WAY.includes(p.kind))
}

/** The bill's payments, read in its profile. */
async function paymentsOnBill(bill: { id: number; profile_id: number }): Promise<PaymentOnBill[]> {
  const reply = await apiGet<{ payments?: PaymentOnBill[] }>(
    `/api/bills/${String(bill.id)}/payments`,
    'active',
    { profileId: bill.profile_id }
  )
  return reply.payments ?? []
}

/**
 * The edit that makes `bill` the loan's payment, as `charges` show it (shared/loanPayments.ts
 * billConversion): a bill that has payments keeps its day, so they stay on its dates.
 */
export function conversionOf(
  bill: BindableBill,
  loan: PickedLoan,
  charges: readonly PaymentCharge[] = [],
  payee?: string | null,
  hasPayments = false
): Record<string, unknown> {
  return billConversion(bill, loan.id, charges, payee, hasPayments)
}

/**
 * Convert an existing bill into `loan`'s payment (the bill editor): it names the loan and is a
 * bill. Sent to the bill's own profile, and refused when the loan is another profile's.
 */
export async function convertBill(bill: BindableBill, loan: PickedLoan): Promise<BindResult> {
  if (bill.profile_id !== loan.profile_id) throw new Error('The loan is of another profile.')
  if ((bill.loan_id ?? null) !== null && bill.loan_id !== loan.id) {
    throw new BindRefusal(() => onOtherLoanLine(bill.name))
  }
  await apiPut(`/api/bills/${String(bill.id)}`, conversionOf(bill, loan), {
    profileId: bill.profile_id,
  })
  return { billId: bill.id, linked: 0, leftOut: 0, toCheck: 0, early: 0 }
}

/** "Not a loan payment": the bill names no loan any more, in its own profile. Its payments stay. */
export async function unbindBill(bill: BindableBill): Promise<void> {
  await apiPut(`/api/bills/${String(bill.id)}`, { loan_id: null }, { profileId: bill.profile_id })
}

/**
 * Send a bill's body with its payee words, and send it again without them when the runtime refuses
 * them (shared/payeeWords.ts: the account holder's own name, words on charges to many payees): the
 * binding reads none of the profile's rows to know first, and the bill goes by its loan and its
 * links all the same.
 */
async function sendKeepingWordsIfNamed<T>(
  body: Record<string, unknown>,
  send: (body: Record<string, unknown>) => Promise<T>
): Promise<T> {
  try {
    return await send(body)
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 400 && err.fields.payee_pattern)) throw err
    if (!('payee_pattern' in body)) throw err
    const { payee_pattern: _refused, ...rest } = body
    return send(rest)
  }
}

/** Bind the charges to `loan`'s bill: the bill first, then each charge linked to it. */
export async function bindLoanPayment(request: BindRequest, known?: Paying): Promise<BindResult> {
  const { loan, charge } = request
  if (charge.profile_id !== loan.profile_id) throw new Error('The loan is of another profile.')
  const charges = chargesOfLoan(loan, [charge, ...(request.others ?? [])])
  const payee = payeeWordsOf(charges)
  const profileId = loan.profile_id

  const { bills, bill: paidBy } = known ?? (await payingOf(profileId))
  const byId = new Map(bills.map((b) => [b.id, b]))
  const paying = charges.flatMap((c) => {
    const billId = paidBy.get(c.id)
    return billId === undefined ? [] : [billId]
  })
  if (paying.some((id) => !byId.has(id))) throw new BindRefusal(() => LOAN_PAYMENT.billsIncomplete)
  // Another loan's bill is never taken over, nor its charges moved: which loan they pay is the
  // person's to change, in that bill's editor.
  const otherLoan = paying
    .map((id) => byId.get(id)!)
    .find((b) => (b.loan_id ?? null) !== null && b.loan_id !== loan.id)
  if (otherLoan) {
    const name = (await loansOf(profileId)).find((l) => l.id === otherLoan.loan_id)?.name
    throw new BindRefusal(() => onOtherLoanLine(name ?? otherLoan.name))
  }

  let bill: { id: number; profile_id: number } & Parameters<typeof linkOrder>[0]
  /** The payments the bill has, which the links take the place of or leave to check. */
  let existing: PaymentOnBill[] = []
  const own = paymentBillOf(bills, loan.id)
  const converted = own ? null : existingBillOf(bills, paidBy, charges, request.billFits)
  if (own) {
    // The loan's bill only gains links: its amount, day and history stay as they are.
    bill = own
  } else if (converted) {
    // Read first: a bill that has payments keeps its day, so they stay on its dates.
    existing = await paymentsOnBill(converted)
    const edit = conversionOf(converted, loan, charges, payee, existing.length > 0)
    const sent = await sendKeepingWordsIfNamed(edit, async (body) => {
      await apiPut(`/api/bills/${String(converted.id)}`, body, { profileId })
      return body
    })
    bill = { ...converted, ...(sent as Partial<BindableBill>) }
  } else {
    const shape = paymentShapeOf(charges)
    const dueDate = firstDueDate(charges[0]!.date, shape.day)
    // Saved with its answer lost, the bill is found again by its loan (afterLostAnswer.ts): the
    // charges are never linked to an id that is not there.
    const created = await createdRow(
      await sendKeepingWordsIfNamed(
        {
          name: loan.name,
          amount: shape.amount,
          dueDate,
          day_of_month: shape.day,
          frequency: 'monthly',
          type: 'bill',
          autopay: false,
          category_id: charge.category_id ?? null,
          account_id: charge.account_id ?? null,
          ...(payee ? { payee_pattern: payee } : {}),
          loan_id: loan.id,
        },
        (body) => apiPost<{ id: number }>('/api/bills', body, { profileId })
      ),
      async () => listRows<BindableBill>(await apiGet('/api/bills', 'active', { profileId })),
      (row) => (row as { loan_id?: unknown }).loan_id === loan.id
    )
    if (created === null) throw new ApiError(0, () => SAVED_NOT_SHOWN.loanBill({ loan: loan.name }))
    bill = {
      id: created.id,
      profile_id: profileId,
      amount: shape.amount,
      due_date: dueDate,
      day_of_month: shape.day,
      frequency: 'monthly',
    }
  }
  // A charge on a bill already needs no link: on this one it is in, and one on another bill stays.
  const unlinked = charges.filter((c) => !paidBy.has(c.id))
  const elsewhere = charges.filter((c) => paidBy.has(c.id) && paidBy.get(c.id) !== bill.id).length
  if (own) existing = await paymentsOnBill(bill)
  const counts = await linkCharges(bill, unlinked, existing)
  return { billId: bill.id, ...counts, leftOut: counts.leftOut + elsewhere }
}

/** What a payment brings to "Which loan does it pay?" (LoanPaymentPicker). */
export interface LoanPaymentSource {
  /** The payee, as a new loan's name. */
  payee: string
  /** What the bank takes each month. */
  amount: number
  /** The earliest charge seen: the hint under a new loan's First payment due. */
  firstDate: string
  /** The profile the payment is in: where the loans are read and the binding goes. */
  profileId: number
  /** The day it was paid, when it is one payment: the picker names it by its day and amount. */
  on?: string
  /**
   * Bind the payment to the loan picked or added; or answer what to ask about it first
   * (loanPaymentLater.ts), and bind it with the person's answer.
   */
  bind: (loan: PickedLoan, answer?: PaymentAnswer) => Promise<BindResult | PaymentQuestion>
}

/** The payee a charge names, or `known`, the scan's name for the find: a new loan's name. */
export function payeeOf(charge: PaymentCharge, known?: string): string {
  return known?.trim() || payeeText(charge) || 'Loan'
}

/** The picker's source for an existing bill (the bill editor): converting it binds it. */
export function billSource(bill: BindableBill): LoanPaymentSource {
  return {
    payee: bill.name,
    amount: bill.amount,
    firstDate: (bill.due_date ?? '').slice(0, 10),
    profileId: bill.profile_id,
    bind: (loan) => convertBill(bill, loan),
  }
}
