/**
 * Bills handlers — IndexedDB-backed implementations
 */
import { autopayAnswer, autopayOn, autopayThroughFrom } from '../../../../../shared/billAutopay'
import { AUTOPAY_MESSAGES } from '../../../../../shared/billAutopay.messages'
import { newestChargeFirst } from '../../../../../shared/billMatcher'
import {
  importedThroughFor,
  isDueDateGoneBy,
  LOOKBACK_DAYS,
  missedPayment,
} from '../../../../../shared/billMissed'
import {
  BILL_PAYMENT_MESSAGES,
  CHARGE_TAKEN,
  CHARGE_TOO_EARLY,
  declinedCharge,
  latestPayment,
  legacyPaymentFields,
  markPaidChoice,
  undoTarget,
} from '../../../../../shared/billPayments'
import {
  chargeWindow,
  comingUp,
  daysFrom,
  dueDatesBetween,
  dueWithin,
  inHouseholdOrder,
  isPaidUp,
  nextDueDate,
  openOccurrence,
  paymentCovers,
} from '../../../../../shared/billSchedule'
import { BILL_MESSAGES, checkBillCreate, checkBillEdit } from '../../../../../shared/billSchema'
import { addDays } from '../../../../../shared/calendarMonths'
import { formatDate } from '../../../../../shared/dateFormat'
import { wordsRefusal } from '../../../../../shared/payeeWords'
import { PAYEE_WORDS_MESSAGES } from '../../../../../shared/payeeWords.messages'
import { isoDate, localToday } from '../../../utils/period'
import { ensureBaseCurrency } from '../baseCurrency'
import {
  DECISIONS_STORE,
  dropPaymentsOfBills,
  getDB,
  LOAN_PAYMENTS_STORE,
  payeeWordStatsIn,
  PAYMENTS_STORE,
  paymentStoresOf,
  SOURCES_STORE,
} from '../idb'
import {
  adapter,
  createProfileId,
  currentProfileOwns,
  currentProfileRecord,
  idParam,
  json,
  notFound,
  ok,
  profileGone,
  refuse,
  rowWriteProfileId,
} from './helpers'
import { normalizeBill } from './normalize'
import type { ImportedDays } from '../../../../../shared/billAutopay'
import type { PaymentToCheck } from '../../../../../shared/billMatcher'
import type { MissedPayment, MissedPaymentRow } from '../../../../../shared/billMissed'
import type { BillCharge, BillPayment } from '../../../../../shared/billPayments'
import type { LocalAutopayToAsk } from '../idb'

/**
 * Let the charges in each of `profileIds` pay their bills, and autopay record the payments that
 * are due (idb.ts checkBillPayments), before a read says whether a bill is paid, as the Worker does
 * before GET /api/bills, /upcoming, /calendar and /payments-to-check. Every profile this browser
 * keeps is the person's own, so each takes the writes. Answers the charges it asks about, newest
 * first.
 *
 * A match that fails is logged and leaves that profile's bills as they were, with nothing to
 * check, as on the Worker: the read that ran it still answers.
 */
async function checkPayments(profileIds: readonly number[]): Promise<{
  checks: PaymentToCheck[]
  asks: LocalAutopayToAsk[]
  /** Where each profile's imports reach, as its run read them (missedOf reads them again). */
  imported: Map<number, ImportedDays>
}> {
  const today = localToday()
  // The base currency an autopay expense is in, as Mark paid's: the browser's own stands in until
  // Settings stores one.
  const currency = await ensureBaseCurrency(undefined, false)
  const checks: PaymentToCheck[] = []
  const asks: LocalAutopayToAsk[] = []
  const imported = new Map<number, ImportedDays>()
  for (const pid of new Set(profileIds)) {
    try {
      const answered = await adapter.checkBillPayments(pid, today, currency)
      checks.push(...answered.checks)
      asks.push(...answered.asks)
      if (answered.imported) imported.set(pid, answered.imported)
    } catch (e) {
      console.error(`[bills] bill payments match failed for profile ${pid}:`, (e as Error).message)
    }
  }
  return {
    checks: checks.sort(newestChargeFirst),
    // The oldest date first, as the Worker lists them.
    asks: asks.sort((a, b) => a.occurrence.localeCompare(b.occurrence) || a.bill_id - b.bill_id),
    imported,
  }
}

/**
 * GET /api/bills/payments-to-check, as the Worker answers it: the charges the matcher asks about
 * rather than linking on their own, in the selected profiles, the newest charge first.
 */
export async function billsPaymentsToCheck(): Promise<Response> {
  const { checks, asks } = await checkPayments(adapter.getCurrentProfileIds())
  return json({ checks, autopay: asks })
}

