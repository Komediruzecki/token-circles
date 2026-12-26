/**
 * Loans handlers — IndexedDB-backed implementations
 *
 * A loan, its rate periods and its extra payments are checked by shared/loanSchema.ts, as the
 * Worker's routes check them: a refused body answers 400 with what is wrong at each field, and an
 * edit checks and writes only what it changes.
 */
import {
  checkFeeCreate,
  checkFeeEdit,
  checkInsuranceCreate,
  checkInsuranceEdit,
} from '../../../../../shared/loanCostSchema'
import { bankTermsOf, calculateLoan, loanStatus } from '../../../../../shared/loanSchedule'
import {
  checkExtraPaymentCreate,
  checkExtraPaymentEdit,
  checkLoanCreate,
  checkLoanEdit,
  checkRatePeriodCreate,
  checkRatePeriodEdit,
  extraPaymentTotals,
  LOAN_MESSAGES,
} from '../../../../../shared/loanSchema'
import {
  isPropertyAccount,
  netWorthFieldsSent,
  propertySwitchAfterLoanWrite,
} from '../../../../../shared/netWorth'
import { localToday } from '../../../utils/period'
import { getDB } from '../idb'
import {
  adapter,
  createProfileId,
  currentProfileRecord,
  idParam,
  json,
  notFound,
  ok,
  profileGone,
  refuse,
  rowWriteProfileId,
} from './helpers'
import { normalizeLoan } from './normalize'
import type { LoanInput } from '../../../../../shared/loanSchedule'
import type { Checked } from '../../../../../shared/refusal'

/**
 * Every loan of the selected profiles, with its prepayment rollups and where it stands today:
 * remaining_balance, monthly_payment and payoff_date, from the shared engine, as the Worker's list
 * returns them. "Today" is the person's date in both runtimes: the browser's local one here, the
 * zone the app sends in the Worker (worker/src/local-date.ts).
 */
export async function loansList(): Promise<Response> {
  // Newest first, as the Worker lists them and the Loans page shows them.
  const createdAt = (loan: object) => (loan as { created_at?: string }).created_at ?? ''
  const loans = (await adapter.listLoans()).sort(
    (a, b) => createdAt(b).localeCompare(createdAt(a)) || (b.id ?? 0) - (a.id ?? 0)
  )
  const today = localToday()
  const enriched = loans.map((l) => {
    // A loan stored without ids is answered with the ones loansGet stores on its first read.
    giveIds(l)
    return {
      ...normalizeLoan(l),
      // Their total to the cent, 0 for a loan without any, as the Worker's list answers it.
      ...extraPaymentTotals((l as { prepayments?: { amount?: unknown }[] }).prepayments),
      ...loanStatus(loanInput(l as Record<string, any>), today),
    }
  })
  return json(enriched)
}

/** Each loan of these profiles as the shared engine reads it, for a route that works from it. */
export async function loansWithTerms(pids: readonly number[]) {
  const db = await getDB()
  const rows = await Promise.all(pids.map((pid) => db.getAllFromIndex('loans', 'by_profile', pid)))
  return rows.flat().map((loan) => ({
    id: Number(loan.id),
    name: String(loan.name ?? ''),
    profile_id: Number(loan.profile_id),
    terms: loanInput(loan as Record<string, any>),
  }))
}

/** A new loan as checked, with its rate periods; keys the app never reads are not stored. */
export async function loansCreate(body: unknown, headers?: HeadersInit): Promise<Response> {
  const checked = checkLoanCreate(body)
  if (!checked.ok) return refuse(checked.fields)
  const pid = await createProfileId(headers)
  if (pid === null) return profileGone()
  // The property it paid for is one of this profile's (migration 0075).
  if (!(await isPropertyOf(pid, checked.value.property_account_id))) {
    return refuse({ property_account_id: LOAN_MESSAGES.propertyAccount })
  }
  const loan: Record<string, unknown> = {
    ...checked.value,
    profile_id: pid,
    prepayments: [],
  }
  giveIds(loan)
  const id = await adapter.createLoan(loan as unknown as Parameters<typeof adapter.createLoan>[0])
  // A home and its loan count together: the property's switch takes the loan's answer.
  await followLoanWithProperty(pid, loan, loan)
  return json({ id, ...loan }, 201)
}

