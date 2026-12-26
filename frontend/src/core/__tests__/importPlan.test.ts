/**
 * The import planner both runtimes use (shared/importPlan.ts): what each row becomes, what an
 * import creates, and which rows are duplicates. One case per shape a sheet row can take.
 * Every name and amount here is invented.
 */
import { describe, expect, it } from 'vitest'
import { checkLedgers } from '../../../../shared/balanceAnchors'
import { planImport, readImportHandling } from '../../../../shared/importPlan'
import { rawFingerprint } from '../../../../shared/transactionSources'
import type { AnchorLike, CheckLedgers, CheckSettings } from '../../../../shared/balanceAnchors'
import type {
  ExistingImportSource,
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
      name: 'an income whose Category is an account: a transfer from it into the Means of Payment',
      row: row('Jar', 'Checking', 'Income'),
      expected: { type: 'transfer', account: JAR, transferAccount: CHECKING, category: null },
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
    expect(result.skipped[0].reason).toBe(
      'A transfer must have both source and destination accounts: no account named "Nowhere" (Means of Payment, the source)'
    )
  })

  it('holds a transfer whose two sides are the same account', () => {
    const result = plan([row('Checking', 'Checking', 'Transfer')])
    expect(result.skipped[0].reason).toBe(
      'Transfer source and destination accounts must be different: both sides resolve to "Checking" (source comes from Means of Payment, destination from Category)'
    )
  })

  it('holds a transfer with an empty side, naming each empty cell', () => {
    const result = plan([row('', '', 'Transfer')])
    expect(result.skipped[0].reason).toBe(
      'A transfer must have both source and destination accounts: the Means of Payment cell is empty, so there is no source account; the Category cell is empty, so there is no destination account'
    )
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
    const result = plan([row('Pot', 'Checking', 'Transfer', { date: '2026-05-12' })], {
      categoryTypes: { Pot: 'account' },
      accountTypes: { Pot: 'savings' },
    })
    expect(result.accounts).toEqual([
      { name: 'Pot', key: 'pot', type: 'savings', balance: 0, balanceDate: '2026-05-11' },
    ])
    expect(result.rows[0].transferAccount).toEqual({ planned: 'pot' })
  })

  it('starts an account it creates the day before its first row, unless a date is given', () => {
    const result = plan(
      [
        row('Pot', 'Checking', 'Transfer', { date: '2026-05-20' }),
        row('Groceries', 'Pot', 'Expense', { date: '2026-05-14' }),
        row('Tin', 'Checking', 'Transfer', { date: '2026-01-01' }),
        row('Box', 'Checking', 'Transfer', { date: '2026-02-09' }),
      ],
      {
        categoryTypes: { Pot: 'account', Tin: 'account', Box: 'account' },
        accountBalanceDates: { Box: '2025-06-30' },
      }
    )
    expect(result.accounts.map((a) => [a.name, a.balanceDate])).toEqual([
      ['Pot', '2026-05-13'],
      ['Tin', '2025-12-31'],
      ['Box', '2025-06-30'],
    ])
    // The same date for an account the profile has, for an unused one that takes a balance.
    expect(result.startDates.get('checking')).toBe('2025-12-31')
    // With no rows there is no first row: the account starts on the import day.
    const rowless = plan([], { categoryTypes: { Pot: 'account' } })
    expect(rowless.accounts.map((a) => a.balanceDate)).toEqual(['2026-12-13'])
    expect(rowless.startDates.size).toBe(0)
  })

  it('starts an account the day before a row with no date, which is dated the import day', () => {
    const result = plan([row('Pot', 'Checking', 'Transfer', { date: '' })], {
      categoryTypes: { Pot: 'account' },
    })
    expect(result.rows[0].date).toBe('2026-12-13')
    expect(result.accounts.map((a) => a.balanceDate)).toEqual(['2026-12-12'])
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
      {
        categoryTypes: { Gifts: 'account' },
        ruleRoles: { Gifts: 'account' },
        // Both rows are kept, so each reads as a transfer into the new account.
        handling: { mirroredMoves: 'keep-both' },
      }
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
    expect(result.categories).toEqual([
      {
        name: 'Paybacks',
        key: 'paybacks',
        type: 'income',
        excludeFromTotals: false,
        holdsLoans: false,
      },
    ])
    expect(new Set(result.rows.map((r) => JSON.stringify(r.category)))).toEqual(
      new Set([JSON.stringify({ make: 'paybacks' })])
    )
  })

  it('files an expense under the income category of a name the rule set sets to Income', () => {
    const result = plan([row('Gifts', 'Checking', 'Income'), row('Gifts', 'Checking', 'Expense')], {
      categoryTypes: { Gifts: 'income' },
      ruleRoles: { Gifts: 'income' },
    })
    expect(result.categories).toEqual([])
    expect(result.rows.map((r) => r.category)).toEqual([{ id: GIFTS }, { id: GIFTS }])
  })

  it('gives a present bought an expense category where Map columns types Gifts Income by default', () => {
    // Map columns types a name the profile has only as an income category as Income
    // (shared/importCategoryTypes.ts), so Gifts arrives as Income without anyone choosing it.
    const result = plan([row('Gifts', 'Checking', 'Income'), row('Gifts', 'Checking', 'Expense')], {
      categoryTypes: { Gifts: 'income' },
    })
    expect(result.categories).toEqual([
      { name: 'Gifts', key: 'gifts', type: 'expense', excludeFromTotals: false, holdsLoans: false },
    ])
    expect(result.rows.map((r) => r.category)).toEqual([{ id: GIFTS }, { make: 'gifts' }])
  })

  it('follows the mapping step over the rule set: Gifts set to Expense there is an expense category', () => {
    const result = plan([row('Gifts', 'Checking', 'Expense')], {
      categoryTypes: { Gifts: 'expense' },
      ruleRoles: { Gifts: 'income' },
    })
    expect(result.categories).toEqual([
      { name: 'Gifts', key: 'gifts', type: 'expense', excludeFromTotals: false, holdsLoans: false },
    ])
    expect(result.rows[0].category).toEqual({ make: 'gifts' })
  })

  describe('a type the person picked by hand in Map columns', () => {
    const on = (date: string) => ({ date })

    it('files an expense under the income category of a name picked as Income', () => {
      const result = plan(
        [
          row('Gifts', 'Checking', 'Income', on('2026-06-16')),
          row('Gifts', 'Checking', 'Expense', on('2026-06-17')),
        ],
        { categoryTypes: { Gifts: 'income' }, pickedCategoryTypes: ['gifts'] }
      )
      expect(result.categories).toEqual([])
      expect(result.rows.map((r) => r.category)).toEqual([{ id: GIFTS }, { id: GIFTS }])
    })

    it('leaves a pill nobody touched a default, beside one that was picked', () => {
      const result = plan(
        [
          row('Gifts', 'Checking', 'Expense', on('2026-06-17')),
          row('Salary', 'Checking', 'Expense', on('2026-06-18')),
        ],
        { categoryTypes: { Gifts: 'income', Salary: 'income' }, pickedCategoryTypes: ['Salary'] }
      )
      expect(result.categories).toEqual([
        {
          name: 'Gifts',
          key: 'gifts',
          type: 'expense',
          excludeFromTotals: false,
          holdsLoans: false,
        },
      ])
      expect(result.rows.map((r) => r.category)).toEqual([{ make: 'gifts' }, { id: SALARY }])
    })

    it('reads a negative amount under a name picked as Income as income, as the rule set does', () => {
      const picked = plan([row('Gifts', 'Checking', '', { ...on('2026-06-19'), amount: '-30' })], {
        categoryTypes: { Gifts: 'income' },
        pickedCategoryTypes: ['Gifts'],
      })
      const ruled = plan([row('Gifts', 'Checking', '', { ...on('2026-06-19'), amount: '-30' })], {
        categoryTypes: { Gifts: 'income' },
        ruleRoles: { Gifts: 'income' },
      })
      const left = plan([row('Gifts', 'Checking', '', { ...on('2026-06-19'), amount: '-30' })], {
        categoryTypes: { Gifts: 'income' },
      })
      expect(picked.rows.map((r) => [r.type, r.category])).toEqual([['income', { id: GIFTS }]])
      expect(ruled.rows.map((r) => [r.type, r.category])).toEqual([['income', { id: GIFTS }]])
      expect(left.rows.map((r) => [r.type, r.category])).toEqual([['expense', { make: 'gifts' }]])
    })

    it('creates an account picked as Account beside a category of the same name', () => {
      const rows = [
        row('Groceries', 'Checking', 'Expense', on('2026-06-20')),
        row('Groceries', 'Checking', 'Transfer', on('2026-06-21')),
      ]
      const options = {
        categoryTypes: { Groceries: 'account' },
        handling: { mirroredMoves: 'keep-both' as const },
      }
      const picked = plan(rows, { ...options, pickedCategoryTypes: ['Groceries'] })
      expect(picked.accounts.map((a) => a.name)).toEqual(['Groceries'])
      expect(picked.rows.map((r) => [r.type, r.transferAccount])).toEqual([
        ['transfer', { planned: 'groceries' }],
        ['transfer', { planned: 'groceries' }],
      ])
      // Left as Map columns set it, Account is a guess, and the category of the name wins.
      const left = plan(rows, options)
      expect(left.accounts).toEqual([])
      expect(left.rows.map((r) => [r.type, r.category])).toEqual([
        ['expense', { id: GROCERIES }],
        ['expense', { id: GROCERIES }],
      ])
    })

    it('follows the type the pill shows: a name picked as Expense is an expense category', () => {
      const result = plan([row('Gifts', 'Checking', 'Expense', on('2026-06-22'))], {
        categoryTypes: { Gifts: 'expense' },
        ruleRoles: { Gifts: 'income' },
        pickedCategoryTypes: ['Gifts'],
      })
      expect(result.categories).toEqual([
        {
          name: 'Gifts',
          key: 'gifts',
          type: 'expense',
          excludeFromTotals: false,
          holdsLoans: false,
        },
      ])
      expect(result.rows[0].category).toEqual({ make: 'gifts' })
    })

    it('ignores a field that is not a list of names', () => {
      const result = plan([row('Gifts', 'Checking', 'Expense', on('2026-06-23'))], {
        categoryTypes: { Gifts: 'income' },
        pickedCategoryTypes: 'Gifts',
      })
      expect(result.categories).toEqual([
        {
          name: 'Gifts',
          key: 'gifts',
          type: 'expense',
          excludeFromTotals: false,
          holdsLoans: false,
        },
      ])
    })
  })

  it('gives a present bought its own expense category beside income Gifts', () => {
    const result = plan([row('Gifts', 'Checking', 'Income'), row('Gifts', 'Checking', 'Expense')])
    expect(result.categories).toEqual([
      { name: 'Gifts', key: 'gifts', type: 'expense', excludeFromTotals: false, holdsLoans: false },
    ])
    expect(result.rows.map((r) => r.category)).toEqual([{ id: GIFTS }, { make: 'gifts' }])
  })

  it('still makes an expense category for an expense under a name only income has', () => {
    const result = plan([row('Gifts', 'Checking', 'Expense')])
    expect(result.categories).toEqual([
      { name: 'Gifts', key: 'gifts', type: 'expense', excludeFromTotals: false, holdsLoans: false },
    ])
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
    expect(result.accountErrors[0].reason).toBe(
      'Use an unambiguous number such as 1234.56 or 1.234,56.'
    )
  })
})

