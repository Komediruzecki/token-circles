/**
 * The review of a loan's payments (LoanReview.tsx, loanReview.ts): what each kind of question
 * says, and what each press does at once, with Undo; the states it can be in (nothing found, all
 * found, only months nothing pays, a loan with no bill, read-only, another device faster, a failed
 * read). The API is mocked; the proposals are written by hand. Invented names and amounts.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiDelete, apiGet, apiPost, showToast } from '../../../core/api'
import { ApiError } from '../../../core/apiError'
import { invalidateEntity } from '../../../core/dataVersions'
import { formatsFor } from '../loanCopy'
import { loansCounter } from '../loanHistoryApi'
import { LoanPaymentPanel } from '../LoanPaymentPanel'
import LoanReview from '../LoanReview'
import {
  linkedRuns,
  notFound,
  paidCells,
  paidCsv,
  panelLine,
  questionFacts,
  questionTitle,
  reviewCount,
  runLinkedLine,
} from '../loanReview'
import { createReviewActions } from '../loanReviewActions'
import LoanSchedule from '../LoanSchedule'
import type {
  LinkedPayment,
  LoanHistoryProposal,
  MatchQuestion,
  ProposedLink,
  QuestionKind,
} from '../../../../../shared/loanHistory/types'
import type { ScheduleRow } from '../../../../../shared/loanSchedule'
import type { LoanHistory } from '../loanHistoryApi'
import type { PaidCell, ReviewNames } from '../loanReview'

vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiDelete: vi.fn(),
  showToast: vi.fn(),
}))

const formats = formatsFor('EUR')
const names: ReviewNames = {
  money: formats.money,
  account: (id) => (id === 3 ? 'Old account' : id === 7 ? 'Everyday' : null),
  category: (id) => (id === 9 ? 'Housing' : null),
}
const LOAN = { id: 12, profile_id: 1, name: 'Car loan' }

const link = (
  id: number,
  due: string,
  amount: number,
  extra: Partial<ProposedLink> & { text?: string; date?: string; account?: number | null } = {}
): ProposedLink => ({
  transaction_id: id,
  due_date: due,
  role: extra.role ?? 'installment',
  amount,
  charge: {
    date: extra.date ?? due,
    amount,
    text: extra.text ?? 'BANKA PRIMJER KREDIT TEST-A',
    type: 'expense',
    account_id: extra.account === undefined ? 7 : extra.account,
    category_id: 9,
  },
})

const months = (from: string, n: number) =>
  Array.from({ length: n }, (_, i) => {
    const y = Number(from.slice(0, 4))
    const m = Number(from.slice(5, 7)) - 1 + i
    return `${String(y + Math.floor(m / 12))}-${String((m % 12) + 1).padStart(2, '0')}-05`
  })

function question(
  kind: QuestionKind,
  links: ProposedLink[],
  extra: Partial<MatchQuestion> = {}
): MatchQuestion {
  const dates = [...new Set(links.map((l) => l.due_date))].sort()
  const totals = dates.map(
    (d) =>
      Math.round(links.filter((l) => l.due_date === d).reduce((n, l) => n + l.amount, 0) * 100) /
      100
  )
  return {
    key: `${kind}:${dates[0]!}:${links.map((l) => l.transaction_id).join('-')}`,
    tier: 'C',
    kind,
    links,
    amount: new Set(totals).size === 1 ? totals[0]! : null,
    amount_min: Math.min(...totals),
    amount_max: Math.max(...totals),
    expected: 812.35,
    from: dates[0]!,
    to: dates[dates.length - 1]!,
    months: dates.length,
    texts: [...new Set(links.map((l) => l.charge.text))],
    add_to_plan: false,
    ...extra,
  }
}

function proposal(extra: Partial<LoanHistoryProposal> = {}): LoanHistoryProposal {
  const due = months('2024-06-05', 31).map((d, i) => ({
    due_date: d,
    month: i + 1,
    expected: 812.35,
    before_history: false,
  }))
  return {
    loan_id: LOAN.id,
    today: '2026-12-22',
    due,
    next: { due_date: '2027-01-05', expected: 812.35 },
    linked: [],
    found: [],
    questions: [],
    not_found: [],
    counts: { due: 31, linked: 0, found: 0, asked: 0, not_found: 0 },
    ...extra,
  }
}

const linked = (
  id: number,
  due: string,
  runId: string | null,
  extra: Partial<LinkedPayment> = {}
): LinkedPayment => ({
  source: runId ? 'loan' : 'bill',
  id,
  transaction_id: id,
  due_date: due,
  stored_due_date: due,
  role: 'installment',
  amount: 812.35,
  charge: {
    date: due,
    amount: 812.35,
    text: 'BANKA',
    type: 'expense',
    account_id: 7,
    category_id: 9,
  },
  run_id: runId,
  created_at: runId ? '2026-12-22 09:30:00' : null,
  add_to_plan: false,
  ...extra,
})

describe('what a question says', () => {
  const twenty = months('2024-06-05', 20)
  it.each<[QuestionKind, ProposedLink[], string, string]>([
    [
      'sum',
      twenty.flatMap((d, i) => [link(100 + i * 2, d, 500), link(101 + i * 2, d, 290.1)]),
      '20 months in two parts',
      'Jun 2024–Jan 2026 · €790.10, plan €812.35',
    ],
    [
      'schedule-only',
      months('2023-06-05', 31).map((d, i) => link(300 + i, d, 812.35, { text: 'Rata za auto' })),
      '31 payments to Rata za auto',
      'Jun 2023–Dec 2025 · €812.35 a month',
    ],
    [
      'amount',
      months('2024-07-05', 12).map((d, i) => link(400 + i, d, 348)),
      '12 payments of €348.00',
      'Jul 2024–Jun 2025 · €348.00, plan €812.35',
    ],
    [
      'account',
      months('2024-01-05', 14).map((d, i) => link(500 + i, d, 812.35, { account: 3 })),
      '14 payments from Old account',
      'Jan 2024–Feb 2025 · €812.35 a month',
    ],
    [
      'transfer',
      months('2024-01-05', 3).map((d, i) => link(600 + i, d, 812.35)),
      '3 payments kept as transfers',
      'Jan–Mar 2024 · €812.35 a month',
    ],
    [
      'category',
      months('2024-01-05', 2).map((d, i) => link(700 + i, d, 950)),
      '2 payments in Housing',
      'Jan–Feb 2024 · €950.00, plan €812.35',
    ],
    [
      'double',
      [
        link(800, '2025-02-05', 812.35, { date: '2025-03-05' }),
        link(800, '2025-03-05', 812.35, { date: '2025-03-05' }),
      ].map((l) => ({ ...l, charge: { ...l.charge, amount: 1624.7 } })),
      'One payment for two months',
      'Feb 2025 and Mar 2025 · €1,624.70, plan €1,640.00',
    ],
    [
      'unplaced',
      [link(900, '2025-11-05', 813.72, { date: '2025-11-30' })],
      'Paid 25 days late',
      '30 Nov 2025, due 5 Nov 2025 · €813.72, plan €812.35',
    ],
  ])('%s', (kind, links, title, facts) => {
    const q = question(kind, links, kind === 'double' ? { expected: 1640 } : {})
    expect(questionTitle(q, names)).toBe(title)
    expect(questionFacts(q, names)).toBe(facts)
  })

  it.each([
    ['extra', 'Extra payment'],
    ['fee', 'Fee'],
    ['interim', 'Interim interest'],
    ['insurance', 'Insurance'],
    ['payout', 'Money paid out'],
  ] as const)('a %s', (role, title) => {
    const q = question('role', [link(950, '2024-09-16', 2000, { role })], {
      tier: 'D',
      expected: null,
    })
    expect(questionTitle(q, names)).toBe(title)
    expect(questionFacts(q, names)).toBe('16 Sep 2024 · €2,000.00')
  })
})

describe('what the page counts', () => {
  it('says how many are linked, when the last was, and how many wait for a press', () => {
    const p = proposal({
      linked: [linked(1, '2026-11-05', 'r1'), linked(2, '2026-12-05', null)],
      found: [link(10, '2026-10-05', 812.35)],
      questions: [question('amount', [link(11, '2026-09-05', 348), link(12, '2026-08-05', 348)])],
      counts: { due: 31, linked: 30, found: 1, asked: 2, not_found: 0 },
    })
    expect(panelLine(p)).toBe('30 of 31 payments linked · last on 5 Dec 2026')
    expect(reviewCount(p)).toBe(3)
    expect(linkedRuns(p).map((r) => [r.runId, r.title, runLinkedLine(r)])).toEqual([
      ['r1', 'Nov 2026', 'Linked 22 Dec 2026'],
    ])
  })

  it('keeps the months before the first transaction apart, and fills the Paid column and the CSV', () => {
    const p = proposal({
      due: [
        { due_date: '2024-04-05', month: null, expected: null, before_history: true },
        { due_date: '2024-05-05', month: null, expected: null, before_history: true },
        ...proposal().due,
      ],
      not_found: ['2024-04-05', '2024-05-05', '2024-07-05'],
      linked: [
        linked(1, '2024-06-05', 'r1', { amount: 500 }),
        linked(2, '2024-06-05', 'r1', {
          amount: 312.35,
          charge: {
            date: '2024-06-11',
            amount: 312.35,
            text: 'B',
            type: 'expense',
            account_id: 7,
            category_id: 9,
          },
        }),
        linked(3, '2024-08-05', 'r2', { transaction_id: null, charge: null }),
      ],
    })
    expect(notFound(p)).toEqual({ before: ['2024-04-05', '2024-05-05'], open: ['2024-07-05'] })
    const cells = paidCells(
      p,
      ['2024-06-05', '2024-07-05', '2024-08-05', '2027-01-05'],
      '2026-12-22'
    )
    expect(cells.get('2024-06-05')).toMatchObject({
      kind: 'paid',
      day: '2024-06-05',
      amounts: [500, 312.35],
    })
    expect(cells.get('2024-07-05')).toEqual({ kind: 'open' })
    expect(cells.get('2024-08-05')).toMatchObject({ kind: 'outside' })
    expect(cells.get('2027-01-05')).toEqual({ kind: 'later' })
    expect(paidCsv(cells.get('2024-06-05'))).toEqual(['812.35', '2024-06-05'])
    expect(paidCsv(cells.get('2024-08-05'))).toEqual(['Another way', ''])
    expect(paidCsv(cells.get('2024-07-05'))).toEqual(['', ''])
  })
})

// ── The card ──

let host: HTMLDivElement
let dispose: (() => void) | undefined
const q = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const all = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)]
const flush = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve()
}

function fakeHistory(first: LoanHistoryProposal | null, failed = false) {
  const [answer, setAnswer] = createSignal<{
    proposal: LoanHistoryProposal | null | undefined
    began: number
  }>({ proposal: first, began: loansCounter() })
  const reload = vi.fn()
  const history: LoanHistory = {
    latest: () => answer().proposal,
    began: () => answer().began,
    loading: () => false,
    failed: () => failed,
    reload,
  }
  /** A new answer, read from now on: a copy, as every read answers new objects. */
  const setLatest = (p: LoanHistoryProposal | null) => {
    // A read follows a bump of the counters, as after a write.
    invalidateEntity('loans')
    setAnswer({ proposal: p && structuredClone(p), began: loansCounter() })
  }
  return { history, setLatest, reload }
}

