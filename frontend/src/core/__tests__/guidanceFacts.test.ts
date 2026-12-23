/**
 * The person's numbers the circles read (shared/guidance/facts.ts): the window the averages run
 * over, income and spending, what is needed every month, the money a person can reach and a
 * current account's low point, debts with cards and overdrafts, invested money and the savings
 * rate. The thresholds it shares with the official figures are held to them here.
 */
import { describe, expect, it } from 'vitest'
import { addCalendarMonths } from '../../../../shared/calendarMonths'
import { factsAnswersOf, readAnswers } from '../../../../shared/guidance/answers'
import { bandFor, bandsFor } from '../../../../shared/guidance/benchmarks'
import {
  FIRST_CUSHION_MONTHS,
  FULL_CUSHION_MONTHS,
  placeCircle,
} from '../../../../shared/guidance/circles'
import { circleQuestions } from '../../../../shared/guidance/circleView'
import {
  balanceMoves,
  CARD_PAYMENT_MONTHS,
  cushionOf,
  debtsOf,
  EXPENSIVE_DEBT_RATE,
  guidanceFacts,
  investedOf,
  liquidOf,
  liquidPartsOf,
  LOAN_PRINCIPAL_IS_SAVING,
  subscriptionsOf,
  windowMonths,
  yearlyBillsOf,
} from '../../../../shared/guidance/facts'
import { kindForName } from '../../../../shared/guidance/kinds'
import { REGIONS } from '../../../../shared/guidance/region'
import { amortize } from '../../../../shared/loanSchedule'
import { computeBalanceDeltas } from '../storage/idb'
import type {
  FactsAccount,
  FactsBill,
  FactsEntry,
  GuidanceInput,
} from '../../../../shared/guidance/facts'

const TODAY = '2026-10-11'

/** 'YYYY-MM' `n` months before October 2026. */
const ago = (n: number) => addCalendarMonths('2026-10-01', -n).slice(0, 7)

function entry(date: string, over: Partial<FactsEntry> = {}): FactsEntry {
  return { date, type: 'expense', amount: 10, category_id: 1, ...over }
}

/** One month: income, and three expenses (so the month is tracked) adding up to `spent`. */
function month(ym: string, earned: number, spent: number, over: Partial<FactsEntry> = {}) {
  return [
    entry(`${ym}-01`, { type: 'income', amount: earned, category_id: 9, ...over }),
    ...[0.5, 0.3, 0.2].map((share, i) =>
      entry(`${ym}-0${i + 2}`, { amount: spent * share, ...over })
    ),
  ]
}

const categories = [
  { id: 1, name: 'Groceries', type: 'expense', kind: 'groceries' },
  { id: 2, name: 'Eating out', type: 'expense', kind: 'eating_out' },
  { id: 9, name: 'Salary', type: 'income' },
]

function input(over: Partial<GuidanceInput> = {}): GuidanceInput {
  return {
    today: TODAY,
    region: 'DE',
    transactions: [1, 2, 3, 4].flatMap((n) => month(ago(n), 2000, 1000)),
    categories,
    accounts: [{ id: 1, type: 'savings', balance: 1500 }],
    ...over,
  }
}

describe('the window', () => {
  it('is the last twelve tracked months before this one: a month needs three entries', () => {
    const transactions = [
      ...Array.from({ length: 22 }, (_, i) => i + 1)
        .filter((n) => n !== 5)
        .flatMap((n) => month(ago(n), 2000, 1000)),
      // May 2026 has two entries, so it is not tracked.
      ...month(ago(5), 2000, 1000).slice(0, 2),
      // This month is under way.
      ...month('2026-10', 2000, 50),
    ]
    const months = windowMonths(transactions, TODAY)
    expect(months).toHaveLength(12)
    expect(months).not.toContain(ago(5))
    expect(months).not.toContain('2026-10')
    expect(months[11]).toBe(ago(1))
    expect(months[0]).toBe(ago(13))
  })

  it('averages over the months it has, once there are three', () => {
    const two = guidanceFacts(
      input({ transactions: [1, 2].flatMap((n) => month(ago(n), 2000, 1000)) })
    )
    expect(two.averaged).toBe(false)
    expect([two.income, two.spending, two.essentials, two.cushionMonths]).toEqual([
      null,
      null,
      null,
      null,
    ])
    // Liquid money is today's balances, with or without the months.
    expect(two.liquid).toBe(1500)
    expect(
      cushionOf(input({ transactions: [1, 2].flatMap((n) => month(ago(n), 2000, 1000)) }))
    ).toEqual({ liquid: 1500, essentials: null, months: null, against: 'needs' })

    const three = guidanceFacts(
      input({ transactions: [1, 2, 3].flatMap((n) => month(ago(n), 2000, 1000 * n)) })
    )
    expect(three.averaged).toBe(true)
    expect(three.spending).toBeCloseTo(2000, 6)
    expect(three.monthsInYear).toBe(3)
    expect(three.firm).toBe(false)

    // A year is on file at twelve tracked months.
    const year = (n: number) =>
      guidanceFacts(
        input({
          transactions: Array.from({ length: n }, (_, i) => i + 1).flatMap((m) =>
            month(ago(m), 2000, 1000)
          ),
        })
      )
    expect([year(11).firm, year(12).firm]).toEqual([false, true])
  })
})

describe('income and spending', () => {
  it('reads income less deductions, and spending as expenses only, in the base currency', () => {
    const transactions = [1, 2, 3].flatMap((n) => [
      ...month(ago(n), 3000, 1000),
      entry(`${ago(n)}-20`, { type: 'deduction', amount: 600, category_id: null }),
      entry(`${ago(n)}-21`, { type: 'transfer', amount: 500, category_id: null }),
      // 750 in another currency, 100 in the base one.
      entry(`${ago(n)}-22`, { amount: 750, amount_local: 100 }),
    ])
    const facts = guidanceFacts(input({ transactions }))
    expect(facts.income).toBeCloseTo(2400, 6)
    expect(facts.spending).toBeCloseTo(1100, 6)
    expect(facts.annualSpending).toBeCloseTo(13200, 6)
  })

  it('leaves the support the person expects to stop out of their own income', () => {
    const transactions = [1, 2, 3].flatMap((n) => [
      ...month(ago(n), 430, 600),
      entry(`${ago(n)}-15`, { type: 'income', amount: 250, category_id: 8 }),
    ])
    const facts = guidanceFacts(input({ transactions, answers: { supportCategoryIds: [8] } }))
    expect(facts.income).toBeCloseTo(680, 6)
    expect(facts.ownIncome).toBeCloseTo(430, 6)
    expect(guidanceFacts(input({ transactions })).ownIncome).toBeCloseTo(680, 6)
  })

  it('says how much of the spending is filed under a category', () => {
    const transactions = [1, 2, 3].flatMap((n) => [
      ...month(ago(n), 2000, 900),
      entry(`${ago(n)}-20`, { amount: 100, category_id: null }),
    ])
    expect(guidanceFacts(input({ transactions })).sortedShare).toBeCloseTo(90, 6)
  })
})

