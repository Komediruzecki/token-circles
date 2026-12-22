/**
 * A car's costs read from entries, bills and loans: each entry in one row, a year from what the
 * window holds, and nothing counted that the person did not tick.
 *
 * Every name and amount is invented.
 */
import { describe, expect, it } from 'vitest'
import {
  addable,
  carEntries,
  foundCosts,
  foundRows,
  rowYear,
  windowStart,
} from '../../../../shared/carCosts/entries'
import { carReadings } from '../../../../shared/carCosts/model'
import {
  CAR_COSTS_MESSAGES,
  carFromPlan,
  checkCarCosts,
  emptyCarPlan,
  withPicksMoved,
} from '../../../../shared/carCosts/plan'
import { flowsPerMonth } from '../../../../shared/guidance/facts'
import type { CarEntriesInput, CarPick, FoundRow } from '../../../../shared/carCosts/entries'

const TODAY = '2026-12-22'
const MONTHS = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
/** The twelve months before December 2026. */
const YEAR = ['2025-12', ...MONTHS.slice(0, 11)]

const FUEL = 1
const TRANSPORT = 2
const CAR = 3
const FOOD = 4
const LENT = 5
const CATEGORIES = [
  { id: FUEL, name: 'Fuel', profile_id: 1 },
  { id: TRANSPORT, name: 'Transportation', profile_id: 1 },
  { id: CAR, name: 'Car', profile_id: 1 },
  { id: FOOD, name: 'Groceries', profile_id: 1 },
  { id: LENT, name: 'Parking for friends', profile_id: 1, exclude_from_totals: 1 },
]

let nextId = 1
const spent = (date: string, amount: number, more: Record<string, unknown> = {}) => ({
  id: nextId++,
  date,
  type: 'expense',
  amount,
  description: '',
  beneficiary: '',
  payor: '',
  category_id: null as number | null,
  ...more,
})
/** Three grocery runs a month, so that every month counts as tracked. */
const tracked = (months: readonly string[]) =>
  months.flatMap((month) =>
    [3, 11, 19].map((day) =>
      spent(`${month}-${String(day).padStart(2, '0')}`, 50, {
        category_id: FOOD,
        beneficiary: 'Example Market',
      })
    )
  )

const read = (over: Partial<CarEntriesInput>) =>
  carEntries({
    today: TODAY,
    currency: 'EUR',
    entries: [],
    categories: CATEGORIES,
    bills: [],
    payments: [],
    loanPayments: [],
    loans: [],
    ...over,
  })
const bill = (id: number, name: string, amount: number, more: Record<string, unknown> = {}) => ({
  id,
  name,
  amount,
  frequency: 'monthly',
  is_active: 1,
  category_id: null,
  loan_id: null,
  profile_id: 1,
  ...more,
})
const brief = (rows: readonly FoundRow[]) =>
  rows.map((row) => [row.from, row.id, row.name, rowYear(row), row.part, row.tick])
const ticked = (rows: readonly FoundRow[]): CarPick[] =>
  rows.map(({ from, id, part, tick }) => ({ from, id, part: tick ? part : null }))

describe('a month’s pay', () => {
  const months = YEAR.slice(-3)
  const paid = (date: string, amount: number, more: Record<string, unknown> = {}) =>
    spent(date, amount, { type: 'income', ...more })

  it('is what came in over the tracked months, and what of it was kept', () => {
    const { pay } = read({
      entries: [
        ...tracked(months),
        paid('2026-09-01', 2400),
        paid('2026-10-01', 2400),
        paid('2026-11-01', 2500.01, { amount: 1, amount_local: 2500.01 }),
        // This month is not over; money lent and a transfer are neither pay nor spending.
        paid('2026-12-01', 9999),
        paid('2026-10-09', 80, { category_id: LENT }),
        spent('2026-10-09', 75, { category_id: LENT }),
        spent('2026-10-20', 600, { type: 'transfer' }),
      ],
    })
    expect(pay).toEqual({ income: 243334, kept: 228334 })
  })

  it('can be less than what goes out', () => {
    const entries = [...tracked(months), paid('2026-10-01', 300)]
    expect(read({ entries }).pay).toEqual({ income: 10000, kept: -5000 })
  })

  it('is not there without income, or without enough months', () => {
    expect(read({ entries: tracked(months) }).pay).toBeNull()
    expect(flowsPerMonth({ transactions: [], categories: [] }, [])).toEqual({
      income: 0,
      spending: 0,
    })
    expect(
      read({ entries: [...tracked(months.slice(1)), paid('2026-10-01', 2400)] }).pay
    ).toBeNull()
  })
})

