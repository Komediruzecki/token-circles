/**
 * A loan's payment history, local-first (IndexedDB v26, shared/loanHistory): the matcher's
 * proposal, linking a run of it, taking a run back, and "Not this loan", answered as the Worker's
 * worker/src/routes/loanHistory.ts answers them. The loan is the profile the request names
 * (X-Profile-Id), else the active one; the rows go to the loan's own profile.
 */
import { isCatchAll } from '../../../../../shared/guidance/kinds'
import {
  checkLinkRun,
  checkNotThisLoan,
  checkTakeBack,
  LOAN_GONE,
  LOAN_HISTORY_MESSAGES,
  proposeLoanHistory,
} from '../../../../../shared/loanHistory'
import { bankDayOf } from '../../../../../shared/loanPayments'
import { bankTermsOf } from '../../../../../shared/loanSchedule'
import { NOT_FOUND } from '../../../../../shared/notFound.messages'
import { localToday } from '../../../utils/period'
import {
  getDB,
  LOAN_DECISIONS_STORE,
  LOAN_PAYMENTS_STORE,
  loanOutsideKey,
  PAYMENTS_STORE,
} from '../idb'
import {
  currentProfileRecord,
  idParam,
  json,
  profileGone,
  refuse,
  rowWriteProfileId,
} from './helpers'
import type { ProposeInput } from '../../../../../shared/loanHistory'
import type { HistoryBillPayment, HistoryCharge } from '../../../../../shared/loanHistory/types'

let runs = 0

/** A new run's id: a random UUID, else one unique to this tab. */
function runIdOf(): string {
  const webCrypto = globalThis.crypto
  if (typeof webCrypto?.randomUUID === 'function') return webCrypto.randomUUID()
  runs += 1
  return `run-${Date.now()}-${runs}`
}

/** The loan of the request, or the answer that refuses it. */
async function loanOf(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Record<string, any> | Response> {
  const pid = await rowWriteProfileId(headers)
  if (pid === null) return profileGone()
  const loan = await currentProfileRecord('loans', idParam(params), pid)
  return loan ?? json({ error: NOT_FOUND.loan, code: LOAN_GONE }, 404)
}

/** What the matcher reads for `loan`, as the Worker's proposalInputOf reads it. */
async function proposalInputOf(loan: Record<string, any>, today: string): Promise<ProposeInput> {
  const db = await getDB()
  const pid = loan.profile_id as number
  const bill = ((await db.getAllFromIndex('bills', 'by_profile', pid)) as Record<string, any>[])
    .filter((row) => Number(row.loan_id) === loan.id)
    .sort((a, b) => Number(b.is_active !== 0) - Number(a.is_active !== 0) || a.id - b.id)[0]
  const billPayments = (await db.getAllFromIndex(PAYMENTS_STORE, 'by_profile', pid)) as Record<
    string,
    any
  >[]
  const loanPayments = (await db.getAllFromIndex(LOAN_PAYMENTS_STORE, 'by_profile', pid)) as Record<
    string,
    any
  >[]
  const otherBills = new Set(
    billPayments
      .filter(
        (row) =>
          row.transaction_id !== null &&
          row.transaction_id !== undefined &&
          row.bill_id !== bill?.id
      )
      .map((row) => row.transaction_id)
  )
  const otherLoans = new Set(
    loanPayments
      .filter(
        (row) =>
          row.transaction_id !== null && row.transaction_id !== undefined && row.loan_id !== loan.id
      )
      .map((row) => row.transaction_id)
  )
  const rows = (await db.getAllFromIndex('transactions', 'by_profile', pid)) as Record<
    string,
    any
  >[]
  let historyFrom: string | null = null
  const charges: HistoryCharge[] = []
  for (const row of rows) {
    const date = typeof row.date === 'string' ? row.date : ''
    if (date !== '' && (historyFrom === null || date < historyFrom)) historyFrom = date
    if (row.type !== 'expense' && row.type !== 'transfer' && row.type !== 'income') continue
    if (otherBills.has(row.id) || otherLoans.has(row.id)) continue
    charges.push({
      id: row.id,
      date,
      type: row.type,
      description: row.description ?? null,
      beneficiary: row.beneficiary ?? null,
      payor: row.payor ?? null,
      amount: Number(row.amount),
      amount_local: row.amount_local ?? null,
      currency: row.currency ?? null,
      account_id: row.account_id ?? null,
      category_id: row.category_id ?? null,
    })
  }
  const decisions = (await db.getAllFromIndex(LOAN_DECISIONS_STORE, 'by_loan', loan.id)) as Record<
    string,
    any
  >[]
  return {
    loan: {
      id: loan.id,
      principal: loan.principal,
      interest_rate: loan.interest_rate,
      start_date: loan.start_date,
      term_months: loan.term_months,
      rate_periods: loan.rate_periods ?? [],
      prepayments: loan.prepayments ?? [],
      insurances: loan.insurances ?? [],
      fees: loan.fees ?? [],
      ...bankTermsOf(loan),
    },
    today,
    charges,
    loanPayments: loanPayments
      .filter((row) => row.loan_id === loan.id)
      .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)) || a.id - b.id)
      .map((row) => ({
        id: row.id,
        transaction_id: row.transaction_id ?? null,
        due_date: row.due_date,
        role: row.role,
        amount: Number(row.amount),
        run_id: row.run_id,
        created_at: row.created_at ?? null,
      })),
    billPayments: bill
      ? billPayments
          .filter((row) => row.bill_id === bill.id)
          .map((row): HistoryBillPayment => ({
            id: row.id,
            occurrence: row.occurrence,
            paid_date: row.paid_date,
            transaction_id: row.transaction_id ?? null,
            amount: Number(row.amount),
          }))
      : [],
    decisions: decisions.map((row) => Number(row.transaction_id)),
    payeePattern: bill?.payee_pattern ?? null,
    billDay: bill ? bankDayOf(bill) : null,
    historyFrom,
    catchAllCategories: (
      (await db.getAllFromIndex('categories', 'by_profile', pid)) as Record<string, any>[]
    )
      .filter((row) => isCatchAll(row.name))
      .map((row) => row.id as number),
  }
}

