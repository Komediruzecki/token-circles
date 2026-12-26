/**
 * The loan review press by press, after the history is read again (review round 2 of #942): rows
 * that stay, where focus goes, one read per press, nothing answered coming back while the next
 * press is written, the sheet that takes back its month, what Linked says, Pick a payment's
 * heading, the Paid column, the names read only when needed, the page kept in its place, and
 * "Add to the plan" filling its form. The API is mocked; invented names and amounts.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatDate } from '../../../../../shared/dateFormat'
import { valueOf } from '../../../components/lineForm/testing'
import { apiDelete, apiGet, apiPost, showToast } from '../../../core/api'
import { ApiError } from '../../../core/apiError'
import { invalidateEntity } from '../../../core/dataVersions'
import { landing } from '../landing'
import { formatsFor } from '../loanCopy'
import LoanCosts from '../LoanCosts'
import LoanExtras from '../LoanExtras'
import { createLoanHistory, loansCounter } from '../loanHistoryApi'
import { LoanPaidSheet } from '../LoanPaidSheet'
import { LoanPickPayment } from '../LoanPickPayment'
import LoanReview, { createNames } from '../LoanReview'
import {
  interimCell,
  linkedCount,
  linkedRuns,
  monthLinks,
  paidCells,
  runTitle,
  takenBackLine,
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
import type { ReviewNames } from '../loanReview'
import type { ReviewActions } from '../loanReviewActions'

vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiDelete: vi.fn(),
  showToast: vi.fn(),
}))

const PLAN = 463.2
const formats = formatsFor('EUR')
const names: ReviewNames = {
  money: formats.money,
  account: (id) => (id === 4 ? 'Daily account' : null),
  category: () => null,
}
const LOAN = { id: 21, profile_id: 2, name: 'Sample van loan' }
const TEXT = 'NORDLICHT BANK RATA 7731'

/** The 5th of `n` months from `from` (YYYY-MM). */
const months = (from: string, n: number) =>
  Array.from({ length: n }, (_, i) => {
    const y = Number(from.slice(0, 4))
    const m = Number(from.slice(5, 7)) - 1 + i
    return `${String(y + Math.floor(m / 12))}-${String((m % 12) + 1).padStart(2, '0')}-05`
  })

const link = (
  id: number,
  due: string,
  amount = PLAN,
  extra: { role?: ProposedLink['role']; text?: string; date?: string } = {}
): ProposedLink => ({
  transaction_id: id,
  due_date: due,
  role: extra.role ?? 'installment',
  amount,
  charge: {
    date: extra.date ?? due,
    amount,
    text: extra.text ?? TEXT,
    type: 'expense',
    account_id: 4,
    category_id: null,
  },
})

function question(kind: QuestionKind, links: ProposedLink[]): MatchQuestion {
  const dates = [...new Set(links.map((l) => l.due_date))].sort()
  return {
    key: `${kind}:${dates[0]!}:${links.map((l) => l.transaction_id).join('-')}`,
    tier: 'C',
    kind,
    links,
    amount: links[0]!.amount,
    amount_min: links[0]!.amount,
    amount_max: links[0]!.amount,
    expected: PLAN,
    from: dates[0]!,
    to: dates[dates.length - 1]!,
    months: dates.length,
    texts: [...new Set(links.map((l) => l.charge.text))],
    add_to_plan: false,
  }
}

const row = (
  id: number,
  due: string,
  runId: string | null,
  extra: Partial<LinkedPayment> = {}
): LinkedPayment => ({
  source: runId ? 'loan' : 'bill',
  id,
  transaction_id: 900 + id,
  due_date: due,
  stored_due_date: due,
  role: 'installment',
  amount: PLAN,
  charge: {
    date: due,
    amount: PLAN,
    text: TEXT,
    type: 'expense',
    account_id: 4,
    category_id: null,
  },
  run_id: runId,
  created_at: runId ? '2026-12-20 08:15:00' : null,
  add_to_plan: false,
  ...extra,
})

function proposal(extra: Partial<LoanHistoryProposal> = {}): LoanHistoryProposal {
  return {
    loan_id: LOAN.id,
    today: '2026-12-22',
    next: { due_date: '2027-01-05', expected: PLAN },
    due: months('2024-06', 31).map((d, i) => ({
      due_date: d,
      month: i + 1,
      expected: PLAN,
      before_history: false,
    })),
    linked: [],
    found: [],
    questions: [],
    not_found: [],
    counts: { due: 31, linked: 0, found: 0, asked: 0, not_found: 0 },
    ...extra,
  }
}

let host: HTMLDivElement
let dispose: (() => void) | undefined
const q = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const all = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)]
/** What an element says, with the spaces that don't wrap as plain ones. */
const words = (el: Element | null) => el?.textContent?.replace(/\u00a0/g, ' ')
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((res) => setTimeout(res, 0))
}
const lastToast = () => vi.mocked(showToast).mock.calls.at(-1)!

/** A history whose answers the test hands in; each is a copy, as every read answers new objects. */
function fakeHistory(first: LoanHistoryProposal) {
  const [answer, setAnswer] = createSignal({ proposal: first, began: loansCounter() })
  const reload = vi.fn()
  const history: LoanHistory = {
    latest: () => answer().proposal,
    began: () => answer().began,
    loading: () => false,
    failed: () => false,
    reload,
  }
  const reread = (p: LoanHistoryProposal) => {
    setAnswer({ proposal: structuredClone(p), began: loansCounter() })
  }
  return { history, reread, reload }
}