describe('the window', () => {
  it('is the twelve months before this one, and only the tracked of them', () => {
    expect(windowStart(TODAY)).toBe('2025-12-01')
    expect(windowStart('2026-01-31')).toBe('2025-01-01')
    const found = read({
      entries: [
        ...tracked(['2025-11', ...YEAR.filter((month) => month !== '2026-04'), '2026-12']),
        spent('2026-04-10', 60, { category_id: FUEL }),
        spent('2026-05-10', 70, { category_id: FUEL }),
      ],
    })
    expect(found.months).toEqual(YEAR.filter((month) => month !== '2026-04'))
    const fuel = found.groups.find((group) => group.category === FUEL)!
    expect(fuel.entries).toBe(1)
    expect(fuel.cents.reduce((a, b) => a + b, 0)).toBe(7000)
  })

  it('makes no average of two months, and still finds the bills', () => {
    const found = read({
      entries: [...tracked(['2026-10', '2026-11']), spent('2026-11-10', 60, { category_id: FUEL })],
      bills: [bill(7, 'Car Insurance', 30)],
    })
    expect(found.months).toEqual([])
    expect(found.groups).toEqual([])
    expect(brief(foundRows(found, []))).toEqual([
      ['bill', 7, 'Car Insurance', 36000, 'insurance', true],
    ])
  })
})

describe('an entry counts once', () => {
  const entries = [
    ...tracked(YEAR),
    // A category that says one thing takes all of its entries, whoever was paid.
    spent('2026-01-05', 80, { category_id: FUEL, beneficiary: 'Tidemark Petrol' }),
    spent('2026-02-05', 90, { category_id: FUEL, beneficiary: 'Corner Shop Example' }),
    // A broad one is split by payee, and by what the text says when the payee does not.
    spent('2026-03-05', 70, { category_id: TRANSPORT, beneficiary: 'Tidemark Petrol' }),
    spent('2026-03-09', 20, { category_id: TRANSPORT, beneficiary: 'City Transit Pass' }),
    spent('2026-03-12', 15, { category_id: TRANSPORT, description: 'Parking, Example Square' }),
    spent('2026-03-15', 33, { category_id: TRANSPORT, beneficiary: 'Somebody Example' }),
    spent('2026-04-15', 11, { category_id: null, beneficiary: 'Tidemark Petrol' }),
    // Not the person's cost.
    spent('2026-05-15', 99, { category_id: LENT, beneficiary: 'Example Parking' }),
    spent('2026-05-16', 99, { category_id: FUEL, type: 'income' }),
  ]

  it('in the first row that takes it', () => {
    const rows = foundRows(read({ entries }), [])
    expect(brief(rows)).toEqual([
      ['category', FUEL, 'Fuel', 17000, 'energy', true],
      ['seen', 'energy', 'Tidemark Petrol', 8100, 'energy', true],
      ['seen', 'parking', 'Parking, Example Square', 1500, 'parking', true],
      ['rest', TRANSPORT, 'Transportation', 3300, null, false],
      ['seen', 'transit', 'City Transit Pass', 2000, null, false],
    ])
    expect(rows.map((row) => row.entries)).toEqual([2, 2, 1, 1, 1])
    expect(rows.at(-1)!.doubt).toBe('transit')
  })

  it('whatever the person adds: a payee is taken out of its category, a category whole', () => {
    const found = read({ entries })
    const all = foundRows(found, []).reduce((sum, row) => sum + rowYear(row), 0)
    const picks: CarPick[] = [{ from: 'payee', id: 'corner shop example', part: null }]
    const rows = foundRows(found, picks)
    expect(brief(rows)).toContainEqual([
      'payee',
      'corner shop example',
      'Corner Shop Example',
      9000,
      null,
      false,
    ])
    expect(brief(rows)).toContainEqual(['category', FUEL, 'Fuel', 8000, 'energy', true])
    expect(rows.reduce((sum, row) => sum + rowYear(row), 0)).toBe(all)

    const food = foundRows(found, [{ from: 'category', id: FOOD, part: 'service' }])
    expect(brief(food)).toContainEqual(['category', FOOD, 'Groceries', 180000, null, false])
  })

  it('and a saved list does not change what its rows come to', () => {
    const found = read({ entries })
    const rows = foundRows(found, [])
    expect(foundRows(found, ticked(rows))).toEqual(rows)
  })
})