/**
 * POST /api/bills/:id/autopay, as the Worker answers it: the answer to autopay's question about a
 * date no import covers (shared/billAutopay.ts). `add` records the payment as autopay would have;
 * `add: false` leaves the date unpaid and asks no more. 409 when the question no longer stands.
 */
export async function billsAutopay(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return profileGone()
  const answer = autopayAnswer(body)
  if (answer === null) return json({ error: AUTOPAY_MESSAGES.badAnswer }, 400)
  const result = await adapter.answerAutopay(
    idParam(params),
    pid,
    answer,
    localToday(),
    await ensureBaseCurrency(undefined, false)
  )
  if (result === 'missing') return notFound('bill')
  if (result === 'settled') return json({ error: AUTOPAY_MESSAGES.settled }, 409)
  return ok()
}

/**
 * GET /api/bills/linked-transactions, as the Worker answers it: every payment of the request's
 * profile that has a transaction, once the matcher has let the charges that came in pay their
 * bills, and every charge linked to a loan. The subscription scan reads it so a charge already
 * paying a bill or a loan is not a new find. A profile this browser no longer has pays neither.
 */
export async function billsLinkedTransactions(headers?: HeadersInit): Promise<Response> {
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return json({ links: [], loans: [] })
  await checkPayments([pid])
  const db = await getDB()
  const rows = (await db.getAllFromIndex(PAYMENTS_STORE, 'by_profile', pid)) as Record<
    string,
    unknown
  >[]
  const links = rows
    .filter((row) => typeof row.transaction_id === 'number')
    .map((row) => ({
      bill_id: row.bill_id as number,
      transaction_id: row.transaction_id as number,
    }))
    .sort((a, b) => a.bill_id - b.bill_id || a.transaction_id - b.transaction_id)
  return json({ links, loans: await loanCharges(db, pid) })
}

/** The charges linked to a loan of the profile's, once each: one can pay two installments. */
async function loanCharges(
  db: Awaited<ReturnType<typeof getDB>>,
  pid: number
): Promise<Array<{ loan_id: number; name: string; transaction_id: number }>> {
  const names = new Map(
    ((await db.getAllFromIndex('loans', 'by_profile', pid)) as Record<string, unknown>[]).map(
      (loan) => [Number(loan.id), String(loan.name)]
    )
  )
  const rows = (await db.getAllFromIndex(LOAN_PAYMENTS_STORE, 'by_profile', pid)) as Record<
    string,
    unknown
  >[]
  const charges = new Map<string, { loan_id: number; name: string; transaction_id: number }>()
  for (const row of rows) {
    const loanId = Number(row.loan_id)
    const name = names.get(loanId)
    if (name === undefined || typeof row.transaction_id !== 'number') continue
    charges.set(`${String(loanId)}|${String(row.transaction_id)}`, {
      loan_id: loanId,
      name,
      transaction_id: row.transaction_id,
    })
  }
  return [...charges.values()].sort(
    (a, b) => a.loan_id - b.loan_id || a.transaction_id - b.transaction_id
  )
}

/**
 * POST /api/bills/:id/not-this-one, as the Worker answers it: "Not this one" and "Keep both" in
 * Payments to check. The charge is not the bill's payment, so it is neither linked to the bill nor
 * asked about again. In the bill's own profile, which the request names.
 */
export async function billsNotThisOne(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return profileGone()
  const transactionId = declinedCharge(body)
  if (transactionId === null) return json({ error: BILL_PAYMENT_MESSAGES.badChoice }, 400)
  const result = await adapter.declineCharge(
    idParam(params),
    pid,
    transactionId,
    new Date().toISOString()
  )
  if (result === 'missing') return notFound('bill')
  if (result === 'charge-missing') return json({ error: BILL_PAYMENT_MESSAGES.chargeMissing }, 404)
  return ok()
}

/**
 * A stored bill as the schedule reads it (shared/billSchedule.ts, the Worker's rule too). A payment
 * an older version of this app recorded may carry only `last_paid`; this one writes both.
 */
function timing(bill: Record<string, unknown>): Record<string, unknown> {
  return { ...bill, last_paid_date: bill.last_paid_date ?? bill.last_paid ?? null }
}

/**
 * The name and colour of each profile's categories, by id, for the bills that point at them: the
 * Worker joins them onto its bill rows, and the Bill Calendar and Housing show them.
 */
async function categoryLooks(
  pids: number[]
): Promise<Map<number, { name: unknown; color: unknown }>> {
  const db = await getDB()
  const looks = new Map<number, { name: unknown; color: unknown }>()
  for (const pid of pids) {
    for (const c of await db.getAllFromIndex('categories', 'by_profile', pid)) {
      looks.set(c.id as number, { name: c.name, color: c.color })
    }
  }
  return looks
}