/**
 * Gives each of a loan's extra payments and rate periods without a usable id one past the largest
 * of its list, so each keeps one id for good, as the Worker's rows do. The page changes and removes
 * an extra payment by that id, and the rate period routes address a period by it. A place in the
 * list would not do: removing an earlier row moves every later one up, and a change sent to a
 * place lands on whichever row has moved into it. A loan restored from a cloud backup keeps the
 * Worker's ids. Answers whether any row got one, so the caller can store the loan.
 */
function giveIds(loan: object): boolean {
  const usable = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0
  let changed = false
  for (const key of ['prepayments', 'rate_periods', 'insurances', 'fees'] as const) {
    const list = (loan as Record<string, unknown>)[key]
    const rows = Array.isArray(list) ? (list as Record<string, unknown>[]) : []
    let next = rows.reduce((max, r) => (usable(r.id) ? Math.max(max, r.id) : max), 0)
    const seen = new Set<number>()
    for (const row of rows) {
      if (!usable(row.id) || seen.has(row.id)) {
        row.id = ++next
        changed = true
      }
      seen.add(row.id as number)
    }
  }
  return changed
}

export async function loansGet(params: Record<string, string>): Promise<Response> {
  const loan = await currentProfileRecord('loans', idParam(params))
  if (!loan) return notFound('loan')
  // A loan stored before its rows had ids gets them the first time it is read.
  if (giveIds(loan)) await (await getDB()).put('loans', loan)
  // Its insurance policies as added, its fees by their day, as the Worker answers them.
  const fees = [...((loan.fees ?? []) as Record<string, any>[])].sort(
    (a, b) => String(a.date).localeCompare(String(b.date)) || Number(a.id) - Number(b.id)
  )
  return json({ ...normalizeLoan(loan), insurances: loan.insurances ?? [], fees })
}

/**
 * An edit of a loan: only what it changes is checked and written, so a loan an older version
 * stored under other rules can still be renamed. Rate periods sent replace the stored ones when
 * they differ from them; sent back unchanged, they are left as they are, ids and all.
 */
export async function loansUpdate(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const id = idParam(params)
  // The loan's own profile, which the request names ("Use the 10th" on a household view).
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return profileGone()
  const loan = await currentProfileRecord('loans', id, pid)
  if (!loan) return notFound('loan')
  const checked = checkLoanEdit(body, loan)
  if (!checked.ok) return refuse(checked.fields)
  if (!(await isPropertyOf(pid, checked.value.property_account_id))) {
    return refuse({ property_account_id: LOAN_MESSAGES.propertyAccount })
  }
  const edit: Record<string, unknown> = { ...checked.value }
  if (Object.keys(edit).length > 0) {
    if (edit.rate_periods !== undefined) giveIds(edit)
    await adapter.updateLoan(id, edit)
  }
  // The property follows the answer the body sends, also one the loan already holds.
  await followLoanWithProperty(pid, { ...netWorthFieldsSent(body), ...edit }, { ...loan, ...edit })
  return ok()
}

/** Whether `accountId` is none, or a property account of profile `pid`, as the Worker checks it. */
async function isPropertyOf(pid: number, accountId: number | null | undefined): Promise<boolean> {
  if (accountId === null || accountId === undefined) return true
  const account = (await (await getDB()).get('accounts', accountId)) as
    { profile_id?: number; type?: unknown } | undefined
  return account !== undefined && account.profile_id === pid && isPropertyAccount(account.type)
}

/**
 * After a loan's write, its property's switch follows the loan's answer
 * (shared/netWorth.ts propertySwitchAfterLoanWrite), as the Worker's write does.
 */
async function followLoanWithProperty(
  pid: number,
  edit: Readonly<Record<string, unknown>>,
  loanAfter: Readonly<Record<string, unknown>>
): Promise<void> {
  const change = propertySwitchAfterLoanWrite(edit, loanAfter)
  if (!change) return
  const db = await getDB()
  const t = db.transaction('accounts', 'readwrite')
  const account = (await t.store.get(change.account_id)) as Record<string, unknown> | undefined
  if (account && account.profile_id === pid && isPropertyAccount(account.type)) {
    await t.store.put({ ...account, in_net_worth: change.in_net_worth })
  }
  await t.done
}

/**
 * Delete a loan of the profile the request names. Its payment stays as a plain bill: every bill of
 * that profile naming the loan loses its loan_id in the same transaction (idb.ts deleteLoan), as
 * the Worker's trigger clears it (migration 0057).
 */