describe('bills', () => {
  const insurance = bill(7, 'Insurance', 30, { category_id: CAR })
  const registration = bill(8, 'Car registration', 310, { frequency: 'yearly' })

  it('are the car’s by their name or their category, a year of each', () => {
    const rows = foundRows(
      read({
        bills: [insurance, registration, bill(9, 'Gym Example', 40), bill(10, 'Kasko', 5)],
      }),
      []
    )
    expect(brief(rows.filter((row) => row.from === 'bill'))).toEqual([
      ['bill', 7, 'Insurance', 36000, 'insurance', true],
      ['bill', 8, 'Car registration', 31000, 'registration', true],
      ['bill', 10, 'Kasko', 6000, 'insurance', true],
    ])
  })

  it('leave out a paused one and one that repays a loan, with what they paid', () => {
    const paidLoan = spent('2026-02-01', 339, { category_id: CAR, beneficiary: 'Example Bank' })
    const found = read({
      entries: [...tracked(YEAR), paidLoan, spent('2026-02-03', 12, { category_id: CAR })],
      bills: [
        bill(7, 'Car Insurance', 30, { is_active: 0 }),
        bill(8, 'Car Loan', 339, { loan_id: 4 }),
      ],
      payments: [{ bill_id: 8, transaction_id: paidLoan.id }],
    })
    expect(found.bills).toEqual([])
    expect(brief(foundRows(found, []))).toEqual([['rest', CAR, 'Car', 1200, 'energy', true]])
  })

  it('keep what they paid out of the other rows', () => {
    const paid = spent('2026-02-01', 30, { category_id: CAR, beneficiary: 'Example Insurer' })
    const other = spent('2026-02-03', 12, { category_id: CAR })
    const found = read({
      entries: [...tracked(YEAR), paid, other],
      bills: [insurance],
      payments: [{ bill_id: 7, transaction_id: paid.id }],
    })
    expect(brief(foundRows(found, []))).toEqual([
      ['bill', 7, 'Insurance', 36000, 'insurance', true],
      ['rest', CAR, 'Car', 1200, 'energy', true],
    ])
  })

  it('are ticked alone when entries they never matched pay for the same policy', () => {
    const found = read({
      entries: [
        ...tracked(YEAR),
        ...YEAR.map((month) => spent(`${month}-04`, 30, { beneficiary: 'Example Car Insurance' })),
      ],
      bills: [insurance],
    })
    expect(brief(foundRows(found, []))).toEqual([
      ['bill', 7, 'Insurance', 36000, 'insurance', true],
      ['seen', 'insurance', 'Example Car Insurance', 36000, 'insurance', false],
    ])
  })
})

it('asks what gas and a garage are, and ticks neither', () => {
  const gas = { id: 9, name: 'Gas', profile_id: 1 }
  const rows = foundRows(
    read({
      categories: [...CATEGORIES, gas],
      entries: [
        ...tracked(YEAR),
        spent('2026-02-01', 60, { category_id: 9 }),
        spent('2026-02-02', 50, { category_id: TRANSPORT, beneficiary: 'Old Mill Garage' }),
      ],
    }),
    []
  )
  expect(rows.map((row) => [row.name, row.doubt, row.tick])).toEqual([
    ['Gas', 'gas', false],
    ['Old Mill Garage', 'garage', false],
  ])
})

describe('a year from fewer months', () => {
  const half = MONTHS.slice(5, 11)
  const found = read({
    entries: [
      ...tracked(half),
      spent('2026-07-05', 100, { category_id: FUEL }),
      spent('2026-08-05', 400, { beneficiary: 'Example Car Insurance' }),
      ...half.map((month) => spent(`${month}-06`, 25, { beneficiary: 'Example Auto Service' })),
    ],
  })

  it('stretches what runs all year, and leaves a yearly payment as it is', () => {
    expect(found.months).toHaveLength(6)
    const year = Object.fromEntries(foundRows(found, []).map((row) => [row.part, rowYear(row)]))
    // 100 of fuel in six months, one policy, and a garage paid every month.
    expect(year).toEqual({ energy: 20000, insurance: 40000, service: 30000 })
  })

  it('goes by the part the person chose', () => {
    const row = foundRows(found, []).find((one) => one.part === 'insurance')!
    expect(rowYear(row, 'tolls')).toBe(80000)
  })
})