/**
 * Each bill's missed or waiting date on `today` (shared/billMissed.ts), by id, as the Worker's
 * billMissed.ts reads it: from the bill's own profile only, its payments and the latest imported
 * transaction on its account (on its profile, for a bill with no account), read as autopay reads
 * it (idb.ts importedDays), with shared/billMissed.ts importedThroughFor.
 */
async function missedOf(
  bills: readonly Record<string, unknown>[],
  today: string,
  known: ReadonlyMap<number, ImportedDays> = new Map()
): Promise<Map<number, MissedPayment | null>> {
  const db = await getDB()
  const answers = new Map<number, MissedPayment | null>()
  const from = addDays(today, -(LOOKBACK_DAYS + 40))
  for (const pid of new Set(bills.map((b) => b.profile_id as number))) {
    const paymentsOf = new Map<number, MissedPaymentRow[]>()
    for (const row of await db.getAllFromIndex(PAYMENTS_STORE, 'by_profile', pid)) {
      if (typeof row.occurrence !== 'string' || row.occurrence < from) continue
      const rows = paymentsOf.get(row.bill_id as number) ?? []
      rows.push({
        occurrence: row.occurrence,
        kind: String(row.kind),
        paid_date: (row.paid_date as string | null | undefined) ?? null,
        created_at: (row.created_at as string | null | undefined) ?? null,
      })
      paymentsOf.set(row.bill_id as number, rows)
    }
    // Where the imports reach: the same reading autopay asks by (idb.ts importedDays).
    const imported = known.get(pid) ?? (await adapter.importedDays(pid))
    for (const bill of bills) {
      if (bill.profile_id !== pid) continue
      answers.set(
        bill.id as number,
        missedPayment({
          bill: timing(bill),
          payments: paymentsOf.get(bill.id as number) ?? [],
          today,
          importedThrough: importedThroughFor(bill, imported),
          imports: imported.profile !== null,
        })
      )
    }
  }
  return answers
}

export async function billsList(query?: URLSearchParams): Promise<Response> {
  const db = await getDB()
  const pids = adapter.getCurrentProfileIds()
  try {
    const { imported } = await checkPayments(pids)
    const all: Record<string, unknown>[] = []
    for (const pid of pids) {
      const rows = await db.getAllFromIndex('bills', 'by_profile', pid)
      all.push(...rows)
    }

    // Whether it is paid, and when it falls due next, by the Worker's rule: the stored
    // next_due_date is never written, and the due date a bill was saved with is only its first.
    const today = localToday()
    const looks = await categoryLooks(pids)
    // Who imports, as the run above read it: read once per Bills read.
    const missed = await missedOf(all, today, imported)
    // In the order the Worker answers (inHouseholdOrder): profile by profile, active first, by name.
    const billsWithStatus: Record<string, unknown>[] = inHouseholdOrder(all, pids).map((b) => ({
      ...normalizeBill(b),
      category_name: looks.get(b.category_id as number)?.name ?? null,
      category_color: looks.get(b.category_id as number)?.color ?? null,
      autopay: b.autopay === 1 || b.autopay === true,
      next_due_date: nextDueDate(timing(b), today),
      paid: isPaidUp(timing(b), today),
      missed_payment: missed.get(b.id as number) ?? null,
    }))

    // Filter by paid status if requested
    let result = billsWithStatus
    const paidParam = query?.get('paid')
    if (paidParam === 'true') result = result.filter((b) => b.paid as boolean)
    if (paidParam === 'false') result = result.filter((b) => !(b.paid as boolean))

    // Filter by type if requested
    const typeParam = query?.get('type')
    if (typeParam) result = result.filter((b) => ((b.type as string) || 'bill') === typeParam)

    return json(result)
  } catch {
    return json([])
  }
}

/**
 * Whether another bill of the profile names the loan: a loan has one payment bill, the one the
 * Loans page reads its payments from (the Worker's db.loanHasAnotherBill). `exceptBillId` is the
 * bill being saved.
 */
async function loanHasAnotherBill(
  loanId: number,
  pid: number,
  exceptBillId: number | null
): Promise<boolean> {
  const db = await getDB()
  const rows = await db.getAllFromIndex('bills', 'by_profile', pid)
  return rows.some(
    (row) => Number(row.loan_id) === loanId && Number(row.id) !== (exceptBillId ?? 0)
  )
}

/**
 * GET /api/bills/calendar?year=&month= — mirror of the worker route of the same path.
 * The Bills Calendar tab 404'd in serverless/demo mode because only the worker served it.
 */
