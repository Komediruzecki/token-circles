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
 * leaves that charge out; anything else is the binding's failure.
 */
import { occurrenceNear } from '../../../../shared/billSchedule'
import { firstDueDate, paymentBillOf, startDateOnDay } from '../../../../shared/loanPayments'
import { matchesPayeePattern, payeePatternOf, payeeText } from '../../../../shared/payeeText'
import { apiGet, apiPost, apiPut, listRows } from '../../core/api'
import { ApiError } from '../../core/apiError'
import { BILLS_INCOMPLETE, onManyBillsLine, onOtherLoanLine } from './loanPaymentCopy'

/** A charge the bank took for the loan, as the binding reads it. */
export interface PaymentCharge {
  id: number
  date: string
  /** What it took, a positive amount. */
  amount: number
  profile_id: number
  account_id?: number | null
  category_id?: number | null
  description?: string | null
  beneficiary?: string | null
  payor?: string | null
}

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
  loan_id?: number | null
  is_active?: number | boolean | null
}

export interface BindRequest {
  loan: PickedLoan
  /** The charge the person picked: the payment's amount, day, account and payee come from it. */
  charge: PaymentCharge
  /** The same payment's other charges (the scan's evidence), linked too. */
  others?: readonly PaymentCharge[]
}

export interface BindResult {
  billId: number
  /** The charges linked to it now. */
  linked: number
  /** Charges not linked: on another bill, a date paid already, or too far from any date. */
  leftOut: number
  /** Charges on a date where the app wrote the expense: Payments to check asks about them. */
  toCheck: number
}

/** A payment of the bill, as GET /api/bills/:id/payments answers it. */
interface PaymentOnBill {
  id: number
  occurrence: string
  kind: string
  transaction_id: number | null
}

const day = (date: string) => Number(date.slice(8, 10))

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

/** The most common of `values`; on a tie, the one that comes last (the latest charge's). */
function mostCommon(values: readonly number[]): number {
  const counts = new Map<number, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  let best = values[values.length - 1]!
  for (const value of values) if ((counts.get(value) ?? 0) > (counts.get(best) ?? 0)) best = value
  return best
}

/**
 * What the bank takes, as most of the charges show it: the amount (to the cent) and the day of the
 * month most of them have, the latest charge's on a tie. A one-off extra payment in a selection
 * neither sets the bill's amount nor its day.
 */
export function paymentShapeOf(charges: readonly PaymentCharge[]): { amount: number; day: number } {
  const oldestFirst = [...charges].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
  const cents = mostCommon(oldestFirst.map((c) => Math.round(c.amount * 100)))
  return { amount: cents / 100, day: mostCommon(oldestFirst.map((c) => day(c.date))) }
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

/** Every charge that pays a bill in `profileId`: charge id to bill id. */
async function linksOf(profileId: number): Promise<Map<number, number>> {
  const reply = await apiGet<{ links?: { bill_id: number; transaction_id: number }[] }>(
    '/api/bills/linked-transactions',
    'active',
    { profileId }
  )
  return new Map((reply.links ?? []).map((link) => [link.transaction_id, link.bill_id]))
}

/**
 * Why a binding stopped before writing anything, in words for the person: an ApiError of 409, so
 * plainMessage says its words as it says the runtime's.
 */
export class BindRefusal extends ApiError {
  constructor(message: string) {
    super(409, message)
  }
}

const isActive = (bill: BindableBill) => bill.is_active !== 0 && bill.is_active !== false

/**
 * The bill already there that the charges belong to, or null when there is none and a new bill is
 * added. The bills the charges pay come first: the one bill they are on is converted (the charge
 * picked may pay none, its waiting in Payments to check). With none, the one active bill whose
 * payee words find the charges. Charges on two bills, or two bills whose words find them, stop
 * the binding: which one is the person's call. A link to a bill the list lacks means the bills
 * did not load in full, never that there are none.
 */
export function existingBillOf(
  bills: readonly BindableBill[],
  paidBy: ReadonlyMap<number, number>,
  charges: readonly PaymentCharge[]
): BindableBill | null {
  const byId = new Map(bills.map((bill) => [bill.id, bill]))
  const paying = new Set<number>()
  for (const charge of charges) {
    const billId = paidBy.get(charge.id)
    if (billId === undefined) continue
    if (!byId.has(billId)) throw new BindRefusal(BILLS_INCOMPLETE)
    paying.add(billId)
  }
  const named = (ids: readonly number[]) => ids.map((id) => byId.get(id)!)
  if (paying.size > 1) throw new BindRefusal(onManyBillsLine(named([...paying]).map((b) => b.name)))
  if (paying.size === 1) return byId.get([...paying][0]!)!
  const finding = bills.filter(
    (bill) =>
      isActive(bill) &&
      (bill.loan_id ?? null) === null &&
      Boolean(bill.payee_pattern) &&
      charges.some((charge) => matchesPayeePattern(bill.payee_pattern!, charge))
  )
  if (finding.length > 1) throw new BindRefusal(onManyBillsLine(finding.map((b) => b.name)))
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
): Promise<Pick<BindResult, 'linked' | 'leftOut' | 'toCheck'>> {
  const timing = {
    frequency: bill.frequency ?? 'monthly',
    due_date: bill.due_date,
    day_of_month: bill.day_of_month,
  }
  const byDate = new Map(existing.map((p) => [p.occurrence, p]))
  const replaced = new Set<number>()
  const counts = { linked: 0, leftOut: 0, toCheck: 0 }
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
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        counts.leftOut += 1
        continue
      }
      throw err
    }
  }
  return counts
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
 * The edit that makes `bill` the loan's payment, as `charge` shows it: the loan, type 'bill', the
 * charge's amount and account, and its day (the first due date moves to that day of its own month).
 * The payee words are set only on a bill that has learned none: a learned pattern already finds
 * its charges.
 */