describe('a loan', () => {
  const terms = {
    principal: 12000,
    interest_rate: 6,
    start_date: '2025-07-01',
    term_months: 24,
    rate_periods: [],
    prepayments: [{ month: 20, amount: 500 }],
  }
  const loans = [
    { id: 4, name: 'Car Loan', profile_id: 1, terms },
    { id: 5, name: 'Mortgage', profile_id: 1, terms: { ...terms, term_months: 240 } },
    { id: 6, name: 'Old car loan', profile_id: 1, terms: { ...terms, start_date: '2015-01-01' } },
  ]

  it('is found by its name while something is owed, with the months left', () => {
    const found = read({ loans })
    expect(found.loans.map((loan) => loan.id)).toEqual([4, 5])
    const [car] = found.loans
    // 18 of 24 are due by 22 December, and the extra 500 in month 20 shortens the rest.
    expect(car.debt.length).toBeGreaterThanOrEqual(5)
    expect(car.debt.length).toBeLessThanOrEqual(6)
    expect(car.debt.reduce((sum, month) => sum + month.principal, 0)).toBe(car.owed)
    expect(car.debt.at(-1)!.left).toBe(0)
    expect(car.debt[1].principal).toBeGreaterThan(50000)
    expect(brief(foundRows(found, []))).toEqual([
      ['loan', 4, 'Car Loan', car.payment * 12, 'loan', true],
    ])
    // Any other is there once the person chose it.
    expect(foundRows(found, [{ from: 'loan', id: 5, part: 'loan' }]).map((row) => row.id)).toEqual(
      expect.arrayContaining([4, 5])
    )
  })

  it('is the car’s debt once ticked, and a typed debt wins over it', () => {
    const found = read({ loans })
    const picks: CarPick[] = [{ from: 'loan', id: 4, part: 'loan' }]
    const costs = foundCosts(found, picks)
    const plan = { ...emptyCarPlan(), worth: 9000, picks }
    const car = carFromPlan(plan, TODAY, 'EUR', costs)
    expect(car.owed).toBe(found.loans[0].owed)
    expect(carReadings(car).kept).toBe(found.loans[0].owed)
    const typed = carFromPlan(
      { ...plan, owed: { amount: 1000, rate: 5, months: 10, on: TODAY } },
      TODAY,
      'EUR',
      costs
    )
    expect(typed.owed).toBe(100000)
  })
})

describe('an entry that names Ina', () => {
  const rowsOf = (more: Record<string, unknown>) =>
    foundRows(read({ entries: [...tracked(YEAR), spent('2026-10-05', 40, more)] }), [])

  it('is asked about when a payee alone does not tell a station from a person', () => {
    const [asked, ...others] = rowsOf({ beneficiary: 'Ina' })
    expect(asked).toMatchObject({ id: 'station', part: 'energy', tick: false, doubt: 'station' })
    expect(others).toEqual([])
    const picks: CarPick[] = [{ from: 'seen', id: 'station', part: 'energy' }]
    expect(checkCarCosts({ cars: [{ picks }] }, TODAY)).toMatchObject({
      ok: true,
      value: { cars: [{ picks }] },
    })
  })

  it('is fuel when its description names the station', () => {
    const [row] = rowsOf({ beneficiary: 'Ina', description: 'INA BP 0512' })
    expect(row).toMatchObject({ part: 'energy', tick: true, doubt: null })
  })

  it('is no payee when the name stands in the description, or in a gift', () => {
    expect(rowsOf({ description: 'Ina, birthday present' })).toEqual([])
    expect(rowsOf({ description: 'INA EXAMPLE SJEVER' })[0].tick).toBe(false)
    expect(rowsOf({ beneficiary: 'Example Toys', description: 'Ina, birthday present' })).toEqual(
      []
    )
  })
})

