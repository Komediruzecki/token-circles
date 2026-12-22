import { describe, expect, it } from 'vitest'
import { addDays } from '../../../../shared/calendarMonths'
import { auditLoan, LOAN_TEXT } from '../../../../shared/contract/loanHistoryFixture'
import { learnIdentity, marksOf } from '../../../../shared/loanHistory/identity'
import { proposeLoanHistory } from '../../../../shared/loanHistory/match'
import { amortizeLoan, followsBank } from '../../../../shared/loanSchedule'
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

const cut = byMonth.get(33)!.date
/** The loan's charges before month 33 changed by `f`, as a sheet or an older account had them. */
const before33 = (f: (c: Charge) => Charge, charges = base) =>
  charges.map((c) => (months(c).length && c.date < cut ? f(c) : c))
/** Every charge filed: the loan's under 42, the rent under 9, the other loan under 8. */
const filed = base.map((c) => ({
  ...c,
  category_id: months(c).length ? 42 : 'other' in c.truth && c.truth.other === 'rent' ? 9 : 8,
}))
const NOT_COUNTED = new Set(['split', 'double', 'role'])
const counted = (p: ReturnType<typeof run>['p']) =>
  p.questions.filter((q) => !NOT_COUNTED.has(q.kind))

describe('older payments in other words', () => {
  it('asks once about another text that fits the plan, and never ticks it', () => {
    for (const linked of [3, 10]) {
      const { p, wrongFound, wrongAsked } = run({
        charges: before33((c) => ({ ...c, description: 'Rata za auto' })),
        linked,
      })
      expect(p.counts.not_found).toBe(0)
      const texts = p.questions.filter((q) => q.kind === 'schedule-only')
      expect(texts).toHaveLength(1)
      expect(texts[0]).toMatchObject({ tier: 'C', texts: ['Rata za auto'] })
      expect(texts[0]!.months).toBeGreaterThanOrEqual(28)
      expect(p.found.some((l) => l.charge.text === 'Rata za auto')).toBe(false)
      expect([wrongFound, wrongAsked]).toEqual([[], []])
    }
  })

  // Entered without the bank's own rules, so an amount within 1% of the plan fits it.
  const near: LoanInput = {
    principal: 25000,
    interest_rate: 3.9,
    start_date: L.firstDue,
    term_months: 84,
  }
  const dueOf = new Map(
    amortizeLoan(near).rows.map((r) => [r.month, { date: r.date, amount: r.payment }] as const)
  )
  /** One entry in words of its own, on month `month`'s due date and `off` times its installment. */
  const other = (id: number, month: number, off: number, description: string): Charge => ({
    id,
    date: dueOf.get(month)!.date,
    type: 'expense',
    description,
    amount: Math.round(dueOf.get(month)!.amount * off * 100) / 100,
    account_id: 7,
    truth: { other: 'rent' },
  })
  const oneOff = (p: ReturnType<typeof run>['p']) =>
    p.questions.filter((q) => q.kind === 'schedule-only').flatMap((q) => q.texts)

  it('leaves a lone entry that only comes near the installment alone', () => {
    expect(followsBank(near)).toBe(false)
    const lone = [other(9001, 9, 1.009, 'Struja'), other(9002, 21, 0.992, 'Restoran')]
    const { p } = run({ loan: near, charges: lone, linked: 0 })
    expect(p.questions).toEqual([])
    expect(p.counts.asked).toBe(0)
    // Twice is still chance; three due dates are not.
    const twice = [...lone, other(9003, 24, 1.008, 'Restoran')]
    expect(oneOff(run({ loan: near, charges: twice, linked: 0 }).p)).toEqual([])
    const often = [...twice, other(9004, 30, 0.995, 'Restoran')]
    expect(oneOff(run({ loan: near, charges: often, linked: 0 }).p)).toContain('Restoran')
  })

  it('asks about a lone entry that is the installment to the cent', () => {
    const lone = [other(9001, 9, 1, 'Uplata'), other(9002, 21, 0.992, 'Restoran')]
    expect(oneOff(run({ loan: near, charges: lone, linked: 0 }).p)).toEqual(['Uplata'])
  })

  it("asks about the linked payments' category near a due date, never ticks it", () => {
    // Another text and 3% under the plan: only the category says it is the loan's.
    const sheet = before33(
      (c) => ({ ...c, description: 'Uplata banci', amount: Math.round(c.amount * 97) / 100 }),
      filed
    )
    const { p, wrongFound } = run({ charges: sheet, linked: 10 })
    const asked = p.questions.filter((q) => q.kind === 'category')
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.every((q) => q.tier === 'C')).toBe(true)
    expect(p.found.some((l) => l.charge.text === 'Uplata banci')).toBe(false)
    expect(p.counts.not_found).toBeLessThanOrEqual(2)
    expect(wrongFound).toEqual([])
    // A catch-all category says nothing.
    expect(
      run({ charges: sheet, linked: 10, catchAll: [42] }).p.questions.some(
        (q) => q.kind === 'category'
      )
    ).toBe(false)
    // Nor do two linked payments.
    expect(run({ charges: sheet, linked: 2 }).p.questions.some((q) => q.kind === 'category')).toBe(
      false
    )
  })

  it('asks once about two entries a month in the category, a little under the plan', () => {
    const parts: Charge[] = []
    let id = 5000
    for (const r of L.due.filter((r) => r.month <= 17)) {
      parts.push(
        {
          id: id++,
          date: addDays(r.date, -5),
          type: 'expense',
          description: 'Kuca dio 1',
          amount: Math.round(r.payment * 53.8) / 100,
          account_id: 7,
          category_id: 42,
          truth: { months: [r.month] },
        },
        {
          id: id++,
          date: r.date,
          type: 'expense',
          description: 'Kuca dio 2',
          amount: Math.round(r.payment * 44.4) / 100,
          account_id: 7,
          category_id: 42,
          truth: { months: [r.month] },
        }
      )
    }
    const charges = [
      ...filed.filter((c) => !months(c).length || months(c).some((m) => m > 17)),
      ...parts,
    ]
    const { p, wrongFound, wrongAsked } = run({ charges, linked: 10 })
    const sums = p.questions.filter((q) => q.kind === 'sum')
    expect(sums).toHaveLength(1)
    expect(sums[0]).toMatchObject({ tier: 'C', months: 17, texts: ['Kuca dio 1', 'Kuca dio 2'] })
    expect(p.counts.not_found).toBe(0)
    expect([wrongFound, wrongAsked]).toEqual([[], []])
  })

  it('asks about two entries on one day that add up to the installment to the cent, from any payee', () => {
    const charges: Charge[] = []
    for (const c of base) {
      if (!(months(c).length === 1 && c.type === 'expense' && c.date < cut && months(c)[0]! > 10)) {
        charges.push(c)
        continue
      }
      const first = Math.round(c.amount * 60) / 100
      charges.push(
        { ...c, description: 'Glavnica', amount: first },
        {
          ...c,
          id: c.id + 10000,
          description: 'Kamata',
          amount: Math.round((c.amount - first) * 100) / 100,
        }
      )
    }
    const { p, wrongFound, wrongAsked } = run({ charges, linked: 10 })
    expect(p.questions.filter((q) => q.kind === 'sum').length).toBeLessThanOrEqual(2)
    expect(p.counts.not_found).toBeLessThanOrEqual(1)
    expect([wrongFound, wrongAsked]).toEqual([[], []])
  })
})