describe('expense rows filed under an income category', () => {
  const found = (result: ReturnType<typeof plan>) =>
    result.issues.find((issue) => issue.kind === 'expense_in_income_category')

  it('names them where a name set to Income makes an income category for them', () => {
    // "Interest" is an income word, so Map columns types it Income: card interest paid would
    // land in an income category, and nothing said so.
    const result = plan(
      [
        row('Interest', 'Card', 'Expense'),
        row('Interest', 'Card', 'Expense', { date: '2026-04-01' }),
        row('Groceries', 'Card', 'Expense'),
      ],
      { categoryTypes: { Interest: 'income', Groceries: 'expense' } }
    )
    expect(result.categories).toEqual([
      {
        name: 'Interest',
        key: 'interest',
        type: 'income',
        excludeFromTotals: false,
        holdsLoans: false,
      },
    ])
    expect(found(result)).toEqual({
      kind: 'expense_in_income_category',
      group: 'notes',
      rows: [0, 1],
      names: ['Interest'],
      message:
        '2 Expense rows file under Interest, an income category. To give them an expense category instead, set Interest to Expense in the mapping step.',
    })
  })

  it('names them where the rule set keeps them in its income category', () => {
    const result = plan(
      [row('Gifts', 'Checking', 'Expense'), row('Salary', 'Checking', 'Expense')],
      {
        categoryTypes: { Gifts: 'income', Salary: 'income' },
        ruleRoles: { Gifts: 'income', Salary: 'income' },
      }
    )
    expect(found(result)).toMatchObject({ rows: [0, 1], names: ['Gifts', 'Salary'] })
    expect(found(result)?.message).toBe(
      '2 Expense rows file under Gifts and Salary, which are income categories. To give them expense categories instead, set Gifts and Salary to Expense in the mapping step.'
    )
  })

  it('says how to undo it once the rows are in', () => {
    const result = plan([row('Interest', 'Card', 'Expense')], {
      categoryTypes: { Interest: 'income' },
      preview: false,
    })
    expect(found(result)?.message).toBe(
      '1 Expense row was filed under Interest, an income category. To give it an expense category instead, delete this import under Recent imports and import again with Interest set to Expense in the mapping step.'
    )
  })

  it('says nothing of an expense that gets an expense category, or none', () => {
    const result = plan(
      [
        row('Gifts', 'Checking', 'Expense'),
        row('Interest', 'Card', 'Expense'),
        row('Salary', 'Checking', 'Income'),
      ],
      { categoryTypes: { Gifts: 'income', Interest: 'income' }, approvedCategories: ['gifts'] }
    )
    expect(result.rows.map((r) => r.category)).toEqual([{ make: 'gifts' }, null, { id: SALARY }])
    expect(found(result)).toBeUndefined()
  })
})

