/**
 * A loan's payment history as the loan's page reads and changes it (GET /api/loans/:id/history and
 * the routes beside it, worker/src/routes/loanHistory.ts and its local-first twin). Every request
 * names the loan's own profile, as a household view shows another profile's loan.
 *
 * The page holds one read per loan (createLoanHistory): the payment panel and the review on Month
 * by month share it. It reads again when transactions, bills or loans change, its own writes
 * included (a write to /api/loans/… bumps `loans`); while it reads, the loan's last answer stays on
 * the screen, and before its first the page stays without one (core/answered.ts). Each answer says when its read began (`began`: the `loans` counter then), so a press can
 * tell an answer that knows its write, read after the write bumped the counter, from one read
 * before it.
 */
import { createResource, createSignal, untrack } from 'solid-js'
import { MAX_RUN_LINKS } from '../../../../shared/loanHistory/schema'
import { answered } from '../../core/answered'
import { apiDelete, apiGet, apiPost } from '../../core/api'
import { entityVersion } from '../../core/dataVersions'
import type {
  LoanHistoryProposal,
  LoanPaymentFinder,
  LoanPaymentRole,
} from '../../../../shared/loanHistory/types'

/** One payment to link, as POST /api/loans/:id/payments takes it. */
export interface LinkRequest {
  transaction_id: number | null
  due_date: string
  role: LoanPaymentRole
  amount: number
  found_by: LoanPaymentFinder
}

export interface HistoryLoan {
  id: number
  profile_id: number
}

const base = (loan: HistoryLoan) => `/api/loans/${String(loan.id)}`
const row = (loan: HistoryLoan) => ({ profileId: loan.profile_id })

export function readHistory(loan: HistoryLoan): Promise<LoanHistoryProposal> {
  return apiGet<LoanHistoryProposal>(`${base(loan)}/history`, 'active', row(loan))
}

/** Links a run, all or none: answers its id, for Undo and Take back. */
export function linkRun(
  loan: HistoryLoan,
  links: readonly LinkRequest[]
): Promise<{ run_id: string; linked: number }> {
  return apiPost(`${base(loan)}/payments`, { links }, row(loan))
}

export function takeBackRun(loan: HistoryLoan, runId: string): Promise<unknown> {
  return apiDelete(`${base(loan)}/payments/runs/${encodeURIComponent(runId)}`, row(loan))
}

/** Takes linked payments back by their ids, all or none. */
export function takeBackPayments(loan: HistoryLoan, ids: readonly number[]): Promise<unknown> {
  return apiDelete(`${base(loan)}/payments`, row(loan), { payment_ids: ids })
}

/** The `loans` counter now, read without following it: what a read or a press is stamped with. */
export function loansCounter(): number {
  return untrack(() => entityVersion('loans'))
}

/** Sends `ids` a request's worth at a time, one after the other. */
async function inParts(ids: readonly number[], send: (part: number[]) => Promise<unknown>) {
  for (let i = 0; i < ids.length; i += MAX_RUN_LINKS) await send(ids.slice(i, i + MAX_RUN_LINKS))
}

export function markNotThisLoan(loan: HistoryLoan, ids: readonly number[]): Promise<void> {
  return inParts(ids, (part) =>
    apiPost(`${base(loan)}/not-this-loan`, { transaction_ids: part }, row(loan))
  )
}

export function undoNotThisLoan(loan: HistoryLoan, ids: readonly number[]): Promise<void> {
  return inParts(ids, (part) =>
    apiDelete(`${base(loan)}/not-this-loan`, row(loan), { transaction_ids: part })
  )
}

export interface LoanHistory {
  /** The last answer; undefined until the first one arrives, null when it failed. */
  latest: () => LoanHistoryProposal | null | undefined
  /** The `loans` counter as the read of the last answer began (loansCounter); 0 before any. */
  began: () => number
  loading: () => boolean
  failed: () => boolean
  /**
   * Reads it again, keeping the last answer on the screen meanwhile: after a refused or failed
   * write, which bumps nothing.
   */
  reload: () => void
}

/** Whether an answer is a history: an older server, without the route, answers something else. */
export function isProposal(value: unknown): value is LoanHistoryProposal {
  const p = value as Partial<LoanHistoryProposal> | null
  return (
    typeof p === 'object' &&
    p !== null &&
    Array.isArray(p.due) &&
    Array.isArray(p.linked) &&
    Array.isArray(p.found) &&
    Array.isArray(p.questions) &&
    Array.isArray(p.not_found) &&
    typeof p.counts === 'object'
  )
}

/**
 * One answer: the loan it is about, and the `loans` counter as its read began. The page lives on
 * when the address moves from one loan to the next, so an answer counts only for its own loan:
 * a press on the first loan's payments would link them to the second.
 */
interface Answer {
  of: string
  proposal: LoanHistoryProposal | null
  began: number
}

const keyOf = (loan: HistoryLoan) => `${String(loan.profile_id)}|${String(loan.id)}`

/** The loan page's one read of the history. */
export function createLoanHistory(loan: () => HistoryLoan | undefined): LoanHistory {
  const [asked, setAsked] = createSignal(0)
  const [failed, setFailed] = createSignal(false)
  const [proposal] = createResource(
    () => {
      const l = loan()
      if (!l) return false
      return [
        l.id,
        l.profile_id,
        asked(),
        entityVersion('transactions'),
        entityVersion('bills'),
        entityVersion('loans'),
      ].join('|')
    },
    async (): Promise<Answer | null> => {
      const l = loan()
      if (!l) return null
      const of = keyOf(l)
      const began = loansCounter()
      try {
        const answer = await readHistory(l)
        // An answer of another shape (an old server) is no history: nothing shows for it.
        if (!isProposal(answer)) throw new Error('The history answered in another shape')
        setFailed(false)
        return { of, proposal: answer, began }
      } catch (err) {
        console.error('Failed to read the payment history of loan', l.id, err)
        setFailed(true)
        const last = answered(proposal)
        return last?.of === of ? last : { of, proposal: null, began: 0 }
      }
    }
  )
  /** The last answer about the loan on the page. */
  const own = (): Answer | undefined => {
    const l = loan()
    const answer = answered(proposal)
    return l && answer?.of === keyOf(l) ? answer : undefined
  }
  return {
    latest: () => own()?.proposal,
    began: () => own()?.began ?? 0,
    loading: () => proposal.loading,
    failed,
    reload: () => {
      setAsked((n) => n + 1)
    },
  }
}
