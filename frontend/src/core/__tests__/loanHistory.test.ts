import { describe, expect, it } from 'vitest'
import { auditLoan, LOAN_TEXT, monthsOf } from '../../../../shared/contract/loanHistoryFixture'
import {
  amountFits,
  chargeAmountOf,
  proposeLoanHistory,
} from '../../../../shared/loanHistory/match'
import type { Truth } from '../../../../shared/contract/loanHistoryFixture'
import type {
  HistoryCharge,
  LoanHistoryProposal,
  ProposedLink,
} from '../../../../shared/loanHistory/types'

// The matcher on the approved design's test loan (audit 6.0.1, section 6): a bank-exact loan with
// two rate changes, an extra payment, a split, a double, a late and a transfer payment, beside a
// rent of a similar amount and a second loan at the same bank, entered in each of the four ways.
// Every installment is found or asked about, and nothing found or suggested is wrong. Fixed
// clocks, on the 21st as the audit ran it, on the 31st and on the 1st. Invented bank and amounts.

const WAYS = ['exact', 'today rate', 'first rate', 'from balance'] as const

function setUp(today: string, day = 5) {
  const loan = auditLoan(today, day)
  const truths = new Map<number, Truth>()
  const charges: HistoryCharge[] = loan.charges.map((c, i) => {
    truths.set(i + 1, c.truth)
    return {
      id: i + 1,
      date: c.date,
      type: c.type,
      description: c.description,
      amount: c.amount,
      account_id: 7,
    }
  })
  // The bill links the latest installment, as binding a loan to its payment does today.
  const latest = loan.due[loan.due.length - 1]!
  const seed = charges.find(
    (c) => c.description === LOAN_TEXT && monthsOf(truths.get(c.id)!).includes(latest.month)
  )!
  const dueOfMonth = new Map(loan.due.map((row) => [row.month, row.date]))
  return { loan, truths, charges, seed, dueOfMonth }
}

function propose(today: string, way: (typeof WAYS)[number], day = 5) {
  const s = setUp(today, day)
  const proposal = proposeLoanHistory({
    loan: { id: 1, ...s.loan.entered[way] },
    today,
    charges: s.charges,
    loanPayments: [],
    billPayments: [
      {
        id: 1,
        occurrence: s.seed.date,
        paid_date: s.seed.date,
        transaction_id: s.seed.id,
        amount: s.seed.amount,
      },
    ],
    decisions: [],
    billDay: day,
  })
  return { ...s, proposal }
}

/** Whether a link pairs its charge with what the charge really paid. */
function right(
  link: ProposedLink,
  truths: Map<number, Truth>,
  dueOfMonth: Map<number, string>
): boolean {
  const truth = truths.get(link.transaction_id)!
  if ('other' in truth) return truth.other === link.role
  return (
    link.role === 'installment' && truth.months.some((m) => dueOfMonth.get(m) === link.due_date)
  )
}

function covered(
  p: LoanHistoryProposal,
  truths: Map<number, Truth>,
  dueOfMonth: Map<number, string>
) {
  const months = new Set<number>()
  const links = [...p.found, ...p.questions.flatMap((q) => q.links)]
  for (const link of links) {
    if (!right(link, truths, dueOfMonth)) continue
    for (const [m, date] of dueOfMonth) if (date === link.due_date) months.add(m)
  }
  for (const l of p.linked)
    for (const [m, date] of dueOfMonth) if (date === l.due_date) months.add(m)
  return months
}