describe('what is needed every month', () => {
  const kinds = [
    { id: 1, name: 'Groceries', type: 'expense', kind: 'groceries' },
    { id: 2, name: 'Eating out', type: 'expense', kind: 'eating_out' },
    // The person's choice beats the kind, either way.
    { id: 3, name: 'Organic box', type: 'expense', kind: 'groceries', essential: 0 },
    { id: 4, name: 'Gym', type: 'expense', kind: 'leisure', essential: 1 },
    // Nothing says: needed.
    { id: 5, name: 'Konzum', type: 'expense' },
    { id: 9, name: 'Salary', type: 'income' },
  ]
  const transactions = [1, 2, 3].flatMap((n) => [
    entry(`${ago(n)}-01`, { type: 'income', amount: 3000, category_id: 9 }),
    entry(`${ago(n)}-02`, { amount: 400, category_id: 1 }),
    entry(`${ago(n)}-03`, { amount: 200, category_id: 2 }),
    entry(`${ago(n)}-04`, { amount: 50, category_id: 3 }),
    entry(`${ago(n)}-05`, { amount: 30, category_id: 4 }),
    entry(`${ago(n)}-06`, { amount: 120, category_id: 5 }),
    entry(`${ago(n)}-07`, { amount: 80, category_id: null }),
  ])

  it('is the kinds a month costs whatever happens, the person’s choices, and what nothing says', () => {
    expect(kindForName('Konzum')).toBeNull()
    const facts = guidanceFacts(input({ transactions, categories: kinds }))
    // Groceries 400, the gym 30, Konzum 120 and the 80 with no category.
    expect(facts.essentials).toBeCloseTo(630, 6)
    // Konzum and the 80 were counted only because nothing said otherwise; the rest was not.
    expect(facts.unsure).toEqual({ categories: 1, uncategorised: 80, all: false })
    expect(cushionOf(input({ transactions, categories: kinds })).against).toBe('needs')
  })

  it('in a space whose categories have no kind, is everything, and the cushion is read against it', () => {
    // Named in Croatian: no kind is guessed from a name that is not English.
    const croatian = [
      { id: 1, name: 'Najam', type: 'expense' },
      { id: 2, name: 'Hrana', type: 'expense' },
      { id: 3, name: 'Režije', type: 'expense' },
      { id: 9, name: 'Plaća', type: 'income' },
    ]
    for (const { name } of croatian) expect(kindForName(name)).toBeNull()
    const spent = [1, 2, 3].flatMap((n) => [
      entry(`${ago(n)}-01`, { type: 'income', amount: 1500, category_id: 9 }),
      entry(`${ago(n)}-02`, { amount: 500, category_id: 1 }),
      entry(`${ago(n)}-03`, { amount: 300, category_id: 2 }),
      entry(`${ago(n)}-04`, { amount: 100, category_id: 3 }),
    ])
    const facts = guidanceFacts(
      input({
        transactions: spent,
        categories: croatian,
        accounts: [{ id: 1, type: 'savings', balance: 450 }],
      })
    )
    expect(facts.essentials).toBeCloseTo(900, 6)
    expect(facts.essentials).toBeCloseTo(facts.spending!, 6)
    expect(facts.unsure.categories).toBe(3)
    // All of it was counted as needed only because nothing said otherwise.
    expect(facts.unsure.all).toBe(true)
    expect(facts.cushionMonths).toBeCloseTo(0.5, 6)
    const cushion = cushionOf(input({ transactions: spent, categories: croatian }))
    expect(cushion.essentials).toBeCloseTo(900, 6)
    // So the cushion is read against what is spent, and says so.
    expect(cushion.against).toBe('spending')
    // With two months there is no figure to read it against yet.
    const two = spent.filter((one) => one.date.slice(0, 7) !== ago(3))
    expect(guidanceFacts(input({ transactions: two, categories: croatian })).unsure.all).toBe(false)
    expect(cushionOf(input({ transactions: two, categories: croatian })).against).toBe('needs')
    // The circles place it all the same.
    expect(placeCircle(facts).circles[2].checks[0]).toMatchObject({
      id: 'first-cushion',
      met: false,
    })
  })

  it('with nothing needed at all, any money covers a month', () => {
    const optional = [
      { id: 2, name: 'Eating out', type: 'expense', kind: 'eating_out' },
      { id: 9, name: 'Salary', type: 'income' },
    ]
    const facts = guidanceFacts(
      input({
        transactions: [1, 2, 3].flatMap((n) => month(ago(n), 2000, 300, { category_id: 2 })),
        categories: optional,
      })
    )
    expect(facts.essentials).toBe(0)
    expect(facts.cushionMonths).toBe(Number.POSITIVE_INFINITY)
    expect(facts.unsure.all).toBe(false)
    // Set beside the official figures, that cushion is high.
    expect(bandFor('cushion.months', facts.region, facts.cushionMonths!)?.band).toBe('high')
  })

  it('is read against what is spent only while nothing said any of it is needed', () => {
    const against = (cats: GuidanceInput['categories']) =>
      cushionOf(
        input({
          categories: cats,
          transactions: [1, 2, 3].flatMap((n) => [
            entry(`${ago(n)}-01`, { type: 'income', amount: 1500, category_id: 9 }),
            entry(`${ago(n)}-02`, { amount: 500, category_id: 1 }),
            entry(`${ago(n)}-03`, { amount: 300, category_id: null }),
            entry(`${ago(n)}-04`, { amount: 100, category_id: 2 }),
          ]),
        })
      ).against
    const salary = { id: 9, name: 'Salary', type: 'income' }
    // Najam has no kind, so all that is needed is what nothing said about; Eating out is not.
    const najam = { id: 1, name: 'Najam', type: 'expense' }
    const eatingOut = { id: 2, name: 'Eating out', type: 'expense', kind: 'eating_out' }
    expect(against([najam, eatingOut, salary])).toBe('spending')
    // A category the profile no longer has says nothing either.
    expect(against([eatingOut, salary])).toBe('spending')
    // One needed category with a kind, or one the person ticked, and it is what is needed.
    expect(against([{ ...najam, kind: 'housing' }, eatingOut, salary])).toBe('needs')
    expect(against([{ ...najam, essential: 1 }, eatingOut, salary])).toBe('needs')
    expect(against([najam, { ...eatingOut, essential: 1 }, salary])).toBe('needs')
  })

  it('leaves out what is filed under a category that can take no kind: spent, but never counted as needed', () => {
    // An expense filed under Salary, an income category: nothing can mark it needed (only an
    // expense category stores `essential`), and the essentials question does not list it.
    const underSalary = [1, 2, 3].map((n) => entry(`${ago(n)}-08`, { amount: 60, category_id: 9 }))
    const facts = guidanceFacts(
      input({ transactions: [...transactions, ...underSalary], categories: kinds })
    )
    expect(facts.spending).toBeCloseTo(940, 6)
    // Groceries 400, the gym 30, Konzum 120 and the 80 with no category, as before.
    expect(facts.essentials).toBeCloseTo(630, 6)
    expect(facts.unsure).toEqual({ categories: 1, uncategorised: 80, all: false })

    // With it the only spending nothing says anything about, the circles ask nothing.
    const sorted = [
      { id: 1, name: 'Groceries', type: 'expense', kind: 'groceries' },
      { id: 9, name: 'Salary', type: 'income' },
    ]
    const only = guidanceFacts(
      input({
        categories: sorted,
        transactions: [1, 2, 3].flatMap((n) => [
          entry(`${ago(n)}-01`, { type: 'income', amount: 3000, category_id: 9 }),
          entry(`${ago(n)}-02`, { amount: 400, category_id: 1 }),
          entry(`${ago(n)}-03`, { amount: 60, category_id: 9 }),
        ]),
      })
    )
    expect(only.essentials).toBeCloseTo(400, 6)
    expect(only.unsure).toEqual({ categories: 0, uncategorised: 0, all: false })
    for (const circle of [3, 4] as const) {
      expect(
        circleQuestions(circle, only, { kindsAsked: false, current: circle, gate: false })
      ).not.toContain('essentials')
    }
  })

  it('counts spending under a deleted category as spending with no category', () => {
    // Before the July 2026 fix (#384), deleting a category in either runtime left its entries
    // pointing at it; today both runtimes clear the category instead. Nothing marks a category
    // that is gone needed, and the essentials question cannot list it: it is no category.
    const underGone = [1, 2, 3].map((n) => entry(`${ago(n)}-08`, { amount: 60, category_id: 42 }))
    const cleared = [1, 2, 3].map((n) => entry(`${ago(n)}-08`, { amount: 60, category_id: null }))
    const gone = guidanceFacts(
      input({ transactions: [...transactions, ...underGone], categories: kinds })
    )
    const none = guidanceFacts(
      input({ transactions: [...transactions, ...cleared], categories: kinds })
    )
    // Needed, and among what nothing said anything about, as the 80 with no category is; not a
    // category nothing said anything about, as Konzum is.
    expect(gone.essentials).toBeCloseTo(690, 6)
    expect(gone.unsure).toEqual({ categories: 1, uncategorised: 140, all: false })
    // Not sorted, and counted with the entries without a category.
    expect(gone.sortedShare).toBeCloseTo(none.sortedShare!, 6)
    expect(gone.uncategorisedEntries).toBe(none.uncategorisedEntries)
    expect(gone.windowCategories?.some((category) => category.id === 42)).toBe(false)
    expect(gone).toEqual(none)

    // With it the only spending nothing says anything about, the circles do not ask which
    // categories are needed: there is none to tick.
    const sorted = [
      { id: 1, name: 'Groceries', type: 'expense', kind: 'groceries' },
      { id: 9, name: 'Salary', type: 'income' },
    ]
    const only = guidanceFacts(
      input({
        categories: sorted,
        transactions: [1, 2, 3].flatMap((n) => [
          entry(`${ago(n)}-01`, { type: 'income', amount: 3000, category_id: 9 }),
          entry(`${ago(n)}-02`, { amount: 400, category_id: 1 }),
          entry(`${ago(n)}-03`, { amount: 60, category_id: 42 }),
        ]),
      })
    )
    expect(only.unsure).toEqual({ categories: 0, uncategorised: 60, all: false })
    for (const circle of [3, 4] as const) {
      expect(
        circleQuestions(circle, only, { kindsAsked: false, current: circle, gate: false })
      ).not.toContain('essentials')
    }
  })
})

