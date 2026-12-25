/**
 * The review of a loan's payments: each sentence in English, and no plain word left in the test
 * language. What a press does is held by loanReview.test.tsx. Invented names and amounts.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  byId,
  click,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  settle,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setProfiles } from '../../../core/appStore'
import { toasts } from '../../../core/toastStore'
import { formatsFor } from '../loanCopy'
import { createLoanHistory } from '../loanHistoryApi'
import { LoanPaidSheet } from '../LoanPaidSheet'
import LoanReview, { createNames } from '../LoanReview'
import { linkedRuns, panelLine, questionFacts, questionTitle, takenBackLine } from '../loanReview'
import { createReviewActions } from '../loanReviewActions'
import type {
  LinkedPayment,
  LoanHistoryProposal,
  LoanPaymentRole,
  MatchQuestion,
  ProposedLink,
  QuestionKind,
} from '../../../../../shared/loanHistory/types'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const LOAN = { id: 12, profile_id: 1, name: 'Car loan' }
const ACCOUNTS = [
  { id: 3, profile_id: 1, name: 'Joint' },
  { id: 7, profile_id: 1, name: 'Everyday' },
]
const CATEGORIES = [{ id: 9, profile_id: 1, name: 'Housing' }]

const link = (
  id: number,
  due: string,
  amount: number,
  {
    role = 'installment',
    ...charge
  }: Partial<ProposedLink['charge']> & { role?: LoanPaymentRole } = {}
): ProposedLink => ({
  transaction_id: id,
  due_date: due,
  role,
  amount,
  charge: {
    date: due,
    amount,
    text: 'BANK-TEXT',
    type: 'expense',
    account_id: 7,
    category_id: 9,
    ...charge,
  },
})
/** The fifth of each month from `from` on. */
const months = (from: string, n: number) =>
  Array.from({ length: n }, (_, i) => {
    const at = new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1 + i, 5))
    return at.toISOString().slice(0, 10)
  })
const each = (n: number, extra: Parameters<typeof link>[3] = {}, amount = 812.35) =>
  months('2024-01-05', n).map((day, i) => link(100 + i, day, amount, extra))

function question(
  kind: QuestionKind,
  links: ProposedLink[],
  extra: Partial<MatchQuestion> = {}
): MatchQuestion {
  const days = [...new Set(links.map((l) => l.due_date))].sort()
  const totals = days.map((day) =>
    links.filter((l) => l.due_date === day).reduce((sum, l) => sum + l.amount, 0)
  )
  return {
    key: `${kind}:${days[0] ?? ''}`,
    tier: 'C',
    kind,
    links,
    amount: new Set(totals).size === 1 ? totals[0] : null,
    amount_min: Math.min(...totals),
    amount_max: Math.max(...totals),
    expected: 812.35,
    from: days[0] ?? '2024-01-05',
    to: days.at(-1) ?? '2024-01-05',
    months: days.length,
    texts: ['BANK-TEXT'],
    add_to_plan: false,
    ...extra,
  }
}

const linked = (id: number, due: string, extra: Partial<LinkedPayment> = {}): LinkedPayment => ({
  source: 'loan',
  id,
  transaction_id: id,
  due_date: due,
  stored_due_date: due,
  role: 'installment',
  amount: 812.35,
  charge: { ...link(id, due, 812.35).charge },
  run_id: `r${String(id)}`,
  created_at: '2026-12-22 09:30:00',
  add_to_plan: false,
  ...extra,
})

const history = (extra: Partial<LoanHistoryProposal> = {}): LoanHistoryProposal => ({
  loan_id: LOAN.id,
  today: '2026-12-22',
  due: months('2024-06-05', 31).map((due_date, i) => ({
    due_date,
    month: i + 1,
    expected: 812.35,
    before_history: false,
  })),
  next: { due_date: '2027-01-05', expected: 812.35 },
  linked: [],
  found: [],
  questions: [],
  not_found: [],
  counts: { due: 31, linked: 0, found: 0, asked: 0, not_found: 0 },
  ...extra,
})

