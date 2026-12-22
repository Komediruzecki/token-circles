/**
 * A loan's payment history as the loan's page reads and changes it (GET /api/loans/:id/history and
 * the routes beside it, worker/src/routes/loanHistory.ts and its local-first twin). Every request
 * names the loan's own profile, as a household view shows another profile's loan.
 *
 * The page holds one read per loan (createLoanHistory): the payment panel and the review on Month
 * by month share it. It reads again after each of its own writes, and when transactions, bills or
 * loans change elsewhere; while it reads, the last answer stays on the screen.
 */
import { createResource, createSignal } from 'solid-js'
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

export function markNotThisLoan(loan: HistoryLoan, ids: readonly number[]): Promise<unknown> {
  return apiPost(`${base(loan)}/not-this-loan`, { transaction_ids: ids }, row(loan))
}

export function undoNotThisLoan(loan: HistoryLoan, ids: readonly number[]): Promise<unknown> {
  return apiDelete(`${base(loan)}/not-this-loan`, row(loan), { transaction_ids: ids })
}

export interface LoanHistory {
  /** The last answer; undefined until the first one arrives, null when it failed. */
  latest: () => LoanHistoryProposal | null | undefined
  loading: () => boolean
  failed: () => boolean
  /** Reads it again, keeping the last answer on the screen meanwhile. */
  reload: () => void
}

function isProposal(value: unknown): value is LoanHistoryProposal {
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
    async (): Promise<LoanHistoryProposal | null> => {
      const l = loan()
      if (!l) return null
      try {
        const answer = await readHistory(l)
        // An answer of another shape (an old server) is no history: nothing shows for it.
        if (!isProposal(answer)) throw new Error('The history answered in another shape')
        setFailed(false)
        return answer
      } catch (err) {
        console.error('Failed to read the payment history of loan', l.id, err)
        setFailed(true)
        return proposal.latest ?? null
      }
    }
  )
  return {
    latest: () => proposal.latest,
    loading: () => proposal.loading,
    failed,
    reload: () => {
      setAsked((n) => n + 1)
    },
  }
}
