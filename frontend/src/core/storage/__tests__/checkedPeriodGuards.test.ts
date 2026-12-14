/**
 * Import anyway, local-first, when another tab saves a check while it runs (L4a). The request's
 * soft lock passed (the check that held the row no longer counted), then a check that counts came
 * back between that and the write: the executor reads the checks again after planning and refuses
 * the row in the soft lock's words, so nothing is written and the row still waits. The Worker's
 * twin is worker/test/checked-period-guards.test.ts. Invented values only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ANCHORS_STORE } from '../anchorStore'
import { getDB, REVIEWS_STORE } from '../idb'
import { checkedPeriodImport, importExecute } from '../localHandlers'
import type * as ImportPlan from '../../../../../shared/importPlan'

type Row = Record<string, any>

/** The other tab's write, started by the plan call `afterPlans` calls from now. */
let otherTab: (() => void) | null = null
let afterPlans = 0

vi.mock('../../../../../shared/importPlan', async (importOriginal) => {
  const actual = await importOriginal<typeof ImportPlan>()
  return {
    ...actual,
    planImport: (...args: Parameters<typeof actual.planImport>) => {
      if (otherTab && afterPlans-- <= 0) {
        const step = otherTab
        otherTab = null
        step()
      }
      return actual.planImport(...args)
    },
  }
})

let account = 0

beforeEach(async () => {
  otherTab = null
  afterPlans = 0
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
  for (const [as_of_date, source, drift_at_save] of [
    ['2026-10-01', 'migrated', null],
    ['2026-11-30', 'you', 0],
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
      accepted_at: null,
      created_at: '2026-12-01T08:00:00.000Z',
      updated_at: '2026-12-01T08:00:00.000Z',
    })
  }
})

describe('Import anyway when a check is saved while it runs', () => {
  it('refuses the row in the soft lock words, writes nothing, and the row still waits', async () => {
    const imported = await importExecute({
      rows: [['2026-11-10', 'Market', '-10.25', 'Food', 'Everyday', 'expense']],
      mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
      categoryTypes: { Food: 'expense', Everyday: 'account' },
      defaultCurrency: 'EUR',
    })
    expect(((await imported.json()) as Row).waiting_at_checks.total).toBe(1)
    const db = await getDB()
    const item = ((await db.getAll(REVIEWS_STORE)) as Row[]).find(
      (r) => r.kind === 'checked_period'
    )!

    // The 30 Nov check stops counting: it is flagged now, so the request's soft lock passes.
    const check = ((await db.getAll(ANCHORS_STORE)) as Row[]).find((a) => a.source === 'you')!
    await db.put(ANCHORS_STORE, { ...check, drift_at_save: 99 })
    // Another tab makes it count again while the write plans, after the request's dry run.
    afterPlans = 1
    otherTab = () => {
      void db.put(ANCHORS_STORE, { ...check, drift_at_save: 0 })
    }

    const res = await checkedPeriodImport({ ids: [item.id] })
    expect(otherTab).toBeNull()
    expect(res.status).toBe(200)
    const body = (await res.json()) as Row
    expect(body.imported).toBe(0)
    expect(body.refused).toEqual([
      { id: item.id, error: 'This changes your 30 Nov 2026 check by 10.25. Change it anyway?' },
    ])
    expect(await db.count('transactions')).toBe(0)
    const still = ((await db.getAll(REVIEWS_STORE)) as Row[]).filter(
      (r) => r.kind === 'checked_period' && r.status === 'open'
    )
    expect(still.map((r) => r.id)).toEqual([item.id])
  })
})
