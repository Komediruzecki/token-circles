/**
 * The import planner both runtimes use (shared/importPlan.ts): what each row becomes, what an
 * import creates, and which rows are duplicates. One case per shape a sheet row can take.
 * Every name and amount here is invented.
 */
import { describe, expect, it } from 'vitest'
import { planImport, readImportHandling } from '../../../../shared/importPlan'
import { MISSING_DATE_WARNING } from '../../../../shared/importRowChecks'
import type {
  ExistingImportTransaction,
  ImportCatalog,
  ImportPlanOptions,
  ImportRowFields,
} from '../../../../shared/importPlan'

const CHECKING = 1
const CARD = 2
const JAR = 3
const GROCERIES = 10
const GIFTS = 11
const SALARY = 12

const catalog = (transactions: ExistingImportTransaction[] = []): ImportCatalog => ({
  accounts: [
    { id: CHECKING, name: 'Checking' },
    { id: CARD, name: 'Card' },
    { id: JAR, name: 'Jar' },
  ],
  categories: [
    { id: GROCERIES, name: 'Groceries', type: 'expense' },
    { id: GIFTS, name: 'Gifts', type: 'income' },
    { id: SALARY, name: 'Salary', type: 'income' },
  ],
  transactions,
})

const row = (
  category: string,
  means: string,
  type: string,
  extra: Partial<ImportRowFields> = {}
): ImportRowFields => ({
  date: '2026-03-01',
  description: `${type} ${category} ${means}`.trim(),
  amount: '10.00',
  category,
  means_of_payment: means,
  type,
  ...extra,
})

const plan = (
  rows: ImportRowFields[],
  options: Partial<ImportPlanOptions> = {},
  transactions: ExistingImportTransaction[] = []
) =>
  planImport(rows, catalog(transactions), {
    today: '2026-12-13',
    defaultCurrency: 'EUR',
    preview: true,
    noMeansOfPayment: 'credit-destination',
    ...options,
  })