export function conversionOf(
  bill: BindableBill,
  loan: PickedLoan,
  charges: readonly PaymentCharge[] = [],
  payee?: string | null
): Record<string, unknown> {
  const edit: Record<string, unknown> = { loan_id: loan.id, type: 'bill' }
  const latest = charges[charges.length - 1]
  if (!latest) return edit
  const shape = paymentShapeOf(charges)
  edit.amount = shape.amount
  edit.day_of_month = shape.day
  if (bill.due_date) {
    const moved = startDateOnDay(bill.due_date, shape.day)
    if (moved) edit.due_date = moved
  }
  if ((latest.account_id ?? null) !== null) edit.account_id = latest.account_id
  if (payee && !bill.payee_pattern) edit.payee_pattern = payee
  return edit
}

/**
 * Convert an existing bill into `loan`'s payment (the bill editor): it names the loan and is a
 * bill. Sent to the bill's own profile, and refused when the loan is another profile's.
 */
export async function convertBill(bill: BindableBill, loan: PickedLoan): Promise<BindResult> {
  if (bill.profile_id !== loan.profile_id) throw new Error('The loan is of another profile.')
  if ((bill.loan_id ?? null) !== null && bill.loan_id !== loan.id) {
    throw new BindRefusal(onOtherLoanLine(bill.name))
  }
  await apiPut(`/api/bills/${String(bill.id)}`, conversionOf(bill, loan), {
    profileId: bill.profile_id,
  })
  return { billId: bill.id, linked: 0, leftOut: 0, toCheck: 0 }
}

/** "Not a loan payment": the bill names no loan any more, in its own profile. Its payments stay. */
export async function unbindBill(bill: BindableBill): Promise<void> {
  await apiPut(`/api/bills/${String(bill.id)}`, { loan_id: null }, { profileId: bill.profile_id })
}