const CHEAPER = question('amount', each(2, {}, 348))
const FEE = question('role', [link(950, '2024-09-16', 20, { role: 'fee' })], {
  tier: 'D',
  expected: null,
  add_to_plan: true,
})
const BEFORE = ['2024-04-05', '2024-05-05']
/** One of everything the card and what is folded under it can say. */
const FULL = history({
  due: [
    ...BEFORE.map((due_date) => ({ due_date, month: null, expected: null, before_history: true })),
    ...history().due,
  ],
  questions: [CHEAPER, FEE],
  found: [link(1000, '2025-01-05', 812.35), link(1001, '2025-02-05', 812.35)],
  linked: [
    linked(1, '2026-12-05'),
    linked(2, '2026-11-05', { role: 'extra', due_date: '2026-11-20', add_to_plan: true }),
    linked(3, '2026-10-05', { transaction_id: null, charge: null }),
  ],
  not_found: [...BEFORE, '2024-07-05'],
  counts: { due: 31, linked: 10, found: 2, asked: 3, not_found: 1 },
})
const NEAR = [
  {
    id: 70,
    date: '2024-07-09',
    type: 'expense',
    amount: 812.35,
    currency: 'EUR',
    description: '',
    beneficiary: '',
    payor: '',
    account_id: 7,
    category_id: 9,
  },
]

const namesRead = () =>
  createNames(
    () => LOAN,
    () => formatsFor('EUR')
  )

const scene = (
  name: string,
  proposal: Answer,
  act: () => Promise<unknown> = async () => {},
  says: Readonly<Record<string, Answer>> = {}
): Scene => [
  name,
  {
    'GET /api/loans/12/history': proposal,
    'GET /api/accounts': ACCOUNTS,
    'GET /api/categories': CATEGORIES,
    'POST /api/loans/12/payments': { run_id: 'new', linked: 1 },
    ...says,
  },
  async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    Element.prototype.scrollIntoView = () => {}
    const flat = { id: 1, name: 'Flat', is_owner: true }
    setProfiles([flat] as never)
    setCurrentProfile(flat as never)
    await draw(() => {
      const read = createLoanHistory(() => LOAN)
      const names = namesRead()
      return (
        <LoanReview
          loan={LOAN}
          history={read}
          actions={createReviewActions(() => LOAN, read)}
          names={names}
          onAddToPlan={() => {}}
        />
      )
    })
    await act()
  },
]
/** The payment a Paid cell opens. */
const sheet = (name: string, role: LoanPaymentRole, rows: LinkedPayment[]): Scene => [
  name,
  { 'GET /api/accounts': ACCOUNTS, 'GET /api/categories': CATEGORIES },
  async () => {
    await draw(() => {
      const names = namesRead()
      return (
        <LoanPaidSheet
          dueDate="2026-12-05"
          role={role}
          proposal={history({ linked: rows })}
          names={names}
          canWrite={true}
          onTakeBack={() => {}}
          onClose={() => {}}
        />
      )
    })
  },
]

/** One thing after the other. */
const then =
  (...acts: readonly (() => Promise<unknown>)[]) =>
  async () => {
    for (const act of acts) await act()
  }
const on =
  (id: string, at = 0) =>
  () =>
    press(id, at)
/** The other action of the toast on the screen. */
const undo = async () => {
  toasts().at(-1)?.action?.onClick()
  await settle()
}
const openAll = then(
  on('loan-review-question-open'),
  on('loan-review-found-open'),
  on('loan-review-missing-open'),
  on('loan-review-runs-open')
)
const pick = then(on('loan-review-missing-open'), on('loan-review-pick'))
const NEARBY = 'GET /api/transactions?startDate=2024-06-05&endDate=2024-08-05&limit=500'
const LINK = 'POST /api/loans/12/payments'
const NOT = 'POST /api/loans/12/not-this-loan'

/** One payment taken back from the page, which its server does not do. */
const notTakenBack: Scene = [
  'a payment not taken back',
  { 'GET /api/loans/12/history': FULL, 'DELETE /api/loans/12/payments': 'breaks' },
  async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await draw(() => {
      const { takeBackRows } = createReviewActions(
        () => LOAN,
        createLoanHistory(() => LOAN)
      )
      const rows = [{ id: 1, role: 'installment' } as LinkedPayment]
      return (
        <button
          data-test-id="take-back"
          onClick={() => {
            takeBackRows(rows, takenBackLine(rows))
          }}
        />
      )
    })
    await press('take-back')
  },
]

