/**
 * What the loan page's reads show while they are under way: the page stays on the screen, and one
 * loan's history never stands in for another's. The page lives on when the address moves from one
 * loan to the next, and a press then would have filed the first loan's payments under the second.
 * Invented names and amounts.
 */
import { createSignal, Suspense } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet } from '../../../core/api'
import { createLoanHistory } from '../loanHistoryApi'
import { LoanPaymentPanel } from '../LoanPaymentPanel'
import { LoanPickPayment } from '../LoanPickPayment'
import { createNames } from '../LoanReview'
import type { LoanHistoryProposal } from '../../../../../shared/loanHistory/types'
import type { HistoryLoan, LoanHistory } from '../loanHistoryApi'

vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(),
}))

const NEVER = new Promise<never>(() => {})
const names = {
  money: (amount: number) => `€${amount.toFixed(2)}`,
  account: () => null,
  category: () => null,
}

function proposalOf(linked: number): LoanHistoryProposal {
  return {
    due: [],
    linked: [],
    found: [],
    questions: [],
    not_found: [],
    counts: { due: 12, linked, found: 0, questions: 0, not_found: 0 },
  } as unknown as LoanHistoryProposal
}

let host: HTMLDivElement
let dispose: (() => void) | undefined
const find = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.mocked(apiGet).mockReset()
})

/** Draws `inside` on a page whose Suspense is the page host's. */
function onAPage(inside: () => unknown) {
  dispose = render(
    () => (
      <Suspense fallback={<p data-test-id="page-loader">Loading...</p>}>
        <p data-test-id="page-behind">Loans</p>
        {inside() as Element}
      </Suspense>
    ),
    host
  )
}

const pageStays = () => {
  expect(find('page-loader')).toBeNull()
  expect(host.querySelector('[data-test-id="page-behind"]')).not.toBeNull()
}

describe('the loan page, while its reads are under way', () => {
  it('stays while the payment history is read', () => {
    vi.mocked(apiGet).mockReturnValue(NEVER)
    onAPage(() => {
      const history = createLoanHistory(() => ({ id: 1, profile_id: 1 }))
      return <p data-test-id="linked">{history.latest()?.counts.linked ?? 'not read yet'}</p>
    })
    pageStays()
    expect(find('linked')!.textContent).toBe('not read yet')
  })

  it('stays when the review first asks for an account or a category by name', async () => {
    vi.mocked(apiGet).mockReturnValue(NEVER)
    const [open, setOpen] = createSignal(false)
    onAPage(() => {
      const review = createNames(
        () => ({ id: 1, profile_id: 1 }),
        () => ({ money: names.money }) as never
      )
      return (
        <p data-test-id="named">{open() ? (review.account(4) ?? review.category(5) ?? '') : ''}</p>
      )
    })
    setOpen(true)
    // The names are asked for in a microtask, so the row that needs them is drawn first.
    await vi.waitFor(() => {
      expect(apiGet).toHaveBeenCalledTimes(2)
    })
    pageStays()
  })

  it('stays when Pick a payment opens', () => {
    vi.mocked(apiGet).mockReturnValue(NEVER)
    onAPage(() => (
      <LoanPickPayment
        loan={{ id: 1, profile_id: 1 }}
        dueDate="2026-04-06"
        expected={474}
        names={names}
        exclude={new Set()}
        onPick={() => {}}
        onClose={() => {}}
      />
    ))
    pageStays()
    expect(find('loan-pick-sheet')!.textContent).toContain('Reading the payments near')
  })
})

describe("the payment panel's line about the history", () => {
  const [answer, setAnswer] = createSignal<LoanHistoryProposal | null | undefined>(undefined)
  const history: LoanHistory = {
    latest: answer,
    began: () => 0,
    loading: () => answer() === undefined,
    failed: () => answer() === null,
    reload: () => {},
  }
  const panel = (loanId: number) => (
    <LoanPaymentPanel
      loan={{
        id: loanId,
        name: 'Sample car',
        profile_id: 1,
        start_date: '2026-01-06',
        monthly_payment: 474,
      }}
      canWrite
      money={names.money}
      history={history}
    />
  )

  it('has its place from the start on a loan with its bill, and nowhere else', async () => {
    vi.mocked(apiGet).mockImplementation((path: string) =>
      Promise.resolve(
        (path === '/api/bills'
          ? [{ id: 3, name: 'Sample car', amount: 474, loan_id: 21, due_date: '2026-12-06' }]
          : { payments: [] }) as never
      )
    )
    onAPage(() => panel(21))
    await vi.waitFor(() => {
      expect(find('loan-payment-history-held')).not.toBeNull()
    })
    expect(find('loan-payment-history-toggle')).toBeNull()

    setAnswer(proposalOf(9))
    expect(find('loan-payment-history-held')).toBeNull()
    expect(find('loan-payment-history-toggle')!.textContent).toContain('9 of 12')
    dispose!()

    // A loan nothing pays yet: most have no line to come, so none is held for it.
    setAnswer(undefined)
    onAPage(() => panel(22))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(find('loan-payment-panel')).toBeNull()
  })
})

describe('the payment history, from one loan to the next', () => {
  const [loan, setLoan] = createSignal<HistoryLoan>({ id: 1, profile_id: 1 })
  let history: LoanHistory

  it("never shows one loan's answer as another's", async () => {
    let answerSecond: (proposal: LoanHistoryProposal) => void = () => {}
    vi.mocked(apiGet).mockImplementation((path: string) =>
      path.startsWith('/api/loans/1/')
        ? Promise.resolve(proposalOf(9) as never)
        : new Promise((resolve) => (answerSecond = resolve as never))
    )
    onAPage(() => {
      history = createLoanHistory(loan)
      return <p data-test-id="linked">{history.latest()?.counts.linked ?? 'not read yet'}</p>
    })
    await vi.waitFor(() => {
      expect(find('linked')!.textContent).toBe('9')
    })

    setLoan({ id: 2, profile_id: 1 })
    expect(history.latest()).toBeUndefined()
    expect(find('linked')!.textContent).toBe('not read yet')
    pageStays()

    answerSecond(proposalOf(3))
    await vi.waitFor(() => {
      expect(find('linked')!.textContent).toBe('3')
    })
  })

  it("keeps none of the last loan's answer when the next one can't be read", async () => {
    setLoan({ id: 1, profile_id: 1 })
    vi.mocked(apiGet).mockImplementation((path: string) =>
      path.startsWith('/api/loans/1/')
        ? Promise.resolve(proposalOf(9) as never)
        : Promise.reject(new Error('no connection'))
    )
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    onAPage(() => {
      history = createLoanHistory(loan)
      return <p data-test-id="linked">{history.latest()?.counts.linked ?? 'none'}</p>
    })
    await vi.waitFor(() => {
      expect(find('linked')!.textContent).toBe('9')
    })
    setLoan({ id: 2, profile_id: 1 })
    await vi.waitFor(() => {
      expect(history.failed()).toBe(true)
    })
    expect(history.latest()).toBeNull()
    logged.mockRestore()
  })
})
