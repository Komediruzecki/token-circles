import { describe, expect, it } from 'vitest'
import { addDays } from '../../../../shared/calendarMonths'
import { auditLoan, LOAN_TEXT } from '../../../../shared/contract/loanHistoryFixture'
import { learnIdentity, marksOf } from '../../../../shared/loanHistory/identity'
import { proposeLoanHistory } from '../../../../shared/loanHistory/match'
import type { Truth } from '../../../../shared/contract/loanHistoryFixture'
import type { HistoryCharge, LoanHistoryProposal } from '../../../../shared/loanHistory/types'
import type { LoanInput } from '../../../../shared/loanSchedule'

// The matcher on a sheet kept before the bank import (review of #937 for 6.1.0): the first 17
// months as two entries each in the person's own words, filed under the loan's category, the rest
// as the bank wrote them. Small entries of the category beside them, an entry repeated late, a
// month in other parts, another loan before this one was paid out, and the plan's extra payment
// and premium paid in other words. Built on the audit's test loan, on a fixed clock. Invented
// texts and amounts.

const TODAY = '2026-12-21'
const L = auditLoan(TODAY)
const CAT = 9
const N = 17

type Charge = HistoryCharge & { truth: Truth }

const months = (c: Charge) => ('months' in c.truth ? c.truth.months : [])
const base: Charge[] = L.charges.map((c, i) => ({
  id: i + 1,
  date: c.date,
  type: c.type,
  description: c.description,
  amount: c.amount,
  account_id: 7,
  category_id: 'months' in c.truth && c.truth.months.length ? CAT : 1,
  truth: c.truth,
}))
const byMonth = new Map(L.due.map((r) => [r.month, r]))
const later = base.filter((c) => !months(c).length || months(c).every((m) => m > N))

let nextId = 5000
const entry = (
  date: string,
  description: string,
  amount: number,
  month: number | null,
  extra: Partial<Charge> = {}
): Charge => ({
  id: nextId++,
  date,
  type: 'expense',
  description,
  amount: Math.round(amount * 100) / 100,
  account_id: 7,
  category_id: CAT,
  truth: { months: month === null ? [] : [month] },
  ...extra,
})
/** The sheet's two entries a month, a little under the plan together. */
const pairs = (skip: number[] = []) =>
  L.due
    .filter((r) => r.month <= N && !skip.includes(r.month))
    .flatMap((r) => [
      entry(addDays(r.date, -5), 'Kuca dio 1', r.payment * 0.538, r.month),
      entry(r.date, 'Kuca dio 2', r.payment * 0.44, r.month),
    ])
const on = (month: number, days = 0) => addDays(byMonth.get(month)!.date, days)
const planOf = (month: number) => byMonth.get(month)!.payment

/** The proposal with the latest `seeds` bank payments linked on the bill, and its mistakes. */
function propose(
  charges: Charge[],
  {
    loan = {},
    seeds = 10,
    loanPayments = [],
  }: {
    loan?: Partial<LoanInput> & Record<string, unknown>
    seeds?: number
    loanPayments?: Parameters<typeof proposeLoanHistory>[0]['loanPayments']
  } = {}
) {
  const linked = charges
    .filter((c) => months(c).length === 1 && c.description === LOAN_TEXT)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-seeds)
  const input = {
    loan: { id: 1, ...L.entered.exact, ...loan },
    today: TODAY,
    charges,
    loanPayments,
    billPayments: linked.map((c, i) => ({
      id: i + 1,
      occurrence: c.date,
      paid_date: c.date,
      transaction_id: c.id,
      amount: c.amount,
    })),
    decisions: [],
    payeePattern: null,
    billDay: 5,
  }
  const p = proposeLoanHistory(input)
  const byId = new Map(charges.map((c) => [c.id, c]))
  const links = p.questions.flatMap((q) => q.links).filter((l) => l.role === 'installment')
  // Judged by the plan's own month numbers: a plan due on another day has other dates.
  const planMonth = new Map(p.due.map((d) => [d.due_date, d.month]))
  const wrong = links.filter(
    (l) => !months(byId.get(l.transaction_id)!).includes(planMonth.get(l.due_date) ?? -1)
  )
  const leftOut = charges.filter(
    (c) => c.id >= 5000 && months(c).length && !links.some((l) => l.transaction_id === c.id)
  )
  return { p, input, wrong, leftOut }
}

