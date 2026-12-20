/**
 * The bank's rules (shared/loanSchedule.ts, "A loan that follows its bank"), one test per rule.
 *
 * Every number here is invented, and every expected figure was worked out outside the engine: by
 * hand where the brief gives the example (58.33 of interim interest, 5.00 of day interest), and
 * otherwise by an independent reference written in Python's Decimal with ROUND_HALF_UP, which
 * shares no code with the engine. A schedule's own consistency is checked row by row as well:
 * interest = round(B × r) on what was owed after the row before, and every balance carries over to
 * the cent.
 */
/* eslint-disable sonarjs/no-floating-point-equality -- every figure here is an exact cent (or an
   8-decimal rate) the bank's plan prints, and an amount off by any fraction of one is the bug these
   tests are for: a range would pass it. */
import { describe, expect, it } from 'vitest'
import {
  amortizeLoan,
  calculateLoan,
  monthlyRateOf,
  paymentsDueBy,
  roundToCent,
} from '../../../../shared/loanSchedule'
import type { LoanInput, ScheduleRow } from '../../../../shared/loanSchedule'

process.env.TZ = 'America/New_York'

/** A loan of 100,000 at 3 % over 120 months, first payment 15 February 2027, the bank's rounding. */
function bank(fields: Partial<LoanInput> = {}): LoanInput {
  return {
    principal: 100000,
    interest_rate: 3,
    start_date: '2027-02-15',
    term_months: 120,
    repayment_type: 'annuity',
    bank_rounding: 1,
    ...fields,
  }
}

const cents = (x: number) => Math.round(x * 100)

/**
 * The schedule's own arithmetic: each row's interest, less its day interest, is round(B × r) on
 * what was owed after the row before; payment = principal + interest; the balance carries over to
 * the cent; and the last row leaves nothing.
 */
function expectConsistent(
  rows: ScheduleRow[],
  principal: number,
  monthly: (rate: number) => number
) {
  let owed = principal
  for (const row of rows) {
    const period = roundToCent(owed * monthly(row.rate))
    expect(cents(row.interest - (row.day_interest ?? 0)), `interest of payment ${row.month}`).toBe(
      cents(period)
    )
    expect(cents(row.payment), `payment ${row.month}`).toBe(cents(row.principal + row.interest))
    expect(cents(row.balance), `balance after payment ${row.month}`).toBe(
      cents(owed - row.principal - row.prepayment)
    )
    owed = row.balance
  }
  expect(owed).toBe(0)
}

describe('rule 1: the monthly rate is the yearly one / 12, cut to 8 decimals', () => {
  it('cuts, never rounds, and keeps exact rates exact', () => {
    expect(monthlyRateOf(3, 'proportional', true)).toBe(0.0025)
    expect(monthlyRateOf(2.8, 'proportional', true)).toBe(0.00233333)
    expect(monthlyRateOf(6.875, 'proportional', true)).toBe(0.00572916)
    // 4.8 / 100 / 12 is 0.003999999... in floating point: the cut must still give 0.004.
    expect(monthlyRateOf(4.8, 'proportional', true)).toBe(0.004)
  })

  it('takes the conformal rate (1 + yearly)^(1/12) - 1, cut the same way', () => {
    expect(monthlyRateOf(3, 'conformal', true)).toBe(0.00246626)
    expect(monthlyRateOf(4.8, 'conformal', true)).toBe(0.0039146)
  })

  it('cuts nothing without the bank rounding', () => {
    expect(monthlyRateOf(2.8, 'proportional', false)).toBe(2.8 / 100 / 12)
  })

  it('charges the cut rate: 100,005 at 2.8 % owes 233.34 in its first month, not 233.35', () => {
    const [first] = amortizeLoan(bank({ principal: 100005, interest_rate: 2.8 })).rows
    expect(first.interest).toBe(233.34)
  })

  it('runs a conformal loan at its own rate', () => {
    const { rows } = amortizeLoan(
      bank({ principal: 50000, term_months: 24, interest_method: 'conformal' })
    )
    expect(rows[0]).toMatchObject({ payment: 2148.17, interest: 123.31 })
    expect(rows[23].payment).toBe(2148.04)
    expectConsistent(rows, 50000, (rate) => monthlyRateOf(rate, 'conformal', true))
  })
})

