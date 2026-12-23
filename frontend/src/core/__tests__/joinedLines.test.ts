/**
 * Which payment a bank line joins, and which joins ask first (shared/joinedLines.ts, shared/
 * lookAlikes.ts pairLookAlikes, shared/importPlan.ts step 4d), as the planner both runtimes use
 * decides it. Every name and amount here is invented.
 */
import { describe, expect, it } from 'vitest'
import { planImport } from '../../../../shared/importPlan'
import { readJoinsRequest } from '../../../../shared/joinedLines'
import type {
  ExistingImportTransaction,
  ImportCatalog,
  ImportRowFields,
} from '../../../../shared/importPlan'

const CHECKING = 1
const JAR = 2
const CASH = 3
const FUN = 10
const HEALTH = 11
const OTHER = 12

const typed = (
  id: number,
  date: string,
  description: string,
  category_id: number | null = null,
  extra: Partial<ExistingImportTransaction> = {}
): ExistingImportTransaction => ({
  id,
  date,
  description,
  amount: 12,
  type: 'expense',
  currency: 'EUR',
  account_id: CHECKING,
  imported: false,
  category_id,
  ...extra,
})

const catalog = (transactions: ExistingImportTransaction[]): ImportCatalog => ({
  accounts: [
    { id: CHECKING, name: 'Checking' },
    { id: JAR, name: 'Jar' },
    { id: CASH, name: 'Cash' },
  ],
  categories: [
    { id: FUN, name: 'Fun', type: 'expense' },
    { id: HEALTH, name: 'Health', type: 'expense' },
    { id: OTHER, name: 'Other', type: 'expense' },
  ],
  transactions,
})

const line = (date: string, description: string, category = ''): ImportRowFields => ({
  date,
  description,
  amount: '-12.00',
  category,
  means_of_payment: 'Checking',
  type: 'Expense',
})

const categoryTypes = { Checking: 'account', Jar: 'account', Cash: 'account' } as const

const plan = (rows: ImportRowFields[], stored: ExistingImportTransaction[], joins?: unknown) =>
  planImport(rows, catalog(stored), {
    today: '2026-04-30',
    defaultCurrency: 'EUR',
    preview: true,
    noMeansOfPayment: 'credit-destination',
    categoryTypes,
    source: { kind: 'csv', ref: 'april.csv', statement: true },
    statementAccounts: rows.map(() => 'Checking'),
    joins,
  })

/** The same rows from the sheet the person keeps. */
const fromSheet = (rows: ImportRowFields[], stored: ExistingImportTransaction[], joins?: unknown) =>
  planImport(rows, catalog(stored), {
    today: '2026-04-30',
    defaultCurrency: 'EUR',
    preview: true,
    noMeansOfPayment: 'credit-destination',
    categoryTypes,
    source: { kind: 'sheet', ref: 'sheet-1' },
    joins,
  })

/** Three earlier payments to one payee, filed by hand: what the import learns a category from. */
const earlier = (description: string, category_id: number): ExistingImportTransaction[] =>
  [1, 2, 3].map((n) => typed(900 + n, `2026-01-0${n}`, description, category_id, { amount: 3 + n }))

/** A row the bank's rules read as a move out of Checking. */
const moveTo = (account: string, date: string, description: string): ImportRowFields => ({
  date,
  description,
  amount: '-12.00',
  category: account,
  means_of_payment: 'Checking',
  type: 'Transfer',
})

const pairs = (result: ReturnType<typeof plan>) =>
  result.joinPairs.map((pair) => [pair.index, pair.transactionId, pair.sure, pair.joined])