const SCENES: readonly Scene[] = [
  notTakenBack,
  scene('everything there is to answer', FULL, openAll),
  scene(
    'payments of two years',
    history({
      found: months('2025-01-05', 13).map((day, i) => link(1000 + i, day, 812.35)),
      not_found: months('2024-06-05', 13),
    }),
    then(on('loan-review-found-open'), on('loan-review-missing-open'))
  ),
  scene('one question, nothing else', history({ questions: [CHEAPER] })),
  scene('payments of the plan alone', history({ found: [link(5, '2024-06-05', 812.35)] })),
  scene(
    'more questions than are shown',
    history({
      questions: months('2024-06-05', 11).map((day, i) =>
        question('amount', [link(200 + i, day, 348)], { key: `amount:${day}` })
      ),
    })
  ),
  scene(
    'one more payment of the plan',
    history({
      found: [link(5, '2024-06-05', 812.35)],
      counts: { due: 31, linked: 1, found: 1, asked: 0, not_found: 0 },
    })
  ),
  scene('payments that did not load', 'breaks'),
  scene('a question linked', FULL, on('loan-review-link')),
  scene('a fee linked', FULL, on('loan-review-link', 1)),
  scene('a link undone', FULL, then(on('loan-review-link'), undo)),
  scene(
    'the link of one payment undone',
    history({ questions: [question('amount', each(1, {}, 348))] }),
    then(on('loan-review-link'), undo)
  ),
  scene('a link not undone', FULL, then(on('loan-review-link'), undo), {
    'DELETE /api/loans/12/payments/runs/new': 'breaks',
  }),
  scene('a question not linked', FULL, on('loan-review-link'), { [LINK]: 'breaks' }),
  scene('the found linked', FULL, on('loan-review-found-link')),
  scene('the found not linked', FULL, on('loan-review-found-link'), { [LINK]: 'breaks' }),
  scene('a payment left out', FULL, on('loan-review-not', 1)),
  scene('a payment left out, undone', FULL, then(on('loan-review-not', 1), undo)),
  scene('all left out', FULL, on('loan-review-rest')),
  scene('all left out, undone', FULL, then(on('loan-review-rest'), undo)),
  scene('payments not left out', FULL, on('loan-review-not'), { [NOT]: 'breaks' }),
  scene(
    'a month paid another way',
    FULL,
    then(on('loan-review-missing-open'), on('loan-review-outside'))
  ),
  scene(
    'months paid another way',
    FULL,
    then(on('loan-review-missing-open'), on('loan-review-before-outside'))
  ),
  scene(
    'a month not marked',
    FULL,
    then(on('loan-review-missing-open'), on('loan-review-outside')),
    { [LINK]: 'breaks' }
  ),
  scene('a run taken back', FULL, then(on('loan-review-runs-open'), on('loan-review-take-back'))),
  scene(
    'a run taken back, undone',
    FULL,
    then(on('loan-review-runs-open'), on('loan-review-take-back'), undo)
  ),
  scene(
    'a run not taken back',
    FULL,
    then(on('loan-review-runs-open'), on('loan-review-take-back')),
    { 'DELETE /api/loans/12/payments/runs/r3': 'breaks' }
  ),
  scene('a payment to pick, read', FULL, pick, { [NEARBY]: 'waits' }),
  scene('a payment to pick, not read', FULL, pick, { [NEARBY]: 'breaks' }),
  scene('a payment to pick, none', FULL, pick, { [NEARBY]: [] }),
  scene('a payment to pick', FULL, pick, { [NEARBY]: NEAR }),
  scene('a payment to pick from many', FULL, pick, {
    [NEARBY]: Array.from({ length: 14 }, (_, i) => ({ ...NEAR[0], id: 70 + i })),
  }),
  scene(
    'one month before the first transaction',
    history({ due: FULL.due, not_found: BEFORE.slice(0, 1) }),
    on('loan-review-missing-open')
  ),
  scene(
    'a question of two years, opened',
    history({ questions: [question('amount', each(13, {}, 348))] }),
    on('loan-review-question-open')
  ),
  scene(
    'a payment picked, not linked',
    FULL,
    then(pick, () => click('[data-test-id="loan-pick-charge"]')),
    { [NEARBY]: NEAR, [LINK]: 'breaks' }
  ),
  scene(
    'a run of two taken back',
    history({
      linked: [
        linked(1, '2026-12-05', { run_id: 'both' }),
        linked(2, '2026-11-05', { run_id: 'both' }),
      ],
    }),
    then(on('loan-review-runs-open'), on('loan-review-take-back'))
  ),
  sheet('a payment opened', 'installment', [
    linked(1, '2026-12-05', { charge: { ...link(1, '2026-12-05', 812.35, { text: '' }).charge } }),
    linked(2, '2026-12-05', { transaction_id: null, charge: null }),
    linked(3, '2026-12-05', { source: 'bill', run_id: null, created_at: null }),
  ]),
  sheet('interim interest opened', 'interim', [linked(1, '2026-12-05', { role: 'interim' })]),
]
const THEIRS = ['BANK-TEXT', 'Joint', 'Everyday', 'Housing']