/** Every link found or asked about, as "transaction|due date|role", with how. */
const how = (p: LoanHistoryProposal) =>
  new Map([
    ...p.found.map((l) => [`${l.transaction_id}|${l.due_date}|${l.role}`, 'found'] as const),
    ...p.questions.flatMap((q) =>
      q.links.map((l) => [`${l.transaction_id}|${l.due_date}|${l.role}`, 'asked'] as const)
    ),
  ])

describe('the payee, learned per text', () => {
  it('keeps a core for each group of linked payments that share their words', () => {
    const charge = (id: number, description: string): HistoryCharge => ({
      id,
      date: '2026-01-05',
      type: 'expense',
      description,
      amount: 10,
    })
    const bank = [1, 2].map((id) => charge(id, 'BANKA KREDIT 4471'))
    const sheet = [3, 4, 5, 6, 7].map((id) => charge(id, `Kuca dio ${id % 2}`))
    const others = [charge(8, 'BANKA KREDIT 4471'), charge(9, 'Kuca dio 1'), charge(10, 'BANKA')]
    const all = [...bank, ...sheet, ...others]
    const marks = new Map(all.map((c) => [c.id, marksOf(c)]))
    const identity = learnIdentity([...bank, ...sheet], marks, null)
    expect(identity.cores.map((core) => [...core].sort())).toEqual([
      ['4471', 'banka', 'kredit'],
      ['dio', 'kuca'],
    ])
    // Five sheet entries do not outvote two bank payments.
    expect(identity.identityOf(others[0]!, marks.get(8)!)).toBe('full')
    expect(identity.identityOf(others[1]!, marks.get(9)!)).toBe('full')
    expect(identity.identityOf(others[2]!, marks.get(10)!)).not.toBe('full')
  })

  for (const seeds of [10, 3]) {
    it(`finds and asks the same after the sheet's pairs are linked, ${seeds} bank payments linked`, () => {
      const { p, input } = propose([...later, ...pairs()], { seeds })
      const sum = p.questions.find((q) => q.kind === 'sum')!
      expect(sum.months).toBe(N)
      const accepted = new Set(sum.links.map((l) => `${l.transaction_id}|${l.due_date}|${l.role}`))
      const after = proposeLoanHistory({
        ...input,
        loanPayments: sum.links.map((l, i) => ({
          id: i + 1,
          transaction_id: l.transaction_id,
          due_date: l.due_date,
          role: l.role,
          amount: l.amount,
          run_id: 'r1',
        })),
      })
      const before = [...how(p)].filter(([key]) => !accepted.has(key))
      expect(before.length).toBeGreaterThan(0)
      expect(before.filter(([key, was]) => how(after).get(key) !== was)).toEqual([])
      expect(after.counts).toMatchObject({
        linked: seeds + N,
        found: p.counts.found,
        not_found: 0,
      })
    })
  }

  it('learns nothing from one payment the person picked in other words', () => {
    // Ten bank payments on the bill, and month 30 paid by a transfer the person picked.
    const month = 30
    const own = base.find((c) => months(c).length === 1 && months(c)[0] === month)!
    const picked = entry(on(month, 2), 'Sample transfer to savings', planOf(month), month, {
      category_id: 1,
    })
    const groceries = [3, 9, 15].map((m) =>
      entry(on(m, 4), 'Sample groceries', 41.3, null, { category_id: 1 })
    )
    const { p } = propose([...base.filter((c) => c !== own), picked, ...groceries], {
      loanPayments: [
        {
          id: 1,
          transaction_id: picked.id,
          due_date: byMonth.get(month)!.date,
          role: 'installment',
          amount: picked.amount,
          run_id: 'r1',
        },
      ],
    })
    const ids = new Set(groceries.map((c) => c.id))
    expect(p.questions.filter((q) => q.links.some((l) => ids.has(l.transaction_id)))).toEqual([])
    expect(p.found.some((l) => ids.has(l.transaction_id))).toBe(false)
    expect(p.counts.due).toBe(L.due.length)
  })

  it('answered in any order, every other answer stays as it was', () => {
    for (const charges of [base, [...later, ...pairs()]]) {
      const { p, input } = propose(charges, { seeds: 3 })
      for (const links of [p.found, ...p.questions.map((q) => q.links)]) {
        const accepted = new Set(links.map((l) => `${l.transaction_id}|${l.due_date}|${l.role}`))
        const after = how(
          proposeLoanHistory({
            ...input,
            loanPayments: links.map((l, i) => ({
              id: i + 1,
              transaction_id: l.transaction_id,
              due_date: l.due_date,
              role: l.role,
              amount: l.amount,
              run_id: 'r1',
            })),
          })
        )
        const changed = [...how(p)].filter(
          ([key, was]) => !accepted.has(key) && after.get(key) !== was
        )
        expect(changed).toEqual([])
      }
    }
  })
})

