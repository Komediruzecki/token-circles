/**
 * Where one payment the person names stands on a loan (loanPaymentPlace.ts): the due dates it can
 * have paid, and whether it plainly is one of them. A loan paid on the 10th, 500.00 a month, from
 * January to December 2026. Invented amounts.
 */
import { describe, expect, it } from 'vitest'
import { billMonths, onSchedule, standingOf } from '../loanPaymentPlace'
import type { LinkedPayment, LoanHistoryProposal } from '../../../../../shared/loanHistory/types'

const months = Array.from({ length: 12 }, (_, m) => `2026-${String(m + 1).padStart(2, '0')}-10`)

let nextId = 1

/** A stored link for `due`, paid by transaction `tx` on `day`; null for one paid another way. */
function link(
  due: string,
  tx: number | null = 100 + nextId,
  fields: Partial<LinkedPayment> = {}
): LinkedPayment {
  return {
    source: 'loan',
    id: nextId++,
    transaction_id: tx,
    due_date: due,
    stored_due_date: due,
    role: 'installment',
    amount: 500,
    charge:
      tx === null
        ? null
        : {
            date: due,
            amount: 500,
            text: 'NORTHWIND BANK LOAN 0091',
            type: 'expense',
            account_id: null,
            category_id: null,
          },
    run_id: 'run-1',
    created_at: null,
    add_to_plan: false,
    ...fields,
  }
}

function history(
  linked: LinkedPayment[],
  due = months,
  expected: number | null = 500,
  next: LoanHistoryProposal['next'] = { due_date: '2027-01-10', expected: 500 }
): LoanHistoryProposal {
  return {
    loan_id: 3,
    today: '2026-12-18',
    due: due.map((due_date, i) => ({ due_date, month: i + 1, expected, before_history: false })),
    next,
    linked,
    found: [],
    questions: [],
    not_found: [],
    counts: { due: due.length, linked: 0, found: 0, asked: 0, not_found: 0 },
  }
}

const payment = (date: string, amount = 500, id = 7) => ({ id, date, amount })

describe('a payment near a due date nothing pays', () => {
  it('is plainly that month, a little early or late, a little under or over', () => {
    for (const [date, amount] of [
      ['2026-03-10', 500],
      ['2026-02-28', 480],
      ['2026-03-25', 520],
      ['2026-03-12', 375],
      ['2026-03-12', 625],
    ] as const) {
      const s = standingOf(history([]), payment(date, amount))
      expect([date, amount, s.plain, s.dues[0]?.due_date]).toEqual([
        date,
        amount,
        true,
        '2026-03-10',
      ])
    }
  })

  it.each([
    [15, false],
    [124.99, false],
    [125, true],
    [374.99, true],
    [625.01, true],
    [750, true],
    [750.01, false],
    [5000, false],
  ])('is asked about at %s, which can be an installment: %s', (amount, sized) => {
    const s = standingOf(history([]), payment('2026-03-12', amount))
    expect(s).toMatchObject({ plain: false, sized, fits: sized })
  })

  it('is measured against what was paid nearest, where the plan has no amount for the month', () => {
    const p = history([link('2026-04-10', 40, { amount: 800 })], months, null)
    expect(standingOf(p, payment('2026-03-10', 790)).plain).toBe(true)
    expect(standingOf(p, payment('2026-03-10', 190)).plain).toBe(false)
  })

  it('is asked about where neither the plan nor a payment says what a month takes', () => {
    const p = history([], months, null)
    expect(standingOf(p, payment('2026-03-10', 500))).toMatchObject({ fits: false, plain: false })
    expect(standingOf(p, payment('2026-03-10', 500)).sized).toBe(true)
    expect(standingOf(p, payment('2026-03-10', 500)).dues[0]!.due_date).toBe('2026-03-10')
  })
})