setTheStage({ now: new Date(2026, 11, 22, 12) })

const names = {
  money: formatsFor('EUR').money,
  account: (id: number | null) => (id === 3 ? 'Joint' : null),
  category: (id: number | null) => (id === 9 ? 'Housing' : null),
}
const parts = (perMonth: number, n: number) =>
  question(
    'sum',
    months('2024-01-05', n).flatMap((day, i) =>
      Array.from({ length: perMonth }, (_, k) => link(100 * i + k, day, 200))
    )
  )
const late = (date: string) => question('unplaced', [link(1, '2025-11-05', 812.35, { date })])

describe('what a question is called', () => {
  it.each<[MatchQuestion, string]>([
    [parts(1, 1), 'One month in one part'],
    [parts(1, 2), '2 months in one part'],
    [parts(2, 1), 'One month in two parts'],
    [parts(2, 2), '2 months in two parts'],
    [parts(3, 1), 'One month in three parts'],
    [parts(3, 2), '2 months in three parts'],
    [parts(4, 1), 'One month in 4 parts'],
    [parts(4, 2), '2 months in 4 parts'],
    [question('schedule-only', each(1)), 'One payment to BANK-TEXT'],
    [question('schedule-only', each(2, { text: ' ' })), '2 payments to No description'],
    [question('amount', each(1)), 'One payment of €812.35'],
    [question('amount', each(2)), '2 payments of €812.35'],
    [
      question('amount', [link(1, '2024-01-05', 1), link(2, '2024-02-05', 2)]),
      '2 payments of €1.00 to €2.00',
    ],
    [
      question('amount', each(1), { amount: null, amount_min: 1, amount_max: 2 }),
      'One payment of €1.00 to €2.00',
    ],
    [question('account', each(1, { account_id: 3 })), 'One payment from Joint'],
    [question('account', each(2, { account_id: 3 })), '2 payments from Joint'],
    [question('account', each(1)), 'One payment from another account'],
    [question('account', each(2)), '2 payments from another account'],
    [question('transfer', each(1)), 'One payment kept as a transfer'],
    [question('transfer', each(2)), '2 payments kept as transfers'],
    [question('category', each(1)), 'One payment in Housing'],
    [question('category', each(2)), '2 payments in Housing'],
    [question('category', each(1, { category_id: null })), "One payment in the loan's category"],
    [question('category', each(2, { category_id: null })), "2 payments in the loan's category"],
    [question('double', each(2)), 'One payment for two months'],
    [question('unplaced', []), 'Paid on another day'],
    [late('2025-11-05'), 'Paid on the due date'],
    [late('2025-11-06'), 'Paid 1 day late'],
    [late('2025-11-07'), 'Paid 2 days late'],
    [late('2025-11-04'), 'Paid 1 day early'],
    [late('2025-11-03'), 'Paid 2 days early'],
  ])('%#', (q, title) => {
    expect(questionTitle(q, names)).toBe(title)
  })

  it.each<[MatchQuestion, string]>([
    [question('schedule-only', each(1)), 'Jan 2024 · €812.35'],
    [question('schedule-only', each(3)), 'Jan–Mar 2024 · €812.35 a month'],
    [
      question('amount', [link(1, '2024-01-05', 1), link(2, '2024-02-05', 2)], { expected: null }),
      'Jan–Feb 2024 · €1.00 to €2.00 a month',
    ],
    [
      question('amount', [link(1, '2024-01-05', 1), link(2, '2024-02-05', 2)]),
      'Jan–Feb 2024 · €1.00 to €2.00, plan €812.35',
    ],
    [question('role', [link(1, '2024-09-16', 20)]), '16 Sep 2024 · €20.00, plan €812.35'],
    [question('double', each(2)), 'Jan 2024 and Feb 2024 · €812.35'],
    [question('double', each(2), { links: [] }), 'Jan 2024 and Feb 2024 · €812.35'],
    [late('2025-11-06'), '6 Nov 2025, due 5 Nov 2025 · €812.35'],
  ])('and when it was, for how much: %#', (q, facts) => {
    expect(questionFacts(q, names)).toBe(facts)
  })
})