describe('the parts that repeat decide', () => {
  it('pairs the plain sheet month by month', () => {
    const { p, wrong, leftOut } = propose([...later, ...pairs()])
    expect([wrong, leftOut]).toEqual([[], []])
    expect(p.questions.filter((q) => q.kind === 'sum').map((q) => q.months)).toEqual([N])
  })

  it('leaves out a small entry of the category that brings a month closer to the plan', () => {
    const one = [entry(on(1), 'Kuca sitno', planOf(1) * 0.027, null)]
    const three = [
      ...one,
      entry(on(5, 2), 'Kuca sitno', planOf(5) * 0.02, null),
      entry(on(9, 3), 'Kuca sitno', planOf(9) * 0.024, null),
    ]
    for (const small of [one, three]) {
      const { p, wrong, leftOut } = propose([...later, ...pairs(), ...small])
      expect([wrong, leftOut]).toEqual([[], []])
      expect(p.questions.some((q) => q.kind === 'category')).toBe(false)
    }
  })

  it("takes the entries on the run's usual days, not one of the same text 13 days later", () => {
    const late = entry(on(10, 13), 'Kuca dio 1', planOf(10) * 0.543, null)
    const { p, wrong, leftOut } = propose([...later, ...pairs(), late])
    expect([wrong, leftOut]).toEqual([[], []])
    expect(p.questions.flatMap((q) => q.links).some((l) => l.transaction_id === late.id)).toBe(
      false
    )
  })

  it('asks about a month in other parts as the pair, never one half', () => {
    const { p, wrong, leftOut } = propose([
      ...later,
      ...pairs([N]),
      entry(on(N), 'Kuca ostatak', planOf(N) * 0.587, N),
      entry(on(N), 'Kuca razlika', planOf(N) * 0.39, N),
      entry(on(N), 'Kuca sitno', planOf(N) * 0.027, null),
      entry(on(N), 'Kuca taksa', planOf(N) * 0.006, null),
    ])
    expect([wrong, leftOut]).toEqual([[], []])
    expect(p.questions.some((q) => q.kind === 'category')).toBe(false)
  })

  /** Two entries in each month up to `upTo`: on the due date and 25 days after it. */
  const within = (upTo: number) =>
    L.due
      .filter((r) => r.month <= upTo)
      .flatMap((r) => [
        entry(r.date, 'Kuca dio 2', r.payment * 0.44, r.month),
        entry(addDays(r.date, 25), 'Kuca dio 1', r.payment * 0.538, r.month),
      ])

  it('pairs entries on the due date and at the end of its month with that month', () => {
    const { p, wrong, leftOut } = propose([...later, ...within(N)])
    expect([wrong, leftOut]).toEqual([[], []])
    expect(p.questions.filter((q) => q.kind === 'sum').map((q) => q.months)).toEqual([N])
  })

  it('pairs them so when the month after the run is in other parts', () => {
    const { wrong, leftOut } = propose([
      ...later,
      ...within(N - 1),
      entry(on(N), 'Kuca ostatak', planOf(N) * 0.587, N),
      entry(on(N), 'Kuca razlika', planOf(N) * 0.39, N),
    ])
    expect([wrong, leftOut]).toEqual([[], []])
  })

  it('pairs them so when the plan is due on the 1st, February included', () => {
    const start = `${L.entered.exact.start_date.slice(0, 8)}01`
    const { p, wrong, leftOut } = propose([...later, ...within(N)], {
      loan: { start_date: start },
    })
    // Its due dates are on the 1st, the entries 4 and 29 days after.
    expect(p.due.some((d) => d.due_date === start)).toBe(true)
    expect([wrong, leftOut]).toEqual([[], []])
  })

  it('pairs a sheet of three entries a month', () => {
    const threes = L.due
      .filter((r) => r.month <= N)
      .flatMap((r) => [
        entry(addDays(r.date, -4), 'Kuca glavnica', r.payment * 0.5, r.month),
        entry(addDays(r.date, -4), 'Kuca kamata', r.payment * 0.3, r.month),
        entry(r.date, 'Kuca naknada', r.payment * 0.18, r.month),
      ])
    const { p, wrong, leftOut } = propose([...later, ...threes])
    expect([wrong, leftOut]).toEqual([[], []])
    expect(p.questions.filter((q) => q.kind === 'sum').map((q) => q.months)).toEqual([N])
  })

  it('counts a month paid by the bank inside a run of the sheet as no gap', () => {
    // Months 1 to 5 in three entries each, but month 3 as the bank wrote it.
    const sheet = L.due
      .filter((r) => r.month <= 5 && r.month !== 3)
      .flatMap((r) => [
        entry(addDays(r.date, -4), 'Kuca glavnica', r.payment * 0.5, r.month),
        entry(addDays(r.date, -4), 'Kuca kamata', r.payment * 0.3, r.month),
        entry(r.date, 'Kuca naknada', r.payment * 0.18, r.month),
      ])
    const bank = base.filter((c) => months(c).length && months(c).every((m) => m > 5 || m === 3))
    const rest = base.filter((c) => !months(c).length)
    const { p, wrong, leftOut } = propose([...rest, ...bank, ...sheet])
    expect([wrong, leftOut]).toEqual([[], []])
    expect(p.found.some((l) => l.due_date === byMonth.get(3)!.date)).toBe(true)
  })

  it('never offers a part alone while another of the category completes it', () => {
    // One bank month in two entries of the category, with no run of parts beside it.
    const month = 30
    const own = base.find((c) => months(c).length === 1 && months(c)[0] === month)!
    const { p, wrong, leftOut } = propose([
      ...base.filter((c) => c !== own),
      entry(on(month), 'Kuca ostatak', planOf(month) * 0.587, month),
      entry(on(month, 1), 'Kuca razlika', planOf(month) * 0.39, month),
    ])
    expect([wrong, leftOut]).toEqual([[], []])
    const asked = p.questions.filter((q) => q.from === on(month))
    expect(asked.map((q) => [q.kind, q.links.length])).toEqual([['sum', 2]])
  })
})