/** GET /loans/:id/history: the proposal. Reads only. */
export async function loanHistoryGet(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Response> {
  const loan = await loanOf(params, headers)
  if (loan instanceof Response) return loan
  return json(proposeLoanHistory(await proposalInputOf(loan, localToday())))
}

/** POST /loans/:id/payments: link a run, all or none. Writes link rows only. */
export async function loanPaymentsLink(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const loan = await loanOf(params, headers)
  if (loan instanceof Response) return loan
  const checked = checkLinkRun(body)
  if (!checked.ok) return refuse(checked.fields)
  const { links } = checked.value
  const db = await getDB()
  const tx = db.transaction(
    ['transactions', PAYMENTS_STORE, LOAN_PAYMENTS_STORE, LOAN_DECISIONS_STORE],
    'readwrite'
  )
  const refuseWith = async (status: number, error: string) => {
    tx.abort()
    await tx.done.catch(() => undefined)
    return json({ error }, status)
  }
  const transactions = tx.objectStore('transactions')
  const billPayments = tx.objectStore(PAYMENTS_STORE)
  const loanPayments = tx.objectStore(LOAN_PAYMENTS_STORE)
  const decisions = tx.objectStore(LOAN_DECISIONS_STORE)
  for (const id of new Set(
    links.map((l) => l.transaction_id).filter((id): id is number => id !== null)
  )) {
    const row = (await transactions.get(id)) as Record<string, unknown> | undefined
    if (!row || row.profile_id !== loan.profile_id)
      return refuseWith(404, LOAN_HISTORY_MESSAGES.chargeMissing)
    if ((await billPayments.index('by_transaction').count(id)) > 0) {
      return refuseWith(409, LOAN_HISTORY_MESSAGES.chargeTakenByBill)
    }
    const held = (await loanPayments.index('by_transaction').getAll(id)) as Record<
      string,
      unknown
    >[]
    if (
      held.some((h) => h.loan_id !== loan.id) ||
      links.some(
        (l) =>
          l.transaction_id === id &&
          held.some((h) => h.due_date === l.due_date && h.role === l.role)
      )
    ) {
      return refuseWith(409, LOAN_HISTORY_MESSAGES.chargeTakenByLoan)
    }
    const decision = (await decisions.index('by_pair').get([loan.id, id])) as
      { id: number } | undefined
    if (decision) {
      // The person's own pick takes their "Not this loan" back: their last word counts.
      if (links.some((l) => l.transaction_id === id && l.found_by !== 'person')) {
        return refuseWith(409, LOAN_HISTORY_MESSAGES.notThisLoan)
      }
      await decisions.delete(decision.id)
    }
  }
  const own = (await loanPayments.index('by_loan').getAll(loan.id)) as Record<string, unknown>[]
  const outside = new Set(
    own
      .filter((r) => r.transaction_id === null || r.transaction_id === undefined)
      .map((r) => `${r.due_date}|${r.role}`)
  )
  if (links.some((l) => l.transaction_id === null && outside.has(`${l.due_date}|${l.role}`))) {
    return refuseWith(409, LOAN_HISTORY_MESSAGES.outsideAlready)
  }
  const runId = runIdOf()
  const createdAt = new Date().toISOString()
  try {
    for (const link of links) {
      await loanPayments.add({
        profile_id: loan.profile_id,
        loan_id: loan.id,
        ...link,
        ...(link.transaction_id === null
          ? { outside_key: loanOutsideKey(loan.id, link.due_date, link.role) }
          : {}),
        run_id: runId,
        created_at: createdAt,
      })
    }
    await tx.done
  } catch (error) {
    // Another tab linked the same charge for the date, or marked it paid another way, meanwhile.
    if ((error as { name?: string })?.name !== 'ConstraintError') throw error
    await tx.done.catch(() => undefined)
    const outside = links.some((l) => l.transaction_id === null)
    return json(
      {
        error: outside
          ? LOAN_HISTORY_MESSAGES.outsideAlready
          : LOAN_HISTORY_MESSAGES.chargeTakenByLoan,
      },
      409
    )
  }
  return json({ run_id: runId, linked: links.length }, 201)
}

/** DELETE /loans/:id/payments/runs/:runId: take a run back. Its rows go, nothing else changes. */
export async function loanPaymentsTakeBack(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Response> {
  const loan = await loanOf(params, headers)
  if (loan instanceof Response) return loan
  const runId = decodeURIComponent(params.p2 ?? '')
  const db = await getDB()
  const tx = db.transaction(LOAN_PAYMENTS_STORE, 'readwrite')
  let removed = 0
  for (const row of (await tx.store.index('by_loan').getAll(loan.id)) as Record<
    string,
    unknown
  >[]) {
    if (row.run_id !== runId || row.profile_id !== loan.profile_id) continue
    await tx.store.delete(row.id as number)
    removed += 1
  }
  await tx.done
  if (removed === 0) return json({ error: LOAN_HISTORY_MESSAGES.runMissing }, 404)
  return json({ ok: true, removed })
}

/**
 * DELETE /loans/:id/payments: take linked payments back by their ids, all or none. An id that is
 * not the loan's any more leaves every row as it was.
 */
export async function loanPaymentsTakeBackIds(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const loan = await loanOf(params, headers)
  if (loan instanceof Response) return loan
  const checked = checkTakeBack(body)
  if (!checked.ok) return refuse(checked.fields)
  const db = await getDB()
  const tx = db.transaction(LOAN_PAYMENTS_STORE, 'readwrite')
  const ids = checked.value.payment_ids
  for (const id of ids) {
    const row = (await tx.store.get(id)) as Record<string, unknown> | undefined
    if (!row || row.loan_id !== loan.id || row.profile_id !== loan.profile_id) {
      tx.abort()
      await tx.done.catch(() => undefined)
      return json({ error: LOAN_HISTORY_MESSAGES.runMissing }, 404)
    }
  }
  for (const id of ids) await tx.store.delete(id)
  await tx.done
  return json({ ok: true, removed: ids.length })
}

/** POST /loans/:id/not-this-loan: remember the transactions as not this loan's; any link of theirs to it goes. */
export async function loanNotThisLoan(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const loan = await loanOf(params, headers)
  if (loan instanceof Response) return loan
  const checked = checkNotThisLoan(body)
  if (!checked.ok) return refuse(checked.fields)
  const db = await getDB()
  const tx = db.transaction(
    ['transactions', LOAN_PAYMENTS_STORE, LOAN_DECISIONS_STORE],
    'readwrite'
  )
  const ids = checked.value.transaction_ids
  for (const id of ids) {
    const row = (await tx.objectStore('transactions').get(id)) as
      Record<string, unknown> | undefined
    if (!row || row.profile_id !== loan.profile_id) {
      tx.abort()
      await tx.done.catch(() => undefined)
      return json({ error: LOAN_HISTORY_MESSAGES.chargeMissing }, 404)
    }
  }
  const payments = tx.objectStore(LOAN_PAYMENTS_STORE)
  const decisions = tx.objectStore(LOAN_DECISIONS_STORE)
  let unlinked = 0
  const createdAt = new Date().toISOString()
  for (const id of ids) {
    for (const row of (await payments.index('by_transaction').getAll(id)) as Record<
      string,
      unknown
    >[]) {
      if (row.loan_id !== loan.id) continue
      await payments.delete(row.id as number)
      unlinked += 1
    }
    if ((await decisions.index('by_pair').count([loan.id, id])) === 0) {
      await decisions.add({
        profile_id: loan.profile_id,
        loan_id: loan.id,
        transaction_id: id,
        created_at: createdAt,
      })
    }
  }
  await tx.done
  return json({ ok: true, unlinked })
}

/** DELETE /loans/:id/not-this-loan: take a "Not this loan" back, so the transactions can be offered again. */
export async function loanNotThisLoanUndo(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const loan = await loanOf(params, headers)
  if (loan instanceof Response) return loan
  const checked = checkNotThisLoan(body)
  if (!checked.ok) return refuse(checked.fields)
  const db = await getDB()
  const tx = db.transaction(LOAN_DECISIONS_STORE, 'readwrite')
  let removed = 0
  for (const id of checked.value.transaction_ids) {
    const decision = (await tx.store.index('by_pair').get([loan.id, id])) as
      { id: number; profile_id: number } | undefined
    if (!decision || decision.profile_id !== loan.profile_id) continue
    await tx.store.delete(decision.id)
    removed += 1
  }
  await tx.done
  return json({ ok: true, removed })
}