describe('rule 2: interest is round-half-up(B × r) to the cent', () => {
  it('rounds an exact half cent up: 10,002 at 0.25 % a month is 25.005, so 25.01', () => {
    const [first] = amortizeLoan(bank({ principal: 10002 })).rows
    expect(first.interest).toBe(25.01)
  })

  it('keeps every row to the cent, interest on the whole balance', () => {
    const { rows } = amortizeLoan(bank())
    expectConsistent(rows, 100000, (rate) => monthlyRateOf(rate, 'proportional', true))
  })

  it('rounds half away from zero with roundToCent', () => {
    expect(roundToCent(1.005)).toBe(1.01)
    expect(roundToCent(2.675)).toBe(2.68)
    expect(roundToCent(-1.005)).toBe(-1.01)
    expect(roundToCent(0.004)).toBe(0)
  })
})

describe('rule 3: an annuity with a residual value', () => {
  const residual = () => bank({ repayment_type: 'annuity_residual', residual_amount: 30000 })

  it('pays round(annuity(B - R, n)) + round(R × r) a month: 675.93 + 75.00', () => {
    const { rows } = amortizeLoan(residual())
    expect(rows[0]).toMatchObject({
      payment: 750.93,
      interest: 250,
      principal: 500.93,
      balance: 99499.07,
    })
    expect(rows.slice(0, -1).every((row) => row.payment === 750.93)).toBe(true)
  })

  it('repays the residual with the last installment', () => {
    const { rows } = amortizeLoan(residual())
    expect(rows).toHaveLength(120)
    expect(rows[118].balance).toBe(30673.53)
    expect(rows[119]).toMatchObject({
      payment: 30750.21,
      interest: 76.68,
      principal: 30673.53,
      balance: 0,
    })
    expect(cents(rows.reduce((sum, row) => sum + row.interest, 0))).toBe(cents(20110.88))
    expectConsistent(rows, 100000, (rate) => monthlyRateOf(rate, 'proportional', true))
  })
})

describe('rule 4: equal principal', () => {
  it('repays the same principal each month, the installment falling with the interest', () => {
    const { rows } = amortizeLoan(
      bank({
        repayment_type: 'equal_principal',
        principal: 12000,
        interest_rate: 6,
        term_months: 6,
      })
    )
    expect(rows.map((row) => [row.payment, row.interest, row.principal])).toEqual([
      [2060, 60, 2000],
      [2050, 50, 2000],
      [2040, 40, 2000],
      [2030, 30, 2000],
      [2020, 20, 2000],
      [2010, 10, 2000],
    ])
  })

  it('rounds the principal to the cent and lets the last payment take the remainder', () => {
    const { rows } = amortizeLoan(
      bank({ repayment_type: 'equal_principal', principal: 10000, term_months: 3 })
    )
    expect(rows.map((row) => [row.payment, row.interest, row.principal, row.balance])).toEqual([
      [3358.33, 25, 3333.33, 6666.67],
      [3350, 16.67, 3333.33, 3333.34],
      [3341.67, 8.33, 3333.34, 0],
    ])
  })
})

