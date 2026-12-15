/**
 * Three readings the import got wrong (L2b), in the planner both runtimes use
 * (shared/importPlan.ts): a value set to Excluded from totals, an income whose Category and Means
 * of Payment are both accounts, and a row that moves money to or from a bank's own sub-account.
 * Every name, amount and date here is invented.
 */
import { describe, expect, it } from 'vitest'
import { planImport, TURN_EXCLUDED_ON } from '../../../../shared/importPlan'
import { DEFAULT_LINK_SETTINGS, transferReviewReason } from '../../../../shared/transferLinks'
import type {
  ExistingImportSource,
  ExistingImportTransaction,
  ImportCatalog,
  ImportPlanOptions,
  ImportRowFields,
} from '../../../../shared/importPlan'

const CHECKING = 1
const REVOLUT = 2
const HOLIDAY = 3
/** An account whose name says nothing of its bank, but whose bank is Revolut. */
const SPENDING = 4
const GROCERIES = 10
const OFFICE = 11
const OFFICE_EXCLUDED = 12

const catalog = (
  transactions: ExistingImportTransaction[] = [],
  extra: Partial<ImportCatalog> = {}
): ImportCatalog => ({
  accounts: [
    { id: CHECKING, name: 'Checking' },
    { id: REVOLUT, name: 'Revolut' },
    { id: HOLIDAY, name: 'Holiday' },
    { id: SPENDING, name: 'Spending', bank_name: 'Revolut' },
  ],
  categories: [
    { id: GROCERIES, name: 'Groceries', type: 'expense' },
    { id: OFFICE, name: 'Office', type: 'expense', exclude_from_totals: 0 },
    { id: OFFICE_EXCLUDED, name: 'Office kept out', type: 'expense', exclude_from_totals: 1 },
  ],
  transactions,
  ...extra,
})

const row = (
  description: string,
  amount: string,
  means: string,
  extra: Partial<ImportRowFields> = {}
): ImportRowFields => ({
  date: '2026-10-14',
  description,
  amount,
  category: '',
  means_of_payment: means,
  type: '',
  ...extra,
})

const plan = (
  rows: ImportRowFields[],
  options: Partial<ImportPlanOptions> = {},
  transactions: ExistingImportTransaction[] = [],
  extra: Partial<ImportCatalog> = {}
) =>
  planImport(rows, catalog(transactions, extra), {
    today: '2026-12-14',
    defaultCurrency: 'EUR',
    preview: true,
    noMeansOfPayment: 'credit-destination',
    ...options,
  })

const idOf = (ref: unknown): number | null =>
  ref && typeof ref === 'object' && 'id' in ref ? (ref as { id: number }).id : null