describe('what is linked', () => {
  it('counts one payment as one', () => {
    const counts = { due: 1, linked: 0, found: 0, asked: 0, not_found: 0 }
    expect(panelLine(history({ counts }))).toBe('0 of 1 payment linked')
    expect(
      panelLine(history({ counts: { ...counts, linked: 1 }, linked: [linked(1, '2026-12-05')] }))
    ).toBe('1 of 1 payment linked · last on 5 Dec 2026')
  })

  it('names each run', () => {
    const run = (run_id: string) => ({ run_id })
    const proposal = history({
      linked: [
        linked(1, '2026-12-05', run('a')),
        linked(2, '2026-10-05', run('b')),
        linked(3, '2026-11-05', run('b')),
        linked(4, '2026-09-05', { ...run('c'), transaction_id: null, charge: null }),
        linked(5, '2026-08-05', { ...run('d'), role: 'fee' }),
        linked(6, '2026-07-05', { ...run('e'), role: 'payout' }),
        linked(7, '2026-07-06', { ...run('e'), role: 'payout' }),
      ],
    })
    expect(linkedRuns(proposal).map((r) => r.title)).toEqual([
      'Money paid out, 5 Jul 2026 · 2 payments',
      'Fee, 5 Aug 2026',
      'Sep 2026, paid another way',
      'Oct–Nov 2026 · 2 payments',
      'Dec 2026',
    ])
  })
})

describe('what a month gave back', () => {
  it.each<[LoanPaymentRole, string]>([
    ['extra', 'Extra payment taken back.'],
    ['fee', 'Fee taken back.'],
    ['interim', 'Interim interest taken back.'],
    ['insurance', 'Insurance taken back.'],
    ['payout', 'Money paid out taken back.'],
  ])('%s', (role, line) => {
    expect(takenBackLine([linked(1, '2026-12-05', { role })])).toBe(line)
  })

  it('names the months of installments', () => {
    expect(takenBackLine([linked(1, '2026-12-05')])).toBe('Dec 2026 taken back.')
    expect(takenBackLine([linked(1, '2026-12-05'), linked(2, '2026-11-05')])).toBe(
      'Nov–Dec 2026 taken back.'
    )
    expect(takenBackLine([])).toBe('Taken back.')
  })
})

/** Every text of the card, in order. */
const says = async (name: string) => {
  await play(SCENES, name)
  return words()
}
/** What the toast says, and what it offers. */
const toast = async (name: string) => {
  await play(SCENES, name)
  const last = toasts().at(-1)!
  return [last.message, last.also?.label, last.action?.label]
}