describe('what each row becomes', () => {
  const cases: Array<{
    name: string
    row: ImportRowFields
    types?: Record<string, string>
    expected: {
      type: string
      account: number | null
      transferAccount: number | null
      category: number | 'made' | null
    }
    issue?: string
  }> = [
    {
      name: 'an expense paid from an account, in a category',
      row: row('Groceries', 'Checking', 'Expense'),
      expected: { type: 'expense', account: CHECKING, transferAccount: null, category: GROCERIES },
    },
    {
      name: 'a transfer between two accounts, with no category',
      row: row('Jar', 'Checking', 'Transfer'),
      expected: { type: 'transfer', account: CHECKING, transferAccount: JAR, category: null },
    },
    {
      name: 'a transfer to a category: an expense in it',
      row: row('Groceries', 'Checking', 'Transfer'),
      expected: { type: 'expense', account: CHECKING, transferAccount: null, category: GROCERIES },
      issue: 'transfer_to_category',
    },
    {
      name: 'a transfer from a category: income into the account, in it',
      row: row('Checking', 'Salary', 'Transfer'),
      expected: { type: 'income', account: CHECKING, transferAccount: null, category: SALARY },
      issue: 'transfer_from_category',
    },
    {
      name: 'an expense whose Category is an account: a transfer into it',
      row: row('Jar', 'Checking', 'Expense'),
      expected: { type: 'transfer', account: CHECKING, transferAccount: JAR, category: null },
      issue: 'expense_into_account',
    },
    {
      name: 'an expense whose Category is an account set to Expense: a category of that name',
      row: row('Jar', 'Checking', 'Expense'),
      types: { Jar: 'expense' },
      expected: { type: 'expense', account: CHECKING, transferAccount: null, category: 'made' },
    },
    {
      name: 'an expense whose Category is an account given the category role',
      row: row('Jar', 'Checking', 'Expense'),
      types: { Jar: 'category' },
      expected: { type: 'expense', account: CHECKING, transferAccount: null, category: 'made' },
    },
    {
      name: 'an income whose Category is an account: into the Means of Payment, no category',
      row: row('Jar', 'Checking', 'Income'),
      expected: { type: 'income', account: CHECKING, transferAccount: null, category: null },
      issue: 'income_from_account',
    },
    {
      name: 'a refund with the columns swapped: income into the account, in the category',
      row: row('Card', 'Groceries', 'Income'),
      expected: { type: 'income', account: CARD, transferAccount: null, category: GROCERIES },
      issue: 'refund_swapped',
    },
    {
      name: 'an expense with the columns swapped: from the account, in the category',
      row: row('Card', 'Groceries', 'Expense'),
      expected: { type: 'expense', account: CARD, transferAccount: null, category: GROCERIES },
      issue: 'swapped_columns',
    },
    {
      name: 'an expense paid from a value that names no account',
      row: row('Groceries', 'Wallet', 'Expense'),
      expected: { type: 'expense', account: null, transferAccount: null, category: GROCERIES },
      issue: 'unknown_account',
    },
    {
      name: 'a row with no Means of Payment, in a category',
      row: row('Groceries', '', 'Expense'),
      expected: { type: 'expense', account: null, transferAccount: null, category: GROCERIES },
    },
  ]

  for (const { name, row: input, types, expected, issue } of cases) {
    it(name, () => {
      const result = plan([input], { categoryTypes: types })
      expect(result.skipped).toEqual([])
      expect(result.rows).toHaveLength(1)
      const [planned] = result.rows
      const id = (ref: unknown) =>
        ref && typeof ref === 'object' && 'id' in ref ? (ref as { id: number }).id : null
      expect({
        type: planned.type,
        account: id(planned.account),
        transferAccount: id(planned.transferAccount),
        category: planned.category && 'make' in planned.category ? 'made' : id(planned.category),
      }).toEqual(expected)
      expect(result.issues.map((i) => i.kind)).toEqual(issue ? [issue] : [])
    })
  }

  it('holds a transfer to a value that names nothing, naming the cell', () => {
    const result = plan([row('Nowhere', 'Checking', 'Transfer')])
    expect(result.rows).toEqual([])
    expect(result.skipped[0].reason).toBe(
      'A transfer must have both source and destination accounts: no account named "Nowhere" (Category, the destination)'
    )
  })

  it('holds a transfer from a value that names nothing, naming the cell', () => {
    const result = plan([row('Checking', 'Nowhere', 'Transfer')])
    expect(result.skipped[0].reason).toContain(
      'no account named "Nowhere" (Means of Payment, the source)'
    )
  })

  it('holds a transfer whose two sides are the same account', () => {
    const result = plan([row('Checking', 'Checking', 'Transfer')])
    expect(result.skipped[0].reason).toContain('both sides resolve to "Checking"')
  })

  it('reads a row with no Means of Payment as each runtime always did', () => {
    const input = [row('Jar', '', 'Income')]
    const worker = plan(input, { noMeansOfPayment: 'credit-destination' }).rows[0]
    expect(worker.account).toBeNull()
    expect(worker.transferAccount).toEqual({ id: JAR })
    const browser = plan(input, {
      noMeansOfPayment: 'book-into-account',
      categoryTypes: { Jar: 'account' },
    }).rows[0]
    expect(browser.account).toEqual({ id: JAR })
    expect(browser.transferAccount).toBeNull()
    expect(browser.category).toBeNull()
  })
})