describe('rule 5: interim interest from the payout to the first installment period', () => {
  it('charges 100,000 at 3 % for 7 days: 58.33, paid when the first period starts', () => {
    const run = amortizeLoan(bank({ payout_date: '2027-01-08' }))
    expect(run.interim).toEqual({
      from: '2027-01-08',
      to: '2027-01-15',
      days: 7,
      rate: 3,
      principal: 100000,
      amount: 58.33,
    })
  })

  it('charges none for a payout on or after the period start', () => {
    expect(amortizeLoan(bank({ payout_date: '2027-01-15' })).interim).toBeNull()
    expect(amortizeLoan(bank({ payout_date: '2027-01-20' })).interim).toBeNull()
  })

  it('counts it in the totals, apart from the installments', () => {
    const { summary, interim } = calculateLoan(bank({ payout_date: '2027-01-08' }))
    const without = calculateLoan(bank()).summary
    expect(interim?.amount).toBe(58.33)
    expect(summary.interimInterest).toBe(58.33)
    expect(cents(summary.totalInterest)).toBe(cents(without.totalInterest + 58.33))
    expect(cents(summary.totalPaid)).toBe(cents(without.totalPaid + 58.33))
  })
})

describe('rule 6: a rate change keeps the end date and works the installment out again', () => {
  it('pays rule 3 at the new rate over the payments left: 750.93, then 812.79', () => {
    const { rows, events } = amortizeLoan(
      bank({
        repayment_type: 'annuity_residual',
        residual_amount: 30000,
        rate_periods: [{ rate: 4.2, start_month: 25 }],
      })
    )
    expect(rows[23]).toMatchObject({ payment: 750.93, balance: 87625.59 })
    expect(rows[24].payment).toBe(812.79)
    expect(rows).toHaveLength(120)
    expect(rows[119].payment).toBe(30812.58)
    expect(events).toEqual([
      expect.objectContaining({
        kind: 'rate',
        month: 25,
        rateBefore: 3,
        rateAfter: 4.2,
        balanceBefore: 87625.59,
        balanceAfter: 87625.59,
        rule: 'keep-term',
        before: { amount: 750.93, endMonth: 120 },
        after: { amount: 812.79, endMonth: 120 },
      }),
    ])
  })

  it('keeps the installment instead when asked, still to the cent', () => {
    const { rows } = amortizeLoan(
      bank({ rate_periods: [{ rate: 2, start_month: 25 }], on_rate_change: 'keep-installment' })
    )
    expect(rows[24].payment).toBeLessThanOrEqual(rows[23].payment)
    expect(rows.length).toBeLessThan(120)
    expectConsistent(rows, 100000, (rate) => monthlyRateOf(rate, 'proportional', true))
  })
})

describe('rule 7: an extra payment on a day of its own owes day interest', () => {
  const dated = (mode?: 'lower') =>
    bank({ prepayments: [{ month: 2, amount: 5000, paid_on: '2027-03-27', mode }] })

  it('drops the principal on that day and adds 5,000 at 3 % for 12 days, 5.00, to the next installment', () => {
    const { rows, events } = amortizeLoan(dated())
    expect(rows[1]).toMatchObject({
      month: 2,
      payment: 965.61,
      prepayment: 5000,
      balance: 93566.99,
    })
    expect(rows[2]).toMatchObject({
      month: 3,
      date: '2027-04-15',
      payment: 963.87,
      interest: 238.92,
      day_interest: 5,
      principal: 724.95,
    })
    expect(rows[3].payment).toBe(958.87)
    expect(events[0]).toMatchObject({
      kind: 'extra',
      month: 2,
      date: '2027-03-27',
      amount: 5000,
      balanceBefore: 98566.99,
      balanceAfter: 93566.99,
      dayInterest: 5,
      days: 12,
    })
  })

  it('goes with the payment due on or before its day, whatever month was sent', () => {
    const { rows } = amortizeLoan(
      bank({ prepayments: [{ month: 9, amount: 5000, paid_on: '2027-03-27' }] })
    )
    expect(rows[1].prepayment).toBe(5000)
    expect(rows[2].day_interest).toBe(5)
  })

  it('owes none on the due date itself', () => {
    const { rows } = amortizeLoan(
      bank({ prepayments: [{ month: 2, amount: 5000, paid_on: '2027-03-15' }] })
    )
    expect(rows[2].day_interest).toBeUndefined()
  })

  it('charges the day interest with the payment that clears the loan', () => {
    const { rows } = amortizeLoan(
      bank({ prepayments: [{ month: 2, amount: 500000, paid_on: '2027-03-27' }] })
    )
    expect(rows).toHaveLength(2)
    // 98,566.99 at 3 % for 12 days: 98.57.
    expect(rows[1]).toMatchObject({ prepayment: 98566.99, balance: 0, day_interest: 98.57 })
  })

  it('counts paid_on as the day, and the day count from the due date before it', () => {
    expect(paymentsDueBy('2027-02-15', '2027-02-14')).toBe(0)
    expect(paymentsDueBy('2027-02-15', '2027-02-15')).toBe(1)
    expect(paymentsDueBy('2027-02-15', '2027-03-27')).toBe(2)
    expect(paymentsDueBy('2027-01-31', '2027-02-28')).toBe(2)
    expect(paymentsDueBy('2027-01-31', '2027-02-27')).toBe(1)
    expect(paymentsDueBy('not a date', '2027-02-27')).toBeNull()
  })
})