function mount(p: LoanHistoryProposal | null, options: { failed?: boolean } = {}) {
  const fake = fakeHistory(p, options.failed)
  const added = vi.fn()
  dispose = render(() => {
    const actions = createReviewActions(() => LOAN, fake.history)
    return (
      <LoanReview
        loan={LOAN}
        history={fake.history}
        actions={actions}
        names={names}
        onAddToPlan={added}
      />
    )
  }, host)
  return { ...fake, added }
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  Element.prototype.scrollIntoView = () => {}
  vi.mocked(apiPost).mockResolvedValue({ run_id: 'run-1', linked: 1 })
  vi.mocked(apiDelete).mockResolvedValue({ ok: true })
  vi.mocked(apiGet).mockResolvedValue([])
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.mocked(apiPost).mockReset()
  vi.mocked(apiDelete).mockReset()
  vi.mocked(apiGet).mockReset()
  vi.mocked(showToast).mockReset()
})

const lastToast = () => vi.mocked(showToast).mock.calls.at(-1)!

describe('the review card', () => {
  const amount = question(
    'amount',
    months('2024-07-05', 12).map((d, i) => link(400 + i, d, 348))
  )
  const extra = question('role', [link(950, '2024-09-16', 2000, { role: 'extra' })], {
    tier: 'D',
    expected: null,
    add_to_plan: true,
  })
  const busy = proposal({
    questions: [amount, extra],
    found: months('2025-01-05', 26).map((d, i) => link(1000 + i, d, 812.35)),
    linked: [linked(1, '2026-12-05', 'r1')],
    not_found: ['2024-06-05'],
    counts: { due: 31, linked: 10, found: 26, asked: 13, not_found: 1 },
  })

  it('shows the head, a question per group, the found row and two folded lines', () => {
    mount(busy)
    expect(q('loan-review-card')).not.toBeNull()
    expect(q('loan-review-count')?.textContent).toBe('10 of 31 linked')
    expect(all('loan-review-question-title').map((t) => t.textContent)).toEqual([
      '12 payments of €348.00',
      'Extra payment',
    ])
    expect(all('loan-review-link').map((b) => b.textContent)).toEqual([
      'Link 12 payments',
      'Link it',
    ])
    expect(q('loan-review-found-line')?.textContent).toBe('26 more payments match the plan')
    expect(q('loan-review-found-link')?.textContent).toBe('Link 26 payments')
    // Folded: nothing is listed until it is opened, then one year at a time.
    expect(all('loan-review-payment')).toHaveLength(0)
    q('loan-review-found-open')!.click()
    expect(all('loan-review-found-year')).toHaveLength(3)
    expect(all('loan-review-payment')).toHaveLength(0)
    all('loan-review-found-year')[0]!.querySelector('button')!.click()
    expect(all('loan-review-payment')).toHaveLength(12)
    expect(q('loan-review-missing-open')?.textContent).toContain('1 month')
    expect(q('loan-review-runs-open')?.textContent).toContain('1 payment')
  })

  it('links a question at once, says so with Undo, and focuses the next title', async () => {
    const { reload } = mount(busy)
    all('loan-review-link')[0]!.click()
    // Gone at once, before the answer.
    expect(all('loan-review-question-title').map((t) => t.textContent)).toEqual(['Extra payment'])
    await flush()
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith(
      '/api/loans/12/payments',
      {
        links: amount.links.map((l) => ({
          transaction_id: l.transaction_id,
          due_date: l.due_date,
          role: l.role,
          amount: l.amount,
          found_by: 'matcher',
        })),
      },
      { profileId: 1 }
    )
    const [message, kind, options] = lastToast()
    expect([message, kind, options?.action?.label]).toEqual([
      'Linked 12 payments.',
      'success',
      'Undo',
    ])
    // One press, one read: the write bumps the history's counters itself.
    expect(reload).not.toHaveBeenCalled()
    expect(document.activeElement?.textContent).toBe('Extra payment')
    // Said once: the toast is the live region.
    expect(host.querySelector('[aria-live]')).toBeNull()
    options!.action!.onClick()
    await flush()
    expect(vi.mocked(apiDelete)).toHaveBeenCalledWith('/api/loans/12/payments/runs/run-1', {
      profileId: 1,
    })
    expect(lastToast()).toEqual(['Unlinked 12 payments.', 'success', { channel: 'loan-review' }])
  })

  it('offers to add an extra payment the plan does not have to the plan', async () => {
    const { added } = mount(busy)
    all('loan-review-link')[1]!.click()
    await flush()
    const [, , options] = lastToast()
    expect(options?.action?.label).toBe('Add to the plan')
    options!.action!.onClick()
    expect(added).toHaveBeenCalledWith(12, { role: 'extra', date: '2024-09-16', amount: 2000 })
  })

  it('says Not this loan for a question, with Undo', async () => {
    mount(busy)
    all('loan-review-not')[0]!.click()
    await flush()
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith(
      '/api/loans/12/not-this-loan',
      { transaction_ids: amount.links.map((l) => l.transaction_id) },
      { profileId: 1 }
    )
    const [message, , options] = lastToast()
    expect(message).toBe('Left out 12 payments: not this loan.')
    options!.action!.onClick()
    await flush()
    expect(vi.mocked(apiDelete)).toHaveBeenCalledWith(
      '/api/loans/12/not-this-loan',
      { profileId: 1 },
      { transaction_ids: amount.links.map((l) => l.transaction_id) }
    )
  })

  it('marks a month as paid another way, and takes a run back with Undo', async () => {
    mount(busy)
    q('loan-review-missing-open')!.click()
    q('loan-review-outside')!.click()
    await flush()
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith(
      '/api/loans/12/payments',
      {
        links: [
          {
            transaction_id: null,
            due_date: '2024-06-05',
            role: 'installment',
            amount: 812.35,
            found_by: 'person',
          },
        ],
      },
      { profileId: 1 }
    )
    expect(lastToast()[0]).toBe('Jun 2024 paid another way.')
    q('loan-review-runs-open')!.click()
    expect(q('loan-review-run')?.textContent).toContain('Dec\u00a02026Linked 22 Dec 2026')
    q('loan-review-take-back')!.click()
    await flush()
    expect(vi.mocked(apiDelete)).toHaveBeenCalledWith('/api/loans/12/payments/runs/r1', {
      profileId: 1,
    })
    const [message, , options] = lastToast()
    expect(message).toBe('Took back 1 payment.')
    options!.action!.onClick()
    await flush()
    expect(vi.mocked(apiPost)).toHaveBeenLastCalledWith(
      '/api/loans/12/payments',
      {
        links: [
          {
            transaction_id: 1,
            due_date: '2026-12-05',
            role: 'installment',
            amount: 812.35,
            found_by: 'person',
          },
        ],
      },
      { profileId: 1 }
    )
  })

  it('says what the server says when another device was faster, and reads again', async () => {
    vi.mocked(apiPost).mockRejectedValueOnce(
      new ApiError(409, 'That transaction is already linked to a loan.')
    )
    const { reload } = mount(busy)
    all('loan-review-link')[0]!.click()
    await flush()
    expect(lastToast()).toEqual([
      'That transaction is already linked to a loan.',
      'error',
      { channel: 'loan-review' },
    ])
    expect(reload).toHaveBeenCalled()
    // Back, until the proposal read again says otherwise.
    expect(all('loan-review-question-title')).toHaveLength(2)
  })

  it('is gone when everything is answered, leaving the two folded lines', () => {
    mount(
      proposal({
        not_found: ['2024-06-05'],
        linked: [linked(1, '2026-12-05', 'r1')],
        counts: { due: 31, linked: 30, found: 0, asked: 0, not_found: 1 },
      })
    )
    expect(q('loan-review-card')).toBeNull()
    expect(q('loan-review-folded')).not.toBeNull()
    expect(q('loan-review-missing')).not.toBeNull()
    expect(q('loan-review-runs')).not.toBeNull()
  })

  it('shows nothing when every month is linked', () => {
    mount(
      proposal({
        linked: [linked(1, '2026-12-05', null)],
        counts: { due: 1, linked: 1, found: 0, asked: 0, not_found: 0 },
      })
    )
    expect(q('loan-review')).not.toBeNull()
    expect(q('loan-review-card')).toBeNull()
    expect(q('loan-review-folded')).toBeNull()
  })

  it('with only found payments, links them all with one press', async () => {
    const p = proposal({
      found: [link(1, '2026-11-05', 812.35), link(2, '2026-12-05', 812.35)],
      counts: { due: 2, linked: 0, found: 2, asked: 0, not_found: 0 },
    })
    mount(p)
    expect(q('loan-review-found-line')?.textContent).toBe('2 payments match the plan')
    q('loan-review-found-link')!.click()
    expect(q('loan-review-card')).toBeNull()
    await flush()
    expect(lastToast()[0]).toBe('Linked 2 payments.')
  })

  it('with only months nothing pays, offers one Paid another way for those before the first transaction', async () => {
    const p = proposal({
      due: [
        { due_date: '2024-04-05', month: 1, expected: 812.35, before_history: true },
        { due_date: '2024-05-05', month: 2, expected: 812.35, before_history: true },
        { due_date: '2024-06-05', month: 3, expected: 812.35, before_history: false },
      ],
      not_found: ['2024-04-05', '2024-05-05', '2024-06-05'],
      counts: { due: 3, linked: 0, found: 0, asked: 0, not_found: 3 },
    })
    mount(p)
    expect(q('loan-review-card')).toBeNull()
    q('loan-review-missing-open')!.click()
    expect(q('loan-review-before')?.textContent).toContain(
      'Apr 2024 to May 2024, before your first transaction'
    )
    expect(all('loan-review-missing-month')).toHaveLength(1)
    q('loan-review-before-outside')!.click()
    await flush()
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith(
      '/api/loans/12/payments',
      {
        links: ['2024-04-05', '2024-05-05'].map((d) => ({
          transaction_id: null,
          due_date: d,
          role: 'installment',
          amount: 812.35,
          found_by: 'person',
        })),
      },
      { profileId: 1 }
    )
    expect(lastToast()[0]).toBe('2 months paid another way.')
  })

  it('picks a payment near the month, nearest first, and links it', async () => {
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/transactions')) {
        return [
          {
            id: 71,
            date: '2024-06-20',
            type: 'expense',
            description: 'Far',
            amount: 812.35,
            account_id: 7,
          },
          {
            id: 72,
            date: '2024-06-06',
            type: 'expense',
            description: 'Near',
            amount: 812.35,
            account_id: 7,
          },
          {
            id: 73,
            date: '2024-06-05',
            type: 'income',
            description: 'Salary',
            amount: 2000,
            account_id: 7,
          },
        ]
      }
      return []
    })
    mount(
      proposal({
        not_found: ['2024-06-05'],
        counts: { due: 31, linked: 30, found: 0, asked: 0, not_found: 1 },
      })
    )
    q('loan-review-missing-open')!.click()
    q('loan-review-pick')!.click()
    await flush()
    const picks = [...document.querySelectorAll<HTMLElement>('[data-test-id="loan-pick-charge"]')]
    expect(picks.map((b) => b.textContent)).toEqual([
      expect.stringContaining('Near'),
      expect.stringContaining('Far'),
    ])
    expect(vi.mocked(apiGet)).toHaveBeenCalledWith(
      '/api/transactions?startDate=2024-05-05&endDate=2024-07-05&limit=500',
      'active',
      { profileId: 1 }
    )
    picks[0]!.click()
    await flush()
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith(
      '/api/loans/12/payments',
      {
        links: [
          {
            transaction_id: 72,
            due_date: '2024-06-05',
            role: 'installment',
            amount: 812.35,
            found_by: 'person',
          },
        ],
      },
      { profileId: 1 }
    )
    expect(document.querySelector('[data-test-id="loan-pick-sheet"]')).toBeNull()
    expect(lastToast()[0]).toBe('Linked to Jun 2024.')
  })

  it('says so when the history does not load, and tries again', () => {
    const { reload } = mount(null, { failed: true })
    expect(q('loan-review-failed')?.textContent).toContain("The loan's payments didn't load.")
    q('loan-review-failed')!.querySelector('button')!.click()
    expect(reload).toHaveBeenCalled()
  })
})

