/**
 * Regression cover for a Google Sheet that lost its blank-description rows on import.
 *
 * The rows are made up. Their shape is what the Google Visualization API delivers, the frontend's
 * primary strategy: dates come as `Date(2026,1,3)` rather than a formatted string. Both defects
 * below were reported from the running app:
 *
 *   Row 12 (Date(2026,): Could not read description — check the number format
 *
 * — a row rejected for having no description (a rule the Worker never had, so the same sheet
 * imported clean in the cloud), labelled with a date cut mid-token.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { isoToday } from '../handlers/importFlow.js'
import { getDB } from '../idb.js'
import { importExecute } from '../localHandlers.js'

// The sheet's own column order.
const MAPPING = {
  description: 0,
  amount: 1,
  date: 2,
  beneficiary: 3,
  payor: 4,
  category: 5,
  currency: 6,
  amount_local: 7,
  means_of_payment: 8,
  exchange_rate: 9,
  type: 10,
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of ['transactions', 'accounts', 'categories', 'profiles'] as const) {
    await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Main', created_at: '2026-01-01' })
})

describe('import of a Google Sheet row set', () => {
  it('imports a row whose description is blank', async () => {
    // No description, but a date, an amount, a category and an account: everything needed to be a
    // transaction.
    const response = await importExecute({
      rows: [
        [
          '',
          '4',
          'Date(2026,1,3)',
          'sam:alex',
          'sam:alex',
          'Restaurant',
          'EUR',
          '4',
          'Shared Revolut',
          '',
          'Expense',
        ],
      ],
      mapping: MAPPING,
      dry_run: false,
    })
    const body = await response.json()
    expect(body.skipped_items ?? []).toEqual([])
    expect(body.imported).toBe(1)

    const db = await getDB()
    const rows = await db.getAll('transactions')
    expect(rows).toHaveLength(1)
    expect(rows[0].description).toBe('')
    expect(rows[0].date).toBe('2026-02-03') // gviz months are 0-indexed
    expect(rows[0].amount).toBeCloseTo(4, 2)
  })

  it('imports blank-description rows alongside described ones', async () => {
    const response = await importExecute({
      rows: [
        [
          'Konzum',
          '64.35',
          'Date(2026,6,10)',
          'Konzum',
          'sam:alex',
          'Groceries',
          'EUR',
          '64.35',
          'Shared Revolut',
          '1',
          'Expense',
        ],
        [
          '',
          '450',
          'Date(2026,1,9)',
          'sam',
          'sam',
          'Apartment',
          'EUR',
          '450',
          'Erste Current',
          '',
          'Expense',
        ],
        [
          '',
          '6.5',
          'Date(2026,0,12)',
          'sam',
          'sam',
          'Fun',
          'EUR',
          '6.5',
          'Erste Current',
          '',
          'Expense',
        ],
      ],
      mapping: MAPPING,
      dry_run: false,
    })
    const body = await response.json()
    expect(body.skipped_items ?? []).toEqual([])
    expect(body.imported).toBe(3)
  })

  it('labels a rejected row with the calendar date, not a truncated source value', async () => {
    // The amount is unreadable, so this row IS rejected — the point is what the rejection says.
    const response = await importExecute({
      rows: [
        [
          'Phone top-up',
          'not-a-number',
          'Date(2026,1,3)',
          '',
          '',
          'Fun',
          'EUR',
          '',
          'Erste Current',
          '',
          'Expense',
        ],
      ],
      mapping: MAPPING,
      dry_run: true,
    })
    const body = await response.json()
    expect(body.skipped_items).toHaveLength(1)
    expect(body.skipped_items[0].label).toBe('2026-02-03 · Phone top-up')
    expect(body.skipped_items[0].label).not.toContain('Date(')
    expect(body.skipped_items[0].reason).toBe(
      'Could not read amount, amount_local — check the number format'
    )
  })

  it('imports a row with no date as today, and warns instead of dropping it', async () => {
    const response = await importExecute({
      rows: [
        [
          'Groceries run',
          '12.00',
          '',
          '',
          '',
          'Groceries',
          'EUR',
          '',
          'Erste Current',
          '',
          'Expense',
        ],
      ],
      mapping: MAPPING,
      dry_run: false,
    })
    const body = await response.json()
    // Losing the transaction is worse than guessing its date: the user can correct a date, but
    // cannot correct a row that never arrived.
    expect(body.skipped_items ?? []).toEqual([])
    expect(body.imported).toBe(1)
    expect(body.warnings).toHaveLength(1)
    expect(body.warnings[0].reason).toContain("today's date")

    const db = await getDB()
    const rows = await db.getAll('transactions')
    expect(rows[0].date).toBe(isoToday())
  })

  it('warns about an amount it had to round, and still imports it', async () => {
    const response = await importExecute({
      rows: [
        [
          'Example project pay',
          '4120.5',
          'Date(2021,10,15)',
          '',
          '',
          'Passive Income',
          'HRK',
          '546.882',
          'Erste Current',
          '',
          'Income',
        ],
      ],
      mapping: MAPPING,
      dry_run: false,
    })
    const body = await response.json()
    expect(body.skipped_items ?? []).toEqual([])
    expect(body.imported).toBe(1)
    expect(body.warnings.map((w: { reason: string }) => w.reason).join(' ')).toContain('546.882')

    const db = await getDB()
    const rows = await db.getAll('transactions')
    expect(rows[0].amount_local).toBeCloseTo(546.88, 2)
  })

  it('does not re-import a dateless row on a second sync', async () => {
    const row = [
      'Standing order',
      '9.99',
      '',
      '',
      '',
      'Subscriptions',
      'EUR',
      '',
      'Erste Current',
      '',
      'Expense',
    ]
    const first = await importExecute({ rows: [row], mapping: MAPPING, dry_run: false })
    expect((await first.json()).imported).toBe(1)

    // A dateless row is stored under today, and dedup resolves the same date on both sides, so a
    // repeat sync recognises it. Locking that down: the sheet sync runs daily, and a row that
    // failed to match its stored copy would pile up one duplicate per day.
    const second = await importExecute({ rows: [row], mapping: MAPPING, dry_run: false })
    const body = await second.json()
    expect(body.imported).toBe(0)
    expect(body.duplicates).toBe(1)

    const db = await getDB()
    expect(await db.count('transactions')).toBe(1)
  })

  it('writes nothing for a rejected row', async () => {
    await importExecute({
      rows: [
        ['Bad', 'nope', 'Date(2026,1,3)', '', '', 'Fun', 'EUR', '', 'Erste Current', '', 'Expense'],
      ],
      mapping: MAPPING,
      dry_run: false,
    })
    const db = await getDB()
    expect(await db.count('transactions')).toBe(0)
  })
})