export async function billsCalendar(query?: URLSearchParams): Promise<Response> {
  const db = await getDB()
  const pids = adapter.getCurrentProfileIds()
  await checkPayments(pids)
  const now = new Date()
  const today = localToday(now)

  const yearParam = parseInt(query?.get('year') || String(now.getFullYear()), 10)
  const monthParam = parseInt(query?.get('month') || String(now.getMonth() + 1), 10)
  if (isNaN(yearParam) || yearParam < 1900) return json({ error: 'Invalid year' }, 400)
  if (isNaN(monthParam) || monthParam < 1 || monthParam > 12) {
    return json({ error: 'Invalid month' }, 400)
  }

  const year = yearParam
  const month = monthParam
  const monthLabel = formatDate(new Date(year, month - 1, 1), 'monthLong')
  const firstDow = new Date(year, month - 1, 1).getDay()
  const lastDay = new Date(year, month, 0).getDate()

  const days: Record<string, unknown[]> = {}
  for (let d = 1; d <= lastDay; d++) days[String(d)] = []

  const bills: Record<string, unknown>[] = []
  for (const pid of pids) {
    const rows = await db.getAllFromIndex('bills', 'by_profile', pid)
    bills.push(...rows.filter((b) => b.is_active !== 0))
  }

  let totalAmount = 0
  let paidAmount = 0
  let billCount = 0
  const looks = await categoryLooks(pids)

  const monthFrom = `${year}-${String(month).padStart(2, '0')}-01`
  const monthTo = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  // The dates of the month a payment is filed under, or whose paid day it covers on the bill's
  // schedule as it is now (shared/billSchedule.ts paymentCovers): each date reads paid by its own
  // payment, as on the Worker. A payment filed under the bill's old due day left the new day of
  // that month overdue, while the bill read paid.
  const billById = new Map(bills.map((b) => [b.id as number, b]))
  const filed = new Set<string>()
  for (const pid of pids) {
    for (const row of await db.getAllFromIndex(PAYMENTS_STORE, 'by_profile', pid)) {
      const occurrence = row.occurrence as string
      if (occurrence >= monthFrom && occurrence <= monthTo)
        filed.add(`${row.bill_id}|${occurrence}`)
      const bill = billById.get(row.bill_id as number)
      const covers =
        bill === undefined
          ? null
          : paymentCovers(timing(bill), { occurrence, paid_date: row.paid_date })
      if (covers !== null && covers >= monthFrom && covers <= monthTo)
        filed.add(`${row.bill_id}|${covers}`)
    }
  }
  for (const b of inHouseholdOrder(bills, pids)) {
    // Each date the bill falls due in the month (shared/billSchedule.ts dueDatesBetween), as the
    // Worker draws them: a yearly bill in its month only, a weekly or biweekly one on each of its
    // days, none before its first due date.
    const amount = Number(b.amount) || 0
    for (const billDateStr of dueDatesBetween(timing(b), monthFrom, monthTo, today)) {
      const isPaid = filed.has(`${b.id}|${billDateStr}`)
      days[String(Number(billDateStr.slice(8, 10)))]!.push({
        id: b.id,
        name: b.name,
        amount,
        frequency: b.frequency,
        category_id: b.category_id ?? null,
        category_name: looks.get(b.category_id as number)?.name ?? null,
        category_color: looks.get(b.category_id as number)?.color ?? null,
        date: billDateStr,
        paid: isPaid,
        type: (b.type as string) || 'bill',
        is_overdue: daysFrom(today, billDateStr) < 0 && !isPaid,
      })

      totalAmount += amount
      if (isPaid) paidAmount += amount
      billCount++
    }
  }

  return json({
    year,
    month,
    monthLabel,
    firstDow,
    days,
    summary: { totalAmount, paidAmount, billCount },
  })
}