describe('an entry under Car that may be no running cost', () => {
  const LOAN = {
    id: 4,
    name: 'Car Loan',
    profile_id: 1,
    // 250 a month, without interest.
    terms: {
      principal: 12000,
      interest_rate: 0,
      start_date: '2025-07-01',
      term_months: 48,
      rate_periods: [],
      prepayments: [],
    },
  }
  const every = (amount: number, more: Record<string, unknown>) =>
    YEAR.map((month) => spent(`${month}-08`, amount, { category_id: CAR, ...more }))
  const rowsOf = (more: Partial<CarEntriesInput>) =>
    foundRows(read({ ...more, entries: [...tracked(YEAR), ...(more.entries ?? [])] }), [])
  const asked = (rows: readonly FoundRow[]) =>
    rows.map((row) => [row.id, row.name, rowYear(row), row.part, row.tick, row.doubt])

  it('is an installment when it is the loan’s payment, and is not counted beside it', () => {
    const entries = [...every(250, { beneficiary: 'Example Bank' }), ...every(30, {})]
    const rows = rowsOf({ entries, loans: [LOAN] })
    expect(asked(rows)).toEqual([
      [CAR, 'Car', 36000, 'energy', true, null],
      [4, 'Car Loan', 300000, 'loan', true, null],
      ['installment', 'Example Bank', 300000, null, false, 'installment'],
    ])
    expect(
      foundCosts(read({ entries: [...tracked(YEAR), ...entries], loans: [LOAN] }), ticked(rows))
    ).toMatchObject({ running: { energy: { cents: 36000 } }, loan: { id: 4 } })
  })

  it.each([
    ['Rata kredita auto', 'Example Bank'],
    ['Otplata', ''],
    ['', 'Leasing Example'],
    ['Installment 14', 'Somebody Example'],
    ['Car loan', ''],
  ])('is one by its words: %s %s', (description, beneficiary) => {
    const entries = every(190, { description, beneficiary })
    expect(rowsOf({ entries }).map((row) => [row.id, row.tick, row.doubt])).toEqual([
      ['installment', false, 'lease'],
    ])
    expect(rowsOf({ entries, loans: [LOAN] }).at(-1)!.doubt).toBe('installment')
  })

  it('matches a payment to within one percent, and the payments of a loan repaid since', () => {
    const paid = (amount: number, loans = [LOAN]) =>
      rowsOf({ entries: every(amount, { beneficiary: 'Example Bank' }), loans }).some(
        (row) => row.id === 'installment'
      )
    expect([247.4, 247.5, 252.5, 252.6].map((amount) => paid(amount))).toEqual([
      false,
      true,
      true,
      false,
    ])
    const over = { ...LOAN, terms: { ...LOAN.terms, term_months: 12, principal: 3000 } }
    expect(paid(250, [over])).toBe(true)
    const longOver = { ...over, terms: { ...over.terms, start_date: '2015-01-01' } }
    expect(paid(250, [longOver])).toBe(false)
  })

  it('stays what its name says: a tank for the same money, a policy paid in installments', () => {
    const entries = [
      ...every(250, { beneficiary: 'Tidemark Petrol' }),
      ...every(40, { description: 'Kasko, rata 3' }),
    ]
    expect(asked(rowsOf({ entries, loans: [LOAN] }))).toEqual([
      ['energy', 'Tidemark Petrol', 300000, 'energy', true, null],
      ['insurance', 'Kasko, rata 3', 48000, 'insurance', true, null],
      [4, 'Car Loan', 300000, 'loan', true, null],
    ])
  })

  it('is not on the list from a category that is not about a car', () => {
    const entries = YEAR.map((month) =>
      spent(`${month}-08`, 250, { category_id: FOOD, description: 'Installment' })
    )
    expect(rowsOf({ entries, loans: [LOAN] }).map((row) => row.from)).toEqual(['loan'])
  })

  it('is asked about from 2,000 euros on: the car itself, or a repair', () => {
    const entries = [
      ...every(30, {}),
      spent('2026-03-04', 9500, { category_id: CAR, beneficiary: 'Example Motors' }),
      spent('2026-05-04', 2000, { category_id: CAR, beneficiary: 'Autoservis Example' }),
      spent('2026-06-04', 1999.99, { category_id: CAR, beneficiary: 'Example Motors' }),
      spent('2026-07-04', 2400, { category_id: CAR, beneficiary: 'Example insurance for cars' }),
    ]
    expect(asked(rowsOf({ entries }))).toEqual([
      ['insurance', 'Example insurance for cars', 240000, 'insurance', true, null],
      [CAR, 'Car', 235999, 'energy', true, null],
      ['price', '', 1150000, 'service', false, 'price'],
    ])
  })

  it('goes by what 2,000 euros are in the person’s currency', () => {
    const asks = (currency: string, amount: number) =>
      rowsOf({
        currency,
        entries: [spent('2026-03-04', amount, { category_id: CAR, beneficiary: 'Example Motors' })],
      }).some((row) => row.id === 'price')
    expect(asks('USD', 2000)).toBe(false)
    expect(asks('USD', 2500)).toBe(true)
    expect(asks('JPY', 9500)).toBe(false)
  })

  it('stays apart when the person adds the category whole', () => {
    const entries = [
      ...every(250, { beneficiary: 'Example Bank' }),
      ...every(30, {}),
      spent('2026-03-04', 9500, { category_id: CAR, beneficiary: 'Example Motors' }),
    ]
    const found = read({ entries: [...tracked(YEAR), ...entries], loans: [LOAN] })
    const rows = foundRows(found, [{ from: 'category', id: CAR, part: 'service' }])
    expect(brief(rows)).toContainEqual(['category', CAR, 'Car', 36000, null, false])
    expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining(['installment', 'price']))
  })
})

