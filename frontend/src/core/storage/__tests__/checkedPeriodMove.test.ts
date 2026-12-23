/**
 * Import anyway with the check moved, local-first (6.1.0): the rows, the check's move and the end
 * of the wait happen in one IndexedDB transaction, which reads the held sources again first. A
 * second request that ended the wait while the first planned leaves the first nothing to write:
 * one row, one move. The Worker's twin is worker/test/checked-period-move.test.ts. Invented values.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ANCHORS_STORE } from '../anchorStore'
import { getDB, REVIEWS_STORE } from '../idb'
import { checkedPeriodImport, importExecute } from '../localHandlers'
import type * as AnchorStore from '../anchorStore'

type Row = Record<string, any>

/** The other request, run whole at the `at`th read of the checks from now. */
let other: (() => Promise<unknown>) | null = null
let at = 0

vi.mock('../anchorStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AnchorStore>()
  return {
    ...actual,
    checksForAccounts: async (...args: Parameters<typeof actual.checksForAccounts>) => {
      const read = await actual.checksForAccounts(...args)
      if (other && --at <= 0) {
        const step = other
        other = null
        await step()
      }
      return read
    },
  }
})

let account = 0
let item = 0

beforeEach(async () => {
  other = null
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  account = (await db.add('accounts', {
    name: 'Everyday',
    type: 'giro',
    balance: 1000,
    starting_balance: 1000,
    starting_date: '2026-10-01',
    currency: 'EUR',
    drift_check: 1,
    drift_tolerance: null,
    profile_id: 1,
  })) as number
  for (const [as_of_date, source, drift_at_save, rows_at_save, rows_from] of [
    ['2026-10-01', 'migrated', null, null, null],
    ['2026-11-30', 'you', 0, 0, '2026-10-01'],
  ] as const) {
    await db.add(ANCHORS_STORE, {
      account_id: account,
      profile_id: 1,
      as_of_date,
      balance: 1000,
      currency: 'EUR',
      source,
      holds: null,
      note: '',
      drift_at_save,
      rows_at_save,
      rows_from,
      accepted_at: null,
      created_at: '2026-12-01T08:00:00.000Z',
      updated_at: '2026-12-01T08:00:00.000Z',
    })
  }
  const imported = await importExecute({
    rows: [['2026-11-10', 'Market', '-10.25', 'Food', 'Everyday', 'expense']],
    mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
    categoryTypes: { Food: 'expense', Everyday: 'account' },
    defaultCurrency: 'EUR',
  })
  expect(((await imported.json()) as Row).waiting_at_checks.total).toBe(1)
  item = ((await db.getAll(REVIEWS_STORE)) as Row[]).find((r) => r.kind === 'checked_period')!.id
})

async function state() {
  const db = await getDB()
  const anchor = ((await db.getAll(ANCHORS_STORE)) as Row[]).find((a) => a.source === 'you')!
  return {
    rows: (await db.getAll('transactions')).length,
    check: anchor.balance,
    rowsAtSave: anchor.rows_at_save,
    balance: ((await db.get('accounts', account)) as Row).balance,
    waiting: ((await db.getAll(REVIEWS_STORE)) as Row[]).filter((r) => r.kind === 'checked_period')
      .length,
  }
}

describe('Import anyway with the check moved, two at once', () => {
  it('writes nothing for the first when the second ended the wait while it planned', async () => {
    let second: Row | null = null
    // The first reads the checks for its dry run, then for its write: the second runs between.
    at = 2
    other = async () => {
      second = (await (await checkedPeriodImport({ ids: [item], check: 'move' })).json()) as Row
    }
    const first = (await (await checkedPeriodImport({ ids: [item], check: 'move' })).json()) as Row
    expect(other).toBeNull()
    expect(second).toMatchObject({ imported: 1, refused: [] })
    expect(first).toMatchObject({
      imported: 0,
      refused: [{ id: item, error: `Row ${item} no longer waits at a balance check.` }],
    })
    expect(await state()).toEqual({
      rows: 1,
      check: 989.75,
      rowsAtSave: 1,
      balance: 989.75,
      waiting: 0,
    })
  })
})