// The rules and their words are shared/billSchema.ts, which the Worker and the Bills dialog run
// too. Only the checked fields are stored. A bill without a day of the month stores none, as on the
// Worker: it stored 1, so the same bill fell due on different days (`day-of-month-default`).
export async function billsCreate(body: unknown, headers?: HeadersInit): Promise<Response> {
  const checked = checkBillCreate(body)
  if (!checked.ok) return refuse(checked.fields)
  const bill = checked.value
  const pid = await createProfileId(headers)
  if (pid === null) return profileGone()
  // The account first, then the category, then the loan, as the Worker checks them: a bill on
  // another profile's account, category or loan is refused at the same field in both runtimes.
  if (!(await currentProfileOwns('accounts', bill.account_id, pid))) {
    return refuse({ account_id: BILL_MESSAGES.account })
  }
  if (!(await currentProfileOwns('categories', bill.category_id, pid))) {
    return refuse({ category_id: BILL_MESSAGES.category })
  }
  if (!(await currentProfileOwns('loans', bill.loan_id, pid))) {
    return refuse({ loan_id: BILL_MESSAGES.loan })
  }
  // A loan has one payment bill.
  if (bill.loan_id !== null && (await loanHasAnotherBill(bill.loan_id, pid, null))) {
    return refuse({ loan_id: BILL_MESSAGES.loanTaken })
  }
  // Payee words that name no payee on the profile are refused, with why, as on the Worker.
  const refusedPayee = await refusedWords(pid, bill.payee_pattern)
  if (refusedPayee) return refusedPayee
  const record = {
    profile_id: pid,
    ...bill,
    autopay: bill.autopay ? 1 : 0,
    // The Worker's column defaults; BillSchema requires each key. Added with autopay on, autopay
    // starts from today (shared/billAutopay.ts autopayThroughFrom): a date already past is not
    // recorded.
    autopay_through: bill.autopay ? autopayThroughFrom(null, localToday()) : null,
    last_paid_date: null,
    next_due_date: null,
    recurring: 1,
    is_active: 1,
    payee_words_inert: 0,
    created_at: new Date().toISOString(),
  }
  const id = await (await getDB()).add('bills', record)
  return json({ id }, 201)
}

/**
 * The refusal of payee words a save sends that name no payee on the profile's rows
 * (shared/payeeWords.ts), at the payee_pattern field, as the Worker refuses them; null when they
 * may be saved or none are sent.
 */
async function refusedWords(
  profileId: number,
  words: string | null | undefined
): Promise<Response | null> {
  if (typeof words !== 'string' || words.trim() === '') return null
  const db = await getDB()
  const t = db.transaction(['transactions', 'categories'], 'readonly')
  const refusal = wordsRefusal(words, await payeeWordStatsIn(t, profileId))
  return refusal === null ? null : refuse({ payee_pattern: PAYEE_WORDS_MESSAGES[refusal] })
}

/** The bill `params` names in `profileId`, or null. */
async function billIn(
  params: Record<string, string>,
  profileId: number
): Promise<Record<string, any> | null> {
  return currentProfileRecord('bills', idParam(params), profileId)
}

/** The bill's payments, in its own profile, the latest date first, then the one made last. */
async function paymentsOf(bill: Record<string, unknown>): Promise<BillPayment[]> {
  const db = await getDB()
  const rows = (await db.getAllFromIndex(PAYMENTS_STORE, 'by_bill', bill.id as number)) as Record<
    string,
    unknown
  >[]
  return rows
    .filter((row) => row.profile_id === bill.profile_id)
    .map((row) => ({
      id: row.id as number,
      profile_id: row.profile_id as number,
      bill_id: row.bill_id as number,
      occurrence: row.occurrence as string,
      transaction_id: (row.transaction_id as number | null | undefined) ?? null,
      kind: row.kind as BillPayment['kind'],
      amount: Number(row.amount) || 0,
      paid_date: row.paid_date as string,
      created_at: (row.created_at as string | undefined) ?? '',
    }))
    .sort((a, b) => b.occurrence.localeCompare(a.occurrence) || b.id - a.id)
}

/**
 * GET /api/bills/:id, as the Worker answers it: the bill with its latest payment, and the fields an
 * editor from before bill payments reads for it (shared/billPayments.ts legacyPaymentFields). Read
 * in the profile the request names: the bill's own, which a household view need not have active
 * (rowWriteProfileId). A profile this browser no longer has holds no bill.
 */
export async function billsGet(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await rowWriteProfileId(headers)
  const b = pid === null ? null : await billIn(params, pid)
  if (!b) return notFound('bill')
  const latest = latestPayment(await paymentsOf(b))
  return json({
    ...normalizeBill(b),
    autopay: b.autopay === 1 || b.autopay === true,
    ...legacyPaymentFields(latest),
    latest_payment: latest,
  })
}

/** Whole days between two YYYY-MM-DD dates, either way round. */
const daysApart = (a: string, b: string) => Math.abs(daysFrom(a, b))

/**
 * GET /api/bills/:id/payments, as the Worker answers it: what Mark paid's sheet reads. The date
 * Mark paid pays and the days a charge can have paid it on, the expenses of the bill's own profile
 * in those days that pay no bill yet (nearest the date first, then by id, at most 100), whether the
 * profile has imported anything, and every payment the bill has.
 */