describe('money moved between accounts', () => {
  const moving = [
    { id: 1, name: 'Groceries', type: 'expense', kind: 'groceries' },
    // Where the bank import's worldwide rules file a transfer: no kind, so needed if it counted.
    { id: 7, name: 'Transfers', type: 'expense' },
    { id: 9, name: 'Salary', type: 'income' },
  ]
  // Each month: a salary of 1,200, groceries of 400, and 1,000 put by as an expense.
  const putBy = (categoryId: number) =>
    [1, 2, 3].flatMap((n) => [
      entry(`${ago(n)}-01`, { type: 'income', amount: 1200, category_id: 9 }),
      entry(`${ago(n)}-02`, { amount: 250, category_id: 1 }),
      entry(`${ago(n)}-03`, { amount: 150, category_id: 1 }),
      entry(`${ago(n)}-04`, { amount: 1000, category_id: categoryId }),
    ])
  const savings: FactsAccount[] = [{ id: 1, type: 'savings', balance: 1000 }]

  it('filed as an expense under Transfers is neither spending nor needed', () => {
    const facts = guidanceFacts(
      input({ transactions: putBy(7), categories: moving, accounts: savings })
    )
    expect(facts.spending).toBeCloseTo(400, 6)
    expect(facts.essentials).toBeCloseTo(400, 6)
    expect(facts.sortedShare).toBeCloseTo(100, 6)
    expect(facts.unsure).toEqual({ categories: 0, uncategorised: 0, all: false })
    // The cushion: 1,000 against 400 a month, not against 1,400.
    expect(facts.cushionMonths).toBeCloseTo(2.5, 6)
    expect(
      cushionOf(input({ transactions: putBy(7), categories: moving, accounts: savings }))
    ).toEqual({ liquid: 1000, essentials: 400, months: 2.5, against: 'needs' })
    // The savings rate: 800 of 1,200 kept.
    expect(facts.savings.cash).toBeCloseTo((800 / 1200) * 100, 6)
    // Circle 2: the salary covers what is spent.
    expect(placeCircle(facts).circles.find((place) => place.circle === 2)?.checks).toEqual([
      expect.objectContaining({ id: 'own-income', met: true }),
    ])
  })

  it('is any category of transfers or accounts, Transfers however it is written, and what is filed inside one', () => {
    const others = [
      ...moving,
      // Even marked as needed every month: what it holds was moved, not spent.
      { id: 2, name: 'Transfers', type: 'expense', essential: 1 },
      { id: 3, name: 'Moving money', type: 'transfer' },
      { id: 4, name: 'Tagesgeld', type: 'account' },
      { id: 5, name: '  TRANSFERS ', type: 'expense' },
      { id: 6, name: 'To the holiday pot', type: 'expense', parent_id: 7 },
    ]
    for (const id of [2, 3, 4, 5, 6]) {
      const facts = guidanceFacts(
        input({ transactions: putBy(id), categories: others, accounts: savings })
      )
      expect([id, facts.spending, facts.essentials]).toEqual([id, 400, 400])
    }
  })

  it('counts Other as spending, and as needed until the person says otherwise (review M1)', () => {
    // The import files what no rule knows under Other, rent and groceries among it: its name says
    // nothing about what it holds, so it counts as needed, as any category with no kind does.
    const other = [...moving, { id: 8, name: 'Other', type: 'expense' }]
    expect(kindForName('Other')).toBeNull()
    const facts = guidanceFacts(
      input({ transactions: putBy(8), categories: other, accounts: savings })
    )
    expect(facts.spending).toBeCloseTo(1400, 6)
    expect(facts.essentials).toBeCloseTo(1400, 6)
    expect(facts.unsure).toEqual({ categories: 1, uncategorised: 0, all: false })
    // Every entry has a category; Other holds 1,000 of the 1,400 spent a month, all of it counted
    // as needed only because nothing says otherwise.
    expect(facts.sortedShare).toBeCloseTo(100, 6)
    expect(facts.catchAlls).toEqual([
      { name: 'Other', share: expect.closeTo((1000 / 1400) * 100, 6), unsure: 1000 },
    ])
    // Marked as not needed every month, it is not, and none of it is counted as needed.
    const marked = guidanceFacts(
      input({
        transactions: putBy(8),
        categories: [...moving, { id: 8, name: 'Other', type: 'expense', essential: 0 }],
        accounts: savings,
      })
    )
    expect(marked.essentials).toBeCloseTo(400, 6)
    expect(marked.catchAlls).toEqual([
      { name: 'Other', share: expect.closeTo((1000 / 1400) * 100, 6), unsure: 0 },
    ])
  })

  it('names no catch-all while none is spent in, and one filed inside a kind is not one', () => {
    const housing = { id: 5, name: 'Housing', type: 'expense', kind: 'housing' }
    const facts = guidanceFacts(
      input({
        transactions: putBy(8),
        categories: [...moving, housing, { id: 8, name: 'Other', type: 'expense', parent_id: 5 }],
        accounts: savings,
      })
    )
    // Housing's Other is housing: needed by its parent's kind, and no catch-all.
    expect(facts.essentials).toBeCloseTo(1400, 6)
    expect(facts.unsure.categories).toBe(0)
    expect(facts.catchAlls).toEqual([])
    expect(
      guidanceFacts(
        input({
          transactions: putBy(1),
          categories: [...moving, { id: 8, name: 'Other', type: 'expense' }],
          accounts: savings,
        })
      ).catchAlls
    ).toEqual([])
  })
})

