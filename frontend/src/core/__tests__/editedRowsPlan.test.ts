/**
 * What an import does with a row changed in the sheet (shared/importPlan.ts step 4a) where both
 * runtimes' shared scenarios do not reach: a line that joined a payment the person added, a move
 * whose other half is another profile's, an account the app does not have, and the pairs a caller
 * names. Every payment is invented.
 */
import { describe, expect, it } from 'vitest'
import { planImport } from '../../../../shared/importPlan'
import type {
  ExistingImportSource,
  ExistingImportTransaction,
  ImportPlanOptions,
  ImportRowFields,
} from '../../../../shared/importPlan'

const ROWS: ImportRowFields[] = [
  ['2026-03-02', 'Rent', '-400', 'Everyday'],
  ['2026-03-05', 'Bakery', '-3.40', 'Everyday'],
  ['2026-03-09', 'Cinema', '-9', 'Everyday'],
  ['2026-03-10', 'Pharmacy', '-12.50', 'Wallet'],
].map(([date, description, amount, account]) => ({
  date: date as string,
  description,
  amount,
  currency: 'EUR',
  means_of_payment: account,
  type: 'Expense',
  category: 'Food',
}))

const transactions: ExistingImportTransaction[] = ROWS.map((row, index) => ({
  id: index + 1,
  date: row.date,
  description: row.description,
  amount: Math.abs(Number(row.amount)),
  amount_local: Math.abs(Number(row.amount)),
  type: 'expense',
  currency: 'EUR',
  account_id: row.means_of_payment === 'Wallet' ? 2 : 1,
  imported: true,
}))
const sources: ExistingImportSource[] = ROWS.map((row, index) => ({
  id: 100 + index,
  transaction_id: index + 1,
  kind: 'sheet',
  source_ref: null,
  external_id: null,
  posted_date: row.date,
  raw_amount: Number(row.amount),
  raw_currency: 'EUR',
  raw_description: row.description,
  raw_account: row.means_of_payment,
  raw_type: 'Expense',
  raw_category: 'Food',
  state: null,
  status: 'active',
  import_id: 'first',
  row_number: index + 1,
}))

/** The sheet read again with row `index` changed. */
function again(
  index: number,
  change: Partial<ImportRowFields>,
  over: {
    transaction?: Partial<ExistingImportTransaction>
    joined?: boolean
    edits?: ImportPlanOptions['edits']
  } = {}
) {
  return planImport(
    ROWS.map((row, at) => (at === index ? { ...row, ...change } : row)),
    {
      accounts: [
        { id: 1, name: 'Everyday' },
        { id: 2, name: 'Wallet' },
      ],
      categories: [{ id: 1, name: 'Food', type: 'expense' }],
      transactions: transactions.map((row) =>
        row.id === index + 1 ? { ...row, ...over.transaction } : row
      ),
      sources,
      reviews: over.joined
        ? [
            {
              kind: 'join',
              status: 'joined',
              first_transaction_id: index + 1,
              second_source_id: 100 + index,
              pair_key: `join:${100 + index}`,
            },
          ]
        : [],
    },
    {
      today: '2026-12-31',
      defaultCurrency: 'EUR',
      preview: false,
      noMeansOfPayment: 'book-into-account',
      source: { kind: 'sheet', ref: null },
      edits: over.edits === undefined ? 'sure' : over.edits,
    }
  )
}
const kinds = (plan: ReturnType<typeof again>) =>
  plan.issues.map(({ kind }) => kind).filter((kind) => kind.includes('edit'))

describe('a line that joined a payment the person added', () => {
  const theirs = { date: '2026-03-04', description: 'Bread with Ana', imported: false }

  it('keeps that payment’s day and words, whatever the sheet says now', () => {
    for (const change of [{ date: '2026-03-06' }, { description: 'Corner bakery' }]) {
      const plan = again(1, change, { transaction: theirs, joined: true })
      expect(plan.rows).toEqual([])
      expect(plan.edits).toMatchObject([{ sourceId: 101, change: null, kept: null }])
      // The line follows the sheet, so the next read finds it; there is nothing to tell.
      expect(plan.edits[0]?.source).toMatchObject(
        change.date ? { postedDate: '2026-03-06' } : { rawDescription: 'Corner bakery' }
      )
      expect(kinds(plan)).toEqual([])
    }
  })

  it('takes the amount and the account put right there', () => {
    expect(
      again(1, { amount: '-4.30' }, { transaction: theirs, joined: true }).edits
    ).toMatchObject([{ transactionId: 2, change: { amount: 4.3 }, kept: null }])
    expect(
      again(1, { means_of_payment: 'Wallet' }, { transaction: theirs, joined: true }).edits
    ).toMatchObject([{ transactionId: 2, change: { account_id: 2 }, kept: null }])
  })
})

describe('a row that is only half of its payment', () => {
  it('stays as it is when the other half is another profile’s, and says so', () => {
    const plan = again(1, { amount: '-4.30' }, { transaction: { transfer_group_id: 'between' } })
    expect(plan.edits).toMatchObject([{ change: null, kept: 'transfer' }])
    expect(kinds(plan)).toEqual(['edit_transfer'])
    expect(plan.rows).toEqual([])
  })
})

describe('an account put right', () => {
  it('comes in as a new row when the app has no such account', () => {
    const plan = again(1, { means_of_payment: 'Holiday card' })
    expect(plan.edits).toEqual([])
    expect(plan.rows.map(({ index }) => index)).toEqual([1])
  })
})

describe('the pairs a caller names', () => {
  it('are taken while they hold, and only those', () => {
    const named = again(1, { date: '2026-03-06' }, { edits: [{ row: 1, source_id: 101 }] })
    expect(named.edits).toMatchObject([{ transactionId: 2, change: { date: '2026-03-06' } }])

    // Another line's id, a row that did not change, and none at all: the row comes in.
    for (const edits of [[{ row: 1, source_id: 102 }], [{ row: 2, source_id: 101 }], []]) {
      const plan = again(1, { date: '2026-03-06' }, { edits })
      expect(plan.edits).toEqual([])
      expect(plan.rows.map(({ index }) => index)).toEqual([1])
    }
  })
})