describe('one question per group', () => {
  it('asks about an older account, transfers and falling installments in four questions or fewer', () => {
    const older = run({ charges: before33((c) => ({ ...c, account_id: 3 })), linked: 10 })
    const transfers = run({ charges: before33((c) => ({ ...c, type: 'transfer' })), linked: 10 })
    for (const { p, wrongAsked } of [older, transfers]) {
      expect(counted(p).length).toBeLessThanOrEqual(4)
      expect(p.counts.not_found).toBe(0)
      expect(wrongAsked).toEqual([])
    }
    const falling = amortizeLoan({
      ...L.bank,
      repayment_type: 'equal_principal',
      rate_periods: [],
      prepayments: [],
    })
    const charges: Charge[] = falling.rows
      .filter((r) => r.date <= TODAY && r.month <= 43)
      .map((r) => ({
        id: 1000 + r.month,
        date: r.date,
        type: 'expense',
        description: LOAN_TEXT,
        amount: r.payment,
        account_id: 7,
        truth: { months: [r.month] },
      }))
    const { p } = run({ loan: L.entered['today rate'], charges, linked: 1 })
    expect(counted(p)).toHaveLength(1)
    expect(counted(p)[0]).toMatchObject({ kind: 'amount', months: 42, amount: null })
    expect(counted(p)[0]!.amount_min).toBeLessThan(counted(p)[0]!.amount_max)
  })
})