describe('which payment a line joins', () => {
  it('prefers a shared payee word over a nearer date', () => {
    const result = plan(
      [line('2026-04-03', 'CINESTAR 0042 ZAGREB')],
      [typed(1, '2026-04-03', 'Ljekarna'), typed(2, '2026-03-31', 'Cinestar with Ana')]
    )
    expect(pairs(result)).toEqual([[0, 2, true, false]])
  })

  it('prefers the category the line would be filed under over a nearer date', () => {
    const result = plan(
      [line('2026-04-03', 'TICKETS 77', 'Fun')],
      [typed(1, '2026-04-03', 'Ljekarna', HEALTH), typed(2, '2026-04-01', 'Kino', FUN)]
    )
    expect(pairs(result).map(([index, id]) => [index, id])).toEqual([[0, 2]])
  })

  it('takes the nearest date when nothing else tells them apart', () => {
    const result = plan(
      [line('2026-04-03', 'TISAK 11')],
      [typed(1, '2026-03-30', 'Kiosk'), typed(2, '2026-04-02', 'Newspaper')]
    )
    expect(pairs(result).map(([, id]) => id)).toEqual([2])
  })

  it('prefers a typed move over a payment for a line that moves money between accounts', () => {
    const result = plan(
      [moveTo('Cash', '2026-04-03', 'BANKOMAT ILICA 10')],
      [
        typed(1, '2026-04-03', 'Ljekarna', HEALTH),
        typed(2, '2026-04-01', 'From the machine', null, {
          type: 'transfer',
          transfer_account_id: CASH,
        }),
      ]
    )
    expect(pairs(result)).toEqual([[0, 2, true, false]])
  })

  it('never pairs a line with a payment more than five days away', () => {
    expect(
      plan([line('2026-04-10', 'TISAK 11')], [typed(1, '2026-04-04', 'Kiosk')]).joinPairs
    ).toEqual([])
  })
})

describe('which joins ask first', () => {
  it("asks when the line's own category names another than the payment has", () => {
    const result = plan(
      [line('2026-04-01', 'TICKETS 77', 'Health')],
      [typed(1, '2026-03-31', 'Kino', FUN)]
    )
    expect(pairs(result)).toEqual([[0, 1, false, false]])
  })

  it('does not ask for the catch-all, or for no category on either side', () => {
    expect(
      pairs(plan([line('2026-04-01', 'A', 'Other')], [typed(1, '2026-03-31', 'B', FUN)]))
    ).toEqual([[0, 1, true, false]])
    expect(
      pairs(plan([line('2026-04-01', 'A', 'Health')], [typed(1, '2026-03-31', 'B', OTHER)]))
    ).toEqual([[0, 1, true, false]])
    expect(pairs(plan([line('2026-04-01', 'A', 'Health')], [typed(1, '2026-03-31', 'B')]))).toEqual(
      [[0, 1, true, false]]
    )
  })

  it("does not ask for the app's own keyword guess on the stored row", () => {
    const stored = typed(1, '2026-03-31', 'B', FUN, {
      filed_by: 'keyword',
      filed_category_id: FUN,
      filed_at: '2026-03-31T10:00:00.000Z',
    })
    expect(pairs(plan([line('2026-04-01', 'A', 'Health')], [stored]))).toEqual([
      [0, 1, true, false],
    ])
  })
})

describe('a move between accounts', () => {
  it('asks before a cash withdrawal joins a payment of the same amount', () => {
    const result = plan(
      [moveTo('Cash', '2026-04-01', 'BANKOMAT ILICA 10')],
      [typed(1, '2026-03-31', 'Groceries')],
      'sure'
    )
    expect(pairs(result)).toEqual([[0, 1, false, false]])
    expect(result.rows.map((row) => row.index)).toEqual([0])
  })

  it('takes the withdrawal the person typed as a payment, when both name it', () => {
    const result = plan(
      [moveTo('Cash', '2026-04-01', 'BANKOMAT ILICA 10')],
      [typed(1, '2026-04-01', 'Groceries'), typed(2, '2026-03-30', 'Bankomat')]
    )
    expect(pairs(result)).toEqual([[0, 2, true, false]])
  })

  it('asks when the typed move went to another account', () => {
    const toJar = typed(1, '2026-03-31', 'Savings', null, {
      type: 'transfer',
      transfer_account_id: JAR,
    })
    expect(pairs(plan([moveTo('Cash', '2026-04-01', 'BANKOMAT')], [toJar]))).toEqual([
      [0, 1, false, false],
    ])
    expect(pairs(plan([moveTo('Jar', '2026-04-01', 'INTERNAL')], [toJar]))).toEqual([
      [0, 1, true, false],
    ])
  })

  it('takes a plain line as its side of a typed move, and asks when the line is a known shop', () => {
    const toJar = typed(1, '2026-03-31', 'To the jar', null, {
      type: 'transfer',
      transfer_account_id: JAR,
    })
    expect(pairs(plan([line('2026-04-01', 'INTERNAL 77')], [toJar]))).toEqual([[0, 1, true, false]])
    const shop = plan(
      [line('2026-04-01', 'CINESTAR 0042')],
      [toJar, ...earlier('CINESTAR 0042', FUN)]
    )
    expect(pairs(shop)).toEqual([[0, 1, false, false]])
    // The jar in both texts settles it.
    const named = plan([line('2026-04-01', 'JAR 0042')], [toJar, ...earlier('JAR 0042', FUN)])
    expect(pairs(named)).toEqual([[0, 1, true, false]])
  })
})