describe('nothing from before the loan', () => {
  const otherLoan = [900, 880, 820].map((n) =>
    entry(addDays(L.due[0]!.date, -n), 'TEST-A RATA 77', planOf(1) * 0.155, null, {
      category_id: 3,
    })
  )

  it('asks nothing about another loan with the same words, paid before this one was paid out', () => {
    const { p, wrong, leftOut } = propose([...later, ...pairs(), ...otherLoan])
    expect([wrong, leftOut]).toEqual([[], []])
    const ids = new Set(otherLoan.map((c) => c.id))
    expect(p.questions.filter((q) => q.links.some((l) => ids.has(l.transaction_id)))).toEqual([])
  })

  it("asks nothing about charges in the bank's own words from before the payout", () => {
    const before = [700, 400].map((n) =>
      entry(addDays(L.due[0]!.date, -n), LOAN_TEXT, planOf(1) * 0.155, null, { category_id: 1 })
    )
    const { p } = propose([...base, ...before])
    const ids = new Set(before.map((c) => c.id))
    expect(p.questions.filter((q) => q.links.some((l) => ids.has(l.transaction_id)))).toEqual([])
    expect(p.counts.due).toBe(L.due.length)
  })

  it('without a payout date, offers no fee from before the loan started in only some of its words', () => {
    const { p } = propose([...base, ...otherLoan], { loan: { payout_date: null } })
    const ids = new Set(otherLoan.map((c) => c.id))
    expect(p.questions.filter((q) => q.links.some((l) => ids.has(l.transaction_id)))).toEqual([])
  })

  it("adds no due date before the plan's first when the loan has a payout date", () => {
    const payout = String(L.bank.payout_date)
    const early = entry(addDays(payout, -3), LOAN_TEXT, planOf(1), null, { category_id: 1 })
    const { p } = propose([...base, early])
    expect(p.due[0]!.due_date).toBe(L.due[0]!.date)
    expect(p.counts.due).toBe(L.due.length)
  })
})