function mount(history: LoanHistory, extra: { afterReview?: () => HTMLElement | null } = {}) {
  const added = vi.fn()
  dispose = render(() => {
    const actions = createReviewActions(() => LOAN, history)
    return (
      <LoanReview
        loan={LOAN}
        history={history}
        actions={actions}
        names={names}
        onAddToPlan={added}
        afterReview={extra.afterReview}
      />
    )
  }, host)
  return { added }
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  Element.prototype.scrollIntoView = () => {}
  vi.mocked(apiPost).mockResolvedValue({ run_id: 'run-9', linked: 1 })
  vi.mocked(apiDelete).mockResolvedValue({ ok: true })
  vi.mocked(apiGet).mockResolvedValue([])
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  document.body.innerHTML = ''
  vi.mocked(apiPost).mockReset()
  vi.mocked(apiDelete).mockReset()
  vi.mocked(apiGet).mockReset()
  vi.mocked(showToast).mockReset()
})

const three = [
  question(
    'amount',
    months('2024-07', 4).map((d, i) => link(300 + i, d, 431.75))
  ),
  question(
    'schedule-only',
    months('2025-01', 3).map((d, i) => link(400 + i, d, PLAN, { text: 'Rata kombi' }))
  ),
  question(
    'account',
    months('2025-06', 2).map((d, i) => link(500 + i, d))
  ),
]
const twentyFound = months('2025-09', 16).map((d, i) => link(600 + i, d))
const busy = proposal({
  questions: three,
  found: twentyFound,
  linked: [
    row(1, '2026-12-05', 'run-a'),
    row(2, '2026-11-05', 'run-b'),
    row(3, '2026-10-05', 'run-c'),
  ],
  not_found: ['2024-06-05', '2024-08-05', '2024-09-05'],
  counts: { due: 31, linked: 3, found: 16, asked: 9, not_found: 3 },
})
const without = (p: LoanHistoryProposal, keys: string[]) => ({
  ...p,
  questions: p.questions.filter((x) => !keys.includes(x.key)),
})

describe('rows stay when the history is read again', () => {
  it('keeps every row, its focus and the open year', () => {
    const fake = fakeHistory(busy)
    mount(fake.history)
    q('loan-review-found-open')!.click()
    const years = all('loan-review-found-year')
    expect(years).toHaveLength(2)
    years[1]!.querySelector('button')!.click()
    const title = all('loan-review-question-title')[1]!
    title.focus()
    const notThis = all('loan-review-payment-not')[0]!
    fake.reread(busy)
    expect(all('loan-review-question-title')[1]).toBe(title)
    expect(document.activeElement).toBe(title)
    expect(all('loan-review-payment-not')[0]).toBe(notThis)
    expect(
      all('loan-review-found-year')[1]!.querySelector('button')!.getAttribute('aria-expanded')
    ).toBe('true')
  })
})

describe('focus always has a place', () => {
  it('after an answer: the next title, then the found line, then the first folded line, also after the read', async () => {
    const fake = fakeHistory(busy)
    mount(fake.history)
    all('loan-review-link')[0]!.click()
    await flush()
    const next = all('loan-review-question-title')[0]!
    expect(next.textContent).toBe('3 payments to Rata kombi')
    expect(document.activeElement).toBe(next)
    fake.reread(without(busy, [three[0]!.key]))
    await flush()
    expect(document.activeElement).toBe(next)

    all('loan-review-not')[1]!.click()
    await flush()
    fake.reread(without(busy, [three[0]!.key, three[2]!.key]))
    all('loan-review-link')[0]!.click()
    await flush()
    expect(document.activeElement).toBe(q('loan-review-found-line'))
    fake.reread({ ...busy, questions: [] })
    await flush()
    expect(document.activeElement).toBe(q('loan-review-found-line'))

    q('loan-review-found-link')!.click()
    await flush()
    expect(document.activeElement).toBe(q('loan-review-missing-open'))
    fake.reread({ ...busy, questions: [], found: [] })
    await flush()
    expect(document.activeElement).toBe(q('loan-review-missing-open'))
  })

  it("with nothing left of the review, the schedule's heading", async () => {
    const heading = document.createElement('div')
    heading.tabIndex = -1
    document.body.appendChild(heading)
    const only = proposal({
      questions: [three[0]!],
      counts: { due: 31, linked: 0, found: 0, asked: 4, not_found: 0 },
    })
    const fake = fakeHistory(only)
    mount(fake.history, { afterReview: () => heading })
    all('loan-review-link')[0]!.click()
    await flush()
    expect(document.activeElement).toBe(heading)
    fake.reread({ ...only, questions: [] })
    await flush()
    expect(document.activeElement).toBe(heading)
  })

  it("inside a list: the next row's same button, else the list's fold, also after the read", async () => {
    const few = proposal({
      found: twentyFound.slice(0, 3),
      linked: busy.linked,
      not_found: ['2024-06-05', '2024-08-05'],
      counts: { due: 31, linked: 3, found: 3, asked: 0, not_found: 2 },
    })
    const fake = fakeHistory(few)
    mount(fake.history)
    q('loan-review-found-open')!.click()
    const nots = all('loan-review-payment-not')
    nots[0]!.click()
    await flush()
    expect(document.activeElement).toBe(nots[1])
    fake.reread({ ...few, found: few.found.slice(1) })
    await flush()
    expect(document.activeElement).toBe(nots[1])
    all('loan-review-payment-not').at(-1)!.click()
    await flush()
    expect(document.activeElement).toBe(q('loan-review-found-open'))

    q('loan-review-missing-open')!.click()
    const outside = all('loan-review-outside')
    outside[0]!.click()
    await flush()
    expect(document.activeElement).toBe(outside[1])

    q('loan-review-runs-open')!.click()
    const backs = all('loan-review-take-back')
    backs[0]!.click()
    await flush()
    expect(document.activeElement).toBe(backs[1])
    all('loan-review-take-back').at(-1)!.click()
    await flush()
    expect(document.activeElement).toBe(q('loan-review-runs-open'))
  })
})