export async function loansDelete(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Response> {
  const id = idParam(params)
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return profileGone()
  if (!(await currentProfileRecord('loans', id, pid))) return notFound('loan')
  await adapter.deleteLoan(id)
  return ok()
}

export async function loanRatesAdd(
  params: Record<string, string>,
  body: unknown
): Promise<Response> {
  const db = await getDB()
  const loan = await currentProfileRecord('loans', idParam(params))
  if (!loan) return notFound('loan')
  const checked = checkRatePeriodCreate(body, loan.term_months)
  if (!checked.ok) return refuse(checked.fields)
  giveIds(loan)
  const rates = loan.rate_periods || []
  const id = rates.reduce((max: number, r: any) => Math.max(max, Number(r.id) || 0), 0) + 1
  rates.push({ ...checked.value, id })
  loan.rate_periods = rates
  await db.put('loans', loan)
  return json({ id }, 201)
}

/** Change the rate period whose id is `p2`: only what the body changes is checked and written. */
export async function loanRateUpdate(
  params: Record<string, string>,
  body: unknown
): Promise<Response> {
  const db = await getDB()
  const loan = await currentProfileRecord('loans', idParam(params))
  if (!loan) return notFound('loan')
  const rateId = idParam(params, 'p2') // p2 is the rateId
  giveIds(loan)
  const rates = loan.rate_periods || []
  const index = rates.findIndex((r: any) => Number(r.id) === rateId)
  if (index < 0) return notFound('ratePeriod')
  const checked = checkRatePeriodEdit(body, rates[index], loan.term_months)
  if (!checked.ok) return refuse(checked.fields)
  rates[index] = { ...rates[index], ...checked.value, id: rateId }
  loan.rate_periods = rates
  await db.put('loans', loan)
  return ok()
}

export async function loanRateDelete(params: Record<string, string>): Promise<Response> {
  const db = await getDB()
  const loan = await currentProfileRecord('loans', idParam(params))
  if (!loan) return notFound('loan')
  const rateId = idParam(params, 'p2')
  giveIds(loan)
  const rates = loan.rate_periods || []
  const index = rates.findIndex((r: any) => Number(r.id) === rateId)
  if (index < 0) return notFound('ratePeriod')
  rates.splice(index, 1)
  loan.rate_periods = rates
  await db.put('loans', loan)
  return ok()
}

export async function loanPrepaymentAdd(
  params: Record<string, string>,
  body: unknown
): Promise<Response> {
  const db = await getDB()
  const loan = await currentProfileRecord('loans', idParam(params))
  if (!loan) return notFound('loan')
  const extra = checkExtraPaymentCreate(body, loan.term_months, loan.start_date)
  if (!extra.ok) return refuse(extra.fields)
  giveIds(loan)
  const prepayments = loan.prepayments || []
  const id = prepayments.reduce((max: number, p: { id: number }) => Math.max(max, p.id), 0) + 1
  prepayments.push({ ...extra.value, id })
  loan.prepayments = prepayments
  await db.put('loans', loan)
  return json({ id }, 201)
}

/**
 * Change the extra payment whose id is `p2`: only what the body changes is checked and written, so
 * one that goes with a payment a since-shortened term has passed keeps its month.
 */
export async function loanPrepaymentUpdate(
  params: Record<string, string>,
  body: unknown
): Promise<Response> {
  const db = await getDB()
  const loan = await currentProfileRecord('loans', idParam(params))
  if (!loan) return notFound('loan')
  giveIds(loan)
  const prepayId = idParam(params, 'p2')
  const prepayments = loan.prepayments || []
  const index = prepayments.findIndex((p: { id: number }) => p.id === prepayId)
  if (index < 0) return notFound('extraPayment')
  const extra = checkExtraPaymentEdit(body, prepayments[index], loan.term_months, loan.start_date)
  if (!extra.ok) return refuse(extra.fields)
  prepayments[index] = { ...prepayments[index], ...extra.value }
  loan.prepayments = prepayments
  await db.put('loans', loan)
  return ok()
}

export async function loanPrepaymentsDelete(params: Record<string, string>): Promise<Response> {
  const db = await getDB()
  const loan = await currentProfileRecord('loans', idParam(params))
  if (!loan) return notFound('loan')
  giveIds(loan)
  const prepayId = idParam(params, 'p2')
  const prepayments = loan.prepayments || []
  const index = prepayments.findIndex((p: { id: number }) => p.id === prepayId)
  if (index < 0) return notFound('extraPayment')
  prepayments.splice(index, 1)
  loan.prepayments = prepayments
  await db.put('loans', loan)
  return ok()
}

/** The lists of a loan record that are its insurance policies and its one-off fees. */
type CostList = 'insurances' | 'fees'

/** Adds a policy or a fee to the loan named in `params`, checked as the Worker checks one. */
async function costAdd(
  params: Record<string, string>,
  body: unknown,
  list: CostList,
  check: (body: unknown) => Checked<object>
): Promise<Response> {
  const db = await getDB()
  const loan = await currentProfileRecord('loans', idParam(params))
  if (!loan) return notFound('loan')
  const checked = check(body)
  if (!checked.ok) return refuse(checked.fields)
  giveIds(loan)
  const rows = (loan[list] ?? []) as Record<string, unknown>[]
  const id = rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1
  rows.push({ ...checked.value, id })
  loan[list] = rows
  await db.put('loans', loan)
  return json({ id }, 201)
}

/** Changes the policy or fee whose id is `p2`: only what the body changes. */
async function costUpdate(
  params: Record<string, string>,
  body: unknown,
  list: CostList,
  what: 'insurancePolicy' | 'fee',
  check: (body: unknown, stored: object) => Checked<object>
): Promise<Response> {
  const db = await getDB()
  const loan = await currentProfileRecord('loans', idParam(params))
  if (!loan) return notFound('loan')
  giveIds(loan)
  const rowId = idParam(params, 'p2')
  const rows = (loan[list] ?? []) as Record<string, unknown>[]
  const index = rows.findIndex((row) => Number(row.id) === rowId)
  if (index < 0) return notFound(what)
  const checked = check(body, rows[index])
  if (!checked.ok) return refuse(checked.fields)
  rows[index] = { ...rows[index], ...checked.value, id: rowId }
  loan[list] = rows
  await db.put('loans', loan)
  return ok()
}

/** Removes the policy or fee whose id is `p2`. */
async function costDelete(
  params: Record<string, string>,
  list: CostList,
  what: 'insurancePolicy' | 'fee'
): Promise<Response> {
  const db = await getDB()
  const loan = await currentProfileRecord('loans', idParam(params))
  if (!loan) return notFound('loan')
  giveIds(loan)
  const rowId = idParam(params, 'p2')
  const rows = (loan[list] ?? []) as Record<string, unknown>[]
  const index = rows.findIndex((row) => Number(row.id) === rowId)
  if (index < 0) return notFound(what)
  rows.splice(index, 1)
  loan[list] = rows
  await db.put('loans', loan)
  return ok()
}

export const loanInsuranceAdd = (params: Record<string, string>, body: unknown) =>
  costAdd(params, body, 'insurances', checkInsuranceCreate)
export const loanInsuranceUpdate = (params: Record<string, string>, body: unknown) =>
  costUpdate(params, body, 'insurances', 'insurancePolicy', checkInsuranceEdit)
export const loanInsuranceDelete = (params: Record<string, string>) =>
  costDelete(params, 'insurances', 'insurancePolicy')
export const loanFeeAdd = (params: Record<string, string>, body: unknown) =>
  costAdd(params, body, 'fees', checkFeeCreate)
export const loanFeeUpdate = (params: Record<string, string>, body: unknown) =>
  costUpdate(params, body, 'fees', 'fee', checkFeeEdit)
export const loanFeeDelete = (params: Record<string, string>) => costDelete(params, 'fees', 'fee')

/**
 * A stored loan as the shared engine reads it. The record carries its own rate periods and extra
 * payments, and its interest_rate is the base rate the engine charges where no period applies.
 * The bank's terms go with it, empty for a loan that has none, as the Worker's row has them.
 */
export function loanInput(loan: Record<string, any>): LoanInput {
  return {
    principal: loan.principal,
    interest_rate: loan.interest_rate,
    start_date: loan.start_date,
    term_months: loan.term_months,
    rate_periods: loan.rate_periods ?? [],
    prepayments: loan.prepayments ?? [],
    ...bankTermsOf(loan),
  }
}

// Loan amortization: shared/loanSchedule.ts, the same engine the Worker's route calls, so both
// modes return the same schedule and summary for the same loan.
export async function loansCalculate(params: Record<string, string>): Promise<Response> {
  try {
    const loan = await currentProfileRecord('loans', idParam(params))
    if (!loan) return notFound('loan')
    return json(calculateLoan(loanInput(loan)))
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}