describe('a value set to Excluded from totals', () => {
  const desk = row('Desk lamp', '-120.00', 'Checking', { category: 'Business costs' })

  it('files the row under a category the import makes with the switch on', () => {
    const result = plan([desk], {
      categoryTypes: { Checking: 'account', 'Business costs': 'excluded' },
    })
    expect(result.categories).toEqual([
      {
        name: 'Business costs',
        key: 'business costs',
        type: 'expense',
        excludeFromTotals: true,
        holdsLoans: false,
      },
    ])
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({
      type: 'expense',
      account: { id: CHECKING },
      category: { make: 'business costs' },
    })
    expect(result.issues).toEqual([])
  })

  it("takes the rule set's role for a name the request does not type", () => {
    const result = plan([desk], {
      categoryTypes: { Checking: 'account' },
      ruleRoles: { 'business costs': 'excluded' },
    })
    expect(result.categories).toEqual([
      {
        name: 'Business costs',
        key: 'business costs',
        type: 'expense',
        excludeFromTotals: true,
        holdsLoans: false,
      },
    ])
  })

  it('leaves the role to the request when it types the name: the person chose there', () => {
    const result = plan([desk], {
      categoryTypes: { Checking: 'account', 'Business costs': 'expense' },
      ruleRoles: { 'Business costs': 'excluded' },
    })
    expect(result.categories).toEqual([
      {
        name: 'Business costs',
        key: 'business costs',
        type: 'expense',
        excludeFromTotals: false,
        holdsLoans: false,
      },
    ])
  })

  it('keeps each row its own type: money back under it is income, in the same category', () => {
    const refund = row('Lamp returned', '30.00', 'Checking', {
      category: 'Business costs',
      date: '2026-10-16',
    })
    const result = plan([desk, refund], {
      categoryTypes: { Checking: 'account', 'Business costs': 'excluded' },
    })
    expect(result.rows.map((r) => r.type)).toEqual(['expense', 'income'])
    expect(result.rows.map((r) => r.category)).toEqual([
      { make: 'business costs' },
      { make: 'business costs' },
    ])
    expect(result.categories).toHaveLength(1)
    expect(result.categories[0]).toMatchObject({ type: 'expense', excludeFromTotals: true })
  })

  it('never changes a category of that name that counts: it says so, with Turn it on', () => {
    const rows = [
      row('Printer ink', '-35.00', 'Checking', { category: 'Office' }),
      row('Paper', '-12.00', 'Checking', { category: 'office', date: '2026-10-15' }),
    ]
    const result = plan(rows, { categoryTypes: { Checking: 'account', Office: 'excluded' } })
    expect(result.categories).toEqual([])
    expect(result.rows.map((r) => idOf(r.category))).toEqual([OFFICE, OFFICE])
    expect(result.issues).toEqual([
      {
        kind: 'excluded_counted',
        group: 'notes',
        rows: [0, 1],
        names: ['Office'],
        message:
          '2 rows file under Office, which is set to Excluded from totals here, but that category counts in your totals and charts. The import does not change it: turn on Exclude from totals & charts for Office to keep them out.',
        category: { id: OFFICE, name: 'Office' },
        action: {
          label: TURN_EXCLUDED_ON,
          method: 'PUT',
          path: `/api/categories/${OFFICE}`,
          body: { exclude_from_totals: true },
        },
      },
    ])
    expect(TURN_EXCLUDED_ON).toBe('Turn it on')
  })

  it('says nothing of a category of that name already kept out', () => {
    const result = plan([row('Toner', '-50.00', 'Checking', { category: 'Office kept out' })], {
      categoryTypes: { Checking: 'account', 'Office kept out': 'excluded' },
    })
    expect(result.rows.map((r) => idOf(r.category))).toEqual([OFFICE_EXCLUDED])
    expect(result.issues).toEqual([])
  })

  it('makes no category the person left unticked: the gate still holds', () => {
    const result = plan([desk], {
      categoryTypes: { Checking: 'account', 'Business costs': 'excluded' },
      approvedCategories: [],
    })
    expect(result.categories).toEqual([])
    expect(result.newCategories).toEqual(['Business costs'])
    expect(result.rows[0].category).toBeNull()
  })
})

describe('an income whose Category and Means of Payment are both accounts', () => {
  it('is a transfer from the Category account into the Means of Payment account', () => {
    const result = plan(
      [
        row('Back from the holiday pot', '80.00', 'Checking', {
          category: 'Holiday',
          type: 'Income',
        }),
      ],
      { categoryTypes: { Checking: 'account', Holiday: 'account' } }
    )
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({
      type: 'transfer',
      account: { id: HOLIDAY },
      transferAccount: { id: CHECKING },
      category: null,
      amount: 80,
    })
    expect(result.issues.map((issue) => [issue.kind, issue.message])).toEqual([
      [
        'income_from_account',
        '1 Income row has an account as its Category (Holiday), so it imports as a transfer from that account into the Means of Payment.',
      ],
    ])
  })

  it('makes the Category an account the person picked as one, as for an expense', () => {
    const jar = [
      row('Back from the jar', '20.00', 'Checking', { category: 'Coin jar', type: 'Income' }),
    ]
    const types = { categoryTypes: { Checking: 'account', 'Coin jar': 'account' } }
    // Account as Map columns guessed it: no account is made for a guess, as for an expense.
    expect(plan(jar, types).accounts).toEqual([])
    const picked = plan(jar, { ...types, pickedCategoryTypes: ['Coin jar'] })
    expect(picked.accounts.map((a) => a.name)).toEqual(['Coin jar'])
    expect(picked.rows[0]).toMatchObject({
      type: 'transfer',
      account: { planned: 'coin jar' },
      transferAccount: { id: CHECKING },
    })
  })

  it('keeps the swapped reading when the Means of Payment names no account', () => {
    const result = plan(
      [row('Shoes returned', '25.00', 'Groceries', { category: 'Checking', type: 'Income' })],
      { categoryTypes: { Checking: 'account', Groceries: 'expense' } }
    )
    expect(result.rows[0]).toMatchObject({
      type: 'income',
      account: { id: CHECKING },
      transferAccount: null,
      category: { id: GROCERIES },
    })
    expect(result.issues.map((issue) => issue.kind)).toEqual(['refund_swapped'])
  })
})