describe('a payment whose month is paid', () => {
  it('is asked about, and the month says when it was paid', () => {
    const s = standingOf(history([link('2026-03-10', 40)]), payment('2026-03-12'))
    expect(s.plain).toBe(false)
    expect(s.dues[0]).toMatchObject({
      due_date: '2026-03-10',
      paid: { on: '2026-03-10', by: 'loan' },
    })
  })

  it('says the latest day of two, and the loan where the loan and its bill both have it', () => {
    const on = (date: string) => ({ ...link('2026-03-10').charge!, date })
    const p = history([
      link('2026-03-10', 41, { charge: on('2026-03-14') }),
      link('2026-03-10', 42, { source: 'bill', charge: on('2026-03-09') }),
    ])
    expect(standingOf(p, payment('2026-03-12')).dues[0]!.paid).toEqual({
      on: '2026-03-14',
      by: 'loan',
    })
  })

  it('goes by the month a payment stands on now, not the day it was linked for', () => {
    const p = history([link('2026-03-10', 41, { stored_due_date: '2026-03-05' })])
    expect(standingOf(p, payment('2026-03-12')).dues[0]!.paid).not.toBeNull()
  })

  it('says a month paid another way is paid, with no day', () => {
    const s = standingOf(history([link('2026-03-10', null)]), payment('2026-03-12'))
    expect(s.plain).toBe(false)
    expect(s.dues[0]).toMatchObject({
      due_date: '2026-03-10',
      paid: { on: null, by: 'loan' },
    })
  })

  it('says when only the bill has it', () => {
    const s = standingOf(
      history([link('2026-03-10', 40, { source: 'bill', run_id: null })]),
      payment('2026-03-12')
    )
    expect(s).toMatchObject({ fits: true, plain: false })
    expect(s.dues[0]!.paid).toEqual({ on: '2026-03-10', by: 'bill' })
  })

  it('counts neither a fee nor an extra payment as the month', () => {
    const others = [
      link('2026-03-12', 41, { role: 'fee', amount: 15 }),
      link('2026-03-10', 42, { role: 'extra', amount: 2000 }),
    ]
    const s = standingOf(history(others), payment('2026-03-12'))
    expect(s.plain).toBe(true)
    expect(s.dues[0]!.paid).toBeNull()
  })
})

describe('the due dates offered', () => {
  const offered = (date: string, due = months) =>
    standingOf(history([], due), payment(date, 5000)).dues.map((d) => d.due_date)

  it('are the two nearest, the nearest first', () => {
    expect(offered('2026-03-12')).toEqual(['2026-03-10', '2026-04-10'])
    expect(offered('2026-03-08')).toEqual(['2026-03-10', '2026-02-10'])
  })

  it('are none for a loan without a plan', () => {
    const s = standingOf(history([], [], 500, null), payment('2026-03-12'))
    expect(s).toMatchObject({ linked: false, dues: [], sized: true, fits: false, plain: false })
    expect(s).toMatchObject({ before: false, scheduled: false })
  })

  it('are the earlier one first when it is as far from both', () => {
    expect(offered('2026-04-25', ['2026-04-10', '2026-05-10'])).toEqual([
      '2026-04-10',
      '2026-05-10',
    ])
  })

  it('leave out one more than 62 days away', () => {
    // Due in January and in June alone, as a plan with a break in it.
    expect(offered('2026-01-12', ['2026-01-10', '2026-06-10'])).toEqual(['2026-01-10'])
    expect(offered('2026-04-09', ['2026-01-10', '2026-06-10'])).toEqual(['2026-06-10'])
  })
})