describe("the loan page's payment line", () => {
  const panelLoan = {
    id: 12,
    name: 'Car loan',
    profile_id: 1,
    start_date: '2024-06-05',
    monthly_payment: 812.35,
  }
  const mountPanel = (p: LoanHistoryProposal, canWrite: boolean) => {
    const fake = fakeHistory(p)
    const open = vi.fn()
    dispose = render(
      () => (
        <LoanPaymentPanel
          loan={panelLoan}
          canWrite={canWrite}
          money={formats.money}
          history={fake.history}
          onOpenSchedule={open}
        />
      ),
      host
    )
    return open
  }
  const found = proposal({
    found: [link(1, '2026-11-05', 812.35), link(2, '2026-12-05', 812.35)],
    counts: { due: 31, linked: 0, found: 2, asked: 0, not_found: 29 },
  })

  it('offers the review for a loan with no bill, and opens Month by month at it', () => {
    const open = mountPanel(found, true)
    expect(q('loan-payment-history-toggle')).toBeNull()
    expect(q('loan-payment-review')?.textContent).toBe('Review 2 payments')
    q('loan-payment-review')!.click()
    expect(open).toHaveBeenCalledWith(true)
  })

  it('offers nothing to someone who may not change the loan', () => {
    mountPanel(found, false)
    expect(q('loan-payment-panel')).toBeNull()
  })

  it('opens Month by month from its line', () => {
    const open = mountPanel(
      proposal({
        linked: [linked(1, '2026-12-05', 'r1')],
        counts: { due: 31, linked: 30, found: 0, asked: 0, not_found: 1 },
      }),
      true
    )
    expect(q('loan-payment-history-toggle')?.textContent).toBe(
      '30 of 31 payments linked · last on 5 Dec 2026'
    )
    q('loan-payment-history-toggle')!.click()
    expect(open).toHaveBeenCalledWith(false)
  })
})