describe('two categories apart', () => {
  it("asks for the app's guess about the line, unless the two share a payee word", () => {
    const guess = earlier('CINESTAR 0042', FUN)
    expect(
      pairs(
        plan(
          [line('2026-04-01', 'CINESTAR 0042')],
          [typed(1, '2026-03-31', 'Ljekarna', HEALTH), ...guess]
        )
      )
    ).toEqual([[0, 1, false, false]])
    expect(
      pairs(
        plan(
          [line('2026-04-01', 'CINESTAR 0042')],
          [typed(1, '2026-03-31', 'Cinestar, first aid', HEALTH), ...guess]
        )
      )
    ).toEqual([[0, 1, true, false]])
  })

  it('asks when the person said both, a payee word shared or not', () => {
    expect(
      pairs(
        fromSheet(
          [line('2026-04-02', 'Konzum drinks', 'Fun')],
          [typed(1, '2026-03-31', 'Konzum', HEALTH)]
        )
      )
    ).toEqual([[0, 1, false, false]])
  })

  it('does not take "bill" for a payee', () => {
    const result = plan(
      [line('2026-04-01', 'EXAMPLECLOUD BILL')],
      [typed(1, '2026-03-31', 'Phone bill', HEALTH), ...earlier('EXAMPLECLOUD BILL', FUN)]
    )
    expect(pairs(result)).toEqual([[0, 1, false, false]])
    const yearly = plan(
      [line('2026-04-01', 'EXAMPLECLOUD PRETPLATA')],
      [
        typed(1, '2026-03-31', 'Novine, pretplata', HEALTH),
        ...earlier('EXAMPLECLOUD PRETPLATA', FUN),
      ]
    )
    expect(pairs(yearly)).toEqual([[0, 1, false, false]])
  })

  it("gives a row the app filed the category the person's sheet says, and nothing a guess", () => {
    const byHistory = {
      filed_by: 'history',
      filed_category_id: FUN,
      filed_at: '2026-03-31T10:00:00.000Z',
      imported: true,
    }
    const bank = typed(1, '2026-03-31', 'WOLT ZAGREB', FUN, byHistory)
    const withSource = (rows: ImportRowFields[], joins: unknown) =>
      planImport(
        rows,
        {
          ...catalog([bank]),
          sources: [
            {
              id: 5,
              transaction_id: 1,
              side: 'from',
              status: 'active',
              kind: 'csv',
              posted_date: '2026-03-31',
              raw_amount: '-12.00',
              raw_description: 'WOLT ZAGREB',
            } as never,
          ],
        },
        {
          today: '2026-04-30',
          defaultCurrency: 'EUR',
          preview: true,
          noMeansOfPayment: 'credit-destination',
          categoryTypes,
          source: { kind: 'sheet', ref: 'sheet-1' },
          joins,
        }
      )
    const said = withSource([line('2026-04-01', 'Wolt with Ana', 'Health')], 'sure')
    expect(said.joins.map((join) => join.fill)).toEqual([
      {
        categoryId: HEALTH,
        filed: null,
        before: { categoryId: FUN, filed: { by: 'history', at: byHistory.filed_at } },
      },
    ])
    // No word in common: it asks, and joined all the same it takes what the sheet says.
    const asked = withSource([line('2026-04-01', 'Dinner', 'Health')], 'sure')
    expect(pairs(asked as ReturnType<typeof plan>)).toEqual([[0, 1, false, false]])
  })
})