// A loan entered from today's balance starts with the payments still to come, and one can be paid on
// after its plan ends: the months around the payment, on the loan's day.
describe('a payment from before the plan, or from after its end', () => {
  const standing = (date: string, amount = 500, p = history([])) =>
    standingOf(p, payment(date, amount))
  const offered = (date: string, p?: LoanHistoryProposal) =>
    standing(date, 500, p).dues.map((d) => d.due_date)

  it('is offered the two months nearest it', () => {
    expect(offered('2024-05-12')).toEqual(['2024-05-10', '2024-06-10'])
    expect(offered('2024-05-02')).toEqual(['2024-05-10', '2024-04-10'])
    // The first month of the plan is one of the two.
    expect(offered('2025-12-20')).toEqual(['2025-12-10', '2026-01-10'])
    expect(offered('2027-04-12')).toEqual(['2027-04-10', '2027-05-10'])
    expect(offered('2027-02-08')).toEqual(['2027-02-10', '2027-01-10'])
  })

  it('is always asked about, as the plan has no such month', () => {
    const paid = history([link('2026-01-10', 40)])
    for (const date of ['2024-05-10', '2025-12-10', '2027-03-10'])
      expect(standing(date, 500, paid)).toMatchObject({ fits: false, plain: false })
  })

  it('is measured against the plan alone within 15 days of its first or its next due date', () => {
    expect(standing('2025-12-26')).toMatchObject({ fits: true, plain: true })
    expect(standing('2025-12-25')).toMatchObject({ fits: false, plain: false })
    expect(offered('2025-12-26')).toEqual(['2026-01-10', '2026-02-10'])
    expect(standing('2027-01-25')).toMatchObject({ fits: true, plain: true })
    expect(standing('2027-01-26')).toMatchObject({ fits: false, plain: false })
  })

  it('is no part of a month where no amount is known for it', () => {
    const p = history([], months, 0, { due_date: '2027-01-10', expected: 0 })
    expect(standingOf(p, payment('2026-03-10', 100)).share).toBe(1)
    expect(standingOf(history([]), payment('2026-03-10', 100)).share).toBeCloseTo(0.2)
  })

  it("is measured against the plan's nearer end", () => {
    const p = history([], months, 500, { due_date: '2027-01-10', expected: 900 })
    expect(standingOf(p, payment('2024-05-12', 200)).sized).toBe(true)
    expect(standingOf(p, payment('2024-05-12', 1000)).sized).toBe(false)
    expect(standingOf(p, payment('2027-04-12', 200)).sized).toBe(false)
    expect(standingOf(p, payment('2027-04-12', 1000)).sized).toBe(true)
  })

  it('says when such a month is paid', () => {
    const p = history([link('2024-05-10', 40)])
    expect(standing('2024-05-12', 500, p).dues.map((d) => d.paid)).toEqual([
      { on: '2024-05-10', by: 'loan' },
      null,
    ])
  })

  it('keeps the day of a loan paid on the last of the month', () => {
    const ends = ['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30']
    const p = history([], ends, 500, { due_date: '2026-12-31', expected: 500 })
    expect(offered('2026-12-29', p)).toEqual(['2026-12-31', '2026-11-30'])
    expect(offered('2024-02-27', p)).toEqual(['2024-02-29', '2024-01-31'])
  })
})

describe('what gives a loan without a bill its bill', () => {
  const p = (...linked: LinkedPayment[]) => history(linked)

  // Today is 18 December 2026, 62 days after 17 October.
  it('is a payment of the last 62 days, newer than every month linked', () => {
    expect(billMonths(p(), ['2026-12-10'])).toEqual(['2026-12-10'])
    expect(billMonths(p(), ['2026-10-17'])).toEqual(['2026-10-17'])
    expect(billMonths(p(), ['2026-10-16'])).toEqual([])
    expect(billMonths(p(), ['2024-05-10'])).toEqual([])
    const upTo = p(link('2026-10-10'), link('2026-11-10'))
    expect(billMonths(upTo, ['2026-12-10'])).toEqual(['2026-12-10'])
    expect(billMonths(upTo, ['2026-11-10'])).toEqual([])
    expect(billMonths(p(), [])).toEqual([])
  })

  it('counts months only: a fee linked since is none', () => {
    const fee = link('2026-12-14', 41, { role: 'fee', amount: 15 })
    expect(billMonths(p(link('2026-11-10'), fee), ['2026-12-10'])).toEqual(['2026-12-10'])
  })

  it('goes back from the latest month by month, to a gap or a month linked', () => {
    expect(billMonths(p(), months)).toEqual(months)
    expect(billMonths(p(), months.slice(0, 9))).toEqual([])
    expect(billMonths(p(link('2026-03-10')), months)).toEqual(months.slice(3))
    expect(billMonths(p(), ['2025-01-10', '2026-11-10', '2026-12-10', '2026-12-10'])).toEqual([
      '2026-11-10',
      '2026-12-10',
    ])
  })

  it('follows a loan due on the last of the month', () => {
    const ends = ['2026-09-30', '2026-10-31', '2026-11-30']
    const p = history([], ends, 500, { due_date: '2026-12-31', expected: 500 })
    expect(billMonths(p, ends)).toEqual(ends)
  })

  it('is none once the plan has ended: nothing comes after it', () => {
    expect(billMonths(history([], months, 500, null), ['2026-12-10'])).toEqual([])
  })
})