describe("the schedule's Paid column", () => {
  const row = (month: number, date: string): ScheduleRow =>
    ({
      month,
      date,
      payment: 375,
      principal: 375,
      interest: 0,
      balance: 18000 - 375 * month,
      rate: 0,
      prepayment: 0,
      note: '',
    }) as ScheduleRow

  it('shows what paid each month, and follows a new answer', () => {
    const [paid, setPaid] = createSignal<ReadonlyMap<string, PaidCell>>(
      new Map<string, PaidCell>([
        ['2026-10-06', { kind: 'paid', day: '2026-10-07', amounts: [200, 175], payments: [] }],
        ['2026-11-06', { kind: 'outside', payments: [] }],
        ['2026-12-06', { kind: 'open' }],
        ['2027-01-06', { kind: 'later' }],
      ])
    )
    const opened = vi.fn()
    dispose = render(
      () => (
        <LoanSchedule
          rows={[
            row(1, '2026-10-06'),
            row(2, '2026-11-06'),
            row(3, '2026-12-06'),
            row(4, '2027-01-06'),
          ]}
          loanName="Car loan"
          neverPaysOffFrom={null}
          formats={formats}
          paid={paid()}
          onOpenPaid={opened}
        />
      ),
      host
    )
    const cells = () => all('loans-schedule-paid')
    expect(host.querySelector('thead')?.textContent).toContain('DuePaid')
    expect(cells().map((c) => c.textContent)).toEqual([
      '7 Oct200.00175.00',
      'Another way',
      'No payment linked',
      '',
    ])
    cells()[0]!.querySelector('button')!.click()
    expect(opened).toHaveBeenCalledWith('2026-10-06', 'installment')
    setPaid(
      new Map<string, PaidCell>([
        ['2026-12-06', { kind: 'paid', day: '2026-12-06', amounts: [375], payments: [] }],
      ])
    )
    expect(cells()[2]!.textContent).toBe('6 Dec')
  })
})