describe('rule 8: finish sooner takes the shortest term whose installment is no higher', () => {
  it('picks 112 payments at 958.87: 111 would need 966.35, over the 965.61 it had', () => {
    const { rows, events } = amortizeLoan(
      bank({ prepayments: [{ month: 2, amount: 5000, paid_on: '2027-03-27' }] })
    )
    expect(rows).toHaveLength(114)
    expect(rows[113]).toMatchObject({ date: '2036-07-15', payment: 958.42, balance: 0 })
    expect(events[0]).toMatchObject({
      rule: 'shortest-term',
      before: { amount: 965.61, endMonth: 120 },
      after: { amount: 958.87, endMonth: 114 },
      term: 112,
      shorter: 966.35,
    })
    expectConsistent(rows, 100000, (rate) => monthlyRateOf(rate, 'proportional', true))
  })

  it('keeps the end date and lowers the installment for pay less: 916.63, plus the 5.00', () => {
    const { rows, events } = amortizeLoan(
      bank({ prepayments: [{ month: 2, amount: 5000, paid_on: '2027-03-27', mode: 'lower' }] })
    )
    expect(rows[2].payment).toBe(921.63)
    expect(rows[3].payment).toBe(916.63)
    expect(rows).toHaveLength(120)
    expect(events[0]).toMatchObject({
      rule: 'lower',
      after: { amount: 916.63, endMonth: 120 },
    })
  })

  it('applies to a dated extra payment on a loan without the bank rounding as well', () => {
    const plain = { ...bank(), repayment_type: null, bank_rounding: null }
    const { events } = amortizeLoan({
      ...plain,
      prepayments: [{ month: 2, amount: 5000, paid_on: '2027-03-27' }],
    })
    expect(events[0].rule).toBe('shortest-term')
    expect(events[0].after!.amount).toBeLessThanOrEqual(events[0].before!.amount)
  })
})

describe('rule 9: interest-only months, then the annuity over the rest of the term', () => {
  it('pays 225.00 of interest for six months, then 1,229.48 over 54', () => {
    const { rows } = amortizeLoan(
      bank({ principal: 60000, interest_rate: 4.5, term_months: 60, interest_only_months: 6 })
    )
    expect(rows.slice(0, 6).map((row) => [row.payment, row.principal])).toEqual(
      Array.from({ length: 6 }, () => [225, 0])
    )
    expect(rows[6].payment).toBe(1229.48)
    expect(rows).toHaveLength(60)
    expect(rows[59].payment).toBe(1229.51)
    expectConsistent(rows, 60000, (rate) => monthlyRateOf(rate, 'proportional', true))
  })
})