describe('the money a person can reach', () => {
  // October 11th: the last 30 days run from September 12th.
  const giro: FactsAccount = { id: 1, type: 'giro', balance: 1500 }
  const payday = [
    // The day before the 30 days: not read back, or the account would have been 4,450 short.
    entry('2026-09-11', { type: 'income', amount: 5000, account_id: 1, category_id: 9 }),
    entry('2026-09-20', { amount: 50, account_id: 1 }),
    entry('2026-09-25', { type: 'income', amount: 2000, account_id: 1, category_id: 9 }),
    entry('2026-09-26', { amount: 900, account_id: 1 }),
    entry('2026-10-05', { amount: 100, account_id: 1 }),
  ]

  it('takes a current account at its lowest in the last 30 days: the day before payday', () => {
    // 1500 now; 1600 before the 5th; 2500 before the rent; 500 before the salary; 550 before that.
    expect(liquidOf([giro], payday, TODAY)).toBe(500)
  })

  it('reads an entry dated later than today as not having happened yet', () => {
    const booked = [entry('2026-10-20', { amount: 50, account_id: 1 })]
    expect(liquidOf([{ id: 1, type: 'giro', balance: 950 }], booked, TODAY)).toBe(1000)
  })

  it('reads savings and cash at their balance today, as it does a current account', () => {
    // Rent of 900 booked for the 31st: the stored 600 already has it taken out, and today holds 1,500.
    const rent = [entry('2026-10-31', { amount: 900, account_id: 1 })]
    for (const type of ['giro', 'savings', 'cash']) {
      expect(liquidOf([{ id: 1, type, balance: 600 }], rent, TODAY), type).toBe(1500)
    }
  })

  it('reads a transfer to savings out of the one account and into the other', () => {
    const moved = [
      entry('2026-10-01', { type: 'transfer', amount: 400, account_id: 1, transfer_account_id: 2 }),
    ]
    const accounts = [
      { id: 1, type: 'giro', balance: 100 },
      { id: 2, type: 'savings', balance: 400 },
    ]
    // Before the transfer the current account held 500; after it, 100.
    expect(liquidOf(accounts, moved, TODAY)).toBe(500)
    // The same with more put by: 2,000 on the 6th, and the two never held less than 7,500.
    const putBy = [
      entry('2026-10-06', {
        type: 'transfer',
        amount: 2000,
        account_id: 1,
        transfer_account_id: 2,
      }),
    ]
    const after = [
      { id: 1, type: 'giro', balance: 500 },
      { id: 2, type: 'savings', balance: 7000 },
    ]
    expect(liquidOf(after, putBy, TODAY)).toBe(7500)
  })

  it('reads the current accounts as one pool: a move between two of them hides nothing', () => {
    // 1,000 moved from one current account to the other on the 1st: the two never held less.
    const moved = [
      entry('2026-10-01', {
        type: 'transfer',
        amount: 1000,
        account_id: 1,
        transfer_account_id: 2,
      }),
    ]
    const accounts = [
      { id: 1, type: 'giro', balance: 0 },
      { id: 2, type: 'giro', balance: 1000 },
    ]
    expect(liquidOf(accounts, moved, TODAY)).toBe(1000)
  })

  it('reads a switch of banks at the low point before the salary', () => {
    // The salary came into the old bank on September 21st; on the 8th it all moved to the new one.
    const switched = [
      entry('2026-09-21', { type: 'income', amount: 2000, account_id: 1, category_id: 9 }),
      entry('2026-10-08', {
        type: 'transfer',
        amount: 2400,
        account_id: 1,
        transfer_account_id: 2,
      }),
    ]
    const accounts = [
      { id: 1, type: 'giro', balance: 0 },
      { id: 2, type: 'giro', balance: 2400 },
    ]
    expect(liquidOf(accounts, switched, TODAY)).toBe(400)
  })

  it('counts a salary passed on from the account it comes into once, and before it came', () => {
    // Paid into the salary account on September 21st, all of it moved on to the spending account on
    // the 1st: 3,000 since the salary, 1,000 before it.
    const paid = [
      entry('2026-09-21', { type: 'income', amount: 2000, account_id: 1, category_id: 9 }),
      entry('2026-10-01', {
        type: 'transfer',
        amount: 2000,
        account_id: 1,
        transfer_account_id: 2,
      }),
    ]
    const accounts = [
      { id: 1, type: 'giro', balance: 1000 },
      { id: 2, type: 'giro', balance: 2000 },
    ]
    expect(liquidOf(accounts, paid, TODAY)).toBe(1000)
  })

  it('takes nothing from one current account for the overdraft of another', () => {
    // The first account was 200 overdrawn from the 6th to the 8th; the second held 400 throughout.
    const dipped = [
      entry('2026-10-06', { amount: 500, account_id: 1 }),
      entry('2026-10-08', { type: 'income', amount: 500, account_id: 1, category_id: 9 }),
    ]
    const accounts = [
      { id: 1, type: 'giro', balance: 300 },
      { id: 2, type: 'giro', balance: 400 },
    ]
    expect(liquidOf(accounts, dipped, TODAY)).toBe(400)
  })

  it('counts money moved in from savings or cash once, on the current account, from the day it came', () => {
    // 2,000 moved from savings to the current account on the 6th. Savings count at their balance
    // today, which no longer holds it, so the walk back through the current account's days leaves
    // the move out: the 2,000 counts there. It had counted nowhere for 30 days (3 Nov review A2).
    const moved = [
      entry('2026-10-06', {
        type: 'transfer',
        amount: 2000,
        account_id: 2,
        transfer_account_id: 1,
      }),
    ]
    const held = [
      { id: 1, type: 'giro', balance: 2500 },
      { id: 2, type: 'savings', balance: 3000 },
    ]
    expect(liquidOf(held, moved, TODAY)).toBe(5500)
    expect(liquidPartsOf(held, moved, TODAY)).toEqual({ savings: 3000, current: 2500, cash: 0 })
    // The same from a cash account: 300 paid in on the 9th.
    const paidIn = [
      entry('2026-10-09', { type: 'transfer', amount: 300, account_id: 3, transfer_account_id: 1 }),
    ]
    const fromCash = [
      { id: 1, type: 'giro', balance: 800 },
      { id: 3, type: 'cash', balance: 50 },
    ]
    expect(liquidOf(fromCash, paidIn, TODAY)).toBe(850)
    // The review's case through the cushion: 1,000 on the current account and 3,000 in savings,
    // then 2,000 moved across today. Still 4,000, and still 2.67 months of 1,500.
    const months = [ago(3), ago(2), ago(1)].flatMap((ym) => month(ym, 2000, 1500))
    const today = [
      entry(TODAY, { type: 'transfer', amount: 2000, account_id: 2, transfer_account_id: 1 }),
    ]
    const across = [
      { id: 1, type: 'giro', balance: 3000 },
      { id: 2, type: 'savings', balance: 1000 },
    ]
    const cushion = cushionOf({
      today: TODAY,
      transactions: [...months, ...today],
      categories: [],
      accounts: across,
    })
    expect(cushion.liquid).toBe(4000)
    expect(cushion.months).toBeCloseTo(4000 / 1500)
  })

  it('takes what is spent of money moved in from savings, and keeps the rest', () => {
    const moved = entry('2026-10-06', {
      type: 'transfer',
      amount: 2000,
      account_id: 2,
      transfer_account_id: 1,
    })
    // 800 of it spent on the 7th: 1,200 of the 2,000 left, beside the 500 the account held.
    const part = [moved, entry('2026-10-07', { amount: 800, account_id: 1 })]
    const after = [
      { id: 1, type: 'giro', balance: 1700 },
      { id: 2, type: 'savings', balance: 3000 },
    ]
    expect(liquidOf(after, part, TODAY)).toBe(4700)
    // All of it spent on a 2,000 bill: the 500 and the savings.
    const all = [moved, entry('2026-10-07', { amount: 2000, account_id: 1 })]
    const spent = [
      { id: 1, type: 'giro', balance: 500 },
      { id: 2, type: 'savings', balance: 3000 },
    ]
    expect(liquidOf(spent, all, TODAY)).toBe(3500)
  })

  it('keeps reading a move out to savings at the current account’s days as they were', () => {
    // Salary on the 1st, and 500 of it put by the same day, as a standing order does. The current
    // account held 300 the day before: that 300 never left, and the 500 is in savings. Leaving
    // this move out too would take the 300 back off the days before it, and read 5,500.
    const putBy = [
      entry('2026-10-01', { type: 'income', amount: 2000, account_id: 1, category_id: 9 }),
      entry('2026-10-01', { type: 'transfer', amount: 500, account_id: 1, transfer_account_id: 2 }),
    ]
    const accounts = [
      { id: 1, type: 'giro', balance: 1800 },
      { id: 2, type: 'savings', balance: 5500 },
    ]
    expect(liquidOf(accounts, putBy, TODAY)).toBe(5800)
  })

  it('reads back exactly 30 days: today and the 29 before it', () => {
    // September 12th is the first of the 30: its balance at the end of the day counts, so a salary
    // that day was already there. One on the 13th was not, the day before.
    const salaryOn = (date: string) => [
      entry(date, { type: 'income', amount: 1000, account_id: 1, category_id: 9 }),
    ]
    const giro = [{ id: 1, type: 'giro', balance: 1000 }]
    expect(liquidOf(giro, salaryOn('2026-09-12'), TODAY)).toBe(1000)
    expect(liquidOf(giro, salaryOn('2026-09-13'), TODAY)).toBe(0)
  })

  it('adds savings and cash, leaves investments and cards out, and counts nothing below zero', () => {
    const accounts = [
      giro,
      { id: 2, type: 'savings', balance: 300 },
      { id: 3, type: 'cash', balance: 20 },
      { id: 4, type: 'ib', balance: 5000 },
      { id: 5, type: 'credit', balance: -200 },
      { id: 6, type: 'savings', balance: -40 },
    ]
    expect(liquidOf(accounts, payday, TODAY)).toBe(820)
    // A current account that went below zero before payday counts as nothing.
    expect(liquidOf([{ id: 1, type: 'giro', balance: 100 }], payday, TODAY)).toBe(0)
  })

  it('reads an old type name as the type it became', () => {
    expect(liquidOf([{ id: 1, type: 'checking', balance: 70 }], [], TODAY)).toBe(70)
  })

  it('is unknown without the accounts, or with none money could be in', () => {
    expect(liquidOf(null, payday, TODAY)).toBeNull()
    expect(liquidOf([], payday, TODAY)).toBeNull()
    expect(liquidOf([{ id: 4, type: 'ib', balance: 5000 }], payday, TODAY)).toBeNull()
    expect(guidanceFacts(input({ accounts: null })).cushionMonths).toBeNull()
    expect(guidanceFacts(input({ accounts: null })).accountsKnown).toBe(false)
    expect(guidanceFacts(input({ accounts: [] })).accountsKnown).toBe(true)
  })

  it('knows a portfolio that could not be read from an empty one', () => {
    expect(guidanceFacts(input({ holdings: null })).holdingsKnown).toBe(false)
    expect(guidanceFacts(input({ holdings: 0 })).holdingsKnown).toBe(true)
    expect(guidanceFacts(input({})).holdingsKnown).toBe(true)
  })

  it('moves balances as local-first books them', () => {
    const table: FactsEntry[] = [
      entry('2026-10-01', { type: 'income', amount: 100, account_id: 5 }),
      entry('2026-10-01', { type: 'expense', amount: 100, account_id: 5 }),
      entry('2026-10-01', { type: 'expense', amount: 750, amount_local: 100, account_id: 5 }),
      entry('2026-10-01', { type: 'transfer', amount: 100, account_id: 1, transfer_account_id: 2 }),
      entry('2026-10-01', { type: 'transfer', amount: 100, account_id: 1 }),
      entry('2026-10-01', { type: 'income', amount: 100, transfer_account_id: 2 }),
      entry('2026-10-01', { type: 'transfer', amount: 100, transfer_account_id: 2 }),
      entry('2026-10-01', { type: 'expense', amount: 100, transfer_account_id: 2 }),
      entry('2026-10-01', { type: 'deduction', amount: 100, account_id: 5 }),
      entry('2026-10-01', { type: 'income', amount: 100, account_id: 5, transfer_account_id: 2 }),
      entry('2026-10-01', { type: 'expense', amount: 100 }),
    ]
    for (const row of table) {
      const app = computeBalanceDeltas({ ...row, type: row.type, amount: row.amount })
      expect(balanceMoves(row), JSON.stringify(row)).toEqual(
        app.map(({ accountId, delta }) => ({ account: accountId, delta }))
      )
    }
  })
})