describe('what an import creates', () => {
  it('creates an account set to Account that a row books into, and lists it', () => {
    const result = plan([row('Pot', 'Checking', 'Transfer')], {
      categoryTypes: { Pot: 'account' },
      accountTypes: { Pot: 'savings' },
    })
    expect(result.accounts).toEqual([
      { name: 'Pot', key: 'pot', type: 'savings', balance: 0, balanceDate: '2026-12-13' },
    ])
    expect(result.rows[0].transferAccount).toEqual({ planned: 'pot' })
  })

  it('creates no account for a value set to Account that rows only use as a category', () => {
    const result = plan([row('Pot', 'Checking', 'Expense')], { categoryTypes: { Pot: 'account' } })
    expect(result.accounts).toEqual([])
    expect(result.rows[0].category).toEqual({ make: 'pot' })
    expect(result.notes).toHaveLength(1)
  })

  it('creates no account named after a category the rows file expenses under', () => {
    // A stale saved type: Groceries set to Account, used as a transfer's destination once.
    const result = plan(
      [row('Groceries', 'Checking', 'Expense'), row('Groceries', 'Checking', 'Transfer')],
      { categoryTypes: { Groceries: 'account' } }
    )
    expect(result.accounts).toEqual([])
    expect(result.rows.map((r) => [r.type, r.category])).toEqual([
      ['expense', { id: GROCERIES }],
      ['expense', { id: GROCERIES }],
    ])
  })

  it('creates an account the rule set names where the rows only move money into it', () => {
    const named = plan([row('Pot', 'Checking', 'Expense')], {
      categoryTypes: { Pot: 'account' },
      ruleRoles: { pot: 'Account' },
    })
    expect(named.accounts.map((a) => a.name)).toEqual(['Pot'])
    expect(named.rows[0]).toMatchObject({
      type: 'transfer',
      account: { id: CHECKING },
      transferAccount: { planned: 'pot' },
    })
  })

  it('creates an account the rule set names beside a category of the same name', () => {
    // A new profile's default income category can share its name with the person's account.
    const named = plan(
      [row('Gifts', 'Checking', 'Expense'), row('Gifts', 'Checking', 'Transfer')],
      { categoryTypes: { Gifts: 'account' }, ruleRoles: { Gifts: 'account' } }
    )
    expect(named.accounts.map((a) => a.name)).toEqual(['Gifts'])
    expect(named.rows.map((r) => [r.type, r.transferAccount])).toEqual([
      ['transfer', { planned: 'gifts' }],
      ['transfer', { planned: 'gifts' }],
    ])
  })

  it('follows the mapping step over the rule set: a name set to Expense there stays a category', () => {
    const result = plan([row('Pot', 'Checking', 'Expense')], {
      categoryTypes: { Pot: 'expense' },
      ruleRoles: { Pot: 'account' },
    })
    expect(result.accounts).toEqual([])
    expect(result.rows[0]).toMatchObject({ type: 'expense', transferAccount: null })
  })

  it('offers no account for an unmarked transfer destination and holds the row', () => {
    const result = plan([row('Pot', 'Checking', 'Transfer')])
    expect(result.accounts).toEqual([])
    expect(result.skipped).toHaveLength(1)
  })

  it('gives a name used both ways one category, of the type the mapping step sets', () => {
    const result = plan(
      [
        row('Paybacks', 'Checking', 'Income'),
        row('Paybacks', 'Checking', 'Income'),
        row('Paybacks', 'Checking', 'Expense'),
      ],
      { categoryTypes: { Paybacks: 'income' } }
    )
    expect(result.categories).toEqual([{ name: 'Paybacks', key: 'paybacks', type: 'income' }])
    expect(new Set(result.rows.map((r) => JSON.stringify(r.category)))).toEqual(
      new Set([JSON.stringify({ make: 'paybacks' })])
    )
  })

  it('files an expense under the income category of a name set to Income', () => {
    const result = plan([row('Gifts', 'Checking', 'Income'), row('Gifts', 'Checking', 'Expense')], {
      categoryTypes: { Gifts: 'income' },
    })
    expect(result.categories).toEqual([])
    expect(result.rows.map((r) => r.category)).toEqual([{ id: GIFTS }, { id: GIFTS }])
  })

  it('gives a present bought its own expense category beside income Gifts', () => {
    const result = plan([row('Gifts', 'Checking', 'Income'), row('Gifts', 'Checking', 'Expense')])
    expect(result.categories).toEqual([{ name: 'Gifts', key: 'gifts', type: 'expense' }])
    expect(result.rows.map((r) => r.category)).toEqual([{ id: GIFTS }, { make: 'gifts' }])
  })

  it('still makes an expense category for an expense under a name only income has', () => {
    const result = plan([row('Gifts', 'Checking', 'Expense')])
    expect(result.categories).toEqual([{ name: 'Gifts', key: 'gifts', type: 'expense' }])
  })

  it('makes a category only for a row that will be imported', () => {
    const existing: ExistingImportTransaction = {
      date: '2026-03-01',
      description: 'Expense Books Checking',
      amount: 10,
      type: 'expense',
      currency: 'EUR',
      account_id: CHECKING,
      imported: true,
    }
    const result = plan([row('Books', 'Checking', 'Expense')], {}, [existing])
    expect(result.duplicates).toEqual([0])
    expect(result.newCategories).toEqual([])
  })

  it('makes only approved categories, and lists every new one', () => {
    const result = plan([row('Books', 'Checking', 'Expense'), row('Toys', 'Checking', 'Expense')], {
      approvedCategories: ['books'],
    })
    expect(result.newCategories).toEqual(['Books', 'Toys'])
    expect(result.categories.map((c) => c.name)).toEqual(['Books'])
    expect(result.rows[1].category).toBeNull()
  })

  it('refuses a starting balance or an account type it cannot use', () => {
    const result = plan([row('Pot', 'Checking', 'Transfer')], {
      categoryTypes: { Pot: 'account' },
      accountBalances: { Pot: '1,2,3' },
      accountTypes: { Pot: 'yacht' },
    })
    expect(result.accountErrors.map((e) => [e.kind, e.field])).toEqual([
      ['balance', 'accountBalances.Pot'],
      ['type', 'accountTypes.Pot'],
    ])
  })
})