describe("the plan's one-off items in other words", () => {
  const extra = (L.entered.exact.prepayments ?? [])[0]!
  const ownExtra = new Set(
    base.filter((c) => 'other' in c.truth && c.truth.other === 'extra').map((c) => c.id)
  )
  const transfer = (amount = extra.amount) =>
    entry(String(extra.paid_on), 'Prijenos na racun', amount, null, {
      type: 'transfer',
      category_id: null,
    })

  it('offers a charge of another payee for the extra payment, to the cent, that day', () => {
    const paid = transfer()
    const { p } = propose([...later.filter((c) => !ownExtra.has(c.id)), ...pairs(), paid])
    const offered = p.questions.filter((q) => q.links.some((l) => l.transaction_id === paid.id))
    expect(offered.map((q) => [q.tier, q.kind, q.links[0]!.role])).toEqual([['D', 'role', 'extra']])
    expect(p.found.some((l) => l.transaction_id === paid.id)).toBe(false)
  })

  it('offers none when two charges there have the amount', () => {
    const [a, b] = [transfer(), transfer()]
    const { p } = propose([...later.filter((c) => !ownExtra.has(c.id)), ...pairs(), a, b])
    const ids = new Set([a.id, b.id])
    expect(p.questions.filter((q) => q.links.some((l) => ids.has(l.transaction_id)))).toEqual([])
  })

  it('offers the premium paid 39 days before the policy renews, in other words', () => {
    const policy = {
      id: 1,
      name: 'Polica',
      yearly_amount: 131.27,
      renewal_date: `2024${L.due[0]!.date.slice(4, 8)}20`,
      until_loan_end: 1,
    }
    const premiums = [2025, 2026].map((year) =>
      entry(addDays(`${year}${policy.renewal_date.slice(4)}`, -39), 'Osiguranje kuce', 131.27, null)
    )
    const { p } = propose([...later, ...pairs(), ...premiums], { loan: { insurances: [policy] } })
    const offered = p.questions.flatMap((q) => q.links).filter((l) => l.role === 'insurance')
    expect(offered.map((l) => l.transaction_id).sort()).toEqual(premiums.map((c) => c.id).sort())
  })
})