describe('Not this loan for everything left', () => {
  const ids = [...three.flatMap((x) => x.links), ...twentyFound].map((l) => l.transaction_id)
  const left = 'Left out 25 payments: not this loan.'

  it('answers every question and the found payments with one press, and Undo brings them back', async () => {
    const fake = fakeHistory(busy)
    mount(fake.history)
    expect(q('loan-review-rest')!.textContent).toBe('Not this loan: all 25 payments')
    q('loan-review-rest')!.click()
    await flush()
    expect(vi.mocked(apiPost).mock.calls).toEqual([
      ['/api/loans/21/not-this-loan', { transaction_ids: ids }, { profileId: 2 }],
    ])
    expect(q('loan-review-card')).toBeNull()
    expect(document.activeElement).toBe(q('loan-review-missing-open'))
    const [message, kind, options] = lastToast()
    expect([message, kind, options?.action?.label]).toEqual([left, 'success', 'Undo'])
    // Twice as long as another press's: it answers more, and only Undo takes it all back.
    expect(options?.durationMs).toBe(10_000)

    fake.reread({ ...busy, questions: [], found: [] })
    await flush()
    expect(q('loan-review-card')).toBeNull()
    options!.action!.onClick()
    await flush()
    expect(vi.mocked(apiDelete).mock.calls).toEqual([
      ['/api/loans/21/not-this-loan', { profileId: 2 }, { transaction_ids: ids }],
    ])
    expect(lastToast()[0]).toBe('25 back in the review.')
  })

  it('is there while it answers more than one question does', async () => {
    const fake = fakeHistory({ ...busy, found: [], questions: three.slice(0, 2) })
    mount(fake.history)
    expect(q('loan-review-rest')!.textContent).toBe('Not this loan: all 7 payments')
    all('loan-review-link')[0]!.click()
    await flush()
    expect(all('loan-review-question')).toHaveLength(1)
    expect(q('loan-review-rest')).toBeNull()
    // The found payments have no such answer of their own.
    fake.reread({ ...busy, questions: [], found: twentyFound.slice(0, 2) })
    await flush()
    expect(q('loan-review-rest')!.textContent).toBe('Not this loan: both payments')
    fake.reread({ ...busy, questions: [], found: twentyFound.slice(0, 1) })
    await flush()
    expect(q('loan-review-rest')!.textContent).toBe('Not this loan')
  })

  it('waits, and says so, while another press is written', async () => {
    vi.mocked(apiPost).mockReturnValue(new Promise(() => {}))
    mount(fakeHistory(busy).history)
    expect(q('loan-review-rest')!.getAttribute('aria-disabled')).toBeNull()
    all('loan-review-link')[0]!.click()
    await flush()
    expect(q('loan-review-rest')!.getAttribute('aria-disabled')).toBe('true')
    q('loan-review-rest')!.click()
    await flush()
    expect(vi.mocked(apiPost)).toHaveBeenCalledTimes(1)
  })

  it("puts focus on the schedule's heading when nothing is folded under the card", async () => {
    const heading = document.createElement('div')
    heading.tabIndex = -1
    document.body.appendChild(heading)
    const fake = fakeHistory({ ...busy, linked: [], not_found: [] })
    mount(fake.history, { afterReview: () => heading })
    q('loan-review-rest')!.click()
    await flush()
    expect(document.activeElement).toBe(heading)
  })

  it('counts one payment for two months once', () => {
    const both = question('double', [link(700, '2025-06-05'), link(700, '2025-07-05')])
    mount(fakeHistory({ ...busy, found: [], questions: [three[1]!, both] }).history)
    expect(q('loan-review-rest')!.textContent).toBe('Not this loan: all 4 payments')
  })

  it('sends more than a request holds in parts', async () => {
    const many = Array.from({ length: 1204 }, (_, i) => link(2000 + i, '2025-06-05'))
    mount(fakeHistory({ ...busy, questions: [], found: many }).history)
    q('loan-review-rest')!.click()
    await flush()
    const sent = () => vi.mocked(apiPost).mock.calls.map(([, body]) => sizeOf(body))
    expect(sent()).toEqual([1000, 204])
    expect(lastToast()[0]).toBe('Left out 1204 payments: not this loan.')
    lastToast()[2]!.action!.onClick()
    await flush()
    expect(vi.mocked(apiDelete).mock.calls.map(([, , body]) => sizeOf(body))).toEqual([1000, 204])
  })
  const sizeOf = (body: unknown) => (body as { transaction_ids: number[] }).transaction_ids.length

  it('brings the card back when it could not be written', async () => {
    vi.mocked(apiPost).mockRejectedValue(new Error('offline'))
    const fake = fakeHistory(busy)
    mount(fake.history)
    q('loan-review-rest')!.click()
    await flush()
    expect(all('loan-review-question')).toHaveLength(3)
    expect(lastToast().slice(0, 2)).toEqual(["Couldn't leave them out. Try again.", 'error'])
    expect(fake.reload).toHaveBeenCalledTimes(1)
  })
})

