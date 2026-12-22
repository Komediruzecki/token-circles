import { describe, expect, it } from 'vitest'
import { addDays } from '../../../../shared/calendarMonths'
import { auditLoan, LOAN_TEXT } from '../../../../shared/contract/loanHistoryFixture'
import { learnIdentity, marksOf } from '../../../../shared/loanHistory/identity'
import { proposeLoanHistory } from '../../../../shared/loanHistory/match'
import type { Truth } from '../../../../shared/contract/loanHistoryFixture'
import type { HistoryCharge, LoanPaymentRecord } from '../../../../shared/loanHistory/types'
import type { LoanInput } from '../../../../shared/loanSchedule'

// The matcher on the ways real histories differ from the bank's latest text (review of #937): the
// bank writes the month, a reference changes, a sheet kept before the bank import has its own
// words, a category, two entries a month, an older account, transfers, falling installments, a
// plan whose day moved, a late payment. Each case counts what is found, asked and not found, and
// what is wrong. Built on the audit's test loan, on a fixed clock. Invented bank, texts, amounts.

const TODAY = '2026-12-21'
const L = auditLoan(TODAY)

type Charge = HistoryCharge & { truth: Truth }

const months = (c: Charge) => ('months' in c.truth ? c.truth.months : [])
const base: Charge[] = L.charges.map((c, i) => ({
  id: i + 1,
  date: c.date,
  type: c.type,
  description: c.description,
  amount: c.amount,
  account_id: 7,
  truth: c.truth,
}))
const byMonth = new Map(L.due.map((r) => [r.month, r]))
const dueMonth = new Map(L.due.map((r) => [r.date, r.month]))

interface Run {
  loan?: LoanInput
  charges?: Charge[]
  /** How many of the latest one-installment expenses the bill links. */
  linked?: number
  loanPayments?: Omit<LoanPaymentRecord, 'profile_id' | 'loan_id' | 'found_by' | 'created_at'>[]
  billDay?: number
  catchAll?: number[]
}

function run({
  loan = L.entered.exact,
  charges = base,
  linked = 1,
  loanPayments = [],
  billDay = 5,
  catchAll = [],
}: Run = {}) {
  const singles = charges
    .filter((c) => months(c).length === 1 && c.type === 'expense')
    .sort((a, b) => a.date.localeCompare(b.date))
  const seeds = singles.slice(-linked)
  const p = proposeLoanHistory({
    loan: { id: 1, ...loan },
    today: TODAY,
    charges,
    loanPayments,
    billPayments: loanPayments.length
      ? []
      : seeds.map((c, i) => ({
          id: i + 1,
          occurrence: c.date,
          paid_date: c.date,
          transaction_id: c.id,
          amount: c.amount,
        })),
    decisions: [],
    billDay,
    catchAllCategories: catchAll,
  })
  const byId = new Map(charges.map((c) => [c.id, c]))
  const wrong = (l: { transaction_id: number; due_date: string; role: string }) => {
    const c = byId.get(l.transaction_id)!
    if (l.role !== 'installment') return !('other' in c.truth && c.truth.other === l.role)
    const m = dueMonth.get(l.due_date)
    return m !== undefined && !months(c).includes(m)
  }
  return {
    p,
    wrongFound: p.found.filter(wrong),
    wrongAsked: p.questions.flatMap((q) => q.links).filter(wrong),
  }
}

/** Case 0's counts: the audit loan with its latest installment linked. */
const CASE_0 = { due: 43, linked: 1, found: 37, asked: 5, not_found: 0 }

describe('the payee as the bank writes it', () => {
  it('learns from both of two linked payments, not either', () => {
    const charge = (id: number, description: string): HistoryCharge => ({
      id,
      date: '2026-01-05',
      type: 'expense',
      description,
      amount: 10,
    })
    const seeds = [charge(1, 'BANKA KREDIT 4471 ALFA'), charge(2, 'BANKA KREDIT 4471 BETA')]
    const others = [
      charge(3, 'BANKA KREDIT 4471 ALFA'),
      charge(4, 'BANKA KREDIT 4471 BETA'),
      charge(5, 'BANKA KREDIT 4471'),
    ]
    const marks = new Map([...seeds, ...others].map((c) => [c.id, marksOf(c)]))
    const identity = learnIdentity(seeds, marks, null)
    expect([...identity.core].sort()).toEqual(['4471', 'banka', 'kredit'])
    expect(identity.identityOf(others[2]!, marks.get(5)!)).toBe('full')
  })

  it('leaves month names out of the marks, in Croatian, English and German', () => {
    const marks = (description: string) => [
      ...marksOf({ id: 1, date: '2026-01-05', type: 'expense', description, amount: 1 }),
    ]
    expect(marks('RATA KREDITA siječanj')).toEqual(['rata', 'kredita'])
    expect(marks('RATA KREDITA za studenoga')).toEqual(['rata', 'kredita', 'za'])
    expect(marks('LOAN PAYMENT Sept')).toEqual(['loan', 'payment'])
    expect(marks('KREDIT RATE März')).toEqual(['kredit', 'rate'])
  })

  const HR = [
    'siječanj',
    'veljača',
    'ožujak',
    'travanj',
    'svibanj',
    'lipanj',
    'srpanj',
    'kolovoz',
    'rujan',
    'listopad',
    'studeni',
    'prosinac',
  ]
  const monthly = base.map((c) =>
    months(c).length
      ? { ...c, description: `${LOAN_TEXT} ${HR[Number(c.date.slice(5, 7)) - 1]}` }
      : c
  )
  for (const linked of [1, 2, 3]) {
    it(`finds the payments when the bank writes the month, ${linked} linked`, () => {
      const { p, wrongFound, wrongAsked } = run({ charges: monthly, linked })
      expect(p.counts).toMatchObject({ due: 43, not_found: 0, asked: 5 })
      expect(p.counts.found).toBe(CASE_0.found + 1 - linked)
      expect([wrongFound, wrongAsked]).toEqual([[], []])
    })
  }

  it('finds the payments when a reference changes every month', () => {
    const ref = base.map((c, i) =>
      months(c).length ? { ...c, description: `${LOAN_TEXT} REF${100000 + i * 37}` } : c
    )
    for (const linked of [1, 2]) {
      const { p, wrongFound } = run({ charges: ref, linked })
      expect(p.counts).toMatchObject({ due: 43, not_found: 0 })
      expect(p.counts.found).toBe(CASE_0.found + 1 - linked)
      expect(wrongFound).toEqual([])
    }
  })
})

describe('links that follow the plan', () => {
  const singles = base.filter((c) => months(c).length === 1 && c.type === 'expense').slice(0, 30)
  const rows = singles.map((c, i) => ({
    id: i + 1,
    transaction_id: c.id,
    due_date: byMonth.get(months(c)[0]!)!.date,
    role: 'installment' as const,
    amount: c.amount,
    run_id: 'r1',
  }))

  it("keeps its linked payments when the loan's day moves after linking", () => {
    const before = run({ loanPayments: rows })
    const moved = run({
      loan: { ...L.entered.exact, start_date: `${L.firstDue.slice(0, 8)}01` },
      loanPayments: rows,
      billDay: 1,
    })
    expect(moved.p.counts.linked).toBe(before.p.counts.linked)
    expect(moved.p.counts.not_found).toBe(0)
    const first = moved.p.linked.find((l) => l.id === 1)!
    expect(first.stored_due_date).toBe(rows[0]!.due_date)
    expect(first.due_date).toBe(`${rows[0]!.due_date.slice(0, 8)}01`)
  })
})