describe('duplicates', () => {
  const stored = (over: Partial<ExistingImportTransaction>): ExistingImportTransaction => ({
    date: '2026-03-01',
    description: 'Expense Jar Checking',
    amount: 10,
    type: 'expense',
    currency: 'EUR',
    account_id: CHECKING,
    imported: true,
    means_of_payment: 'Checking',
    ...over,
  })

  it('matches a stored row read the same way', () => {
    const result = plan(
      [row('Jar', 'Checking', 'Transfer', { description: 'Expense Jar Checking' })],
      {},
      [stored({ type: 'transfer' })]
    )
    expect(result.duplicates).toEqual([0])
    expect(result.issues).toEqual([])
  })

  it('matches a row an earlier import stored with another reading, by its source cells', () => {
    // Stored as an expense by an older importer; now read as a transfer into Jar.
    const result = plan([row('Jar', 'Checking', 'Expense')], {}, [stored({})])
    expect(result.duplicates).toEqual([0])
    expect(result.rows).toEqual([])
    expect(result.issues.map((i) => i.kind)).toEqual(['resolution_changed'])
  })

  it('matches a local-first row stored without its Means of Payment', () => {
    const result = plan([row('Jar', 'Checking', 'Expense')], {}, [
      stored({ means_of_payment: null }),
    ])
    expect(result.duplicates).toEqual([0])
  })

  it('never takes a row typed in by hand for an earlier import', () => {
    const result = plan([row('Jar', 'Checking', 'Expense')], {}, [stored({ imported: false })])
    expect(result.duplicates).toEqual([])
    expect(result.rows).toHaveLength(1)
  })

  it('keeps repeats within the sheet, one for one against stored copies', () => {
    const repeat = row('Groceries', 'Checking', 'Expense', { description: 'Bakery' })
    const result = plan([repeat, repeat], {}, [
      stored({ description: 'Bakery', type: 'expense', means_of_payment: 'Checking' }),
    ])
    expect(result.duplicates).toEqual([0])
    expect(result.rows.map((r) => r.index)).toEqual([1])
  })

  it('lets an exact match take a stored row before a loose match can', () => {
    // Row 0 now reads as a transfer and only matches loosely; row 1 is the same expense as stored.
    const rows = [
      row('Jar', 'Checking', 'Expense', { description: 'Top-up' }),
      row('Groceries', 'Checking', 'Expense', { description: 'Top-up' }),
    ]
    const result = plan(rows, {}, [stored({ description: 'Top-up' })])
    expect(result.duplicates).toEqual([1])
    expect(result.rows.map((r) => r.index)).toEqual([0])
  })
})