describe('Show, where linked payments stand', () => {
  const extra = question('role', [
    link(900, '2026-02-17', 1500, { role: 'extra', date: '2026-02-17' }),
  ])

  afterEach(() => {
    history.replaceState(null, '', '#')
  })

  it('is beside Undo after a link, and opens the run on Month by month', async () => {
    const fake = fakeHistory(busy)
    mount(fake.history)
    const at = (press: () => void) => async () => {
      press()
      await flush()
      const { also, action } = lastToast()[2]!
      expect([also?.label, action?.label]).toEqual(['Show', 'Undo'])
      also!.onClick()
      const { hash } = window.location
      history.replaceState(null, '', '#')
      return hash
    }
    const shown = '#loans/21/schedule?show=run-9'
    expect(
      await at(() => {
        all('loan-review-link')[0]!.click()
      })()
    ).toBe(shown)
    expect(
      await at(() => {
        q('loan-review-found-link')!.click()
      })()
    ).toBe(shown)
    q('loan-review-missing-open')!.click()
    expect(
      await at(() => {
        all('loan-review-outside')[0]!.click()
      })()
    ).toBe(shown)
  })

  it('is beside Add to the plan, and not there when nothing was linked', async () => {
    const fake = fakeHistory({
      ...busy,
      questions: [{ ...extra, add_to_plan: true }, three[0]!],
    })
    mount(fake.history)
    all('loan-review-link')[0]!.click()
    await flush()
    const { also, action } = lastToast()[2]!
    expect([also?.label, action?.label]).toEqual(['Show', 'Add to the plan'])
    all('loan-review-not')[0]!.click()
    await flush()
    expect(lastToast()[2]?.also).toBeUndefined()
  })

  it('stands on each line of Linked that pays a month', () => {
    const fee = row(9, '2026-06-12', 'run-f', { role: 'fee' })
    const interim = row(8, '2024-05-31', 'run-i', { role: 'interim' })
    mount(fakeHistory({ ...busy, linked: [...busy.linked, fee, interim] }).history)
    q('loan-review-runs-open')!.click()
    const lines = all('loan-review-run').map((line) => [
      words(line.querySelector('[data-test-id="loan-review-run-title"]')),
      line.querySelector('[data-test-id="loan-review-run-show"]')?.textContent,
    ])
    expect(lines).toEqual([
      ['Fee, 12 Jun 2026', undefined],
      ['Interim interest, 31 May 2024', 'Show'],
      ['Oct 2026', 'Show'],
      ['Nov 2026', 'Show'],
      ['Dec 2026', 'Show'],
    ])
    all('loan-review-run-show')[2]!.click()
    expect(window.location.hash).toBe('#loans/21/schedule?show=run-b')
  })
})

describe('a toast that outlives its loan', () => {
  afterEach(() => {
    history.replaceState(null, '', '#')
  })

  it('undoes the press on the loan it was made on, and shows its payments there', async () => {
    const other = { id: 44, profile_id: 3, name: 'Sample boat loan' }
    const [loan, setLoan] = createSignal(LOAN)
    const fake = fakeHistory(busy)
    let actions!: ReviewActions
    dispose = render(() => {
      actions = createReviewActions(loan, fake.history)
      return (
        <LoanReview
          loan={loan()}
          history={fake.history}
          actions={actions}
          names={names}
          onAddToPlan={() => {}}
        />
      )
    }, host)
    const presses: [() => void, string][] = [
      [
        () => {
          all('loan-review-link')[0]!.click()
        },
        'DELETE payments/runs/run-9',
      ],
      [
        () => {
          q('loan-review-found-link')!.click()
        },
        'DELETE payments/runs/run-9',
      ],
      [
        () => {
          all('loan-review-not')[0]!.click()
        },
        'DELETE not-this-loan',
      ],
      [
        () => {
          actions.takeBack('run-a')
        },
        'POST payments',
      ],
      [
        () => {
          actions.takeBackRows([busy.linked[1]!], 'Nov 2026 taken back.')
        },
        'POST payments',
      ],
    ]
    for (const [press, undoes] of presses) {
      press()
      await flush()
      const { also: show, action } = lastToast()[2]!
      const undo = action!
      setLoan(other)
      show?.onClick()
      if (show) expect(window.location.hash).toBe('#loans/21/schedule?show=run-9')
      vi.mocked(apiPost).mockClear()
      vi.mocked(apiDelete).mockClear()
      undo.onClick()
      await flush()
      const sent = [
        ...vi.mocked(apiPost).mock.calls.map(([path, , of]) => [`POST ${path}`, of]),
        ...vi.mocked(apiDelete).mock.calls.map(([path, of]) => [`DELETE ${path}`, of]),
      ]
      expect(sent).toEqual([[undoes.replace(' ', ' /api/loans/21/'), { profileId: 2 }]])
      setLoan(LOAN)
    }
  })
})