describe("a row's amount, where no Type column says which way the money went", () => {
  const read = (result: ReturnType<typeof plan>) =>
    result.rows.map((r) => [r.type, r.amount, r.category])

  it('reads a negative amount as money out, though Map columns types its category Income', () => {
    // Every profile starts with income Gifts, so Map columns types Gifts Income without anyone
    // choosing it, and the present of -30 came in as income of 30.
    const result = plan(
      [
        row('Gifts', 'Checking', '', { amount: '-30' }),
        row('Gifts', 'Checking', '', { amount: '50' }),
      ],
      { categoryTypes: { Gifts: 'income' } }
    )
    expect(read(result)).toEqual([
      ['expense', 30, { make: 'gifts' }],
      ['income', 50, { id: GIFTS }],
    ])
    expect(result.categories).toEqual([
      { name: 'Gifts', key: 'gifts', type: 'expense', excludeFromTotals: false, holdsLoans: false },
    ])
  })

  it('keeps it income where the rule set sets the name to Income', () => {
    const result = plan([row('Gifts', 'Checking', '', { amount: '-30' })], {
      categoryTypes: { Gifts: 'income' },
      ruleRoles: { Gifts: 'income' },
    })
    expect(read(result)).toEqual([['income', 30, { id: GIFTS }]])
  })

  it('keeps a positive amount in the type its category is set to, as an unsigned sheet needs', () => {
    const result = plan(
      [
        row('Pharmacy', 'Checking', '', { amount: '12.00' }),
        row('Salary', 'Checking', '', { amount: '2000' }),
      ],
      { categoryTypes: { Pharmacy: 'expense', Salary: 'income' } }
    )
    expect(read(result).map(([type]) => type)).toEqual(['expense', 'income'])
  })

  it('follows a Type column that says the money came in, and one that agrees with the sign', () => {
    const result = plan(
      [
        row('Gifts', 'Checking', 'Income', { amount: '-30' }),
        row('Gifts', 'Checking', 'Credit', { amount: '-30' }),
        row('Gifts', 'Checking', 'Debit', { amount: '-30' }),
      ],
      { categoryTypes: { Gifts: 'income' } }
    )
    expect(read(result).map(([type]) => type)).toEqual(['income', 'income', 'expense'])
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

  it('takes the outgoing side of a stored transfer for that transfer, with nothing to say', () => {
    // Its account's statement knows no other account: the money went out.
    const result = plan([row('', 'Checking', 'Expense', { description: 'Top up' })], {}, [
      stored({ type: 'transfer', transfer_account_id: JAR, description: 'Top up' }),
    ])
    expect(result.duplicates).toEqual([0])
    expect(result.rows).toEqual([])
    expect(result.issues).toEqual([])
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
  // once from each statement, with its own text and a date up to a day or two apart. A pair that
  // is each other's only candidate becomes one transfer (shared/transferLinks.ts).
  const move = (date: string, description: string, extra: Partial<ImportRowFields> = {}) =>
    row('Jar', 'Checking', 'Transfer', { date, description, amount: '50.00', ...extra })
  const mirrored = (result: ReturnType<typeof plan>) =>
    result.issues.find((issue) => issue.kind === 'mirrored_move')
  const reviewNote = (result: ReturnType<typeof plan>) =>
    result.issues.find((issue) => issue.kind === 'transfer_review')
  const pairsOf = (result: ReturnType<typeof plan>) =>
    mirrored(result)?.pairs?.map((pair) => [pair.kept, pair.other])

  it('links the two rows into one transfer: one is planned, the other joins it as a source', () => {
    const rows = [move('2026-03-01', 'Transfer to Jar'), move('2026-03-02', 'From Checking')]
    const result = plan(rows)
    expect(result.handling.mirroredMoves).toBe('link')
    expect(result.rows.map((r) => r.index)).toEqual([0])
    expect(result.rows[0]).toMatchObject({
      type: 'transfer',
      account: { id: CHECKING },
      transferAccount: { id: JAR },
      date: '2026-03-01',
      transferDate: '2026-03-02',
      description: 'Transfer to Jar',
      notes: 'Jar side: From Checking',
    })
    expect(result.linked).toEqual([1])
    expect(result.links).toHaveLength(1)
    expect(result.links[0]).toMatchObject({
      index: 1,
      kept: { index: 0 },
      shape: 'b',
      update: null,
    })
    expect(result.links[0].source).toMatchObject({
      side: 'both',
      postedDate: '2026-03-02',
      rawDescription: 'From Checking',
      rawType: 'Transfer',
      rawCategory: 'Jar',
    })
    expect(result.reviews).toEqual([])
    expect(mirrored(result)).toMatchObject({
      group: 'mirrored',
      rows: [0, 1],
      names: ['Checking', 'Jar'],
      pairs: [
        {
          kept: 0,
          keptTransactionId: null,
          other: 1,
          keptInApp: false,
          from: 'Checking',
          to: 'Jar',
          amount: 50,
          currency: 'EUR',
          keptDate: '2026-03-01',
          otherDate: '2026-03-02',
          transferDate: '2026-03-02',
        },
      ],
    })
    expect(mirrored(result)?.message).toBe(
      '1 move was recorded twice, once from each account (Checking and Jar): same accounts, same amount, dates at most 2 days apart. The two rows import as one transfer, and both keep their source.'
    )
    expect(mirrored(plan(rows, { preview: false }))?.message).toBe(
      '1 move was recorded twice, once from each account (Checking and Jar): same accounts, same amount, dates at most 2 days apart. The two rows were linked into one transfer, and both kept their source.'
    )
  })

  it('imports both rows of the pair and names it when the rules say keep-both', () => {
    const rows = [move('2026-03-01', 'Transfer to Jar'), move('2026-03-02', 'From Checking')]
    const result = plan(rows, { handling: { mirroredMoves: 'keep-both' } })
    expect(result.rows.map((r) => r.index)).toEqual([0, 1])
    expect(result.rows.map((r) => r.transferDate)).toEqual([null, null])
    expect(result.links).toEqual([])
    expect(result.linked).toEqual([])
    expect(pairsOf(result)).toEqual([[0, 1]])
    expect(mirrored(result)?.message).toBe(
      '1 move was recorded twice, once from each account (Checking and Jar): same accounts, same amount, dates at most 2 days apart. Both rows import, so the move counts twice. To count it once, link the pair.'
    )
  })

  it('reads keep-one, the setting before linking, as link', () => {
    const rows = [move('2026-03-01', 'Transfer to Jar'), move('2026-03-02', 'From Checking')]
    const result = plan(rows, { handling: { mirroredMoves: 'keep-one' } })
    expect(result.handling.mirroredMoves).toBe('link')
    expect(result.rows.map((r) => r.index)).toEqual([0])
    expect(result.linked).toEqual([1])
  })

  it('keeps the Transfer row of a card top-up whose bank row is an Expense, dated by its legs', () => {
    // Edge case 1: the bank books the card top-up a day after the wallet shows it. The Expense row
    // is the bank's outflow, so the transfer leaves on its date and arrives on the wallet row's.
    const rows = [
      row('Jar', 'Checking', 'Expense', {
        date: '2026-03-02',
        description: 'Card payment',
        amount: '-50.00',
      }),
      move('2026-03-01', 'Top-up from Checking'),
    ]
    const result = plan(rows)
    expect(result.rows.map((r) => r.index)).toEqual([1])
    expect(result.rows[0]).toMatchObject({
      type: 'transfer',
      account: { id: CHECKING },
      transferAccount: { id: JAR },
      date: '2026-03-02',
      transferDate: '2026-03-01',
      description: 'Top-up from Checking',
      notes: 'Checking side: Card payment',
    })
    expect(result.links[0]).toMatchObject({ index: 0, kept: { index: 1 } })
    expect(pairsOf(result)).toEqual([[1, 0]])
  })

  it('sends a bank row filed under spending, against the wallet row of the move, to review', () => {
    // Edge case 1, variant: the bank side is an Expense in a spending category (shape a).
    const rows = [
      row('Groceries', 'Checking', 'Expense', {
        date: '2026-03-01',
        description: 'Card payment JAR',
        amount: '-50.00',
      }),
      move('2026-03-02', 'Top-up from Checking'),
    ]
    const result = plan(rows)
    expect(result.rows.map((r) => r.index)).toEqual([0, 1])
    expect(result.links).toEqual([])
    expect(result.reviews).toEqual([
      {
        kind: 'pair',
        first: { index: 1 },
        second: { index: 0 },
        reason:
          'The rows count as spending or income now: linking the pair takes them out of your totals.',
        // What the review keeps for the person and for linking later: the second row records the
        // outflow, from a sheet rather than a statement.
        detail: {
          reasons: ['shared_category'],
          gap: 1,
          shape: 'a',
          bothMoves: false,
          secondLeg: 'from',
          secondStatement: false,
          destinations: [],
        },
        proposal: {
          from: { id: CHECKING },
          to: { id: JAR },
          amount: 50,
          currency: 'EUR',
          date: '2026-03-01',
          transferDate: '2026-03-02',
          description: 'Card payment JAR',
        },
      },
    ])
    expect(reviewNote(result)).toMatchObject({ group: 'notes', rows: [0, 1] })
    expect(reviewNote(result)?.message).toBe(
      '1 pair of rows may be one move recorded twice, but not surely enough to link on its own. The rows import as they are, and the pair waits in the transfers to check.'
    )
  })

  it('takes the memo of the receiving row when the sending row only says money moved', () => {
    // Edge case 3: a same-day move between wallets, the memo only on the receiver's row.
    const rows = [
      move('2026-03-01', 'To EUR Jar'),
      move('2026-03-01', 'Rent share March', { notes: 'Paid back by text' }),
    ]
    const result = plan(rows)
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({
      description: 'Rent share March',
      transferDate: null,
      // The memo is the description now; the kept row's own note stays as it was.
      notes: '',
    })
    expect(result.links[0].source.rawDescription).toBe('Rent share March')
    expect(result.links[0].restore).toMatchObject({ description: 'To EUR Jar', noteLine: null })
  })

  it("adds the other row's text to the notes with its label, and never overwrites a note", () => {
    const rows = [
      move('2026-03-01', 'Savings for the trip', { notes: 'Half of it is mine' }),
      move('2026-03-02', 'SEPA credit 0042 9911 from Checking'),
      move('2026-04-01', 'Spring savings', { notes: 'Half of it is mine' }),
      // The same text once its long digit runs are left out: nothing to add.
      move('2026-04-01', 'spring  SAVINGS 123456'),
    ]
    const result = plan(rows)
    expect(result.rows.map((r) => [r.description, r.notes])).toEqual([
      ['Savings for the trip', 'Half of it is mine\nJar side: SEPA credit 0042 9911 from Checking'],
      ['Spring savings', 'Half of it is mine'],
    ])
  })

  it('sends a pair three days apart to review, both rows imported', () => {
    // The July mirrors: a top-up that reached the wallet 3 days later.
    const rows = [
      row('Jar', 'Checking', 'Expense', {
        date: '2026-07-06',
        description: 'Top-up to Jar',
        amount: '-120.00',
      }),
      move('2026-07-09', 'Top-up from Checking', { amount: '120.00' }),
    ]
    const result = plan(rows)
    expect(result.rows.map((r) => r.index)).toEqual([0, 1])
    expect(result.links).toEqual([])
    expect(result.reviews).toHaveLength(1)
    expect(result.reviews[0]).toMatchObject({
      kind: 'pair',
      first: { index: 1 },
      second: { index: 0 },
      reason: 'The rows are more than 2 days apart, so they do not link on their own.',
      proposal: { date: '2026-07-06', transferDate: '2026-07-09', amount: 120 },
    })
  })

  it('offers a move that took five days for review, and nothing further apart', () => {
    // A top-up that left on 17 Aug and arrived five days later.
    const five = plan([
      row('Jar', 'Checking', 'Expense', {
        date: '2026-08-17',
        description: 'To Jar',
        amount: '-75.00',
      }),
      move('2026-08-22', 'From Checking', { amount: '75.00' }),
    ])
    expect(five.reviews[0]?.proposal).toMatchObject({
      date: '2026-08-17',
      transferDate: '2026-08-22',
    })
    const six = plan([
      row('Jar', 'Checking', 'Expense', {
        date: '2026-08-17',
        description: 'To Jar',
        amount: '-75.00',
      }),
      move('2026-08-23', 'From Checking', { amount: '75.00' }),
    ])
    expect(six.reviews).toEqual([])
    expect(six.links).toEqual([])
    // The windows are settings.
    const wider = plan(
      [
        row('Jar', 'Checking', 'Expense', {
          date: '2026-08-17',
          description: 'To Jar',
          amount: '-75.00',
        }),
        move('2026-08-23', 'From Checking', { amount: '75.00' }),
      ],
      { handling: { linkWindowDays: 6 } }
    )
    expect(wider.linked).toEqual([0])
  })

  it('links nothing dated before the link-from date on its own, and offers it instead', () => {
    const rows = [move('2026-02-27', 'Transfer to Jar'), move('2026-02-28', 'From Checking')]
    const result = plan(rows, { handling: { autoLinkFrom: '2026-03-01' } })
    expect(result.links).toEqual([])
    expect(result.reviews).toHaveLength(1)
    expect(result.reviews[0].reason).toBe(
      'The rows are dated before 2026-03-01, the day pairs start linking on their own.'
    )
    const after = plan(
      [move('2026-03-01', 'Transfer to Jar'), move('2026-03-02', 'From Checking')],
      { handling: { autoLinkFrom: '2026-03-01' } }
    )
    expect(after.linked).toEqual([1])
  })

  it('links only a pair that is each other only candidate, and offers the rest', () => {
    // Row 1 could be the other half of row 0 or of row 2: nothing links, and both pairs wait.
    const rows = [
      move('2026-03-01', 'Transfer to Jar'),
      move('2026-03-02', 'From Checking'),
      move('2026-03-03', 'Transfer to Jar again'),
    ]
    const result = plan(rows)
    expect(result.links).toEqual([])
    expect(result.reviews.map((r) => [r.first, r.second])).toEqual([
      [{ index: 0 }, { index: 1 }],
      [{ index: 1 }, { index: 2 }],
      [{ index: 0 }, { index: 2 }],
    ])
    expect(result.reviews[0].reason).toBe(
      'One of the rows could pair with another row too, so which pair is the move is a guess.'
    )
  })

  it('finds the second leg of a single leg already in the app: no new row, one more source', () => {
    // Edge case 5: Checking's statement came first; Jar's statement, a day later, brings the leg.
    const stored: ExistingImportTransaction = {
      id: 70,
      date: '2026-03-01',
      description: 'Transfer to Jar',
      amount: 50,
      type: 'transfer',
      currency: 'EUR',
      account_id: CHECKING,
      transfer_account_id: JAR,
      notes: 'Monthly',
      imported: true,
      means_of_payment: 'Checking',
    }
    const source: ExistingImportSource = {
      id: 700,
      transaction_id: 70,
      kind: 'csv',
      source_ref: 'checking.csv',
      external_id: null,
      posted_date: '2026-03-01',
      raw_amount: -50,
      raw_currency: 'EUR',
      raw_description: 'Transfer to Jar',
      raw_account: 'Checking',
      state: null,
      status: 'active',
      side: 'from',
    }
    const result = planImport(
      [move('2026-03-02', 'From Checking')],
      { ...catalog([stored]), sources: [source] },
      {
        today: '2026-12-13',
        defaultCurrency: 'EUR',
        preview: true,
        noMeansOfPayment: 'credit-destination',
        source: { kind: 'csv', ref: 'jar.csv', statement: true },
        statementAccounts: ['Jar'],
      }
    )
    expect(result.rows).toEqual([])
    expect(result.duplicates).toEqual([])
    expect(result.linked).toEqual([0])
    expect(result.links[0]).toMatchObject({
      index: 0,
      kept: { transactionId: 70, sourceId: 700 },
      update: {
        id: 70,
        type: 'transfer',
        account: { id: CHECKING },
        transferAccount: { id: JAR },
        date: '2026-03-01',
        transferDate: '2026-03-02',
        description: 'Transfer to Jar',
        notes: 'Monthly\nJar statement: From Checking',
      },
      restore: { date: '2026-03-01', transferDate: null, notes: 'Monthly' },
    })
    expect(result.links[0].source).toMatchObject({ side: 'to', postedDate: '2026-03-02' })
    expect(mirrored(result)?.pairs).toEqual([
      expect.objectContaining({ kept: null, keptTransactionId: 70, other: 0, keptInApp: true }),
    ])
  })

  it('reads which side a statement transfer records from the account the statement is of', () => {
    const rows = [move('2026-03-01', 'Transfer to Jar'), move('2026-03-02', 'From Checking')]
    const statement = { kind: 'csv' as const, ref: null, statement: true }
    const both = plan(rows, { source: statement, statementAccounts: ['Checking', 'Jar'] })
    expect(both.rows[0].source.side).toBe('from')
    expect(both.links[0].source.side).toBe('to')
    // Two lines of one statement never pair.
    const one = plan(rows, { source: statement, statementAccounts: ['Checking', 'Checking'] })
    expect(one.links).toEqual([])
    expect(one.reviews).toEqual([])
  })

  it('says nothing about a pair whose rows are both in the app already', () => {
    const stored = (id: number, description: string, date: string): ExistingImportTransaction => ({
      id,
      date,
      description,
      amount: 50,
      type: 'transfer',
      currency: 'EUR',
      account_id: CHECKING,
      transfer_account_id: JAR,
      imported: true,
      means_of_payment: 'Checking',
    })
    const source = (id: number, transactionId: number, description: string, date: string) =>
      ({
        id,
        transaction_id: transactionId,
        kind: 'csv',
        source_ref: null,
        external_id: null,
        posted_date: date,
        raw_amount: 50,
        raw_currency: 'EUR',
        raw_description: description,
        raw_account: 'Checking',
        state: null,
        status: 'active',
        side: 'both',
      }) satisfies ExistingImportSource
    const rows = [move('2026-03-01', 'Transfer to Jar'), move('2026-03-02', 'From Checking')]
    const result = planImport(
      rows,
      {
        ...catalog([
          stored(1, 'Transfer to Jar', '2026-03-01'),
          stored(2, 'From Checking', '2026-03-02'),
        ]),
        sources: [
          source(11, 1, 'Transfer to Jar', '2026-03-01'),
          source(12, 2, 'From Checking', '2026-03-02'),
        ],
      },
      {
        today: '2026-12-13',
        defaultCurrency: 'EUR',
        preview: true,
        noMeansOfPayment: 'credit-destination',
      }
    )
    expect(result.duplicates).toEqual([0, 1])
    expect(mirrored(result)).toBeUndefined()
    expect(result.reviews).toEqual([])
  })

  it('never pairs repeats of one line, moves days apart, other amounts or currencies, or the way back', () => {
    const rows = [
      move('2026-03-01', 'Transfer to Jar'),
      move('2026-03-01', 'Transfer to Jar'),
      move('2026-04-01', 'Transfer to Jar'),
      move('2026-04-10', 'From Checking'),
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
    const result = plan(rows)
    expect(mirrored(result)).toBeUndefined()
    expect(result.reviews).toEqual([])
    expect(result.rows).toHaveLength(rows.length)
  })

  it('offers a card top-up booked to one wallet that another wallet received, with a suggestion', () => {
    // Shape c: the bank's statement booked the top-up to Card; Jar's statement shows it arriving.
    const rows = [
      row('Card', 'Checking', 'Transfer', {
        date: '2026-03-01',
        description: 'Wallet**0000*',
        amount: '30.00',
      }),
      row('Jar', 'Checking', 'Transfer', {
        date: '2026-03-02',
        description: 'Top-up by *0000',
        amount: '30.00',
      }),
    ]
    const result = plan(rows, {
      source: { kind: 'csv', ref: null, statement: true },
      statementAccounts: ['Checking', 'Jar'],
    })
    expect(result.rows).toHaveLength(2)
    expect(result.links).toEqual([])
    expect(result.reviews).toEqual([
      expect.objectContaining({
        kind: 'card_wallet',
        first: { index: 0 },
        second: { index: 1 },
        proposal: expect.objectContaining({
          from: { id: CHECKING },
          to: { id: JAR },
          date: '2026-03-01',
          transferDate: '2026-03-02',
        }),
      }),
    ])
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
      [
        2,
        "No date in this row, so it was imported with today's date. Open the transaction to set the real one.",
      ],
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

describe('source records', () => {
  /** A stored transaction an import wrote, as the person may have edited it since. */
  const stored = (
    id: number,
    over: Partial<ExistingImportTransaction> = {}
  ): ExistingImportTransaction => ({
    id,
    date: '2026-05-10',
    description: 'Hotel',
    amount: 80,
    type: 'expense',
    currency: 'EUR',
    account_id: CHECKING,
    imported: true,
    means_of_payment: 'Checking',
    ...over,
  })
  /** The row that transaction came from, as it came. */
  const source = (
    id: number,
    transactionId: number | null,
    over: Partial<ExistingImportSource> = {}
  ): ExistingImportSource => ({
    id,
    transaction_id: transactionId,
    kind: 'csv',
    source_ref: null,
    external_id: null,
    posted_date: '2026-05-10',
    raw_amount: -80,
    raw_currency: 'EUR',
    raw_description: 'Hotel',
    raw_account: 'Checking',
    state: null,
    status: transactionId === null ? 'deleted' : 'active',
    ...over,
  })
  const line = (
    date: string,
    description: string,
    amount: string,
    extra: Partial<ImportRowFields> = {}
  ): ImportRowFields => ({ date, description, amount, means_of_payment: 'Checking', ...extra })
  const run = (
    rows: ImportRowFields[],
    transactions: ExistingImportTransaction[],
    sources: ExistingImportSource[],
    options: Partial<ImportPlanOptions> = {}
  ) =>
    planImport(
      rows,
      { ...catalog(transactions), sources },
      {
        today: '2026-12-13',
        defaultCurrency: 'EUR',
        preview: true,
        noMeansOfPayment: 'credit-destination',
        ...options,
      }
    )

  it('matches a row to its source however its transaction reads now', () => {
    const edited = stored(7, { description: 'Hotel by the sea', amount: 95, date: '2026-05-12' })
    const result = run([line('2026-05-10', 'Hotel', '-80')], [edited], [source(1, 7)])
    expect(result.duplicates).toEqual([0])
    expect(result.rows).toEqual([])
    expect(result.issues).toEqual([])
  })

  it('takes either side of a linked move for that move, with nothing to say about it', () => {
    const move = stored(7, {
      type: 'transfer',
      transfer_account_id: JAR,
      description: 'Top up',
      means_of_payment: null,
    })
    const sides = [
      source(1, 7, { raw_description: 'Top up' }),
      source(2, 7, { raw_description: 'Top up', raw_amount: 80, raw_account: 'Jar' }),
    ]
    // Each account's statement lists its own side: the money leaving one, and entering the other.
    const left = run([line('2026-05-10', 'Top up', '-80')], [move], sides)
    const came = run(
      [line('2026-05-10', 'Top up', '80', { means_of_payment: 'Jar' })],
      [move],
      sides
    )
    for (const result of [left, came]) {
      expect(result.duplicates).toEqual([0])
      expect(result.rows).toEqual([])
      expect(result.issues).toEqual([])
    }
  })

  it('says when a stored row is under another type or account, and never to delete its import', () => {
    // Money that came into Checking, now stored as a move out of it.
    const turned = stored(7, { type: 'transfer', transfer_account_id: JAR })
    const result = run(
      [line('2026-05-10', 'Hotel', '80')],
      [turned],
      [source(1, 7, { raw_amount: 80 })]
    )
    expect(result.duplicates).toEqual([0])
    expect(result.issues.map((i) => i.kind)).toEqual(['resolution_changed'])
    expect(result.issues[0].message).toBe(
      '1 row is here already under another type or account than this import reads, and stays as it is. To change it, edit it in Transactions.'
    )
  })

  describe('rows that look like a transaction already here', () => {
    const STATEMENT: Partial<ImportPlanOptions> = {
      source: { kind: 'csv', ref: null, statement: true },
    }
    const bank = (date: string, amount: string, means = 'Checking') =>
      line(date, 'POS QUIMBY BAKERY 123', amount, { means_of_payment: means })
    /** A payment the person added in the app: their own words, no import and no source. */
    const added = (id: number, over: Partial<ExistingImportTransaction> = {}) =>
      stored(id, {
        description: 'Bread',
        amount: 12.5,
        date: '2026-05-10',
        imported: false,
        means_of_payment: null,
        ...over,
      })
    const flagged = (result: ReturnType<typeof run>) =>
      result.issues.filter((i) => i.kind === 'look_alike').flatMap((i) => i.rows)

    it('imports them and says so, naming the ones they look like', () => {
      const result = run([bank('2026-05-12', '-12.50')], [added(7)], [], STATEMENT)
      expect(result.duplicates).toEqual([])
      expect(result.rows.map((r) => r.index)).toEqual([0])
      expect(result.issues).toEqual([
        {
          kind: 'look_alike',
          group: 'notes',
          rows: [0],
          names: ['Bread'],
          message:
            '1 row looks like a transaction you already have (Bread): same account and amount, at most 5 days apart. Untick it if it is the same payment, or it counts twice.',
        },
      ])
      const many = run(
        [bank('2026-05-10', '-12.50'), bank('2026-05-20', '-3.00')],
        [added(7), added(8, { description: 'Milk', amount: 3, date: '2026-05-21' })],
        [],
        { ...STATEMENT, preview: false }
      )
      expect(many.issues.map((i) => i.message)).toEqual([
        '2 rows look like transactions you already had (Bread and Milk): same account and amount, at most 5 days apart. If they are the same payments, delete one of each pair in Transactions, or they count twice.',
      ])
    })

    it('needs the same account, direction, amount and currency, within five days', () => {
      for (const other of [
        added(7, { date: '2026-05-16' }),
        added(7, { account_id: CARD }),
        added(7, { type: 'income' }),
        added(7, { amount: 12.51 }),
        added(7, { currency: 'USD' }),
      ]) {
        const result = run([bank('2026-05-10', '-12.50')], [other], [], STATEMENT)
        expect(result.issues).toEqual([])
      }
      const near = run([bank('2026-05-15', '-12.50')], [added(7)], [], STATEMENT)
      expect(flagged(near)).toEqual([0])
    })

    it('lets each stored one stand for one row, the closest day first', () => {
      const result = run(
        [bank('2026-05-08', '-12.50'), bank('2026-05-10', '-12.50'), bank('2026-05-11', '-12.50')],
        [added(7)],
        [],
        STATEMENT
      )
      expect(flagged(result)).toEqual([1])
    })

    it('leaves out one the import recognised already', () => {
      const result = run(
        [line('2026-05-10', 'Bread', '-12.50'), bank('2026-05-11', '-12.50')],
        [added(7)],
        [],
        STATEMENT
      )
      expect(result.duplicates).toEqual([0])
      expect(flagged(result)).toEqual([])
    })

    it("finds either account's side of a transfer added in the app", () => {
      const move = added(7, {
        type: 'transfer',
        transfer_account_id: JAR,
        description: 'To the jar',
      })
      const left = run([bank('2026-05-10', '-12.50')], [move], [], STATEMENT)
      const came = run([bank('2026-05-10', '12.50', 'Jar')], [move], [], STATEMENT)
      expect(flagged(left)).toEqual([0])
      expect(flagged(came)).toEqual([0])
      // Not the side the money did not move on.
      expect(flagged(run([bank('2026-05-10', '12.50')], [move], [], STATEMENT))).toEqual([])
    })

    it("compares a statement with a sheet's rows, and no source with its own kind", () => {
      const from = (over: Partial<ExistingImportSource>) =>
        run(
          [bank('2026-05-11', '-12.50')],
          [added(7, { imported: true })],
          [source(1, 7, { raw_description: 'Bread', raw_amount: -12.5, ...over })],
          STATEMENT
        )
      expect(flagged(from({ kind: 'sheet', side: 'both' }))).toEqual([0])
      // Two bookings of one bank at one price, on two days.
      expect(flagged(from({ kind: 'csv', side: 'from' }))).toEqual([])
      // Imported before the app kept where a row came from.
      expect(flagged(from({ kind: 'backfill', side: 'both' }))).toEqual([])

      const sheet = run(
        [bank('2026-05-11', '-12.50')],
        [added(7, { imported: true })],
        [
          source(1, 7, {
            raw_description: 'Bread',
            raw_amount: -12.5,
            kind: 'sheet',
            side: 'both',
          }),
        ],
        { source: { kind: 'sheet', ref: '4' } }
      )
      expect(flagged(sheet)).toEqual([])
    })
  })

  describe('a statement whose rows are in another account already', () => {
    const FILE: Partial<ImportPlanOptions> = {
      source: { kind: 'csv', ref: null, statement: true },
    }
    /** What Checking has: the sheet's words for the bookings its statement lists. */
    const checking = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        stored(10 + i, {
          description: `From the sheet ${i}`,
          amount: 10 + i,
          date: `2026-05-${String(10 + i).padStart(2, '0')}`,
          means_of_payment: 'Checking',
        })
      )
    /** The same bookings as the bank lists them, read into the Jar. */
    const intoJar = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        line(`2026-05-${String(10 + i).padStart(2, '0')}`, `POS 44${i}`, `-${10 + i}.00`, {
          means_of_payment: 'Jar',
        })
      )
    const elsewhere = (result: ReturnType<typeof run>) =>
      result.issues.filter((i) => i.kind === 'other_account')

    it('names that account, before the import and after it', () => {
      const rows = [
        ...intoJar(3),
        line('2026-05-28', 'POS 999', '-1.00', { means_of_payment: 'Jar' }),
      ]
      const before = run(rows, checking(3), [], FILE)
      expect(before.rows.map((r) => r.index)).toEqual([0, 1, 2, 3])
      expect(elsewhere(before)).toEqual([
        {
          kind: 'other_account',
          group: 'notes',
          rows: [0, 1, 2],
          names: ['Checking', 'Jar'],
          message:
            '3 of the 4 rows in a statement for Jar are in Checking already, with the same dates and amounts. If it belongs to Checking, import it there instead.',
        },
      ])
      const after = run(rows, checking(3), [], { ...FILE, preview: false })
      expect(elsewhere(after).map((i) => i.message)).toEqual([
        '3 of the 4 rows in a statement for Jar were in Checking already, with the same dates and amounts. If it belongs to Checking, delete this import under Recent imports and import it there.',
      ])
    })

    it('says nothing for one or two rows, or for less than half of the statement', () => {
      // A bank takes one monthly fee from each of a person's accounts.
      expect(elsewhere(run(intoJar(2), checking(2), [], FILE))).toEqual([])
      const others = Array.from({ length: 4 }, (_, i) =>
        line(`2026-05-2${i}`, `POS 9${i}`, '-1.00', { means_of_payment: 'Jar' })
      )
      expect(elsewhere(run([...intoJar(3), ...others], checking(3), [], FILE))).toEqual([])
      expect(
        elsewhere(run([...intoJar(3), ...others.slice(1)], checking(3), [], FILE))
      ).toHaveLength(1)
    })

    it('judges each of the files read together on its own rows', () => {
      // The Jar's own statement is the longer one, so Checking has only 3 of the 10 rows.
      const own = Array.from({ length: 7 }, (_, i) =>
        line(`2026-05-2${i}`, `POS 9${i}`, '-1.00', { means_of_payment: 'Jar' })
      )
      const rows = [...own, ...intoJar(3)]
      const files = { ...FILE, statementFiles: rows.map((_, i) => (i < own.length ? 0 : 1)) }
      expect(elsewhere(run(rows, checking(3), [], files))).toMatchObject([
        { rows: [7, 8, 9], names: ['Checking', 'Jar'] },
      ])
      expect(elsewhere(run(rows, checking(3), [], files))[0].message).toMatch(
        /^3 of the 3 rows in a statement for Jar /
      )
      // Read as one statement they say nothing, as above.
      expect(elsewhere(run(rows, checking(3), [], FILE))).toEqual([])
    })

    it('has a note for each statement of one account that went into another', () => {
      const both = [...intoJar(6)]
      const files = { ...FILE, statementFiles: both.map((_, i) => (i < 3 ? 0 : 1)) }
      expect(elsewhere(run(both, checking(6), [], files)).map((i) => i.rows)).toEqual([
        [0, 1, 2],
        [3, 4, 5],
      ])
    })

    it('needs the same day, direction, amount and currency, once for each stored one', () => {
      for (const other of [
        { date: '2026-05-30' },
        { type: 'income' as const },
        { amount: 99 },
        { currency: 'USD' },
      ]) {
        const [first, ...rest] = checking(3)
        const result = run(intoJar(3), [{ ...first, ...other }, ...rest], [], FILE)
        expect(elsewhere(result)).toEqual([])
      }
      // Three equal lines, and one such booking in Checking.
      const equal = Array.from({ length: 3 }, () => intoJar(1)[0])
      expect(elsewhere(run(equal, checking(1), [], FILE))).toEqual([])
    })

    it('leaves out the rows the picked account has as well', () => {
      const jars = checking(3).map((row, i) => ({
        ...row,
        id: 20 + i,
        account_id: JAR,
        means_of_payment: 'Jar',
        description: `POS 44${i}`,
      }))
      const result = run(intoJar(3), [...checking(3), ...jars], [], FILE)
      expect(result.duplicates).toEqual([0, 1, 2])
      expect(elsewhere(result)).toEqual([])
    })

    it("reads the statement's own side of a transfer", () => {
      // Checking has moves into its own jar; the file lists their other side, which is the Jar's.
      const moves = checking(3).map((row) => ({
        ...row,
        type: 'transfer' as const,
        transfer_account_id: JAR,
      }))
      const came = intoJar(3).map((row) => ({ ...row, amount: String(row.amount).slice(1) }))
      expect(elsewhere(run(came, moves, [], FILE))).toEqual([])
    })

    it('is about a statement, never a sheet', () => {
      const sheet = run(intoJar(3), checking(3), [], { source: { kind: 'sheet', ref: '4' } })
      expect(elsewhere(sheet)).toEqual([])
    })
  })

  it('keeps a row whose transaction was deleted out, and says why', () => {
    const result = run([line('2026-05-10', 'Hotel', '-80')], [], [source(1, null)])
    expect(result.duplicates).toEqual([0])
    expect(result.rows).toEqual([])
    expect(result.issues.map((i) => [i.kind, i.rows])).toEqual([['deleted_before', [0]]])
    // Both ways back: Import again in the list of deleted rows, or the import's undo.
    expect(result.issues[0].message).toBe(
      '1 row was imported before and then deleted, so it stays out. To bring it back, choose Import again under Deleted rows your imports skip on the Import page (restore_deleted_sources on the MCP server), or delete the import it came from under Recent imports, then import again.'
    )
  })

  it('takes each source once, so a third copy of a line imports', () => {
    const lines = [0, 1, 2].map(() => line('2026-05-10', 'Hotel', '-80'))
    const result = run(
      lines,
      [stored(7, { description: 'Renamed' }), stored(8, { description: 'Renamed too' })],
      [source(1, 7), source(2, 8)]
    )
    expect(result.duplicates).toEqual([0, 1])
    expect(result.rows.map((r) => r.index)).toEqual([2])
  })

  it('matches an amount to the cent, and leaves a source-matched row out of the old keys', () => {
    const result = run([line('2026-05-10', 'Hotel', '-80.02')], [stored(7)], [source(1, 7)])
    expect(result.duplicates).toEqual([])
    expect(result.rows).toHaveLength(1)
  })

  it('matches an external id within its own connection only', () => {
    const sources = [source(1, 7, { kind: 'v1', source_ref: 'token:a', external_id: 'TX-9' })]
    const renamed = [line('2026-05-11', 'HOTEL LTD', '-81', { external_id: 'TX-9' })]
    const own = run(renamed, [stored(7)], sources, { source: { kind: 'v1', ref: 'token:a' } })
    expect(own.duplicates).toEqual([0])
    const other = run(renamed, [stored(7)], sources, { source: { kind: 'v1', ref: 'token:b' } })
    expect(other.duplicates).toEqual([])
    expect(other.rows).toHaveLength(1)
  })

  it('takes two ids of one connection for two payments, whatever their key', () => {
    const sources = [source(1, 7, { kind: 'v1', source_ref: 'token:a', external_id: 'TX-1' })]
    const result = run(
      [line('2026-05-10', 'Hotel', '-80', { external_id: 'TX-2' })],
      [stored(7)],
      sources,
      { source: { kind: 'v1', ref: 'token:a' } }
    )
    expect(result.duplicates).toEqual([])
    expect(result.rows[0].source.externalId).toBe('TX-2')
  })

  it('books the one pending payment of the account with the booked row', () => {
    const result = run(
      [line('2026-05-13', 'Hotel', '-84.50', { state: 'booked' })],
      [stored(7)],
      [source(1, 7, { state: 'pending' })]
    )
    expect(result.rows).toEqual([])
    expect(result.duplicates).toEqual([])
    expect(result.booked).toEqual([0])
    expect(result.sourceUpdates).toEqual([
      expect.objectContaining({
        index: 0,
        sourceId: 1,
        state: 'booked',
        postedDate: '2026-05-13',
        rawAmount: -84.5,
        transaction: expect.objectContaining({ id: 7, date: '2026-05-13', amount: 84.5 }),
      }),
    ])
    expect(result.issues.map((i) => i.kind)).toEqual(['pending_booked'])
  })

  it('books by 1.00 or by 10%, whichever is more, and from the pending day to 7 days on', () => {
    const books = (pending: number, booked: string, date = '2026-05-13') =>
      run(
        [line(date, 'Hotel', booked, { state: 'booked' })],
        [stored(7, { amount: pending })],
        [source(1, 7, { state: 'pending', raw_amount: -pending })]
      ).booked.length === 1
    expect(books(5, '-6.00')).toBe(true)
    expect(books(5, '-6.01')).toBe(false)
    expect(books(80, '-88.00')).toBe(true)
    expect(books(80, '-88.01')).toBe(false)
    expect(books(80, '-72.00')).toBe(true)
    expect(books(80, '-80', '2026-05-10')).toBe(true)
    expect(books(80, '-80', '2026-05-17')).toBe(true)
    expect(books(80, '-80', '2026-05-18')).toBe(false)
    expect(books(80, '-80', '2026-05-09')).toBe(false)
  })

  it('books nothing when two pending payments could be the one', () => {
    const result = run(
      [line('2026-05-13', 'Hotel', '-80', { state: 'booked' })],
      [stored(7), stored(8, { date: '2026-05-11' })],
      [
        source(1, 7, { state: 'pending' }),
        source(2, 8, { state: 'pending', posted_date: '2026-05-11' }),
      ]
    )
    expect(result.booked).toEqual([])
    expect(result.rows).toHaveLength(1)
  })

  it('books nothing on another account', () => {
    const result = run(
      [line('2026-05-13', 'Hotel', '-80', { state: 'booked', means_of_payment: 'Card' })],
      [stored(7)],
      [source(1, 7, { state: 'pending' })]
    )
    expect(result.booked).toEqual([])
    expect(result.rows).toHaveLength(1)
  })

  it('flags the transaction a reverted row names, and deletes nothing', () => {
    const result = run(
      [line('2026-05-11', 'Hotel', '-80', { state: 'reverted' })],
      [stored(7)],
      [source(1, 7, { state: 'pending' })]
    )
    expect(result.rows).toEqual([])
    expect(result.reverted).toEqual([{ index: 0, transactionId: 7 }])
    expect(result.sourceUpdates).toEqual([
      expect.objectContaining({ sourceId: 1, state: 'reverted', transaction: null }),
    ])
    expect(result.issues.map((i) => i.kind)).toEqual(['reverted'])
  })

  it('leaves out a reverted row that names no pending payment, saying why', () => {
    const result = run([line('2026-05-11', 'Hotel', '-80', { state: 'declined' })], [], [])
    expect(result.rows).toEqual([])
    expect(result.skipped).toEqual([
      expect.objectContaining({
        index: 0,
        reason:
          'This row says the payment was reverted, and the app has no pending payment it reverts, so it was not imported.',
      }),
    ])
  })

  it('keeps the row as it came, and records one side for a statement row', () => {
    const raw = ['10/05/2026', 'Hotel', '-80', 'Checking', 'Pending']
    const result = run(
      [
        line('10/05/2026', 'Hotel', '-80', { state: 'Pending' }),
        line('2026-05-11', 'Refund', '12'),
      ],
      [],
      [],
      { source: { kind: 'csv', ref: 'may.csv', statement: true }, rawRows: [raw, ['x']] }
    )
    expect(result.rows.map((r) => r.source)).toEqual([
      {
        side: 'from',
        externalId: null,
        state: 'pending',
        postedDate: '2026-05-10',
        rawAmount: -80,
        rawCurrency: 'EUR',
        rawDescription: 'Hotel',
        rawAccount: 'Checking',
        rawCounterparty: '',
        rawType: '',
        rawCategory: '',
        rawRow: JSON.stringify(raw),
        rawFingerprint: rawFingerprint(raw),
        occurrence: 1,
        rowNumber: 1,
      },
      expect.objectContaining({ side: 'to', state: null, rowNumber: 2 }),
    ])
    const sheet = run([line('2026-05-11', 'Refund', '12')], [], [])
    expect(sheet.rows[0].source.side).toBe('both')
  })
})

// Rows dated inside a checked period wait at the check instead of being planned (L4a,
// shared/checkedPeriod.ts). Checking has an opening on 1 Oct and a check on 30 Nov.
describe('rows dated inside a checked period', () => {
  const anchor = (id: number, date: string, over: Partial<AnchorLike> = {}): AnchorLike => ({
    id,
    account_id: CHECKING,
    as_of_date: date,
    balance: 1000,
    source: 'you',
    accepted_at: null,
    drift_at_save: 0,
    ...over,
  })
  const ledgers = (check: Partial<AnchorLike> = {}, settings: CheckSettings = {}): CheckLedgers =>
    checkLedgers(
      [
        anchor(1, '2026-10-01', { source: 'migrated', drift_at_save: null }),
        anchor(2, '2026-11-30', check),
      ],
      new Map([[CHECKING, settings]])
    )
  const spend = (date: string, description: string, means = 'Checking') =>
    row('Groceries', means, 'expense', { date, description, amount: '-10.25' })
  const move = (date: string, from: string, to: string) =>
    row(to, from, 'transfer', { date, description: `${from} to ${to}`, amount: '30.00' })

  it('holds a row dated on or before the check, and plans the rest', () => {
    const result = plan(
      [
        spend('2026-11-10', 'Market'),
        spend('2026-11-30', 'On the day'),
        spend('2026-12-03', 'After'),
        spend('2026-10-01', 'History'),
        spend('2026-11-10', 'Card market', 'Card'),
      ],
      { checks: ledgers() }
    )
    expect(result.checkedPeriod.map((held) => [held.index, held.description, held.checks])).toEqual(
      [
        [0, 'Market', [{ account_id: CHECKING, as_of_date: '2026-11-30' }]],
        [1, 'On the day', [{ account_id: CHECKING, as_of_date: '2026-11-30' }]],
      ]
    )
    // A row on the opening's day is history: it changes no check.
    expect(result.rows.map((r) => r.description)).toEqual(['After', 'History', 'Card market'])
    expect(result.checkedPeriod[0]).toMatchObject({
      type: 'expense',
      accountId: CHECKING,
      transferAccountId: null,
      date: '2026-11-10',
    })
    expect(result.checkedPeriod[0].amount).toBeCloseTo(10.25, 2)
    expect(result.checkedPeriod[0].source.rawDescription).toBe('Market')
  })

  it('holds a transfer by the side that lands inside the check', () => {
    const result = plan(
      [move('2026-11-15', 'Checking', 'Jar'), move('2026-11-15', 'Jar', 'Card')],
      { checks: ledgers(), categoryTypes: { Jar: 'account', Card: 'account', Checking: 'account' } }
    )
    expect(
      result.checkedPeriod.map((held) => [held.index, held.type, held.transferAccountId])
    ).toEqual([[0, 'transfer', JAR]])
    expect(result.rows.map((r) => r.index)).toEqual([1])
  })

  // A transaction already here that a held row may be (shared/waitingQuestion.ts heldRowTwins).
  const typed = (id: number, date: string, description = 'Market'): ExistingImportTransaction => ({
    id,
    date,
    description,
    amount: 10.25,
    type: 'expense',
    currency: 'EUR',
    account_id: CHECKING,
    category_id: GROCERIES,
    imported: false,
  })

  it('names a held row’s twin, typed by hand, and keeps the row’s base value', () => {
    const result = plan([spend('2026-11-10', 'Market')], { checks: ledgers() }, [
      typed(70, '2026-11-08'),
    ])
    expect(result.checkedPeriod.map((held) => [held.index, held.twin])).toEqual([[0, 70]])
    expect(result.checkedPeriod[0]!.amountLocal).toBeCloseTo(10.25, 2)
    const far = plan([spend('2026-11-10', 'Market')], { checks: ledgers() }, [
      typed(70, '2026-11-03'),
    ])
    expect(far.checkedPeriod[0]!.twin).toBeNull()
  })

  it('names no twin a line of this import joins', () => {
    const result = plan(
      [spend('2026-11-10', 'Market'), spend('2026-11-11', 'Market')],
      { checks: ledgers(), joins: 'sure' },
      [typed(70, '2026-11-10', 'Weekly shop')]
    )
    expect(result.joins.map((join) => [join.index, join.transactionId])).toEqual([[0, 70]])
    expect(result.checkedPeriod.map((held) => [held.index, held.twin])).toEqual([[1, null]])
  })

  it('holds nothing at a check that does not count', () => {
    const rows = [spend('2026-11-10', 'Market')]
    const flagged = plan(rows, { checks: ledgers({ drift_at_save: 46.25 }) })
    expect(flagged.checkedPeriod).toEqual([])
    expect(flagged.rows).toHaveLength(1)
    const accepted = plan(rows, {
      checks: ledgers({ drift_at_save: 46.25, accepted_at: '2026-12-01T10:00:00Z' }),
    })
    expect(accepted.checkedPeriod).toHaveLength(1)
    const off = plan(rows, { checks: ledgers({}, { drift_check: 0 }) })
    expect(off.checkedPeriod).toEqual([])
    expect(plan(rows, { checks: null }).checkedPeriod).toEqual([])
    expect(plan(rows).checkedPeriod).toEqual([])
  })

  it('finds a row that already waits, so it waits once', () => {
    const held: ExistingImportSource = {
      id: 5,
      transaction_id: null,
      kind: 'csv',
      source_ref: null,
      external_id: null,
      posted_date: '2026-11-10',
      raw_amount: -10.25,
      raw_currency: 'EUR',
      raw_description: 'Market',
      raw_account: 'Checking',
      state: null,
      status: 'held',
    }
    const result = planImport(
      [spend('2026-11-10', 'Market')],
      { ...catalog(), sources: [held] },
      {
        today: '2026-12-13',
        defaultCurrency: 'EUR',
        preview: true,
        noMeansOfPayment: 'credit-destination',
        checks: ledgers(),
      }
    )
    expect(result.duplicates).toEqual([0])
    expect(result.alreadyWaiting).toEqual([0])
    expect(result.checkedPeriod).toEqual([])
    expect(result.rows).toEqual([])
    // A waiting row is no deleted one: no issue says it stays out.
    expect(result.issues).toEqual([])
  })
})