describe('the same move recorded from both accounts', () => {
  // A ledger fed from several accounts' statements records a move between two of them twice:
  // once from each statement, with its own text and a date up to a day or two apart.
  const move = (date: string, description: string, extra: Partial<ImportRowFields> = {}) =>
    row('Jar', 'Checking', 'Transfer', { date, description, amount: '50.00', ...extra })
  const mirrored = (result: ReturnType<typeof plan>) =>
    result.issues.find((issue) => issue.kind === 'mirrored_move')
  const pairsOf = (result: ReturnType<typeof plan>) =>
    mirrored(result)?.pairs?.map((pair) => [pair.kept, pair.other])

  it('flags the two rows as one pair and imports both unless the rules say keep one', () => {
    const rows = [move('2026-03-01', 'Transfer to Jar'), move('2026-03-02', 'From Checking')]
    const result = plan(rows)
    expect(result.rows.map((r) => r.index)).toEqual([0, 1])
    expect(result.mirrorsLeftOut).toEqual([])
    expect(mirrored(result)).toMatchObject({
      group: 'mirrored',
      rows: [0, 1],
      names: ['Checking', 'Jar'],
      pairs: [
        {
          kept: 0,
          other: 1,
          keptInApp: false,
          from: 'Checking',
          to: 'Jar',
          amount: 50,
          currency: 'EUR',
          keptDate: '2026-03-01',
          otherDate: '2026-03-02',
        },
      ],
    })
    expect(mirrored(result)?.message).toBe(
      '1 pair of rows looks like the same move recorded twice, once from each account (Checking and Jar): same accounts, same amount, dates at most 2 days apart. Both rows import, so the move counts twice. If they are one move, keep one of them.'
    )
    expect(mirrored(plan(rows, { preview: false }))?.message).toBe(
      '1 pair of rows looks like the same move recorded twice, once from each account (Checking and Jar): same accounts, same amount, dates at most 2 days apart. Both rows were imported, so the move counts twice. To fix it, delete this import under Recent imports and import again keeping one of them, or list the move once in the sheet.'
    )
  })

  it('keeps the Transfer row of a pair whose other row is an Expense read as a transfer', () => {
    const rows = [
      row('Jar', 'Checking', 'Expense', {
        date: '2026-03-01',
        description: 'Card payment JAR',
        amount: '-50.00',
      }),
      move('2026-03-02', 'Top-up from Checking'),
    ]
    expect(plan(rows).issues.map((issue) => issue.kind)).toEqual([
      'expense_into_account',
      'mirrored_move',
    ])
    const result = plan(rows, { handling: { mirroredMoves: 'keep-one' } })
    expect(result.rows.map((r) => r.index)).toEqual([1])
    expect(result.rows[0]).toMatchObject({
      type: 'transfer',
      account: { id: CHECKING },
      transferAccount: { id: JAR },
    })
    expect(result.mirrorsLeftOut).toEqual([0])
    expect(pairsOf(result)).toEqual([[1, 0]])
    expect(result.issues.map((issue) => issue.kind)).toEqual(['mirrored_move'])
    expect(mirrored(result)?.message).toBe(
      '1 pair of rows looks like the same move recorded twice, once from each account (Checking and Jar): same accounts, same amount, dates at most 2 days apart. One row imports and the other stays out. If they are really two moves, import both.'
    )
  })

  it('reads an Income row with an account in Category as the other half of a transfer', () => {
    const rows = [
      move('2026-03-01', 'To Jar'),
      row('Checking', 'Jar', 'Income', {
        date: '2026-03-01',
        description: 'From Checking',
        amount: '50.00',
      }),
    ]
    const result = plan(rows, { handling: { mirroredMoves: 'keep-one' } })
    expect(result.rows.map((r) => r.index)).toEqual([0])
    expect(pairsOf(result)).toEqual([[0, 1]])
  })

  it('keeps one row of each of several pairs and says so for them all', () => {
    const rows = [
      move('2026-03-01', 'Transfer to Jar'),
      move('2026-03-02', 'From Checking'),
      move('2026-04-01', 'Transfer to Jar'),
      move('2026-04-01', 'From Checking'),
      move('2026-05-01', 'Transfer to Jar'),
    ]
    const result = plan(rows, { handling: { mirroredMoves: 'keep-one' } })
    expect(pairsOf(result)).toEqual([
      [0, 1],
      [2, 3],
    ])
    expect(result.rows.map((r) => r.index)).toEqual([0, 2, 4])
    expect(result.mirrorsLeftOut).toEqual([1, 3])
    expect(mirrored(result)?.message).toBe(
      '2 pairs of rows look like the same move recorded twice, once from each account (Checking and Jar): same accounts, same amount, dates at most 2 days apart. One row of each pair imports and the other stays out. If a pair is really two moves, import both rows.'
    )
  })

  it('does nothing for a sheet that lists each move once', () => {
    const rows = [
      move('2026-03-01', 'Transfer to Jar'),
      move('2026-04-01', 'Transfer to Jar'),
      row('Groceries', 'Checking', 'Expense', { date: '2026-03-01', amount: '-50.00' }),
    ]
    const result = plan(rows, { handling: { mirroredMoves: 'keep-one' } })
    expect(mirrored(result)).toBeUndefined()
    expect(result.mirrorsLeftOut).toEqual([])
    expect(result.rows).toHaveLength(3)
  })

  it('pairs each row once, so a repeat of one line stays a row of its own', () => {
    const rows = [
      move('2026-03-01', 'Transfer to Jar'),
      move('2026-03-01', 'Transfer to Jar'),
      move('2026-03-02', 'From Checking'),
    ]
    const result = plan(rows, { handling: { mirroredMoves: 'keep-one' } })
    expect(pairsOf(result)).toEqual([[1, 2]])
    expect(result.rows.map((r) => r.index)).toEqual([0, 1])
    expect(result.mirrorsLeftOut).toEqual([2])
  })

  it('never pairs repeats of one line, moves days apart, other amounts or currencies, or the way back', () => {
    const rows = [
      move('2026-03-01', 'Transfer to Jar'),
      move('2026-03-01', 'Transfer to Jar'),
      move('2026-04-01', 'Transfer to Jar'),
      move('2026-04-04', 'From Checking'),
      move('2026-05-01', 'Transfer to Jar'),
      move('2026-05-01', 'From Checking', { amount: '50.50' }),
      move('2026-06-01', 'Transfer to Jar'),
      move('2026-06-01', 'From Checking', { currency: 'USD' }),
      move('2026-07-01', 'Transfer to Jar'),
      row('Checking', 'Jar', 'Transfer', {
        date: '2026-07-01',
        description: 'Back to Checking',
        amount: '50.00',
      }),
    ]
    const result = plan(rows, { handling: { mirroredMoves: 'keep-one' } })
    expect(mirrored(result)).toBeUndefined()
    expect(result.rows).toHaveLength(rows.length)
  })

  it('finds the other half of a move already in the app, and leaves it out when the rules say so', () => {
    const stored: ExistingImportTransaction = {
      date: '2026-03-01',
      description: 'Transfer to Jar',
      amount: 50,
      type: 'transfer',
      currency: 'EUR',
      account_id: CHECKING,
      imported: true,
      means_of_payment: 'Checking',
    }
    const rows = [move('2026-03-01', 'Transfer to Jar'), move('2026-03-02', 'From Checking')]
    const both = plan(rows, {}, [stored])
    expect(both.duplicates).toEqual([0])
    expect(both.rows.map((r) => r.index)).toEqual([1])
    expect(pairsOf(both)).toEqual([[0, 1]])
    expect(mirrored(both)?.pairs?.[0]?.keptInApp).toBe(true)
    const one = plan(rows, { handling: { mirroredMoves: 'keep-one' } }, [stored])
    expect(one.rows).toEqual([])
    expect(one.mirrorsLeftOut).toEqual([1])
  })

  it('says nothing about a pair whose rows are both in the app already', () => {
    const stored = (description: string, date: string): ExistingImportTransaction => ({
      date,
      description,
      amount: 50,
      type: 'transfer',
      currency: 'EUR',
      account_id: CHECKING,
      imported: true,
      means_of_payment: 'Checking',
    })
    const rows = [move('2026-03-01', 'Transfer to Jar'), move('2026-03-02', 'From Checking')]
    const result = plan(rows, {}, [
      stored('Transfer to Jar', '2026-03-01'),
      stored('From Checking', '2026-03-02'),
    ])
    expect(result.duplicates).toEqual([0, 1])
    expect(mirrored(result)).toBeUndefined()
  })
})