describe('the review, in English', () => {
  it('says everything there is to answer', async () => {
    expect(await says('everything there is to answer')).toMatchInlineSnapshot(`
      [
        "Payments so far",
        "10 of 31 linked",
        "2 payments of €348.00",
        "The payments of 2 payments of €348.00",
        "Jan–Feb 2024 · €348.00, plan €812.35",
        "BANK-TEXT",
        "Link 2 payments",
        "Not this loan",
        "5 Jan 2024",
        "BANK-TEXT · Everyday",
        "€348.00",
        "5 Feb 2024",
        "BANK-TEXT · Everyday",
        "€348.00",
        "Fee",
        "The payments of Fee",
        "16 Sep 2024 · €20.00",
        "BANK-TEXT",
        "Link it",
        "Not this loan",
        "2 more payments match the plan",
        "The 2 more payments match the plan",
        "Link 2 payments",
        "5 Jan 2025",
        "BANK-TEXT · Everyday",
        "€812.35",
        "Due 5 Jan 2025",
        "Not this loan",
        "5 Feb 2025",
        "BANK-TEXT · Everyday",
        "€812.35",
        "Due 5 Feb 2025",
        "Not this loan",
        "Not this loan: all 5 payments",
        "No payment found",
        "3 months",
        "Apr 2024 to May 2024, before your first transaction",
        "Paid another way",
        "Jul 2024",
        "Paid another way",
        "Pick a payment",
        "Linked",
        "3 payments",
        "Oct 2026, paid another way",
        "Linked 22 Dec 2026",
        "Show",
        "Take back",
        "Extra payment, 5 Nov 2026",
        "Linked 22 Dec 2026",
        "Add to the plan",
        "Take back",
        "Dec 2026",
        "Linked 22 Dec 2026",
        "Show",
        "Take back",
      ]
    `)
  })

  it('says each other state of the card', async () => {
    expect(await says('one question, nothing else')).toMatchInlineSnapshot(`
      [
        "Payments so far",
        "0 of 31 linked",
        "2 payments of €348.00",
        "The payments of 2 payments of €348.00",
        "Jan–Feb 2024 · €348.00, plan €812.35",
        "BANK-TEXT",
        "Link 2 payments",
        "Not this loan",
      ]
    `)
  })

  it('says one payment of the plan', async () => {
    expect(await says('payments of the plan alone')).toMatchInlineSnapshot(`
      [
        "Payments so far",
        "0 of 31 linked",
        "1 payment matches the plan",
        "The 1 payment matches the plan",
        "Link it",
        "Not this loan",
      ]
    `)
  })

  it('counts a year of them', async () => {
    await play(SCENES, 'payments of two years')
    const years = [...document.querySelectorAll('[data-test-id$="-year"]')]
    expect(years.map((year) => words(year))).toEqual([
      ['2025', '12 payments'],
      ['2026', '1 payment'],
      ['2024', '7 months'],
      ['2025', '6 months'],
    ])
  })

  it('says one more of the plan', async () => {
    const said = await says('one more payment of the plan')
    expect(said).toContain('1 more payment matches the plan')
    expect(said).toContain('The 1 more payment matches the plan')
  })

  it('says how many questions wait', async () => {
    expect((await says('more questions than are shown')).at(-1)).toBe(
      'Not this loan: all 11 payments'
    )
    expect(byId('loan-review-more').textContent).toBe('Show 3 more')
  })

  it('says that nothing loaded', async () => {
    expect(await says('payments that did not load')).toEqual([
      "The loan's payments didn't load.",
      'Try again',
    ])
  })

  it.each([
    ['a question linked', ['Linked 2 payments.', 'Show', 'Undo']],
    ['a fee linked', ['Linked 1 payment.', 'Show', 'Add to the plan']],
    ['a link undone', ['Unlinked 2 payments.', undefined, undefined]],
    ['a link not undone', ["Couldn't undo that. Try again.", undefined, undefined]],
    ['a question not linked', ["Couldn't link the payments. Try again.", undefined, undefined]],
    ['the found linked', ['Linked 2 payments.', 'Show', 'Undo']],
    ['the found not linked', ["Couldn't link the payments. Try again.", undefined, undefined]],
    ['a payment left out', ['Left out: not this loan.', undefined, 'Undo']],
    ['a payment left out, undone', ['Back in the review.', undefined, undefined]],
    ['all left out', ['Left out 5 payments: not this loan.', undefined, 'Undo']],
    ['all left out, undone', ['5 back in the review.', undefined, undefined]],
    ['payments not left out', ["Couldn't leave them out. Try again.", undefined, undefined]],
    ['a month paid another way', ['Jul 2024 paid another way.', 'Show', 'Undo']],
    ['months paid another way', ['2 months paid another way.', 'Show', 'Undo']],
    [
      'a month not marked',
      ["Couldn't mark it as paid another way. Try again.", undefined, undefined],
    ],
    ['a run taken back', ['Took back 1 payment.', undefined, 'Undo']],
    ['a run taken back, undone', ['1 payment linked again.', undefined, undefined]],
    ['a run of two taken back', ['Took back 2 payments.', undefined, 'Undo']],
    ['a payment not taken back', ["Couldn't take it back. Try again.", undefined, undefined]],
    ['a run not taken back', ["Couldn't take them back. Try again.", undefined, undefined]],
    [
      'a payment picked, not linked',
      ["Couldn't link the payment. Try again.", undefined, undefined],
    ],
  ])('says it in the corner: %s', async (name, said) => {
    expect(await toast(name)).toEqual(said)
  })

  it('says what there is to pick from', async () => {
    const dialog = async (name: string) => {
      await play(SCENES, name)
      return words(one('[role="dialog"]'))
    }
    expect(await dialog('a payment to pick')).toMatchInlineSnapshot(`
      [
        "Payment for Jul 2024",
        "Due 5 Jul 2024 · €812.35",
        "Close Pick a payment",
        "9 Jul",
        "No description",
        "Everyday",
        "€812.35",
      ]
    `)
  })

  it.each([
    ['a payment to pick, read', 'Reading the payments near 5 Jul 2024…'],
    ['a payment to pick, not read', "The payments near 5 Jul 2024 didn't load."],
    ['a payment to pick, none', 'No payment between 5 Jun 2024 and 5 Aug 2024.'],
  ])('says so: %s', async (name, line) => {
    await play(SCENES, name)
    expect(words(one('[role="dialog"]'))).toContain(line)
  })

  it('says what a month was paid with', async () => {
    await play(SCENES, 'a payment opened')
    expect(words(byId('loan-paid-sheet'))).toMatchInlineSnapshot(`
      [
        "Due 5 Dec 2026",
        "Close the payment",
        "Paid",
        "5 Dec 2026",
        "Amount",
        "€812.35",
        "Text",
        "No description",
        "Account",
        "Everyday",
        "Open transaction",
        "Paid",
        "Another way",
        "Amount",
        "€812.35",
        "Paid",
        "5 Dec 2026",
        "Amount",
        "€812.35",
        "Text",
        "BANK-TEXT",
        "Account",
        "Everyday",
        "Linked",
        "On the loan's bill",
        "Open transaction",
        "Take back",
      ]
    `)
  })

  it('says it of interim interest', async () => {
    await play(SCENES, 'interim interest opened')
    expect(words(byId('loan-paid-sheet'))[0]).toBe('Interim interest, 5 Dec 2026')
  })

  it('links the payment picked', async () => {
    await play(SCENES, 'a payment to pick')
    await click('[role="dialog"] li button')
    expect(toasts().at(-1)?.message).toBe('Linked to Jul 2024.')
  })
})

noPlainWordIsLeft(SCENES, THEIRS)

describe('the smaller words around them', () => {
  it.each([
    ['a payment to pick, not read', 'Try again'],
    ['a payment to pick from many', 'Show 2 more'],
    ['one month before the first transaction', 'Apr 2024, before your first transaction'],
    ['a question of two years, opened', '12 payments'],
    ['a question of two years, opened', '1 payment'],
  ])('%s: %s', async (scene, text) => {
    await play(SCENES, scene)
    // The sheet to pick from is on the body.
    expect(words(document.body)).toContain(text)
  })

  it.each([
    ['a link undone', 'Unlinked 2 payments.'],
    ['the link of one payment undone', 'Unlinked it.'],
  ])('%s says so', async (scene, message) => {
    await play(SCENES, scene)
    expect(toasts().map((each) => each.message)).toContain(message)
  })
})