describe('many questions', () => {
  const fees = (n: number) =>
    months('2024-07', n).map((d, i) =>
      question('role', [link(800 + i, d, 2.5, { role: 'fee', date: d })])
    )
  const asked = (n: number) => fakeHistory({ ...busy, found: [], questions: fees(n) })

  it('draws the first eight, then the rest at a press, with focus on the ninth', async () => {
    mount(asked(14).history)
    expect(all('loan-review-question')).toHaveLength(8)
    expect(q('loan-review-more')!.textContent).toBe('Show 6 more')
    // What isn't drawn is answered all the same.
    expect(q('loan-review-rest')!.textContent).toBe('Not this loan: all 14 payments')
    q('loan-review-more')!.click()
    await flush()
    expect(all('loan-review-question')).toHaveLength(14)
    expect(q('loan-review-more')).toBeNull()
    expect(document.activeElement).toBe(all('loan-review-question-title')[8])
  })

  it('hides all of them at the press that answers them, drawn or not', async () => {
    vi.mocked(apiPost).mockReturnValue(new Promise(() => {}))
    mount(asked(14).history)
    q('loan-review-rest')!.click()
    await flush()
    expect(all('loan-review-question')).toHaveLength(0)
    expect(q('loan-review-card')).toBeNull()
  })

  it('brings in the next one as one is answered', async () => {
    mount(asked(14).history)
    const ninth = questionDay(8)
    expect(host.textContent).not.toContain(ninth)
    all('loan-review-not')[0]!.click()
    await flush()
    expect(all('loan-review-question')).toHaveLength(8)
    expect(all('loan-review-question')[7]!.textContent).toContain(ninth)
    expect(q('loan-review-more')!.textContent).toBe('Show 5 more')
  })

  it('draws ten without a press', () => {
    mount(asked(10).history)
    expect(all('loan-review-question')).toHaveLength(10)
    expect(q('loan-review-more')).toBeNull()
  })

  /** The day the question at `index` names, as its facts line writes it. */
  const questionDay = (index: number) => formatDate(months('2024-07', 14)[index]!)
})

describe('one press, one read', () => {
  it('reads once after a write, which bumps the counters, and once after a refused one', async () => {
    let reads = 0
    vi.mocked(apiGet).mockImplementation(async (path: string) => {
      if (path === `/api/loans/${String(LOAN.id)}/history`) {
        reads += 1
        return structuredClone(busy)
      }
      return []
    })
    // As the real request does: a write to /api/loans/… bumps `loans`.
    vi.mocked(apiPost).mockImplementation(async () => {
      invalidateEntity('loans')
      return { run_id: 'run-9', linked: 4 }
    })
    vi.mocked(apiDelete).mockImplementation(async () => {
      invalidateEntity('loans')
      return { ok: true }
    })
    dispose = render(() => {
      const history = createLoanHistory(() => LOAN)
      const actions = createReviewActions(() => LOAN, history)
      return (
        <LoanReview
          loan={LOAN}
          history={history}
          actions={actions}
          names={names}
          onAddToPlan={() => {}}
        />
      )
    }, host)
    await settle()
    expect(reads).toBe(1)
    all('loan-review-link')[0]!.click()
    await settle()
    expect(reads).toBe(2)
    lastToast()[2]!.action!.onClick()
    await settle()
    expect(reads).toBe(3)
    vi.mocked(apiPost).mockRejectedValueOnce(
      new ApiError(409, 'That transaction is already linked to a loan.')
    )
    all('loan-review-link')[0]!.click()
    await settle()
    expect(reads).toBe(4)
  })
})

describe('an answered question does not come back while the next press is written', () => {
  it('keeps it hidden until an answer read after its write arrives', async () => {
    const reads: ((p: LoanHistoryProposal) => void)[] = []
    vi.mocked(apiGet).mockImplementation((path: string) => {
      if (path !== `/api/loans/${String(LOAN.id)}/history`) return Promise.resolve([])
      return new Promise((resolve) =>
        reads.push((p) => {
          resolve(structuredClone(p))
        })
      )
    })
    let writeTwo: (value: unknown) => void = () => {}
    vi.mocked(apiPost)
      .mockImplementationOnce(async () => {
        invalidateEntity('loans')
        return { run_id: 'run-1', linked: 4 }
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            writeTwo = (value) => {
              invalidateEntity('loans')
              resolve(value)
            }
          })
      )
    dispose = render(() => {
      const history = createLoanHistory(() => LOAN)
      const actions = createReviewActions(() => LOAN, history)
      return (
        <LoanReview
          loan={LOAN}
          history={history}
          actions={actions}
          names={names}
          onAddToPlan={() => {}}
        />
      )
    }, host)
    await settle()
    reads[0]!(busy)
    await settle()
    const titles = () => all('loan-review-question-title').map((t) => t.textContent)
    expect(titles()).toHaveLength(3)
    all('loan-review-link')[0]!.click()
    await settle()
    // Read 2 began after the first write; the second press is written meanwhile.
    expect(reads).toHaveLength(2)
    all('loan-review-link')[0]!.click()
    await settle()
    reads[1]!(without(busy, [three[0]!.key]))
    await settle()
    expect(titles()).toEqual(['2 payments from Daily account'])
    writeTwo({ run_id: 'run-2', linked: 3 })
    await settle()
    reads[2]!(without(busy, [three[0]!.key, three[1]!.key]))
    await settle()
    expect(titles()).toEqual(['2 payments from Daily account'])
  })
})