export async function billsPayments(
  params: Record<string, string>,
  headers?: HeadersInit,
  query?: URLSearchParams
): Promise<Response> {
  const pid = await rowWriteProfileId(headers)
  const bill = pid === null ? null : await billIn(params, pid)
  if (!bill) return notFound('bill')
  const db = await getDB()
  const owner = bill.profile_id as number
  // The date due now, or an earlier one of the bill's (a missed payment) while it has no payment.
  const today = localToday()
  const asked = query?.get('occurrence') ?? ''
  let occurrence: string | null
  if (asked === '') {
    occurrence = openOccurrence(timing(bill), today)
  } else if (!isDueDateGoneBy(timing(bill), asked, today)) {
    return json({ error: BILL_PAYMENT_MESSAGES.badOccurrence }, 400)
  } else {
    const paid = await db.countFromIndex(PAYMENTS_STORE, 'by_bill_occurrence', [bill.id, asked])
    occurrence = paid > 0 ? null : asked
  }
  const window = occurrence === null ? null : chargeWindow(timing(bill), occurrence)
  const charges: BillCharge[] = []
  if (occurrence !== null && window !== null) {
    const candidates: (Record<string, unknown> & { id: number; day: string })[] = []
    for (const row of await db.getAllFromIndex('transactions', 'by_profile', owner)) {
      const day = String(row.date ?? '').slice(0, 10)
      if (row.type !== 'expense' || day < window.from || day > window.to) continue
      if ((await db.countFromIndex(PAYMENTS_STORE, 'by_transaction', row.id as number)) > 0) {
        continue
      }
      // A charge linked to a loan's history pays that loan (worker migration 0070).
      if ((await db.countFromIndex(LOAN_PAYMENTS_STORE, 'by_transaction', row.id as number)) > 0) {
        continue
      }
      candidates.push({ ...(row as Record<string, unknown>), id: row.id as number, day })
    }
    candidates.sort(
      (a, b) => daysApart(a.day, occurrence) - daysApart(b.day, occurrence) || a.id - b.id
    )
    for (const row of candidates.slice(0, 100)) {
      charges.push({
        id: row.id,
        date: row.date as string,
        description: (row.description as string | undefined) ?? '',
        beneficiary: (row.beneficiary as string | null | undefined) ?? null,
        payor: (row.payor as string | null | undefined) ?? null,
        amount: Number(row.amount) || 0,
        currency: (row.currency as string | null | undefined) ?? null,
        amount_local: typeof row.amount_local === 'number' ? row.amount_local : null,
        account_id: (row.account_id as number | null | undefined) ?? null,
      })
    }
  }
  const imports =
    (await db.countFromIndex('import_logs', 'by_profile', owner)) > 0 ||
    (await db.countFromIndex(SOURCES_STORE, 'by_profile', owner)) > 0
  return json({ occurrence, window, imports, charges, payments: await paymentsOf(bill) })
}

// A change to a bill goes to the profile that owns it, which the request names (rowWriteProfileId):
// with several profiles selected, the Bills list and the Dashboard's Upcoming show every selected
// profile's bills, and an edit, a payment, its undo or a delete of one of them saved to the active
// profile answered 404. A profile this browser no longer has is refused, never swapped for another.
export async function billsUpdate(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const db = await getDB()
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return profileGone()
  const bill = await currentProfileRecord('bills', idParam(params), pid)
  if (!bill) return notFound('bill')
  // Only the fields whose value the edit changes are checked and written (decision 2).
  const checked = checkBillEdit(body, bill)
  if (!checked.ok) {
    console.error('[billsUpdate] Validation failed', { id: bill.id, body, fields: checked.fields })
    return refuse(checked.fields)
  }
  const edit = checked.value
  // The account first, then the category, as the Worker checks them: each the bill's own profile's.
  if (
    edit.account_id !== undefined &&
    !(await currentProfileOwns('accounts', edit.account_id, pid))
  ) {
    return refuse({ account_id: BILL_MESSAGES.account })
  }
  if (
    edit.category_id !== undefined &&
    !(await currentProfileOwns('categories', edit.category_id, pid))
  ) {
    return refuse({ category_id: BILL_MESSAGES.category })
  }
  // A loan payment pays a loan of the bill's own profile.
  if (edit.loan_id !== undefined && !(await currentProfileOwns('loans', edit.loan_id, pid))) {
    return refuse({ loan_id: BILL_MESSAGES.loan })
  }
  // A loan has one payment bill: another bill naming it keeps it.
  if (
    edit.loan_id !== undefined &&
    edit.loan_id !== null &&
    (await loanHasAnotherBill(edit.loan_id, pid, Number(bill.id)))
  ) {
    return refuse({ loan_id: BILL_MESSAGES.loanTaken })
  }
  // Payee words that name no payee on the profile are refused, with why, as on the Worker. Words
  // saved, or cleared, name a payee: the verdict kept for the old ones goes.
  const refusedPayee = await refusedWords(pid, edit.payee_pattern)
  if (refusedPayee) return refusedPayee
  const row: Record<string, unknown> = { ...bill, ...edit }
  if (edit.payee_pattern !== undefined) row.payee_words_inert = 0
  if (edit.autopay !== undefined) row.autopay = edit.autopay ? 1 : 0
  if (edit.is_active !== undefined) row.is_active = edit.is_active ? 1 : 0
  // Resumed: the bill starts again from today, as on the Worker, so missed payments don't ask about
  // a date that went by while it was paused (shared/billMissed.ts).
  if (edit.is_active === true && Number(bill.is_active) === 0) row.resumed_on = localToday()
  // Autopay turned on, or a paused bill with autopay on resumed: autopay starts from today, as on
  // the Worker, so no read records a date that passed before autopay was on or while the bill was
  // paused.
  const turnedOn = edit.autopay === true && Number(bill.autopay) !== 1 && bill.autopay !== true
  const resumed = edit.is_active === true && Number(bill.is_active) === 0
  if ((turnedOn || resumed) && autopayOn(row)) {
    row.autopay_through = autopayThroughFrom(row.autopay_through, localToday())
  }
  await db.put('bills', row)
  return ok()
}