describe('a payment made before the next due date', () => {
  it('is plainly the next month, not due yet', () => {
    const paid = months.map((due, i) => link(due, 200 + i))
    const s = standingOf(history(paid), payment('2026-12-30'))
    expect(s.plain).toBe(true)
    expect(s.dues[0]).toEqual({ due_date: '2027-01-10', paid: null })
    expect(s.dues[1]!.due_date).toBe('2026-12-10')
  })

  it("is asked about when its amount is not about that month's own", () => {
    expect(standingOf(history([]), payment('2026-12-30', 15)).plain).toBe(false)
    expect(standingOf(history([]), payment('2026-12-30', 900)).plain).toBe(false)
    // A new rate from January on.
    const p = history([], months, 500, { due_date: '2027-01-10', expected: 900 })
    expect(standingOf(p, payment('2026-12-30', 900)).plain).toBe(true)
    expect(standingOf(p, payment('2026-12-30', 500)).plain).toBe(false)
  })

  it('is the month due so far when that is nearer', () => {
    const s = standingOf(history([]), payment('2026-12-18'))
    expect(s.dues[0]!.due_date).toBe('2026-12-10')
  })
})

describe('what else the question needs', () => {
  it('knows a payment linked to the loan already', () => {
    const p = history([link('2026-03-10', 7)])
    expect(standingOf(p, payment('2026-03-10')).linked).toBe(true)
    expect(standingOf(p, payment('2026-03-10', 500, 8)).linked).toBe(false)
  })

  it('knows one from before the first due date, which can be interim interest', () => {
    expect(standingOf(history([]), payment('2025-12-28', 60)).before).toBe(true)
    expect(standingOf(history([]), payment('2026-01-10', 60)).before).toBe(false)
    expect(standingOf(history([], []), payment('2026-12-28', 60)).before).toBe(true)
  })

  it('knows which months stand on the schedule', () => {
    const p = history([])
    p.due.unshift({ due_date: '2025-12-10', month: null, expected: null, before_history: false })
    expect(onSchedule(p, '2025-12-10')).toBe(false)
    expect(onSchedule(p, '2026-01-10')).toBe(true)
    expect(onSchedule(p, '2027-01-10')).toBe(true)
    expect(onSchedule(p, '2027-02-10')).toBe(false)
    expect(standingOf(p, payment('2025-12-10')).scheduled).toBe(false)
    expect(standingOf(p, payment('2026-12-28')).scheduled).toBe(true)
  })
})

describe('a loan with nothing due yet', () => {
  const p = history([], [])

  it('takes a payment of the last two months for the one it was added from', () => {
    const s = standingOf(p, payment('2026-12-14'))
    expect(s).toMatchObject({ plain: true, before: true, scheduled: false })
    expect(s.dues.map((d) => d.due_date)).toEqual(['2026-12-10', '2027-01-10'])
  })

  it('asks about an older one, and about one of another amount', () => {
    expect(standingOf(p, payment('2024-12-14')).plain).toBe(false)
    expect(standingOf(p, payment('2024-12-14')).dues[0]!.due_date).toBe('2024-12-10')
    expect(standingOf(p, payment('2026-12-14', 15))).toMatchObject({ plain: false, sized: false })
  })
})

describe('a loan whose plan has ended', () => {
  it('has no month after its last: a payment then is asked about', () => {
    const p = history([], months.slice(0, 11), 500, null)
    expect(standingOf(p, payment('2026-11-12'))).toMatchObject({ plain: true })
    const s = standingOf(p, payment('2026-12-10'))
    expect(s).toMatchObject({ plain: false, scheduled: false })
    expect(s.dues.map((d) => d.due_date)).toEqual(['2026-12-10', '2026-11-10'])
  })

  it('asks too when the history follows its payments past the end', () => {
    const p = history([link('2026-10-10', 40)], months.slice(0, 11), 500, null)
    p.due.push({ due_date: '2026-12-10', month: null, expected: null, before_history: false })
    expect(standingOf(p, payment('2026-12-10')).plain).toBe(false)
  })
})