describe('what is ticked', () => {
  const found = read({
    entries: [
      ...tracked(YEAR),
      ...YEAR.map((month) => spent(`${month}-05`, 100, { category_id: FUEL })),
      spent('2026-03-12', 15, { beneficiary: 'Example Parking' }),
    ],
    bills: [bill(7, 'Car Insurance', 120)],
  })

  it('counts nothing until then', () => {
    expect(foundCosts(found, [])).toEqual({ running: {}, loan: null, held: 0 })
  })

  it('takes the place of the typical figure, and gives way to a typed one', () => {
    const picks = ticked(foundRows(found, []))
    const costs = foundCosts(found, picks)
    expect(costs.running).toEqual({
      energy: { cents: 120000, source: 'entries' },
      insurance: { cents: 144000, source: 'bill' },
      parking: { cents: 1500, source: 'entries' },
    })
    const plan = {
      ...emptyCarPlan(),
      picks,
      costs: { parking: { amount: 45, per: 'month' as const } },
    }
    const { running } = carFromPlan(plan, TODAY, 'EUR', costs)
    expect(running.energy).toEqual({ cents: 120000, source: 'entries' })
    expect(running.parking).toEqual({ cents: 54000, source: 'typed' })
    expect(running.tyres.source).toBe('typical')
  })

  it('adds up the rows of one part, and says entries when one of them is', () => {
    const costs = foundCosts(found, [
      { from: 'bill', id: 7, part: 'insurance' },
      { from: 'seen', id: 'parking', part: 'insurance' },
      { from: 'category', id: 99, part: 'energy' },
    ])
    expect(costs.running).toEqual({ insurance: { cents: 145500, source: 'entries' } })
  })
})