export async function billsDelete(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Response> {
  const db = await getDB()
  const id = idParam(params)
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return profileGone()
  if (!(await currentProfileRecord('bills', id, pid))) return notFound('bill')
  // Its payments and decisions go with it, as the Worker's trigger takes them (migration 0054).
  const tx = db.transaction(['bills', PAYMENTS_STORE, DECISIONS_STORE], 'readwrite')
  await dropPaymentsOfBills(paymentStoresOf(tx), [id])
  await tx.objectStore('bills').delete(id)
  await tx.done
  return ok()
}

/**
 * GET /api/bills/upcoming, as the Worker answers it: every active bill with when it falls due next
 * (shared/billSchedule.ts), the most overdue first. It answered the stored rows whose due day of
 * the month was today or later, with no date.
 */
export async function billsUpcoming(): Promise<Response> {
  const db = await getDB()
  await checkPayments(adapter.getCurrentProfileIds())
  const all: Record<string, unknown>[] = []
  const categories = new Map<unknown, Record<string, unknown>>()
  for (const pid of adapter.getCurrentProfileIds()) {
    all.push(...(await db.getAllFromIndex('bills', 'by_profile', pid)))
    for (const category of await db.getAllFromIndex('categories', 'by_profile', pid)) {
      categories.set(category.id, category as Record<string, unknown>)
    }
  }
  return json(
    comingUp(all.map(timing), localToday()).map((b) => {
      const category = categories.get(b.category_id)
      return {
        id: b.id,
        name: b.name,
        amount: b.amount,
        frequency: b.frequency,
        day_of_month: b.day_of_month ?? null,
        category_name: category?.name ?? null,
        category_color: category?.color ?? null,
        category_id: b.category_id ?? null,
        last_paid: b.last_paid_date,
        last_paid_date: b.last_paid_date,
        next_due_date: b.next_due_date,
        days_until: b.days_until,
        is_overdue: b.is_overdue,
        paid: b.paid,
      }
    })
  )
}

/**
 * Before every read of GET /api/dashboard, as the Worker does at its top: the charges that came in
 * pay their bills, and autopay records what is due, so the totals, the balance and the recent rows
 * show autopay's expense as Upcoming does. A failed match is logged for its profile
 * (checkPayments), and the Dashboard shows the rest as it is.
 */
export async function dashboardBillsFirst(): Promise<void> {
  await checkPayments(adapter.getCurrentProfileIds())
}

/**
 * The Dashboard's Upcoming Bills, as GET /api/dashboard answers them on the Worker: the active bills
 * of the selected profiles that fall due from today through the next 30 days (shared/billSchedule.ts),
 * soonest first, five at most, once the charges that came in have paid theirs. Local-first answered
 * none, so the card showed in cloud mode only.
 */
export async function dashboardUpcomingBills(): Promise<Record<string, unknown>[]> {
  // The charges paid their bills, and autopay recorded, at the top of the Dashboard's read
  // (dashboardBillsFirst).
  const db = await getDB()
  const profiles = new Map((await db.getAll('profiles')).map((p) => [p.id, p.name]))
  const all: Record<string, unknown>[] = []
  for (const pid of adapter.getCurrentProfileIds()) {
    all.push(...(await db.getAllFromIndex('bills', 'by_profile', pid)))
  }
  return dueWithin(all.map(timing), localToday(), 30)
    .slice(0, 5)
    .map((b) => ({
      ...normalizeBill(b),
      profile_name: profiles.get(b.profile_id as number) ?? null,
    }))
}

/**
 * Mark a bill paid, as the Worker's mark-paid does (shared/billPayments.ts markPaidChoice): link
 * the charge `transactionId` names, record it as paid outside the app, or write the expense, which
 * an empty body (an older client's Mark paid) still does. Refused when the bill is paid up, and
 * when the charge is not an expense of the bill's profile near the date it is due, or pays a bill
 * already. Answers the payment's id, and the transaction when there is one.
 */
export async function billsPayOrMarkPaid(
  params: Record<string, string>,
  headers?: HeadersInit,
  body?: unknown
): Promise<Response> {
  // The bill's own profile, which the request names: the expense and the account it moves, the
  // charge it links and the payment it writes are that profile's too. Checked before the body, as
  // the Worker's getProfileId is.
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return profileGone()
  const choice = markPaidChoice(body)
  if (!choice) return json({ error: BILL_PAYMENT_MESSAGES.badChoice }, 400)
  // A paid date is a wall-clock date, so it must be the user's date. toISOString() gave the UTC
  // one, which east of UTC is still yesterday for the first hours of every local day — so a bill
  // paid at 01:00 on the 1st was stamped with last month and read back as unpaid.
  const now = new Date()
  const result = await adapter.payBill(idParam(params), pid, choice, {
    today: isoDate(now),
    // The base currency the balances are kept in, as the Worker reads its profile's: the browser's
    // own stands in until Settings stores one. It was always the browser's, stored base or not.
    currency: await ensureBaseCurrency(undefined, false),
    createdAt: now.toISOString(),
  })
  switch (result) {
    case 'missing':
      return notFound('bill')
    case 'already-paid':
      return json({ error: BILL_PAYMENT_MESSAGES.alreadyPaid }, 409)
    case 'charge-missing':
      return json({ error: BILL_PAYMENT_MESSAGES.chargeMissing }, 404)
    case 'charge-not-expense':
      return json({ error: BILL_PAYMENT_MESSAGES.chargeNotExpense }, 409)
    case 'charge-too-far':
      return json({ error: BILL_PAYMENT_MESSAGES.chargeTooFar }, 409)
    case 'charge-too-early':
      return json({ error: BILL_PAYMENT_MESSAGES.chargeTooEarly, code: CHARGE_TOO_EARLY }, 409)
    case 'charge-taken':
      return json({ error: BILL_PAYMENT_MESSAGES.chargeTaken, code: CHARGE_TAKEN }, 409)
    case 'charge-taken-by-loan':
      return json({ error: BILL_PAYMENT_MESSAGES.chargeTakenByLoan }, 409)
    case 'bad-occurrence':
      return json({ error: BILL_PAYMENT_MESSAGES.badOccurrence }, 400)
    default:
      return json({ ok: true, paymentId: result.paymentId, transactionId: result.transactionId })
  }
}

/**
 * POST /api/bills/:id/forget-payee, as the Worker answers it: the Link's Undo in the subscription
 * scan and Forget payee in the bill's editor. The bill forgets its payee words, and the payments
 * only they made go, each giving back what it replaced. In the bill's own profile, which the
 * request names.
 */
export async function billsForgetPayee(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return profileGone()
  const dropped = await adapter.forgetBillPayee(
    idParam(params),
    pid,
    await ensureBaseCurrency(undefined, false)
  )
  if (dropped === 'missing') return notFound('bill')
  return json({ ok: true, dropped })
}

/**
 * Undo one of the bill's payments, as the Worker's mark-unpaid does: the one `paymentId` names
 * (the toast's), the one an older toast named by its `transactionId`, or else the latest (the
 * editor's Mark unpaid). A recorded payment's expense goes with what it moved; a linked charge
 * stays. The paid date goes back to the payment before.
 */
export async function billsMarkUnpaid(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return profileGone()
  const result = await adapter.unpayBill(
    idParam(params),
    pid,
    undoTarget(body),
    await ensureBaseCurrency(undefined, false)
  )
  if (result === 'missing') return notFound('bill')
  if (result === 'nothing') return json({ error: BILL_PAYMENT_MESSAGES.noPaymentToUndo }, 409)
  if (result === 'already-undone') {
    return json({ error: BILL_PAYMENT_MESSAGES.paymentAlreadyUndone }, 409)
  }
  return json({ ok: true, last_paid_date: result.lastPaidDate })
}
