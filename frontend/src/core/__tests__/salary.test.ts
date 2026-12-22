/** Which entries are pay, and which month's (shared/salary.ts). Made-up names and amounts. */
import { describe, expect, it } from 'vitest'
import {
  latestMonthPay,
  plainName,
  SALARY_NAMES,
  salaryCategoryIds,
  salarySince,
} from '../../../../shared/salary'
import type { SalaryCategory, SalaryEntry } from '../../../../shared/salary'

const category = (
  id: number,
  name: string,
  part: Partial<SalaryCategory> = {}
): SalaryCategory => ({
  id,
  name,
  type: 'income',
  parent_id: null,
  exclude_from_totals: 0,
  ...part,
})
const ids = (...categories: SalaryCategory[]) => [...salaryCategoryIds(categories)]

describe('a category of pay', () => {
  it('is known by exactly these names', () => {
    expect(SALARY_NAMES).toEqual([
      'salary',
      'salaries',
      'salary eur',
      'wage',
      'wages',
      'paycheck',
      'payroll',
      'placa',
      'place',
      'neto placa',
    ])
    expect(SALARY_NAMES.map(plainName)).toEqual(SALARY_NAMES)
  })

  it.each(['Salary', 'SALARIES', '  Salary   Eur ', 'Plaća', 'Plaće', 'Neto plaća', 'NETO PLAĆA'])(
    'is "%s"',
    (name) => {
      expect(ids(category(1, name))).toEqual([1])
      // The same letter written as a c and an accent after it.
      expect(ids(category(1, name.normalize('NFD')))).toEqual([1])
    }
  )

  it.each(['Salary advance', 'My salary', 'Income', 'Plaćanje', 'Bonus', 'Rent', ''])(
    'is not "%s"',
    (name) => {
      expect(ids(category(1, name))).toEqual([])
    }
  )

  it('is income: a spending category of that name is not', () => {
    const paid = category(1, 'Wages', { type: 'expense' })
    expect(ids(paid)).toEqual([])
    // What comes in under wages somebody pays out is not their pay either.
    expect(ids(paid, category(2, 'Refunds', { parent_id: 1 }))).toEqual([])
  })

  it('has everything under it, whatever its name and however deep', () => {
    const all = [
      category(1, 'Salary'),
      category(2, 'Main job', { parent_id: 1 }),
      category(3, 'Thirteenth', { parent_id: 2 }),
      category(4, 'Other income'),
      category(5, 'Paid back', { parent_id: 1, type: 'expense' }),
      category(6, 'Gone', { parent_id: 99 }),
    ]
    expect(ids(...all)).toEqual([1, 2, 3])
  })

  it('never counts out of totals, nor does anything under it', () => {
    const out = { exclude_from_totals: 1 }
    expect(ids(category(1, 'Salary', out), category(2, 'Main job', { parent_id: 1 }))).toEqual([])
    expect(
      ids(
        category(1, 'Salary'),
        category(2, 'Main job', { parent_id: 1, exclude_from_totals: true })
      )
    ).toEqual([1])
    // Also when it is the parent of the one with the name, an expense one too.
    expect(
      ids(
        category(1, 'Not mine', { ...out, type: 'expense' }),
        category(2, 'Salary', { parent_id: 1 })
      )
    ).toEqual([])
  })

  it('ends on parents that go round', () => {
    expect(ids(category(1, 'One', { parent_id: 2 }), category(2, 'Two', { parent_id: 1 }))).toEqual(
      []
    )
  })
})

describe('the pay of a month', () => {
  const entry = (date: string, amount: number, part: Partial<SalaryEntry> = {}): SalaryEntry => ({
    date,
    amount,
    type: 'income',
    category_id: 1,
    ...part,
  })
  const pay = (entries: SalaryEntry[], today: string, base = 'EUR') =>
    latestMonthPay(entries, new Set([1]), today, 'EUR', base)

  it("is this month's once it is there, and last month's until then", () => {
    const both = [entry('2026-12-10', 1400), entry('2026-11-10', 1370.05)]
    expect(pay(both, '2026-12-09')).toEqual({ month: '2026-11', payments: 1, cents: 1370_05 })
    expect(pay(both, '2026-12-10')).toEqual({ month: '2026-12', payments: 1, cents: 1400_00 })
  })

  it('is nothing older, over a new year too', () => {
    const december = [entry('2026-12-01', 1400)]
    expect(pay(december, '2027-01-31')?.month).toBe('2026-12')
    expect(pay(december, '2027-02-01')).toBeNull()
    expect(salarySince('2027-01-01')).toBe('2026-12-01')
    // The 31st has no twin in the month before.
    expect(salarySince('2027-03-31')).toBe('2027-02-01')
  })

  it('adds up two of them to the cent, and says so', () => {
    // 19.99 * 100 is 1998.9999999999998.
    const two = [entry('2026-11-10', 19.99), entry('2026-11-24', 0.2)]
    expect(pay(two, '2026-12-22')).toEqual({ month: '2026-11', payments: 2, cents: 2019 })
  })

  it('is income of those categories only', () => {
    expect(
      pay(
        [
          entry('2026-11-10', 50, { type: 'expense' }),
          entry('2026-11-10', 60, { category_id: 2 }),
          entry('2026-11-10', 70, { category_id: null }),
        ],
        '2026-12-22'
      )
    ).toBeNull()
  })

  it('takes what an entry was worth in the app’s currency', () => {
    const abroad = entry('2026-11-10', 1500, { currency: 'USD', amount_local: 1380.5 })
    expect(pay([abroad], '2026-12-22')?.cents).toBe(1380_50)
  })

  it('in an app of another currency, counts euro entries as they are and guesses no rate', () => {
    const euro = entry('2026-11-10', 1370, { currency: 'EUR', amount_local: 1480 })
    expect(pay([euro], '2026-12-22', 'USD')?.cents).toBe(1370_00)
    expect(pay([euro, entry('2026-11-12', 200)], '2026-12-22', 'USD')).toBeNull()
    expect(pay([entry('2026-11-12', 200, { currency: 'USD' })], '2026-12-22', 'USD')).toBeNull()
  })
})
