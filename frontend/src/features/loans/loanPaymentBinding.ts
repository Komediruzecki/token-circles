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
 * 1. The bill the person converts (the bill editor), when there is one.
 * 2. Else the bill the chosen charge already pays: it becomes the loan payment, rather than a
 *    second bill for the same charges.
 * 3. Else the loan's own payment bill, when it has one: the charges are linked to it.
 * 4. Else a new bill, named after the loan: the chosen charge's amount and day, its account, its
 *    payee words, first due on that day nearest the earliest charge (shared/loanPayments.ts
 *    firstDueDate), so Mark paid can place every one of them.
 *
 * Then each charge, oldest first, is linked with POST /api/bills/:id/mark-paid { transactionId }.
 * A 409 (the date is paid, the charge pays another bill, or it is too far from any date) or a 404
 * (not the bill's profile's) leaves that charge out; anything else is the binding's failure.
 */
import { firstDueDate, paymentBillOf, startDateOnDay } from '../../../../shared/loanPayments'
import { payeePatternOf, payeeText } from '../../../../shared/payeeText'
import { apiGet, apiPost, apiPut, listRows } from '../../core/api'
import { ApiError } from '../../core/apiError'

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
  /** The charges linked to it. */
  linked: number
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

/** The bills of `profileId`, read there. */
async function billsOf(profileId: number): Promise<BindableBill[]> {
  const rows = listRows<BindableBill>(await apiGet('/api/bills', 'active', { profileId }))
  return rows.filter((bill) => bill.profile_id === undefined || bill.profile_id === profileId)
}

/** The bill `chargeId` already pays, in `profileId`, or null. */
async function billPaidBy(profileId: number, chargeId: number): Promise<number | null> {
  const reply = await apiGet<{ links?: { bill_id: number; transaction_id: number }[] }>(
    '/api/bills/linked-transactions',
    'active',
    { profileId }
  )
  return reply.links?.find((link) => link.transaction_id === chargeId)?.bill_id ?? null
}

/** Link each charge to the bill, oldest first, in the bill's profile. Answers how many linked. */
async function linkCharges(
  bill: { id: number; profile_id: number },
  charges: readonly PaymentCharge[]
): Promise<number> {
  let linked = 0
  for (const charge of charges) {
    try {
      await apiPost(
        `/api/bills/${String(bill.id)}/mark-paid`,
        { transactionId: charge.id },
        { profileId: bill.profile_id }
      )
      linked += 1
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) continue
      throw err
    }
  }
  return linked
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
  charge?: PaymentCharge,
  payee?: string | null
): Record<string, unknown> {
  const edit: Record<string, unknown> = { loan_id: loan.id, type: 'bill' }
  if (!charge) return edit
  edit.amount = charge.amount
  edit.day_of_month = day(charge.date)
  if (bill.due_date) {
    const moved = startDateOnDay(bill.due_date, day(charge.date))
    if (moved) edit.due_date = moved
  }
  if (charge.account_id != null) edit.account_id = charge.account_id
  if (payee && !bill.payee_pattern) edit.payee_pattern = payee
  return edit
}

/**
 * Convert an existing bill into `loan`'s payment (the bill editor): it names the loan and is a
 * bill. Sent to the bill's own profile, and refused when the loan is another profile's.
 */
export async function convertBill(bill: BindableBill, loan: PickedLoan): Promise<BindResult> {
  if (bill.profile_id !== loan.profile_id) throw new Error('The loan is of another profile.')
  await apiPut(`/api/bills/${String(bill.id)}`, conversionOf(bill, loan), {
    profileId: bill.profile_id,
  })
  return { billId: bill.id, linked: 0 }
}

/** Bind the charges to `loan`: the bill it pays, then each charge linked to it. */
export async function bindLoanPayment(request: BindRequest): Promise<BindResult> {
  const { loan, charge } = request
  if (charge.profile_id !== loan.profile_id) throw new Error('The loan is of another profile.')
  const charges = chargesOfLoan(loan, [charge, ...(request.others ?? [])])
  const payee = payeeWordsOf(charges)
  const profileId = loan.profile_id

  const bills = await billsOf(profileId)
  const paying = await billPaidBy(profileId, charge.id)
  const converted = paying !== null ? bills.find((b) => b.id === paying) : undefined
  let bill: { id: number; profile_id: number }
  if (converted) {
    await apiPut(
      `/api/bills/${String(converted.id)}`,
      conversionOf(converted, loan, charge, payee),
      { profileId }
    )
    bill = converted
  } else {
    const own = paymentBillOf(bills, loan.id)
    if (own) {
      bill = own
    } else {
      const created = await apiPost<{ id: number }>(
        '/api/bills',
        {
          name: loan.name,
          amount: charge.amount,
          dueDate: firstDueDate(charges[0]!.date, day(charge.date)),
          day_of_month: day(charge.date),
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
      bill = { id: Number(created.id), profile_id: profileId }
    }
  }
  return { billId: bill.id, linked: await linkCharges(bill, charges) }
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
    amount: Math.abs(Number(tx.amount_local ?? tx.amount)),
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
  /** A new loan's first payment's date: the earliest charge seen. */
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
    amount: charge.amount,
    firstDate: all[0]?.date ?? charge.date,
    profileId: charge.profile_id,
    bind: (loan) => bindLoanPayment({ loan, charge, others }),
  }
}

/** The picker's source for an existing bill (the bill editor): converting it binds it. */
export function billSource(bill: BindableBill): LoanPaymentSource {
  return {
    payee: bill.name,
    amount: Number(bill.amount),
    firstDate: (bill.due_date ?? '').slice(0, 10),
    profileId: bill.profile_id,
    bind: (loan) => convertBill(bill, loan),
  }
}