/** Bind the charges to `loan`: the bill it pays, then each charge linked to it. */
export async function bindLoanPayment(request: BindRequest): Promise<BindResult> {
  const { loan, charge } = request
  if (charge.profile_id !== loan.profile_id) throw new Error('The loan is of another profile.')
  const charges = chargesOfLoan(loan, [charge, ...(request.others ?? [])])
  const payee = payeeWordsOf(charges)
  const profileId = loan.profile_id

  const [bills, paidBy] = await Promise.all([billsOf(profileId), linksOf(profileId)])
  const byId = new Map(bills.map((b) => [b.id, b]))
  const paying = charges.flatMap((c) => {
    const billId = paidBy.get(c.id)
    return billId === undefined ? [] : [billId]
  })
  if (paying.some((id) => !byId.has(id))) throw new BindRefusal(BILLS_INCOMPLETE)
  // Another loan's bill is never taken over, nor its charges moved: which loan they pay is the
  // person's to change, in that bill's editor.
  const otherLoan = paying
    .map((id) => byId.get(id)!)
    .find((b) => (b.loan_id ?? null) !== null && b.loan_id !== loan.id)
  if (otherLoan) {
    const name = (await loansOf(profileId)).find((l) => l.id === otherLoan.loan_id)?.name
    throw new BindRefusal(onOtherLoanLine(name ?? otherLoan.name))
  }

  let bill: { id: number; profile_id: number } & Parameters<typeof linkOrder>[0]
  const own = paymentBillOf(bills, loan.id)
  const converted = own ? null : existingBillOf(bills, paidBy, charges)
  if (own) {
    // The loan's bill only gains links: its amount, day and history stay as they are.
    bill = own
  } else if (converted) {
    const edit = conversionOf(converted, loan, charges, payee)
    await apiPut(`/api/bills/${String(converted.id)}`, edit, { profileId })
    bill = { ...converted, ...(edit as Partial<BindableBill>) }
  } else {
    const shape = paymentShapeOf(charges)
    const dueDate = firstDueDate(charges[0]!.date, shape.day)
    const created = await apiPost<{ id: number }>(
      '/api/bills',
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
      { profileId }
    )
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
  const existing = own || converted ? await paymentsOnBill(bill) : []
  const counts = await linkCharges(bill, unlinked, existing)
  return { billId: bill.id, ...counts, leftOut: counts.leftOut + elsewhere }
}

/** A transaction as the Transactions page holds one, read as a charge: expenses only. */
export function chargeOfTransaction(tx: {
  id: number
  type: string
  date: string
  amount: number
  amount_local?: number | null
  profile_id: number
  account_id?: number | null
  category_id?: number | null
  description?: string | null
  beneficiary?: string | null
  payor?: string | null
}): PaymentCharge | null {
  if (tx.type !== 'expense' || !Number.isInteger(tx.id)) return null
  return {
    id: tx.id,
    date: tx.date.slice(0, 10),
    amount: Math.abs(tx.amount_local ?? tx.amount),
    profile_id: tx.profile_id,
    account_id: tx.account_id ?? null,
    category_id: tx.category_id ?? null,
    description: tx.description ?? null,
    beneficiary: tx.beneficiary ?? null,
    payor: tx.payor ?? null,
  }
}

/**
 * The charges a bulk selection binds: every one an expense of one profile, else none, so a bulk
 * bind never mixes profiles. The latest is the chosen one.
 */
export function bulkCharges(
  txs: readonly Parameters<typeof chargeOfTransaction>[0][]
): { charge: PaymentCharge; others: PaymentCharge[] } | null {
  const charges = txs.map(chargeOfTransaction)
  if (charges.length === 0 || charges.some((c) => c === null)) return null
  const all = charges as PaymentCharge[]
  if (new Set(all.map((c) => c.profile_id)).size !== 1) return null
  const sorted = [...all].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
  return { charge: sorted[0]!, others: sorted.slice(1) }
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
  /** Bind the payment to the loan picked or added. */
  bind: (loan: PickedLoan) => Promise<BindResult>
}

/**
 * The picker's source for charges: `charge` the one picked, `others` the same payment's earlier
 * ones. The payee is `payee` when given (the scan's name for the find), else the charge's own text.
 */
export function chargesSource(
  charge: PaymentCharge,
  others: readonly PaymentCharge[] = [],
  payee?: string
): LoanPaymentSource {
  const all = chargesOfLoan({ id: 0, name: '', profile_id: charge.profile_id }, [charge, ...others])
  return {
    payee: payee?.trim() || payeeText(charge) || 'Loan',
    amount: paymentShapeOf(all).amount,
    firstDate: all[0]?.date ?? charge.date,
    profileId: charge.profile_id,
    bind: (loan) => bindLoanPayment({ loan, charge, others }),
  }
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
