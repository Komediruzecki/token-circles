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
  accounts: [{ id: CHECKING, name: 'Checking' }],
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

const plan = (rows: ImportRowFields[], stored: ExistingImportTransaction[], joins?: unknown) =>
  planImport(rows, catalog(stored), {
    today: '2026-04-30',
    defaultCurrency: 'EUR',
    preview: true,
    noMeansOfPayment: 'credit-destination',
    categoryTypes: { Checking: 'account' },
    source: { kind: 'csv', ref: 'april.csv', statement: true },
    statementAccounts: rows.map(() => 'Checking'),
    joins,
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
    const result = plan([line('2026-04-01', 'A', 'Health')], [move], 'sure')
    expect(result.joins.map((join) => join.fill)).toEqual([null])
  })
})