describe('rule 10: money beyond the installments on a residual loan goes on a due date', () => {
  it('reduces the principal on the payment date, with no day interest, and rule 8 after', () => {
    const { rows, events } = amortizeLoan(
      bank({
        repayment_type: 'annuity_residual',
        residual_amount: 30000,
        prepayments: [{ month: 10, amount: 2000 }],
      })
    )
    expect(rows[9]).toMatchObject({ payment: 750.93, prepayment: 2000, balance: 92933.97 })
    expect(rows[10].payment).toBe(746.07)
    expect(rows[10].day_interest).toBeUndefined()
    expect(rows).toHaveLength(117)
    expect(rows[116].payment).toBe(30745.99)
    expect(events[0]).toMatchObject({ rule: 'shortest-term', term: 107, shorter: 751.59 })
  })
})

describe('every rule together', () => {
  /**
   * Invented: 180,000 with 54,000 left for the last installment, 3.10 % to 3.85 % from payment 61,
   * paid out on 8 February 2027, first payment 15 March 2027, three months of interest only, a
   * 15,000 extra payment on 23 July 2029 that finishes sooner, and 2,500 more with payment 90.
   */
  const everything: LoanInput = {
    principal: 180000,
    interest_rate: 3.1,
    start_date: '2027-03-15',
    term_months: 240,
    repayment_type: 'annuity_residual',
    residual_amount: 54000,
    bank_rounding: 1,
    payout_date: '2027-02-08',
    interest_only_months: 3,
    rate_periods: [{ rate: 3.85, start_month: 61 }],
    prepayments: [
      { month: 29, amount: 15000, paid_on: '2029-07-23', note: 'bonus' },
      { month: 90, amount: 2500 },
    ],
  }

  it('matches the independent reference where each rule lands', () => {
    const { rows, interim, events } = amortizeLoan(everything)
    expect(interim).toMatchObject({ days: 7, amount: 108.5, to: '2027-02-15' })
    expect(rows.slice(0, 3).map((row) => row.payment)).toEqual([465, 465, 465])
    expect(rows[3]).toMatchObject({ payment: 851.07, interest: 465, principal: 386.07 })
    expect(rows[28]).toMatchObject({ prepayment: 15000, balance: 154631.25, note: 'bonus' })
    expect(rows[29]).toMatchObject({ payment: 858.94, interest: 409.79, day_interest: 10.33 })
    expect(rows[30].payment).toBe(848.61)
    expect(rows[60]).toMatchObject({ rate: 3.85, payment: 913.23, interest: 449.66 })
    expect(rows[89]).toMatchObject({ prepayment: 2500, balance: 123080.6 })
    expect(rows[90].payment).toBe(908.46)
    expect(rows).toHaveLength(202)
    expect(rows[201]).toMatchObject({
      date: '2043-12-15',
      payment: 54908.24,
      interest: 175.6,
      principal: 54732.64,
      balance: 0,
    })
    expect(events.map((e) => [e.kind, e.month, e.rule, e.term ?? null])).toEqual([
      ['extra', 29, 'shortest-term', 177],
      ['rate', 61, 'keep-term', null],
      ['extra', 90, 'shortest-term', 112],
    ])
    const totalInterest = rows.reduce((sum, row) => sum + row.interest, 0)
    expect(cents(totalInterest)).toBe(cents(70484.26))
  })

  it('is consistent in every row: interest = round(B × r), balances carry over', () => {
    const { rows } = amortizeLoan(everything)
    expectConsistent(rows, 180000, (rate) => monthlyRateOf(rate, 'proportional', true))
    for (const row of rows) {
      for (const amount of [row.payment, row.interest, row.principal, row.balance]) {
        expect(Number.isInteger(Math.round(amount * 100 * 1e6) / 1e6), `${amount}`).toBe(true)
      }
    }
  })

  it('chose each finish-sooner term as rule 8 says', () => {
    const { events } = amortizeLoan(everything)
    for (const event of events.filter((e) => e.rule === 'shortest-term')) {
      expect(event.after!.amount).toBeLessThanOrEqual(event.before!.amount)
      expect(event.shorter!).toBeGreaterThan(event.before!.amount)
    }
  })
})