describe('dates', () => {
  it('reads day-first, ISO and Visualization API dates, and says when it had to use today', () => {
    const result = plan([
      row('Groceries', 'Checking', 'Expense', { date: '13/04/2026' }),
      row('Groceries', 'Checking', 'Expense', { date: 'Date(2026,3,9)' }),
      row('Groceries', 'Checking', 'Expense', { date: '' }),
      row('Groceries', 'Checking', 'Expense', { date: 'soon' }),
    ])
    expect(result.rows.map((r) => r.date)).toEqual([
      '2026-04-13',
      '2026-04-09',
      '2026-12-13',
      '2026-12-13',
    ])
    expect(result.rowWarnings.map((w) => [w.index, w.reason])).toEqual([
      [2, MISSING_DATE_WARNING],
      [
        3,
        'Could not read the date "soon", so the row imports with today\'s date. Fix the date in the sheet, or open the transaction to set it.',
      ],
    ])
  })

  it('labels a held row with the date as the sheet shows it', () => {
    const result = plan([row('Nowhere', 'Checking', 'Transfer', { date: '13/04/2026' })])
    expect(result.skipped[0].label).toBe('13/04/2026 · Transfer Nowhere Checking')
  })
})

describe('rule switches', () => {
  it('reads a Category that names an account as a category when the rules say so', () => {
    const result = plan([row('Jar', 'Checking', 'Expense')], {
      handling: { accountInCategory: 'category' },
    })
    expect(result.rows[0]).toMatchObject({ type: 'expense', category: { make: 'jar' } })
  })

  it('holds a transfer with a category on one side when the rules say so', () => {
    const result = plan([row('Groceries', 'Checking', 'Transfer')], {
      handling: { transferWithCategory: 'hold' },
    })
    expect(result.rows).toEqual([])
    expect(result.skipped).toHaveLength(1)
  })

  it('takes only the switches and choices it knows from a request or a rule set', () => {
    expect(
      readImportHandling({
        mirroredMoves: 'keep-one',
        accountInCategory: 'nonsense',
        swappedColumns: 'as-written',
        extra: 'x',
      })
    ).toEqual({ mirroredMoves: 'keep-one', swappedColumns: 'as-written' })
    expect(readImportHandling('keep-one')).toEqual({})
    expect(readImportHandling(null)).toEqual({})
    expect(readImportHandling(['keep-one'])).toEqual({})
  })

  it('reads swapped columns as written when the rules say so', () => {
    const result = plan([row('Card', 'Groceries', 'Income')], {
      handling: { swappedColumns: 'as-written' },
    })
    expect(result.rows[0]).toMatchObject({ type: 'income', account: null })
    expect(result.issues).toEqual([])
  })
})