describe('a row that moves money to or from a sub-account', () => {
  const types = { categoryTypes: { Checking: 'account', Revolut: 'account', Holiday: 'account' } }

  it('is a transfer to the account the description names', () => {
    const result = plan([row('To EUR Holiday', '-150.00', 'Revolut', { type: 'Expense' })], types)
    expect(result.rows[0]).toMatchObject({
      type: 'transfer',
      account: { id: REVOLUT },
      transferAccount: { id: HOLIDAY },
      category: null,
    })
    expect(result.issues.map((issue) => [issue.kind, issue.message])).toEqual([
      [
        'sub_account_move',
        '1 row moves money between a bank account and its sub-account (Holiday), such as a pocket or a vault, so it imports as a transfer, not as income or spending.',
      ],
    ])
  })

  it('is a transfer from it when the money comes back', () => {
    const result = plan([row('From EUR Holiday', '150.00', 'Revolut')], types)
    expect(result.rows[0]).toMatchObject({
      type: 'transfer',
      account: { id: HOLIDAY },
      transferAccount: { id: REVOLUT },
    })
  })

  it('without an account for it, files under Sub-account moves, kept out, and waits', () => {
    const result = plan([row('To pocket', '-40.00', 'Revolut', { category: 'Other' })], types)
    expect(result.rows[0]).toMatchObject({
      type: 'expense',
      account: { id: REVOLUT },
      category: { make: 'sub-account moves' },
    })
    expect(result.categories).toEqual([
      {
        name: 'Sub-account moves',
        key: 'sub-account moves',
        type: 'expense',
        excludeFromTotals: true,
        holdsLoans: false,
      },
    ])
    // Made unasked: it is how the row is read, not a name from the sheet to tick.
    expect(result.newCategories).toEqual([])
    expect(result.reviews).toEqual([
      expect.objectContaining({
        kind: 'waiting',
        first: { index: 0 },
        second: null,
        reason: transferReviewReason(['sub_account'], DEFAULT_LINK_SETTINGS),
        proposal: expect.objectContaining({ from: { id: REVOLUT }, to: null, amount: 40 }),
      }),
    ])
    expect(result.issues.map((issue) => [issue.kind, issue.message])).toEqual([
      [
        'sub_account_held',
        "1 row moves money to or from a sub-account of Revolut, such as a pocket or a vault, that you have no account for. It imports under Sub-account moves, kept out of your totals, and waits in the transfers to check for the move that funded it. To book it as a transfer, add an account for the sub-account with the name the row uses, or map the row's wording to an account under Transfer rules.",
      ],
    ])
  })

  it('makes Sub-account moves even where the person ticked no new category', () => {
    const result = plan([row('To pocket', '-40.00', 'Revolut')], {
      ...types,
      approvedCategories: [],
    })
    expect(result.rows[0].category).toEqual({ make: 'sub-account moves' })
  })

  it('is the second leg of the move that funded it, one day apart: one transfer', () => {
    const result = plan(
      [
        row('To EUR Rainy day', '-150.00', 'Revolut', { type: 'Expense' }),
        row('Transfer from Revolut', '150.00', 'Checking', { type: 'Income', date: '2026-10-15' }),
      ],
      types
    )
    expect(result.rows).toHaveLength(1)
    expect(result.links).toHaveLength(1)
    const [kept] = result.rows
    expect(kept).toMatchObject({
      type: 'transfer',
      account: { id: REVOLUT },
      transferAccount: { id: CHECKING },
      category: null,
    })
    expect(result.reviews).toEqual([])
    expect(result.categories).toEqual([])
    expect(result.issues.map((issue) => issue.kind)).not.toContain('sub_account_held')
  })

  it('links into the funding move already in the app', () => {
    const stored: ExistingImportTransaction = {
      id: 500,
      date: '2026-10-13',
      description: 'Transfer to Revolut',
      amount: 60,
      type: 'expense',
      currency: 'EUR',
      account_id: CHECKING,
      imported: true,
      means_of_payment: 'Checking',
      transfer_account_id: null,
      category_id: null,
      notes: '',
    }
    const source: ExistingImportSource = {
      id: 900,
      transaction_id: 500,
      kind: 'csv',
      source_ref: null,
      external_id: null,
      posted_date: '2026-10-13',
      raw_amount: -60,
      raw_currency: 'EUR',
      raw_description: 'Transfer to Revolut',
      raw_account: 'Checking',
      state: null,
      status: 'active',
      side: 'both',
      raw_type: 'Expense',
    }
    const result = plan([row('Pro to Personal', '60.00', 'Revolut')], types, [stored], {
      sources: [source],
    })
    expect(result.rows).toEqual([])
    expect(result.links).toHaveLength(1)
    expect(result.links[0]).toMatchObject({
      kept: { transactionId: 500 },
      update: { account: { id: CHECKING }, transferAccount: { id: REVOLUT } },
    })
    expect(result.reviews).toEqual([])
  })

  it('waits as a pair when the funding move is days away, never as income', () => {
    const result = plan(
      [
        row('Transfer from Revolut Digital Assets', '75.00', 'Revolut', { date: '2026-10-18' }),
        row('Card top-up', '-75.00', 'Checking', { date: '2026-10-14', type: 'Expense' }),
      ],
      types
    )
    expect(result.rows.map((r) => [r.type, r.category])).toEqual([
      ['income', { make: 'sub-account moves' }],
      ['expense', null],
    ])
    expect(result.reviews.map((review) => review.kind)).toEqual(['pair'])
  })

  it('reads a phrase the rule set adds, for any account', () => {
    const rows = [row('Move to savings space', '-90.00', 'Checking', { type: 'Expense' })]
    expect(plan(rows, types).rows[0]).toMatchObject({ type: 'expense', category: null })
    const extended = plan(rows, { ...types, subAccountPhrases: ['Move to savings'] })
    expect(extended.rows[0]).toMatchObject({
      type: 'expense',
      category: { make: 'sub-account moves' },
    })
    expect(extended.reviews.map((review) => review.kind)).toEqual(['waiting'])
  })

  it("reads a bank's own wording only on its rows: its statements, or accounts it names", () => {
    const pocket = (means: string) => [row('To pocket', '-40.00', means, { type: 'Expense' })]
    // Checking is no Revolut account, and its rows come from no Revolut statement.
    expect(plan(pocket('Checking'), types).rows[0].category).toBeNull()
    // The same row from a Revolut statement.
    expect(
      plan(pocket('Checking'), { ...types, statementBanks: ['revolut'] }).rows[0].category
    ).toEqual({ make: 'sub-account moves' })
    // An account whose bank is Revolut, though its name does not say so.
    expect(
      plan(pocket('Spending'), { categoryTypes: { Spending: 'account' } }).rows[0].category
    ).toEqual({ make: 'sub-account moves' })
  })

  it('reads a sheet row the same way: no statement, the Means of Payment names the bank', () => {
    const result = plan(
      [row('From EUR Holiday', '150.00', 'Revolut', { category: 'Wages', type: 'Income' })],
      types
    )
    expect(result.rows[0]).toMatchObject({
      type: 'transfer',
      account: { id: HOLIDAY },
      transferAccount: { id: REVOLUT },
      category: null,
    })
  })

  it('leaves a payment to a person alone: no currency code, or no such currency', () => {
    for (const description of ['To Ana Primjer', 'To XYZ Studio', 'To pockets of joy']) {
      const result = plan([row(description, '-20.00', 'Revolut', { type: 'Expense' })], types)
      expect(result.rows[0].category, description).toBeNull()
      expect(result.reviews, description).toEqual([])
    }
  })

  it('leaves a payee in capitals alone, though the first word is a currency code', () => {
    for (const description of ['To BOB SMITH', 'To ALL STAR GYM', 'From CAD DESIGN LTD']) {
      const result = plan([row(description, '-20.00', 'Revolut', { type: 'Expense' })], types)
      expect(result.rows[0], description).toMatchObject({ type: 'expense', category: null })
      expect(
        result.issues.map((issue) => issue.kind),
        description
      ).not.toContain('sub_account_held')
    }
  })
})