describe('debts', () => {
  const loan = {
    principal: 10000,
    interest_rate: 6,
    start_date: '2025-01-01',
    term_months: 48,
    rate_periods: [],
    prepayments: [],
  }

  it('are the loans with a balance left, at the rate charged now', () => {
    const repaid = { ...loan, start_date: '2020-01-01', term_months: 12 }
    // Fixed at 3% for two years, then 12%: the rate now is 12%.
    const reset = {
      ...loan,
      id: 7,
      name: 'Mortgage',
      interest_rate: 3,
      rate_periods: [{ rate: 12, start_month: 13, end_month: null }],
    }
    const debts = debtsOf({ today: TODAY, transactions: [], accounts: [], loans: [repaid, reset] })
    expect(debts).toHaveLength(1)
    expect(debts[0]).toMatchObject({
      kind: 'loan',
      id: 7,
      name: 'Mortgage',
      rate: 12,
      expensive: true,
    })
    expect(debts[0].owed).toBeGreaterThan(0)
    expect(debts[0].payment).toBeGreaterThan(0)
    // The month of its last payment, which the debt-payments card names when it ends next.
    expect(debts[0].ends).toBe(amortize(reset).at(-1)!.date)
    expect(debts[0].ends).toBe('2028-12-01')
  })

  it('call a loan expensive from the line up', () => {
    const at = (rate: number) =>
      debtsOf({
        today: TODAY,
        transactions: [],
        accounts: [],
        loans: [{ ...loan, interest_rate: rate }],
      })[0].expensive
    expect(at(EXPENSIVE_DEBT_RATE - 0.01)).toBe(false)
    expect(at(EXPENSIVE_DEBT_RATE)).toBe(true)
  })

  it('count a card or an overdraft below zero, expensive unless its rate is set below the line', () => {
    // No entries show a card cleared each month, so each one's balance counts as carried: the rate
    // decides.
    const accounts: FactsAccount[] = [
      { id: 1, type: 'credit', balance: -1500, credit_rate: 19.9, name: 'Visa' },
      { id: 2, type: 'credit', balance: -800, credit_rate: 0, name: 'Store card' },
      { id: 3, type: 'credit', balance: -300, credit_rate: null, name: 'Old card' },
      { id: 4, type: 'giro', balance: -250, credit_rate: 11.5, name: 'Current' },
      { id: 5, type: 'credit', balance: 20, credit_rate: 19.9, name: 'Paid off' },
      { id: 6, type: 'savings', balance: -10 },
    ]
    const debts = debtsOf({
      today: TODAY,
      transactions: [],
      accounts,
      loans: [],
    })
    expect(
      debts.map(({ kind, id, owed, rate, expensive }) => ({ kind, id, owed, rate, expensive }))
    ).toEqual([
      { kind: 'card', id: 1, owed: 1500, rate: 19.9, expensive: true },
      { kind: 'card', id: 2, owed: 800, rate: 0, expensive: false },
      { kind: 'card', id: 3, owed: 300, rate: null, expensive: true },
      { kind: 'overdraft', id: 4, owed: 250, rate: 11.5, expensive: true },
    ])
  })

  it('read cards and current accounts at their balance today', () => {
    const booked = [
      // Rent booked for the 31st took the stored balance below zero: today the account holds 800.
      entry('2026-10-31', { amount: 900, account_id: 1 }),
      // The card's payment is booked for the 20th: today 300 is owed on it.
      entry('2026-10-20', { type: 'transfer', amount: 300, account_id: 9, transfer_account_id: 2 }),
    ]
    const accounts = [
      { id: 1, type: 'giro', balance: -100, credit_rate: 11.5 },
      { id: 2, type: 'credit', balance: 0, credit_rate: 19.9 },
    ]
    const debts = debtsOf({ today: TODAY, transactions: booked, accounts, loans: [] })
    expect(debts.map(({ kind, id, owed }) => ({ kind, id, owed }))).toEqual([
      { kind: 'card', id: 2, owed: 300 },
    ])
  })

  // Guard: the card question was dropped (16 Nov 2026). A "No" stored before then must not take an
  // overdraft or a card out of the debts again.
  it('count an overdraft and a card below zero whatever a stored card answer says', () => {
    const accounts = [
      { id: 1, type: 'credit', balance: -1500, credit_rate: 19.9 },
      { id: 4, type: 'giro', balance: -250, credit_rate: null },
    ]
    for (const carriesCardBalance of [false, true, null]) {
      // debtsOf takes no answers any more: this is a stored record handed in anyway.
      const debts = debtsOf({
        today: TODAY,
        transactions: [],
        accounts,
        loans: [loan],
        answers: { carriesCardBalance },
      } as Parameters<typeof debtsOf>[0])
      expect(
        debts.map((d) => [d.kind, d.carried]),
        String(carriesCardBalance)
      ).toEqual([
        ['loan', true],
        ['card', true],
        ['overdraft', true],
      ])
    }
    // And through the stored record, as the app reads it.
    const facts = guidanceFacts(
      input({
        accounts,
        answers: factsAnswersOf(readAnswers('{"carriesCardBalance":false}'), {
          region: 'EU27',
          currency: 'EUR',
        }),
      })
    )
    expect(facts.debts.map((d) => d.kind)).toEqual(['card', 'overdraft'])
  })

  it("take a card's payment as what went into it, a month on average over three full months", () => {
    const into = (date: string, amount: number) =>
      entry(date, { type: 'transfer', amount, account_id: 9, transfer_account_id: 1 })
    const transactions = [
      into('2026-07-15', 300),
      into('2026-08-15', 200),
      into('2026-09-15', 100),
      // Not a full month yet, and before the three.
      into('2026-10-02', 999),
      into('2026-06-15', 999),
      // Spending on the card is not a payment, and nor is a refund.
      entry('2026-09-20', { amount: 80, account_id: 1 }),
      entry('2026-09-25', { type: 'income', amount: 40, account_id: 1 }),
    ]
    const [card] = debtsOf({
      today: TODAY,
      transactions,
      accounts: [{ id: 1, type: 'credit', balance: -1500, credit_rate: 19.9 }],
      loans: [],
    })
    expect(card.payment).toBeCloseTo(200, 6)
  })

  it('count the expensive ones for the circles, cards included', () => {
    const facts = guidanceFacts(
      input({
        accounts: [
          { id: 1, type: 'savings', balance: 5000 },
          { id: 2, type: 'credit', balance: -6200, credit_rate: 24.9 },
        ],
        loans: [{ ...loan, interest_rate: 7.2 }],
      })
    )
    expect(facts.debts.map((d) => [d.kind, d.expensive])).toEqual([
      ['loan', false],
      ['card', true],
    ])
    expect(
      placeCircle(facts).circles[3].checks.find((c) => c.id === 'no-expensive-debt')
    ).toMatchObject({
      met: false,
      value: 1,
    })
  })

  describe('a card', () => {
    // October 11th: the card's payment is averaged over July, August and September.
    const into = (date: string, amount: number) =>
      entry(date, { type: 'transfer', amount, account_id: 9, transfer_account_id: 1 })
    const spent = (date: string, amount: number) => entry(date, { amount, account_id: 1 })
    const cards = (
      transactions: readonly FactsEntry[],
      balance: number,
      rate: number | null = 19.9
    ) =>
      debtsOf({
        today: TODAY,
        transactions,
        accounts: [{ id: 1, type: 'credit', balance, credit_rate: rate }],
        loans: [],
      })
    // Cleared each month: what a month spent on it is paid in at the month's end.
    const cleared = [
      ...['2026-06', '2026-07', '2026-08', '2026-09'].flatMap((m) => [
        spent(`${m}-05`, 300),
        into(`${m}-28`, 300),
      ]),
      spent('2026-10-05', 300),
    ]
    // Carrying 2,000: 100 spent on it and 150 paid in a month, since May.
    const carrying = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].flatMap((m) => [
      spent(`${m}-05`, 100),
      into(`${m}-28`, 150),
    ])
    // Opened in September: too little history to say.
    const recent = [spent('2026-09-10', 300), into('2026-09-28', 100), spent('2026-10-05', 300)]

    it('cleared each month carries no balance, and is no debt', () => {
      expect(CARD_PAYMENT_MONTHS).toBe(3)
      expect(cards(cleared, -300)).toEqual([])
    })

    it('carrying a balance is carried, and expensive unless its rate is below the line', () => {
      expect(cards(carrying, -2000)).toEqual([
        expect.objectContaining({ kind: 'card', owed: 2000, carried: true, expensive: true }),
      ])
      expect(cards(carrying, -2000, 5)[0]).toMatchObject({
        carried: true,
        expensive: false,
      })
    })

    it('with too little history to show it cleared, counts as carried, as an overdraft does', () => {
      expect(cards(recent, -500)).toEqual([
        expect.objectContaining({ kind: 'card', owed: 500, carried: true, expensive: true }),
      ])
      // Below the line it is not expensive.
      expect(cards(recent, -500, 5)[0]).toMatchObject({ carried: true, expensive: false })
      // Nor is a card with no entries at all left out.
      expect(cards([], -500)[0]).toMatchObject({ carried: true, expensive: true })
      // Paid in enough over the months it has, it is cleared each month all the same.
      expect(cards([spent('2026-09-10', 300), into('2026-09-28', 1500)], -500)).toEqual([])
    })

    it('leaves an overdraft carried, whatever its entries', () => {
      const [overdraft] = debtsOf({
        today: TODAY,
        transactions: [],
        accounts: [{ id: 4, type: 'giro', balance: -250, credit_rate: null }],
        loans: [],
      })
      expect(overdraft).toMatchObject({ kind: 'overdraft', carried: true, expensive: true })
    })

    // Guard: what the person said before the card question was dropped (16 Nov 2026) changes
    // nothing; only the card's entries leave it out.
    it('reads no stored card answer, whatever its entries show', () => {
      const cases: Array<[FactsEntry[], number, boolean]> = [
        [cleared, -300, false],
        [carrying, -2000, true],
        [recent, -500, true],
      ]
      for (const [transactions, balance, counted] of cases) {
        for (const carriesCardBalance of [false, true]) {
          const debts = debtsOf({
            today: TODAY,
            transactions,
            accounts: [{ id: 1, type: 'credit', balance, credit_rate: 19.9 }],
            loans: [],
            answers: { carriesCardBalance },
          } as Parameters<typeof debtsOf>[0])
          expect(debts, `${balance} ${carriesCardBalance}`).toEqual(cards(transactions, balance))
          expect(debts.length, `${balance} ${carriesCardBalance}`).toBe(counted ? 1 : 0)
        }
      }
    })

    it('settles the debt check from its entries alone: never waits on an answer', () => {
      const debt = (transactions: FactsEntry[], balance: number) =>
        placeCircle(
          guidanceFacts(
            input({
              transactions: [...input().transactions, ...transactions],
              accounts: [
                { id: 2, type: 'savings', balance: 5000 },
                { id: 1, type: 'credit', balance, credit_rate: null },
              ],
            })
          )
        ).circles[3].checks.find((c) => c.id === 'no-expensive-debt')
      expect(debt(recent, -500)).toMatchObject({ met: false, unknown: null, value: 1 })
      expect(debt(cleared, -300)).toMatchObject({ met: true, unknown: null })
      expect(debt(carrying, -2000)).toMatchObject({ met: false, unknown: null, value: 1 })
    })
  })
})