describe('the sheet of one month takes back that month', () => {
  const split = [
    row(11, '2025-08-05', 'run-s', { amount: 250, transaction_id: 71 }),
    row(12, '2025-08-05', 'run-s', { amount: 213.2, transaction_id: 72 }),
  ]
  const double = [
    row(13, '2025-09-05', 'run-d', { transaction_id: 73 }),
    row(14, '2025-10-05', 'run-d', { transaction_id: 73 }),
  ]
  const p = proposal({
    linked: [
      ...split,
      ...double,
      row(15, '2025-11-05', 'run-d', { transaction_id: 74 }),
      row(16, '2025-12-05', null),
    ],
  })

  it('takes both parts, and both months of one payment for two, never the bill', () => {
    expect(monthLinks(p, '2025-08-05').map((l) => l.id)).toEqual([11, 12])
    expect(monthLinks(p, '2025-10-05').map((l) => l.id)).toEqual([13, 14])
    expect(monthLinks(p, '2025-12-05')).toEqual([])
    expect(takenBackLine(monthLinks(p, '2025-08-05'))).toBe('Aug 2025 taken back.')
    expect(takenBackLine(monthLinks(p, '2025-09-05'))).toBe('Sep–Oct 2025 taken back.')
  })

  it('has one Take back, which takes the month back by its ids, with Undo', async () => {
    const taken = vi.fn()
    dispose = render(
      () => (
        <LoanPaidSheet
          dueDate="2025-09-05"
          role="installment"
          proposal={p}
          names={names}
          canWrite
          onTakeBack={taken}
          onClose={() => {}}
        />
      ),
      host
    )
    expect(all('loan-paid-take-back').map((b) => b.textContent)).toEqual(['Take back'])
    q('loan-paid-take-back')!.click()
    expect(taken.mock.calls[0]![0].map((l: LinkedPayment) => l.id)).toEqual([13, 14])
    dispose()
    dispose = undefined

    const fake = fakeHistory(p)
    let take: ReturnType<typeof createReviewActions>['takeBackRows'] = () => {}
    dispose = render(() => {
      take = createReviewActions(() => LOAN, fake.history).takeBackRows
      return null
    }, host)
    take(monthLinks(p, '2025-09-05'), 'Sep–Oct 2025 taken back.')
    await flush()
    expect(vi.mocked(apiDelete)).toHaveBeenCalledWith(
      '/api/loans/21/payments',
      { profileId: 2 },
      { payment_ids: [13, 14] }
    )
    const [message, , options] = lastToast()
    expect([message, options?.action?.label]).toEqual(['Sep–Oct 2025 taken back.', 'Undo'])
    options!.action!.onClick()
    await flush()
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith(
      '/api/loans/21/payments',
      {
        links: [
          {
            transaction_id: 73,
            due_date: '2025-09-05',
            role: 'installment',
            amount: PLAN,
            found_by: 'person',
          },
          {
            transaction_id: 73,
            due_date: '2025-10-05',
            role: 'installment',
            amount: PLAN,
            found_by: 'person',
          },
        ],
      },
      { profileId: 2 }
    )
    expect(lastToast()[0]).toBe('2 payments linked again.')
  })
})