describe('what the ledger holds of what is ticked', () => {
  const months = YEAR.slice(-3)
  const LOANS = 6
  const MOVED = 7
  const loan = (id: number, name: string, over: Record<string, unknown> = {}) => ({
    id,
    name,
    profile_id: 1,
    // 250 a month, without interest.
    terms: {
      principal: 12000,
      interest_rate: 0,
      start_date: '2025-07-01',
      term_months: 48,
      rate_periods: [],
      prepayments: [],
      ...over,
    },
  })
  const CAR_LOAN = loan(4, 'Car Loan')
  const PAY = months.map((month) => spent(`${month}-01`, 2400, { type: 'income' }))
  const each = (amount: number, more: Record<string, unknown>) =>
    months.map((month) => spent(`${month}-08`, amount, more))
  const paidBy = (id: number, entries: readonly { id: number }[]) =>
    entries.map((entry) => ({ bill_id: id, transaction_id: entry.id }))
  const ledger = (over: Partial<CarEntriesInput>) =>
    read({
      loans: [CAR_LOAN],
      categories: [
        ...CATEGORIES,
        { id: LOANS, name: 'Loan payments', profile_id: 1, exclude_from_totals: 1 },
        { id: MOVED, name: 'Transfers', type: 'transfer', profile_id: 1 },
      ],
      ...over,
      entries: [...tracked(months), ...PAY, ...(over.entries ?? [])],
    })
  const LOAN_PICK: CarPick = { from: 'loan', id: 4, part: 'loan' }
  const FUEL_PICK: CarPick = { from: 'category', id: FUEL, part: 'energy' }
  /**
   * What is held a month, checked against the ledger without those entries: what is kept there is
   * more by just that.
   */
  const held = (
    over: Partial<CarEntriesInput>,
    picks: readonly CarPick[],
    gone: readonly { id: number }[]
  ) => {
    const found = ledger(over)
    const { held: month, loan: owed } = foundCosts(found, picks)
    const ids = new Set(gone.map((entry) => entry.id))
    const without = ledger({
      ...over,
      entries: (over.entries ?? []).filter((entry) => !ids.has(entry.id)),
    })
    expect(month).toBe(without.pay!.kept - found.pay!.kept)
    return { month, loan: owed?.id ?? null }
  }

  it('is nothing for a loan without an installment in it', () => {
    const fuel = each(60, { category_id: FUEL })
    expect(held({ entries: fuel }, [LOAN_PICK, FUEL_PICK], fuel)).toEqual({ month: 6000, loan: 4 })
    expect(held({ entries: fuel }, [LOAN_PICK], [])).toEqual({ month: 0, loan: 4 })
  })

  it('is the installments that paid a bill naming the loan', () => {
    // Two of the three months, one of them with a fee on top.
    const [, second, third] = each(250, { beneficiary: 'Example Bank' })
    const entries = [second, { ...third, amount: 262 }]
    const over = {
      entries,
      bills: [bill(8, 'Car Loan', 250, { loan_id: 4 })],
      payments: paidBy(8, entries),
    }
    expect(held(over, [LOAN_PICK], entries).month).toBe(Math.round(51200 / 3))
    // Another loan's, or none ticked: nothing goes with this car.
    expect(held(over, [], [])).toEqual({ month: 0, loan: null })
    const other = { ...over, loans: [CAR_LOAN, loan(5, 'Personal loan')] }
    expect(held(other, [{ ...LOAN_PICK, id: 5 }], [])).toEqual({ month: 0, loan: 5 })
    const theirs = { ...other, bills: [bill(8, 'Personal loan', 250, { loan_id: 5 })] }
    expect(held(theirs, [LOAN_PICK], [])).toEqual({ month: 0, loan: 4 })
  })

  it('is what was linked to the loan on Loans, under any category and of any amount', () => {
    // An installment, one the bank took with a fee, and an extra payment on the last of the days.
    const [first, second, third] = each(250, { beneficiary: 'Example Bank' })
    const entries = [
      first,
      { ...second, amount: 262 },
      { ...third, amount: 1000, category_id: CAR },
    ]
    const linked = entries.map((entry) => ({ loan_id: 4, transaction_id: entry.id }))
    const over = { entries, loanPayments: linked }
    expect(held(over, [LOAN_PICK], entries)).toEqual({ month: Math.round(151200 / 3), loan: 4 })
    // And none of it is a row that asks: the person has said what it is.
    expect(ledger(over).groups.filter((group) => group.category !== FOOD)).toEqual([])
    // One entry can stand for an installment and an extra payment of the same loan: counted once.
    const twice = { ...over, loanPayments: [...linked, linked[2]] }
    expect(held(twice, [LOAN_PICK], entries).month).toBe(Math.round(151200 / 3))
    // Another loan's stays out of the car's.
    const theirs = linked.map((one) => ({ ...one, loan_id: 5 }))
    const other = { entries, loanPayments: theirs, loans: [CAR_LOAN, loan(5, 'Personal loan')] }
    expect(held(other, [LOAN_PICK], [])).toEqual({ month: 0, loan: 4 })
  })

  it('is the installments under a category about cars, to within one percent of the payment', () => {
    const near = each(252.5, { category_id: CAR, beneficiary: 'Example Bank' })
    const far = each(190, { category_id: CAR, beneficiary: 'Leasing Example' })
    const elsewhere = each(250, { category_id: FOOD, beneficiary: 'Example Bank' })
    const over = { entries: [...near, ...far, ...elsewhere] }
    expect(held(over, [LOAN_PICK], near)).toEqual({ month: 25250, loan: 4 })
    // Of two loans with one payment, the one named after a car; else the closer one.
    expect(held({ ...over, loans: [loan(3, 'Boat'), CAR_LOAN] }, [LOAN_PICK], near).month).toBe(
      25250
    )
    const dearer = { ...over, loans: [loan(5, 'Boat', { principal: 12120 }), CAR_LOAN] }
    expect(held(dearer, [LOAN_PICK], []).month).toBe(0)
  })

  it('is what paid a ticked bill, not what the bill says', () => {
    const over = { bills: [bill(7, 'Car Insurance', 120)] }
    const picks: CarPick[] = [{ from: 'bill', id: 7, part: 'insurance' }]
    expect(held(over, picks, []).month).toBe(0)
    const paid = each(118, { beneficiary: 'Example Insurer' }).slice(1)
    const settled = { ...over, entries: paid, payments: paidBy(7, paid) }
    expect(held(settled, picks, paid).month).toBe(Math.round(23600 / 3))
    expect(held(settled, [{ ...picks[0], part: null }], []).month).toBe(0)
  })

  it('has each entry once, when the installments are ticked as a cost beside the loan', () => {
    const entries = each(250, { category_id: CAR, beneficiary: 'Example Bank' })
    const asCost: CarPick = { from: 'seen', id: 'installment', part: 'service' }
    const payee: CarPick = { from: 'payee', id: 'example bank', part: 'service' }
    for (const picks of [
      [LOAN_PICK],
      [asCost],
      [LOAN_PICK, asCost],
      [LOAN_PICK, payee],
      [LOAN_PICK, { ...payee, part: null }],
    ]) {
      expect(held({ entries }, picks, entries).month).toBe(25000)
    }
  })

  it('is nothing of what is no spending: a loan’s own category, or money only moved', () => {
    for (const category_id of [LOANS, MOVED]) {
      const paid = each(250, { category_id, beneficiary: 'Example Bank' })
      const fuel = each(60, { category_id, beneficiary: 'Tidemark Petrol' })
      const over = {
        entries: [...paid, ...fuel],
        bills: [bill(8, 'Car Loan', 250, { loan_id: 4 })],
        payments: paidBy(8, paid),
      }
      const picks: CarPick[] = [LOAN_PICK, { from: 'seen', id: 'energy', part: 'energy' }]
      expect(held(over, picks, [...paid, ...fuel]).month).toBe(0)
    }
  })

  it('is an average of the months there are, without stretching them to a year', () => {
    const once = each(90, { beneficiary: 'Example Parking' }).slice(2)
    const picks: CarPick[] = [{ from: 'seen', id: 'parking', part: 'parking' }]
    expect(held({ entries: once }, picks, once).month).toBe(3000)
    expect(foundCosts(read({ loans: [CAR_LOAN] }), [LOAN_PICK]).held).toBe(0)
  })
})