describe('proposeLoanHistory on the audit loan', () => {
  for (const today of ['2026-12-21', '2026-12-31', '2027-01-01']) {
    for (const way of WAYS) {
      it(`${way}, on ${today}: every installment found or asked about, nothing wrong`, () => {
        const { proposal, truths, dueOfMonth } = propose(today, way)
        const wrongFound = proposal.found.filter((l) => !right(l, truths, dueOfMonth))
        expect(wrongFound).toEqual([])
        const wrongAsked = proposal.questions.flatMap((q) =>
          q.links.filter((l) => !right(l, truths, dueOfMonth)).map((l) => ({ kind: q.kind, ...l }))
        )
        expect(wrongAsked).toEqual([])
        const months = covered(proposal, truths, dueOfMonth)
        expect([...dueOfMonth.keys()].filter((m) => !months.has(m))).toEqual([])
        expect(proposal.counts.due).toBe(43)
        expect(proposal.not_found).toEqual([])
      })
    }
  }

  it('exact: ticks the 38 one-to-one installments and asks about the other 5', () => {
    const { proposal } = propose('2026-12-21', 'exact')
    // 43 due: the latest is the bill's, 37 more are ticked; the split, the double (two
    // installments), the late one and the transfer are asked.
    expect(proposal.counts).toMatchObject({ due: 43, linked: 1, found: 37, asked: 5, not_found: 0 })
    const kinds = proposal.questions.map((q) => q.kind).sort()
    expect(kinds).toEqual(['amount', 'double', 'role', 'role', 'split', 'transfer'])
    const extra = proposal.questions.find((q) => q.links[0]!.role === 'extra')!
    expect(extra).toMatchObject({ tier: 'D', add_to_plan: false, amount: 2000 })
    const fee = proposal.questions.find((q) => q.links[0]!.role === 'fee')!
    expect(fee).toMatchObject({ tier: 'D', add_to_plan: true, amount: 20 })
  })

  it("today's rate only: ticks nothing the plan does not have, and asks in runs", () => {
    const { proposal } = propose('2026-12-21', 'today rate')
    const runs = proposal.questions.filter((q) => q.kind === 'amount')
    expect(runs.length).toBeGreaterThan(0)
    expect(runs[0]!.tier).toBe('B')
    expect(runs[0]!.amount_min).toBeLessThanOrEqual(340.57)
    expect(runs[0]!.amount_max).toBeGreaterThanOrEqual(340.57)
    expect(Math.max(...runs.map((q) => q.months))).toBeGreaterThan(10)
    expect(proposal.questions.some((q) => q.kind === 'schedule-only')).toBe(false)
  })

  it("from today's balance: the months before the plan are due too, on the loan's day", () => {
    const { proposal, loan } = propose('2026-12-21', 'from balance')
    expect(proposal.due[0]).toMatchObject({ due_date: loan.firstDue, month: null, expected: null })
    expect(proposal.found).toEqual([])
  })

  it('holds a loan due on the 31st, across short months', () => {
    // First due on 31 July 2023: its plan runs through every short month.
    for (const today of ['2027-01-31', '2027-02-01']) {
      for (const way of WAYS) {
        const { proposal, truths, dueOfMonth, loan } = propose(today, way, 31)
        expect(loan.firstDue).toBe('2023-07-31')
        expect([...dueOfMonth.values()]).toContain('2024-02-29')
        expect(proposal.found.filter((l) => !right(l, truths, dueOfMonth))).toEqual([])
        const months = covered(proposal, truths, dueOfMonth)
        expect([...dueOfMonth.keys()].filter((m) => !months.has(m))).toEqual([])
      }
    }
  })

  it('offers nothing the person said is not this loan', () => {
    const s = setUp('2026-12-21')
    const first = s.charges.find((c) => c.description === LOAN_TEXT)!
    const proposal = proposeLoanHistory({
      loan: { id: 1, ...s.loan.entered.exact },
      today: '2026-12-21',
      charges: s.charges,
      loanPayments: [],
      billPayments: [
        {
          id: 1,
          occurrence: s.seed.date,
          paid_date: s.seed.date,
          transaction_id: s.seed.id,
          amount: s.seed.amount,
        },
      ],
      decisions: [first.id],
    })
    const offered = [...proposal.found, ...proposal.questions.flatMap((q) => q.links)]
    expect(offered.some((l) => l.transaction_id === first.id)).toBe(false)
    expect(proposal.not_found).toEqual([s.loan.firstDue])
  })

  it('with nothing linked and no payee words, only asks', () => {
    const s = setUp('2026-12-21')
    const proposal = proposeLoanHistory({
      loan: { id: 1, ...s.loan.entered.exact },
      today: '2026-12-21',
      charges: s.charges,
      loanPayments: [],
      billPayments: [],
      decisions: [],
    })
    expect(proposal.found).toEqual([])
    // Tier C, and the plan's own extra payment in any words, to the cent (tier D).
    expect(proposal.questions.filter((q) => q.tier !== 'C').map((q) => [q.tier, q.kind])).toEqual([
      ['D', 'role'],
    ])
    expect(proposal.questions.find((q) => q.tier === 'D')!.links[0]!.role).toBe('extra')
  })
})

describe('amounts', () => {
  it('to the cent for a bank-exact loan, within 1% for others', () => {
    expect(amountFits(340.57, 340.57, '2025-01-05', { bank: true, kuna: false })).toBe(true)
    expect(amountFits(340.56, 340.57, '2025-01-05', { bank: true, kuna: false })).toBe(false)
    expect(amountFits(337.17, 340.57, '2025-01-05', { bank: false, kuna: false })).toBe(true)
    expect(amountFits(337.16, 340.57, '2025-01-05', { bank: false, kuna: false })).toBe(false)
  })

  it('within 3% for kuna before the euro, converted at 7.53450', () => {
    const kuna = chargeAmountOf({
      id: 1,
      date: '2022-11-05',
      type: 'expense',
      amount: -2566.03,
      currency: 'HRK',
    })
    // In cents: 2,566.03 kuna is 340.57 euros.
    expect(Math.round(kuna * 100)).toBe(34057)
    expect(amountFits(330.4, 340.57, '2022-11-05', { bank: true, kuna: true })).toBe(true)
    expect(amountFits(330.3, 340.57, '2022-11-05', { bank: true, kuna: true })).toBe(false)
    // From the euro on, a kuna charge is read as any other.
    expect(amountFits(330.4, 340.57, '2023-01-05', { bank: true, kuna: true })).toBe(false)
  })
})