describe('Linked says what each run holds', () => {
  it('names the months and payments, a role and its day, or months paid another way', () => {
    expect(runTitle(months('2024-08', 3).map((d, i) => row(20 + i, d, 'r')))).toBe(
      'Aug–Oct 2024 · 3 payments'
    )
    expect(runTitle([row(30, '2026-04-05', 'r')])).toBe('Apr 2026')
    expect(
      runTitle([
        row(31, '2026-02-17', 'r', {
          role: 'extra',
          charge: {
            date: '2026-02-17',
            amount: 1500,
            text: TEXT,
            type: 'expense',
            account_id: 4,
            category_id: null,
          },
        }),
      ])
    ).toBe('Extra payment, 17 Feb 2026')
    expect(
      runTitle(
        ['2024-06-05', '2024-07-05'].map((d, i) =>
          row(40 + i, d, 'r', { transaction_id: null, charge: null })
        )
      )
    ).toBe('Jun–Jul 2024, paid another way')
    expect(runTitle(months('2025-11', 3).map((d, i) => row(50 + i, d, 'r')))).toBe(
      'Nov 2025–Jan 2026 · 3 payments'
    )
  })

  it('counts one payment for two months once, beside its title and in all', () => {
    const [first, second] = months('2025-07', 2)
    const twice = [first!, second!].map((d, i) => row(70 + i, d, 'r1', { transaction_id: 970 }))
    const apart = { transaction_id: null, charge: null }
    const p = proposal({
      linked: [...twice, row(80, '2025-09-05', 'r2'), row(81, '2025-10-05', 'r3', apart)],
    })
    expect(runTitle(twice)).toBe('Jul–Aug 2025 · 1 payment')
    expect(linkedCount(linkedRuns(p))).toBe('3 payments')
    mount(fakeHistory(p).history)
    expect(q('loan-review-runs-open')!.textContent).toBe('Linked 3 payments')
  })

  it('offers Add to the plan beside Take back for one extra payment the plan does not have', () => {
    const extra = (planHasIt: boolean, id: number) =>
      row(id, '2026-02-17', `run-${String(id)}`, {
        role: 'extra',
        add_to_plan: !planHasIt,
        created_at: `2026-12-2${String(id % 10)} 10:00:00`,
        charge: {
          date: '2026-02-17',
          amount: 1500,
          text: TEXT,
          type: 'expense',
          account_id: 4,
          category_id: null,
        },
      })
    const p = proposal({ linked: [extra(false, 61), extra(true, 62)], not_found: [] })
    const fake = fakeHistory(p)
    const { added } = mount(fake.history)
    q('loan-review-runs-open')!.click()
    const runs = all('loan-review-run')
    expect(
      runs.map((r) => words(r.querySelector('[data-test-id="loan-review-run-title"]')))
    ).toEqual(['Extra payment, 17 Feb 2026', 'Extra payment, 17 Feb 2026'])
    expect(runs.map(words)).toEqual([
      'Extra payment, 17 Feb 2026Linked 22 Dec 2026Take back',
      'Extra payment, 17 Feb 2026Linked 21 Dec 2026Add to the planTake back',
    ])
    q('loan-review-run-add')!.click()
    expect(added).toHaveBeenCalledWith(21, { role: 'extra', date: '2026-02-17', amount: 1500 })
    expect(linkedRuns(p).map((r) => r.addToPlan?.role ?? null)).toEqual([null, 'extra'])
  })
})

describe('Pick a payment', () => {
  it('waits while another press is written, as a pick made meanwhile would be lost', async () => {
    let written: (value: unknown) => void = () => {}
    vi.mocked(apiPost).mockImplementationOnce(() => new Promise((resolve) => (written = resolve)))
    mount(fakeHistory(busy).history)
    q('loan-review-missing-open')!.click()
    all('loan-review-outside')[0]!.click()
    await settle()
    const pick = () => all('loan-review-pick')[0]!
    expect(pick().getAttribute('aria-disabled')).toBe('true')
    pick().click()
    expect(q('loan-pick-sheet')).toBeNull()
    written({ run_id: 'run-9', linked: 1 })
    await settle()
    pick().click()
    expect(q('loan-pick-sheet')).not.toBeNull()
  })

  it('says which month and what was due, and tries again when the list does not load', async () => {
    vi.mocked(apiGet)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([
        {
          id: 81,
          date: '2024-06-07',
          type: 'expense',
          description: 'Sample transfer',
          amount: 463.2,
          account_id: 4,
        },
      ])
    dispose = render(
      () => (
        <LoanPickPayment
          loan={LOAN}
          dueDate="2024-06-05"
          expected={PLAN}
          names={names}
          exclude={new Set()}
          onPick={() => {}}
          onClose={() => {}}
        />
      ),
      host
    )
    await settle()
    expect(q('loan-pick-sheet')!.querySelector('h2')!.textContent).toBe('Payment for Jun 2024')
    expect(q('loan-pick-due')!.textContent).toBe('Due 5 Jun 2024 · €463.20')
    expect(q('loan-pick-failed')!.textContent).toContain("didn't load")
    q('loan-pick-retry')!.click()
    await settle()
    expect(all('loan-pick-charge').map((b) => b.textContent)).toEqual([
      expect.stringContaining('Sample transfer'),
    ])
  })
})

describe("the schedule's Paid column", () => {
  it('shows a payment linked to a due date still to come, and the interim interest paid', () => {
    const p = proposal({
      linked: [
        row(71, '2027-01-05', 'run-e', {
          charge: {
            date: '2026-12-21',
            amount: PLAN,
            text: TEXT,
            type: 'expense',
            account_id: 4,
            category_id: null,
          },
        }),
        row(72, '2024-05-20', 'run-i', {
          role: 'interim',
          amount: 61.4,
          charge: {
            date: '2024-05-20',
            amount: 61.4,
            text: TEXT,
            type: 'expense',
            account_id: 4,
            category_id: null,
          },
        }),
      ],
    })
    const cells = paidCells(p, ['2026-12-05', '2027-01-05', '2027-02-05'], '2026-12-22')
    expect(cells.get('2026-12-05')).toEqual({ kind: 'open' })
    expect(cells.get('2027-01-05')).toMatchObject({ kind: 'paid', day: '2026-12-21' })
    expect(cells.get('2027-02-05')).toEqual({ kind: 'later' })
    const interim = interimCell(p, '2024-05-20', '2026-12-22')
    expect(interim).toMatchObject({ kind: 'paid', day: '2024-05-20', amounts: [61.4] })
    const opened = vi.fn()
    const schedule: ScheduleRow = {
      month: 1,
      date: '2024-06-05',
      payment: PLAN,
      principal: PLAN,
      interest: 0,
      balance: 9000,
      rate: 0,
      prepayment: 0,
      note: '',
    } as ScheduleRow
    dispose = render(
      () => (
        <LoanSchedule
          rows={[schedule]}
          loanName="Sample van loan"
          neverPaysOffFrom={null}
          formats={formats}
          interim={{
            from: '2024-05-01',
            to: '2024-05-20',
            days: 19,
            amount: 61.4,
            principal: 9000,
            rate: 4,
          }}
          paid={new Map([['2024-06-05', { kind: 'open' }]])}
          interimPaid={interim}
          onOpenPaid={opened}
        />
      ),
      host
    )
    expect(q('loans-schedule-paid')!.textContent).toBe('No payment linked')
    const cell = q('loans-schedule-interim-paid')!
    expect(cell.textContent).toBe('20 May')
    expect(cell.querySelector('button')!.getAttribute('aria-label')).toBe(
      'Interim interest, paid on 20 May 2024'
    )
    cell.querySelector('button')!.click()
    expect(opened).toHaveBeenCalledWith('2024-05-20', 'interim')
  })
})