describe('invested money', () => {
  it('is the investment accounts or the portfolio, whichever holds more, and savings elsewhere', () => {
    const accounts = [
      { id: 1, type: 'ib', balance: 5000 },
      { id: 2, type: 'investment', balance: 1000 },
      { id: 3, type: 'savings', balance: 9000 },
    ]
    expect(investedOf(accounts, 3000, null)).toBe(6000)
    expect(investedOf(accounts, 7000, null)).toBe(7000)
    expect(investedOf(accounts, 7000, 2500)).toBe(9500)
    expect(investedOf(null, null, undefined)).toBe(0)
  })

  it('reads the investment accounts at their balance today', () => {
    // 1,000 into the investment account is booked for the 20th: today it holds 4,000.
    const booked = entry('2026-10-20', {
      type: 'transfer',
      amount: 1000,
      account_id: 2,
      transfer_account_id: 1,
    })
    const facts = guidanceFacts(
      input({
        transactions: [...input().transactions, booked],
        accounts: [
          { id: 1, type: 'ib', balance: 5000 },
          { id: 2, type: 'giro', balance: 500 },
        ],
      })
    )
    expect(facts.invested).toBe(4000)
    expect(facts.liquid).toBe(1500)
  })
})

describe('the savings rate (D6)', () => {
  // The four months of `input()`: 2,000 in and 1,000 spent on groceries in each.
  const window = [1, 2, 3, 4].map(ago)
  const debtKind = { id: 3, name: 'Loan payments', type: 'expense', kind: 'debt' }
  const housing = { id: 4, name: 'Housing', type: 'expense', kind: 'housing' }
  const withCategories = [...categories, debtKind, housing]
  /** At no interest, 100 of principal a month, and every payment is that 100. */
  const interestFree = {
    principal: 12000,
    interest_rate: 0,
    start_date: '2025-01-01',
    term_months: 120,
    rate_periods: [],
    prepayments: [],
  }
  /** Each window month's groceries, with `extra` booked on the 20th. */
  const booked = (extra: (ym: string) => FactsEntry[]) =>
    window.flatMap((ym) => [...month(ym, 2000, 1000), ...extra(ym)])

  it('counts the principal of the loan payments it spent as kept, and keeps the cash figure beside it', () => {
    expect(amortize(interestFree)[0].principal).toBeCloseTo(100, 6)
    const paid = booked((ym) => [entry(`${ym}-20`, { amount: 100, category_id: 3 })])
    const facts = guidanceFacts(
      input({ transactions: paid, categories: withCategories, loans: [interestFree] })
    )
    expect(facts.principalRepaid).toBeCloseTo(100, 6)
    // 2,000 in, 1,100 out: 45% in cash, and 50% with the 100 that paid the loan down.
    expect(facts.savings.cash).toBeCloseTo(45, 6)
    expect(facts.savings.withPrincipal).toBeCloseTo(50, 6)
    expect(LOAN_PRINCIPAL_IS_SAVING).toBe(true)
    expect(facts.savings.rate).toBe(facts.savings.withPrincipal)
  })

  it('counts the principal and the extra payments, not the interest', () => {
    const loan = {
      principal: 12000,
      interest_rate: 12,
      start_date: '2025-01-01',
      term_months: 60,
      rate_periods: [],
      prepayments: [{ month: 20, amount: 500 }],
    }
    const windowSet = new Set(window)
    const rows = amortize(loan).filter((row) => windowSet.has(row.date.slice(0, 7)))
    expect(rows).toHaveLength(4)
    expect(rows.some((row) => row.prepayment > 0)).toBe(true)
    // Each payment, and the extra one, spent as debt payments in its month.
    const paid = booked((ym) =>
      rows
        .filter((row) => row.date.startsWith(ym))
        .flatMap((row) => [row.payment, row.prepayment])
        .filter((amount) => amount > 0)
        .map((amount) => entry(`${ym}-20`, { amount, category_id: 3 }))
    )
    const repaid = rows.reduce((sum, row) => sum + row.principal + row.prepayment, 0) / 4
    expect(
      guidanceFacts(input({ transactions: paid, categories: withCategories, loans: [loan] }))
        .principalRepaid
    ).toBeCloseTo(repaid, 6)
    expect(repaid).toBeLessThan(
      rows.reduce((sum, row) => sum + row.payment + row.prepayment, 0) / 4
    )
  })

  // 3 Nov review A5: the principal was added on top of `cash` whatever the entries showed, so a
  // loan whose payments never were spending counted twice.
  it('adds nothing for a loan paid by transfer, or from outside the app', () => {
    const byTransfer = booked((ym) => [
      entry(`${ym}-20`, { type: 'transfer', amount: 100, account_id: 1, transfer_account_id: 7 }),
    ])
    for (const transactions of [byTransfer, booked(() => [])]) {
      const facts = guidanceFacts(
        input({ transactions, categories: withCategories, loans: [interestFree] })
      )
      expect(facts.principalRepaid).toBe(0)
      expect(facts.savings.withPrincipal).toBeCloseTo(50, 6)
      expect(facts.savings.rate).toBe(facts.savings.cash)
    }
    // The review's own case: 3,000 in, 1,700 spent, and a loan of 1,000 a month paid by transfer.
    const big = { ...interestFree, principal: 120000 }
    const review = window.flatMap((ym) => [
      ...month(ym, 3000, 1700),
      entry(`${ym}-20`, { type: 'transfer', amount: 1000, account_id: 1, transfer_account_id: 7 }),
    ])
    const facts = guidanceFacts(input({ transactions: review, loans: [big] }))
    expect(facts.savings.cash).toBeCloseTo(43.33, 1)
    // Was 76.7%: the 1,000 added back on top of the 1,300 kept.
    expect(facts.savings.rate).toBeCloseTo(43.33, 1)
  })

  // 3 Nov review, round 3: the add-back was pooled across loans, so any Debt payments expense, or
  // a recurring expense within 1% of a payment, let a loan paid by transfer count twice.
  describe('a loan paid by transfer, beside an expense of its payment size', () => {
    const childcare = { id: 5, name: 'Childcare', type: 'expense', kind: 'childcare' }
    const big = { ...interestFree, principal: 120000 }
    const byTransfer = (ym: string) =>
      entry(`${ym}-20`, { type: 'transfer', amount: 1000, account_id: 1, transfer_account_id: 7 })
    const factsFor = (extra: (ym: string) => FactsEntry[]) =>
      guidanceFacts(
        input({
          transactions: booked(extra),
          categories: [...withCategories, childcare],
          loans: [big],
        })
      )

    it('adds nothing for a card paid under Debt payments', () => {
      const facts = factsFor((ym) => [
        byTransfer(ym),
        entry(`${ym}-21`, { amount: 1000, category_id: 3 }),
      ])
      expect(facts.principalRepaid).toBe(0)
      expect(facts.savings.rate).toBe(facts.savings.cash)
    })

    it('adds nothing for a childcare fee within 1% of the payment', () => {
      const facts = factsFor((ym) => [
        byTransfer(ym),
        entry(`${ym}-21`, { amount: 995, category_id: 5 }),
      ])
      expect(facts.principalRepaid).toBe(0)
      expect(facts.savings.rate).toBe(facts.savings.cash)
    })

    it('takes no childcare fee for a payment, even with no transfer to find', () => {
      const facts = factsFor((ym) => [entry(`${ym}-21`, { amount: 1000, category_id: 5 })])
      expect(facts.principalRepaid).toBe(0)
    })
  })

  it('adds back at most what the entries spent on debt payments', () => {
    // Two of the four months' payments booked: 200 spent, of 400 principal.
    const half = booked((ym) =>
      window.indexOf(ym) < 2 ? [entry(`${ym}-20`, { amount: 100, category_id: 3 })] : []
    )
    const facts = guidanceFacts(
      input({ transactions: half, categories: withCategories, loans: [interestFree] })
    )
    expect(facts.principalRepaid).toBeCloseTo(50, 6)
  })

  it('finds a payment filed under another kind by its size, as a mortgage under Housing is', () => {
    const mortgage = { ...interestFree, principal: 96000, interest_rate: 3, term_months: 240 }
    const windowSet = new Set(window)
    const rows = amortize(mortgage).filter((row) => windowSet.has(row.date.slice(0, 7)))
    const principal = rows.reduce((sum, row) => sum + row.principal, 0) / 4
    // The bank's installment, a few cents off the schedule's, filed under Housing.
    const paid = booked((ym) => {
      const due = rows.find((row) => row.date.startsWith(ym))!.payment
      return [entry(`${ym}-20`, { amount: Math.round(due * 100) / 100 + 0.03, category_id: 4 })]
    })
    expect(
      guidanceFacts(input({ transactions: paid, categories: withCategories, loans: [mortgage] }))
        .principalRepaid
    ).toBeCloseTo(principal, 6)
    // Rent of another size is no payment of it.
    const rent = booked((ym) => [entry(`${ym}-20`, { amount: 850, category_id: 4 })])
    expect(
      guidanceFacts(input({ transactions: rent, categories: withCategories, loans: [mortgage] }))
        .principalRepaid
    ).toBe(0)
    // Nor is one expense of its size in one month of the four: that is chance, not a payment.
    const once = booked((ym) => {
      const due = rows.find((row) => row.date.startsWith(ym))!.payment
      return ym === window[0] ? [entry(`${ym}-20`, { amount: due, category_id: 4 })] : []
    })
    expect(
      guidanceFacts(input({ transactions: once, categories: withCategories, loans: [mortgage] }))
        .principalRepaid
    ).toBe(0)
  })

  it('counts one expense as one payment, however many loans are due its size', () => {
    // Two loans of 100 a month, and one 100 under Housing each month: one of them was paid.
    const paid = booked((ym) => [entry(`${ym}-20`, { amount: 100, category_id: 4 })])
    const facts = guidanceFacts(
      input({
        transactions: paid,
        categories: withCategories,
        loans: [interestFree, { ...interestFree }],
      })
    )
    expect(facts.principalRepaid).toBeCloseTo(100, 6)
  })

  it('then finds its extra payments the same way', () => {
    const base = { ...interestFree, principal: 96000, interest_rate: 3, term_months: 240 }
    const start = amortize(base).findIndex((row) => row.date.startsWith(window[1]))
    const mortgage = { ...base, prepayments: [{ month: start + 1, amount: 2000 }] }
    const windowSet = new Set(window)
    const rows = amortize(mortgage).filter((row) => windowSet.has(row.date.slice(0, 7)))
    expect(rows.find((row) => row.date.startsWith(window[1]))?.prepayment).toBe(2000)
    const paid = booked((ym) => {
      const row = rows.find((r) => r.date.startsWith(ym))!
      return [row.payment, row.prepayment]
        .filter((amount) => amount > 0)
        .map((amount) => entry(`${ym}-20`, { amount, category_id: 4 }))
    })
    const repaid = rows.reduce((sum, row) => sum + row.principal + row.prepayment, 0) / 4
    expect(
      guidanceFacts(input({ transactions: paid, categories: withCategories, loans: [mortgage] }))
        .principalRepaid
    ).toBeCloseTo(repaid, 6)
  })

  it('leaves a payment it found by chance for a loan that was due it', () => {
    // A loan due all four months with one 100 found, and a new one of 100 due only last month:
    // the 100 is the new loan's payment, not a chance match of the old one's.
    const fresh = { ...interestFree, start_date: `${window[0]}-01` }
    const paid = booked((ym) =>
      ym === window[0] ? [entry(`${ym}-20`, { amount: 100, category_id: 4 })] : []
    )
    const facts = guidanceFacts(
      input({ transactions: paid, categories: withCategories, loans: [interestFree, fresh] })
    )
    expect(facts.principalRepaid).toBeCloseTo(25, 6)
  })

  it('has none without income', () => {
    const facts = guidanceFacts(
      input({ transactions: [1, 2, 3].flatMap((n) => month(ago(n), 0, 500).slice(1)) })
    )
    expect(facts.savings).toEqual({ rate: null, cash: null, withPrincipal: null })
  })
})