describe('a saved decision', () => {
  const save = (picks: unknown) => checkCarCosts({ cars: [{ picks }] }, TODAY)

  it('keeps what fits, once each', () => {
    const picks = [
      { from: 'category', id: 12, part: 'energy' },
      { from: 'seen', id: 'transit', part: null },
      { from: 'payee', id: 'corner shop example', part: 'service' },
      { from: 'loan', id: 4, part: 'loan' },
    ]
    const saved = save([...picks, { from: 'category', id: 12, part: null }])
    expect(saved.ok && saved.value.cars[0].picks).toEqual(picks)
  })

  it.each([
    ['no list', 'all'],
    ['an unknown source', [{ from: 'tag', id: 1, part: null }]],
    ['an unknown part', [{ from: 'bill', id: 1, part: 'snacks' }]],
    ['a bill as a loan', [{ from: 'bill', id: 1, part: 'loan' }]],
    ['a loan as fuel', [{ from: 'loan', id: 1, part: 'energy' }]],
    ['an id that is none', [{ from: 'category', id: 'Fuel', part: null }]],
    ['a payee without a name', [{ from: 'payee', id: '', part: null }]],
    ['a word nobody looks for', [{ from: 'seen', id: 'cinema', part: null }]],
    ['too many', Array.from({ length: 301 }, (_, i) => ({ from: 'bill', id: i + 1, part: null }))],
  ])('refuses %s', (_, picks) => {
    const refused = save(picks)
    expect(!refused.ok && refused.fields).toEqual({ 'cars.0.picks': CAR_COSTS_MESSAGES.picks })
  })

  it('follows its rows to their new ids, and leaves out what the backup lacks', () => {
    const cars = {
      cars: [
        {
          ...emptyCarPlan(),
          picks: [
            { from: 'category', id: 12, part: 'energy' },
            { from: 'rest', id: 13, part: null },
            { from: 'bill', id: 12, part: 'insurance' },
            { from: 'loan', id: 12, part: 'loan' },
            { from: 'loan', id: 14, part: null },
            { from: 'payee', id: 'example', part: 'service' },
          ],
        },
        { name: 'No picks yet' },
      ],
    }
    const moved = {
      category: new Map([
        [12, 40],
        [13, 41],
      ]),
      bill: new Map([[12, 50]]),
      loan: new Map([[12, 60]]),
    }
    const want = {
      cars: [
        {
          ...emptyCarPlan(),
          picks: [
            { from: 'category', id: 40, part: 'energy' },
            { from: 'rest', id: 41, part: null },
            { from: 'bill', id: 50, part: 'insurance' },
            { from: 'loan', id: 60, part: 'loan' },
            { from: 'payee', id: 'example', part: 'service' },
          ],
        },
        { name: 'No picks yet' },
      ],
    }
    expect(withPicksMoved(cars, moved)).toEqual(want)
    expect(JSON.parse(withPicksMoved(JSON.stringify(cars), moved) as string)).toEqual(want)
    for (const other of ['{not json', null, { cars: 'one' }]) {
      expect(withPicksMoved(other, moved)).toBe(other)
    }
  })
})

describe('what can be added', () => {
  const found = read({
    entries: [
      ...tracked(YEAR),
      ...YEAR.map((month) => spent(`${month}-05`, 60, { category_id: FUEL, beneficiary: 'Pump' })),
      ...YEAR.map((month) => spent(`${month}-06`, 20, { beneficiary: 'Groceries' })),
      ...YEAR.map((month) => spent(`${month}-07`, 30, { beneficiary: 'Bracken Yard' })),
    ],
    bills: [bill(7, 'Car Insurance', 30), bill(8, 'Rent', 700)],
  })
  const names = (picks: CarPick[]) => addable(found, picks).map((row) => [row.from, row.name])

  it('is what has no row yet, dearest first, and no payee that is a category by another name', () => {
    expect(foundRows(found, []).map((row) => row.name)).toEqual(['Fuel', 'Car Insurance'])
    expect(names([])).toEqual([
      ['bill', 'Rent'],
      ['category', 'Groceries'],
      ['payee', 'Example Market'],
      ['payee', 'Pump'],
      ['payee', 'Bracken Yard'],
    ])
  })

  it('leaves out what was added', () => {
    const picks: CarPick[] = [
      { from: 'payee', id: 'bracken yard', part: 'service' },
      { from: 'bill', id: 8, part: null },
    ]
    expect(names(picks)).toEqual([
      ['category', 'Groceries'],
      ['payee', 'Example Market'],
      ['payee', 'Pump'],
    ])
  })
})