describe("the review's names", () => {
  it('reads accounts and categories only once a name is asked for', async () => {
    vi.mocked(apiGet).mockResolvedValue([{ id: 4, name: 'Daily account' }])
    let made: ReviewNames | undefined
    dispose = render(() => {
      made = createNames(
        () => LOAN,
        () => formats
      )
      return null
    }, host)
    await settle()
    expect(vi.mocked(apiGet)).not.toHaveBeenCalled()
    made!.account(4)
    await settle()
    expect(vi.mocked(apiGet).mock.calls.map((c) => c[0])).toEqual([
      '/api/accounts',
      '/api/categories',
    ])
    expect(made!.account(4)).toBe('Daily account')
  })
})

describe('the page keeps its place', () => {
  it('scrolls by what the card coming back above pushed the next row down', () => {
    const at = new Map<HTMLElement, number>()
    const box = (el: HTMLElement, top: number) => {
      at.set(el, top)
      el.getBoundingClientRect = () => ({ top: at.get(el)! }) as DOMRect
    }
    const pressed = document.createElement('button')
    const next = document.createElement('button')
    const fold = document.createElement('button')
    document.body.append(pressed, next, fold)
    box(pressed, 300)
    box(next, 352)
    box(fold, 120)
    const scrolled = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    const settled = landing(pressed, { next, then: () => [fold], keepPlace: true })
    pressed.remove()
    // The row went: the next one took its place. Then the card came back above, 230 px tall.
    at.set(next, 300)
    settled()
    expect(scrolled).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(next)
    at.set(next, 530)
    settled()
    expect(scrolled).toHaveBeenLastCalledWith(0, 230)
    scrolled.mockRestore()
  })
})

describe('Add to the plan fills its form', () => {
  /** What was pressed is on a tab that has gone: the focus goes to the button that adds one here. */
  const shutsOn = (form: string, button: string) => {
    ;[...q(form)!.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click()
    expect(q(form)).toBeNull()
    return vi.waitFor(() => {
      expect(document.activeElement).toBe(q(button))
    })
  }

  it('opens a new fee with its day and amount', async () => {
    const done = vi.fn()
    dispose = render(
      () => (
        <LoanCosts
          loanId={LOAN.id}
          loanName={LOAN.name}
          input={{ principal: 9000, interest_rate: 4, term_months: 36, start_date: '2024-06-05' }}
          policies={[]}
          fees={[]}
          canWrite
          ownerName="Me"
          formats={formats}
          today="2026-12-22"
          prefill={{ date: '2025-03-14', amount: 18.5 }}
          onPrefilled={done}
        />
      ),
      host
    )
    expect(valueOf(q('loans-fee-date')!)).toBe('2025-03-14')
    expect((q('loans-fee-amount') as HTMLInputElement).value).toBe('18.50')
    expect(done).toHaveBeenCalled()
    await shutsOn('loans-fee-form', 'loans-fee-add')
  })

  for (const followsBank of [false, true]) {
    it(`opens a new extra payment with its amount and its day, ${followsBank ? 'which counts' : 'which says the payment it went with'}`, async () => {
      const done = vi.fn()
      dispose = render(
        () => (
          <LoanExtras
            loanId={LOAN.id}
            loanName={LOAN.name}
            termMonths={36}
            startDate="2024-06-05"
            baseRate={4}
            extras={[]}
            ratePeriods={[]}
            lastMonth={36}
            nextMonth={31}
            canWrite
            ownerName="Me"
            followsBank={followsBank}
            formats={formats}
            prefill={{ date: '2025-02-17', amount: 1500 }}
            onPrefilled={done}
            onDelete={async () => {}}
            onEditRates={() => {}}
          />
        ),
        host
      )
      expect((q('loans-extra-amount') as HTMLInputElement).value).toBe('1,500')
      expect(valueOf(q('loans-extra-paid-on')!)).toBe('2025-02-17')
      expect(q('loans-extra-paid-on-hint')!.textContent).toBe(
        followsBank
          ? 'After payment 9 (5 Feb 2025): 12 days of interest on it go with the next installment.'
          : 'Goes with payment 9, due 5 Feb 2025.'
      )
      expect(done).toHaveBeenCalled()
      await shutsOn('loans-extra-form', 'loans-extra-add')
    })
  }
})