describe('the rest', () => {
  it('reads the withdrawal rate from the settings, 4% when none, and has no number for more than enough until given one', () => {
    expect(guidanceFacts(input()).withdrawalRatePct).toBe(4)
    expect(guidanceFacts(input({ withdrawalRatePct: 3.5 })).withdrawalRatePct).toBe(3.5)
    expect(guidanceFacts(input()).enoughPerYear).toBeNull()
    expect(guidanceFacts(input({ answers: { enoughPerYear: 80000 } })).enoughPerYear).toBe(80000)
  })
})

describe('yearly bills', () => {
  it.each([
    ['nothing on Bills', [], null],
    [
      'only monthly and weekly entries',
      [
        { amount: 50, frequency: 'monthly' },
        { amount: 9, frequency: 'weekly' },
      ],
      null,
    ],
    ['an entry with no frequency, which Bills reads as monthly', [{ amount: 300 }], null],
    ['a paused yearly entry', [{ amount: 300, frequency: 'yearly', is_active: 0 }], null],
    [
      'a yearly entry paused as false',
      [{ amount: 300, frequency: 'yearly', is_active: false }],
      null,
    ],
    ['a yearly entry of 0', [{ amount: 0, frequency: 'yearly' }], null],
    [
      'a yearly bill and a yearly subscription, both active',
      [
        { amount: 840, frequency: 'yearly', is_active: 1 },
        { amount: 120, frequency: 'yearly', is_active: true },
        { amount: 60, frequency: 'yearly' },
      ],
      { count: 3, perYear: 1020, perMonth: 85 },
    ],
  ])('reads %s', (_, bills, expected) => {
    expect(yearlyBillsOf(bills)).toEqual(expected)
    expect(guidanceFacts(input({ bills })).yearlyBills).toEqual(expected)
  })

  it('takes whether they are set aside from the answers, unanswered as null', () => {
    expect(guidanceFacts(input()).setsAsideYearly).toBeNull()
    expect(guidanceFacts(input({ answers: { setsAsideYearly: true } })).setsAsideYearly).toBe(true)
    expect(guidanceFacts(input({ answers: { setsAsideYearly: false } })).setsAsideYearly).toBe(
      false
    )
  })
})