describe('what is not an installment, and when', () => {
  it('offers a late payment for its own month, never for the next one that is paid', () => {
    const late = base.find((c) => months(c).includes(30))!
    const { p, wrongAsked } = run({
      charges: base.map((c) =>
        c.id === late.id ? { ...c, date: addDays(byMonth.get(30)!.date, 25) } : c
      ),
    })
    const asked = p.questions.filter((q) => q.links.some((l) => l.transaction_id === late.id))
    expect(asked.map((q) => q.links[0]!.due_date)).toEqual([byMonth.get(30)!.date])
    expect(p.counts.not_found).toBe(0)
    expect(wrongAsked).toEqual([])
  })

  it('never offers an extra payment as an installment, with that month unpaid', () => {
    const own = base.find((c) => months(c).includes(16))!
    const { p, wrongAsked } = run({
      loan: L.entered['first rate'],
      charges: base.filter((c) => c.id !== own.id),
      linked: 10,
    })
    const extra = base.find((c) => 'other' in c.truth && c.truth.other === 'extra')!
    const offered = p.questions.flatMap((q) => q.links).filter((l) => l.transaction_id === extra.id)
    expect(offered.map((l) => l.role)).toEqual(['extra'])
    expect(wrongAsked).toEqual([])
  })
})

describe('a linked transaction edited later', () => {
  it('answers its amount and date as they stand, and a share of one charge for two as linked', () => {
    const latest = base.find((c) => months(c).includes(43))!
    const double = base.find((c) => months(c).length === 2)!
    const rows = [
      {
        id: 1,
        transaction_id: latest.id,
        due_date: byMonth.get(43)!.date,
        role: 'installment' as const,
        amount: latest.amount,
        run_id: 'r1',
      },
      {
        id: 2,
        transaction_id: double.id,
        due_date: byMonth.get(20)!.date,
        role: 'installment' as const,
        amount: 317.78,
        run_id: 'r1',
      },
      {
        id: 3,
        transaction_id: double.id,
        due_date: byMonth.get(21)!.date,
        role: 'installment' as const,
        amount: 317.78,
        run_id: 'r1',
      },
    ]
    const edited = base.map((c) =>
      c.id === latest.id
        ? { ...c, amount: 300.01, date: addDays(c.date, 2) }
        : c.id === double.id
          ? { ...c, amount: 700 }
          : c
    )
    const { p } = run({ charges: edited, loanPayments: rows })
    const one = p.linked.find((l) => l.id === 1)!
    expect(Math.round(one.amount * 100)).toBe(30001)
    expect(one.charge).toMatchObject({ amount: 300.01, date: addDays(latest.date, 2) })
    expect(p.linked.filter((l) => l.id !== 1).map((l) => l.amount)).toEqual([317.78, 317.78])
  })
})