describe('which pairs join', () => {
  const rows = [line('2026-04-01', 'TICKETS 77', 'Health'), line('2026-04-01', 'TISAK 11')]
  const stored = [
    typed(1, '2026-03-31', 'Kino', FUN),
    typed(2, '2026-03-31', 'Kiosk', null, { amount: 12 }),
  ]

  it('joins none when the request says nothing, and names the look-alikes', () => {
    const result = plan(rows, stored)
    expect(result.joins).toEqual([])
    expect(result.rows.map((row) => row.index)).toEqual([0, 1])
    expect(result.issues.find((issue) => issue.kind === 'look_alike')?.rows).toEqual([0, 1])
  })

  it('joins the sure ones for a Sync', () => {
    const result = plan(rows, stored, 'sure')
    expect(result.joins.map((join) => [join.index, join.transactionId])).toEqual([[1, 2]])
    expect(result.rows.map((row) => row.index)).toEqual([0])
  })

  it('joins only the pairs named, whatever they say, and names the ones that no longer hold', () => {
    const result = plan(rows, stored, [
      { row: 0, transaction_id: 1 },
      { row: 1, transaction_id: 99 },
    ])
    expect(result.joins.map((join) => [join.index, join.transactionId])).toEqual([[0, 1]])
    expect(result.joinLost).toEqual([{ index: 1, transactionId: 99 }])
    expect(result.rows.map((row) => row.index)).toEqual([1])
  })

  it('reads a request leniently: anything but sure or a list of pairs is none', () => {
    expect(readJoinsRequest(undefined)).toBeNull()
    expect(readJoinsRequest('all')).toBeNull()
    expect(readJoinsRequest(' Sure ')).toBe('sure')
    expect(readJoinsRequest([{ row: 1, transaction_id: 4 }, { row: -1 }, 'x'])).toEqual([
      { index: 1, transactionId: 4 },
    ])
  })
})

describe("a category that says nothing takes the line's", () => {
  const keyword = {
    filed_by: 'keyword',
    filed_category_id: FUN,
    filed_at: '2026-03-31T10:00:00.000Z',
  }

  it("replaces the app's keyword guess, none and the catch-all, with the line's own category", () => {
    for (const stored of [
      typed(1, '2026-03-31', 'Kino', FUN, keyword),
      typed(1, '2026-03-31', 'Kino'),
      typed(1, '2026-03-31', 'Kino', OTHER),
    ]) {
      const result = plan([line('2026-04-01', 'TICKETS 77', 'Health')], [stored], 'sure')
      expect(result.joins.map((join) => join.fill && join.fill.categoryId)).toEqual([HEALTH])
      expect(result.joins[0]!.fill!.before.categoryId).toBe(stored.category_id ?? null)
      expect(result.joinPairs[0]!.transaction.filled).toEqual({
        categoryId: HEALTH,
        category: 'Health',
        filedBy: null,
      })
    }
  })

  it('never touches a category the person gave, and takes no keyword of the line', () => {
    const given = plan(
      [line('2026-04-01', 'A', 'Health')],
      [typed(1, '2026-03-31', 'Kino', FUN)],
      [{ row: 0, transaction_id: 1 }]
    )
    expect(given.joins.map((join) => join.fill)).toEqual([null])
    const none = plan([line('2026-04-01', 'A')], [typed(1, '2026-03-31', 'Kino')], 'sure')
    expect(none.joins.map((join) => join.fill)).toEqual([null])
  })

  it('leaves a transfer as it is', () => {
    const move = typed(1, '2026-03-31', 'To the jar', null, {
      type: 'transfer',
      transfer_account_id: 2,
    })
    const result = plan(
      [line('2026-04-01', 'A', 'Health')],
      [move],
      [{ row: 0, transaction_id: 1 }]
    )
    expect(result.joins.map((join) => join.fill)).toEqual([null])
  })
})