describe('the lines it shares with the official figures', () => {
  it('calls a debt expensive where every region’s debt-rate band turns high', () => {
    for (const region of REGIONS) {
      const high = bandsFor('debt.rate', region).find((band) => band.band === 'high')
      expect(high?.min, region).toBe(EXPENSIVE_DEBT_RATE)
    }
  })

  it('puts the first and the full cushion where every region’s cushion band turns typical and high', () => {
    for (const region of REGIONS) {
      const bands = bandsFor('cushion.months', region)
      expect(bands.find((band) => band.band === 'typical')?.min, region).toBe(FIRST_CUSHION_MONTHS)
      expect(bands.find((band) => band.band === 'high')?.min, region).toBe(FULL_CUSHION_MONTHS)
    }
  })
})

describe('subscriptions', () => {
  it('are the active subscriptions on Bills, each at its cost a month', () => {
    expect(
      subscriptionsOf([
        { type: 'subscription', amount: 10, frequency: 'monthly' },
        { type: 'subscription', amount: 120, frequency: 'yearly' },
        { type: 'subscription', amount: 3, frequency: 'weekly' },
        { type: 'subscription', amount: 20 },
        // Paused, free, or a bill: not counted.
        { type: 'subscription', amount: 15, is_active: 0 },
        { type: 'subscription', amount: 15, is_active: false },
        { type: 'subscription', amount: 0 },
        { type: 'bill', amount: 900, frequency: 'monthly' },
        { amount: 50 },
      ])
    ).toEqual({ count: 4, perMonth: 10 + 10 + (3 * 52) / 12 + 20 })
    expect(subscriptionsOf([])).toEqual({ count: 0, perMonth: 0 })
  })

  it('are in the facts once the bills are, and not before', () => {
    const at = (bills?: FactsBill[]) =>
      guidanceFacts({
        today: TODAY,
        region: 'DE',
        transactions: [],
        categories,
        accounts: [],
        bills,
      }).subscriptions
    expect(at([{ type: 'subscription', amount: 12 }])).toEqual({ count: 1, perMonth: 12 })
    expect(at()).toBeNull()
  })
})

describe('spending by kind', () => {
  const kinded = [
    ...categories,
    // The name suggests housing; a child takes its parent's kind; Misc says other; Transfers moves.
    { id: 3, name: 'Flat rent', type: 'expense' },
    { id: 4, name: 'Monthly pass', type: 'expense', parent_id: 5 },
    { id: 5, name: 'Getting around', type: 'expense', kind: 'transport' },
    { id: 6, name: 'Odds and ends', type: 'expense' },
    { id: 7, name: 'Transfers', type: 'expense' },
  ]
  const months = (n: number) =>
    [n, n - 1, n - 2].flatMap((m) => [
      ...month(ago(m), 3000, 600),
      entry(`${ago(m)}-11`, { amount: 900, category_id: 3 }),
      entry(`${ago(m)}-12`, { amount: 60, category_id: 4 }),
      entry(`${ago(m)}-13`, { amount: 30, category_id: 5 }),
      entry(`${ago(m)}-14`, { amount: 45, category_id: 6 }),
      entry(`${ago(m)}-15`, { amount: 500, category_id: 7 }),
      entry(`${ago(m)}-16`, { amount: 25, category_id: null }),
      entry(`${ago(m)}-17`, { amount: 120, category_id: 2 }),
    ])

  it("is each kind's spending a month on average, by the kind its category goes by", () => {
    const facts = guidanceFacts({
      today: TODAY,
      region: 'DE',
      transactions: months(3),
      categories: kinded,
      accounts: [],
    })
    expect(facts.spendingByKind).toEqual({
      groceries: 600,
      housing: 900,
      transport: 90,
      eating_out: 120,
    })
    // Money moved and spending with no category or no kind are in no kind, but still spending.
    expect(facts.spending).toBe(600 + 900 + 90 + 45 + 25 + 120)
  })

  it('has none with too few months for an average', () => {
    const facts = guidanceFacts({
      today: TODAY,
      region: 'DE',
      transactions: [2, 1].flatMap((n) => month(ago(n), 3000, 600)),
      categories: kinded,
      accounts: [],
    })
    expect(facts.averaged).toBe(false)
    expect(facts.spendingByKind).toBeNull()
  })
})

describe('what the circle views list', () => {
  it('breaks the money in reach down by where it is, adding up to the whole', () => {
    const accounts: FactsAccount[] = [
      { id: 1, type: 'giro', balance: 1500 },
      { id: 2, type: 'savings', balance: 3000 },
      { id: 3, type: 'cash', balance: 200 },
      { id: 4, type: 'savings', balance: -50 },
      { id: 5, type: 'ib', balance: 9000 },
    ]
    const spent = [entry('2026-10-05', { amount: 400, account_id: 1 })]
    // The current account was 1,900 before the 5th and 1,500 after: its low point is 1,500.
    expect(liquidPartsOf(accounts, spent, TODAY)).toEqual({
      savings: 3000,
      current: 1500,
      cash: 200,
    })
    expect(liquidOf(accounts, spent, TODAY)).toBe(4700)
    expect(liquidPartsOf(null, spent, TODAY)).toBeNull()
    expect(liquidPartsOf([{ id: 5, type: 'ib', balance: 9000 }], spent, TODAY)).toBeNull()
  })

  it("lists the window's categories a month on average, the most first, with what is needed", () => {
    const transactions = [3, 2, 1].flatMap((n) => [
      ...month(ago(n), 3000, 1000),
      entry(`${ago(n)}-12`, { amount: 300, category_id: 2 }),
      entry(`${ago(n)}-13`, { amount: 60, category_id: null }),
    ])
    const facts = guidanceFacts({
      today: TODAY,
      region: 'EU27',
      transactions,
      categories: [...categories, { id: 9, name: 'Salary', type: 'income' }],
      accounts: [],
    })
    expect(facts.windowCategories).toEqual([
      { id: 9, name: 'Salary', type: 'income', perMonth: 3000, essential: false, via: null },
      { id: 1, name: 'Groceries', type: 'expense', perMonth: 1000, essential: true, via: 'kind' },
      { id: 2, name: 'Eating out', type: 'expense', perMonth: 300, essential: false, via: 'kind' },
    ])
    expect(facts.uncategorisedEntries).toBe(3)
    // Too few months for an average: nothing listed.
    const two = guidanceFacts({
      today: TODAY,
      region: 'EU27',
      transactions: [2, 1].flatMap((n) => month(ago(n), 3000, 1000)),
      categories,
      accounts: [],
    })
    expect(two.windowCategories).toEqual([])
  })

  it('lists spending only where it can be marked needed, and keeps money in apart from money out', () => {
    const transactions = [3, 2, 1].flatMap((n) => [
      ...month(ago(n), 3000, 1000),
      // A refund into Groceries: Groceries spent 1,000 a month, and is no income line.
      entry(`${ago(n)}-14`, { type: 'income', amount: 50, category_id: 1 }),
      // Money moved under a transfer-typed category, either way: on neither list.
      entry(`${ago(n)}-15`, { type: 'income', amount: 200, category_id: 7 }),
      entry(`${ago(n)}-16`, { amount: 100, category_id: 7 }),
      // Spending filed under an income category: it can't be marked needed, so it isn't asked.
      entry(`${ago(n)}-17`, { amount: 40, category_id: 9 }),
    ])
    const facts = guidanceFacts({
      today: TODAY,
      region: 'EU27',
      transactions,
      categories: [...categories, { id: 7, name: 'Between my accounts', type: 'transfer' }],
      accounts: [],
    })
    expect(facts.windowCategories).toEqual([
      { id: 9, name: 'Salary', type: 'income', perMonth: 3000, essential: false, via: null },
      { id: 1, name: 'Groceries', type: 'expense', perMonth: 1000, essential: true, via: 'kind' },
    ])
  })

  it('names the heaviest month of the window, the earliest of equals, and its largest category', () => {
    const transactions = [
      ...month(ago(3), 3000, 1000),
      // 600 on groceries and 1,300 eating out: 1,900, as much as the month after it.
      ...month(ago(2), 3000, 600),
      entry(`${ago(2)}-20`, { amount: 1300, category_id: 2 }),
      ...month(ago(1), 3000, 1900),
    ]
    const at = (list: FactsEntry[]) =>
      guidanceFacts({ today: TODAY, region: 'EU27', transactions: list, categories, accounts: [] })
    expect(at(transactions).heaviestMonth).toEqual({
      month: ago(2),
      spent: 1900,
      category: 'Eating out',
    })
    // Spending filed under no category names the month without one.
    const loose = [3, 2, 1].flatMap((n) => month(ago(n), 3000, 1000, { category_id: null }))
    expect(at(loose).heaviestMonth).toMatchObject({ spent: 1000, category: null })
    // Too few months for an average: no heaviest month either.
    expect(at([2, 1].flatMap((n) => month(ago(n), 3000, 1000))).heaviestMonth).toBeNull()
  })
})
