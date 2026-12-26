/**
 * The example data records which seed made it, and a refresh replaces the example profiles and
 * nothing else (example profiles, seed version and Refresh example data).
 *
 * - The seed stores its version; data from an earlier version, or with no record (a browser seeded
 *   before the record existed), is stale. A browser with no example profiles is never stale.
 * - exampleEdits names what a refresh would lose: rows added or changed on the examples.
 * - refreshExampleProfiles leaves the person's own profile and its rows alone, makes the examples
 *   again on the same profiles, and keeps the profile in use on the same example.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { EXAMPLE_SEED_VERSION } from '../exampleSeed'
import {
  EXAMPLE_SEED_KEY,
  exampleDataStale,
  exampleEdits,
  getDB,
  refreshExampleProfiles,
  resetExampleProfiles,
  seedDemoProfiles,
} from '../idb'
import { routeApiRequest } from '../localApiRouter'

type Row = Record<string, any>

async function profiles(): Promise<Map<string, number>> {
  const db = await getDB()
  return new Map(((await db.getAll('profiles')) as Row[]).map((p) => [p.name, p.id]))
}

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  return routeApiRequest(`/api${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await seedDemoProfiles()
}, 120_000)

describe('the currency of the examples', () => {
  const said = async () => {
    const db = await getDB()
    const rows = await Promise.all(
      (['accounts', 'transactions', 'account_anchors'] as const).map((store) => db.getAll(store))
    )
    return rows.map((all) => [...new Set((all as Row[]).map((row) => row.currency))])
  }

  it('is euros until one is chosen', async () => {
    expect(await said()).toEqual([['EUR'], ['EUR'], ['EUR']])
  })

  // An account in another one is named by the next restore, "was in EUR": the app's own samples were.
  it('is the one this browser counts in, for a refresh and for one example that comes back', async () => {
    const db = await getDB()
    await db.put('settings', { key: 'currency', value: 'USD' })
    await refreshExampleProfiles()
    expect(await said()).toEqual([['USD'], ['USD'], ['USD']])

    // One that comes back brings its transfers to and from the others with it.
    for (const id of (await profiles()).values()) await resetExampleProfiles(id)
    expect(await said()).toEqual([['USD'], ['USD'], ['USD']])

    const [first] = [...(await profiles()).values()]
    await db.put('settings', { key: 'currency', value: 'CHF' })
    await resetExampleProfiles(first!)
    const accounts = (await db.getAllFromIndex('accounts', 'by_profile', first!)) as Row[]
    expect([...new Set(accounts.map((row) => row.currency))]).toEqual(['CHF'])
  })
})

describe('seed version', () => {
  it('records the version that seeded the examples, so they are not stale', async () => {
    const db = await getDB()
    const stored = (await db.get('settings', EXAMPLE_SEED_KEY)) as Row
    expect(stored.value.version).toBe(EXAMPLE_SEED_VERSION)
    expect(await exampleDataStale()).toBe(false)
  })

  it('counts data with no record, or an earlier version, as stale', async () => {
    const db = await getDB()
    await db.put('settings', {
      key: EXAMPLE_SEED_KEY,
      value: { version: EXAMPLE_SEED_VERSION - 1, seeded_at: '2026-01-01T00:00:00.000Z' },
    })
    expect(await exampleDataStale()).toBe(true)
    await db.delete('settings', EXAMPLE_SEED_KEY)
    expect(await exampleDataStale()).toBe(true)
  })

  it('is never stale without example profiles', async () => {
    const db = await getDB()
    await db.delete('settings', EXAMPLE_SEED_KEY)
    for (const id of (await profiles()).values()) await db.delete('profiles', id)
    expect(await exampleDataStale()).toBe(false)
  })
})

describe('refresh', () => {
  it('names the rows added or changed on the examples, and nothing after a fresh seed', async () => {
    expect(await exampleEdits()).toEqual([])
    const ids = await profiles()
    localStorage.setItem('currentProfileId', String(ids.get('Example Mid Income')))
    const later = new Date(Date.now() + 120_000).toISOString()
    const db = await getDB()
    const rows = (await db.getAllFromIndex(
      'transactions',
      'by_profile',
      ids.get('Example Mid Income')
    )) as Row[]
    await db.put('transactions', { ...rows[0], description: 'Changed by me', updated_at: later })
    await db.put('transactions', { ...rows[1], description: 'And this', updated_at: later })
    const bills = (await db.getAllFromIndex(
      'bills',
      'by_profile',
      ids.get('Example Low Income')
    )) as Row[]
    await db.put('bills', { ...bills[0], updated_at: later })
    expect(await exampleEdits()).toEqual(['2 transactions', '1 bill'])
  })

  it.each([
    ['transactions', '1 transaction', '2 transactions'],
    ['accounts', '1 account', '2 accounts'],
    ['bills', '1 bill', '2 bills'],
    ['budgets', '1 budget', '2 budgets'],
    ['goals', '1 goal', '2 goals'],
    ['loans', '1 loan', '2 loans'],
    ['categories', '1 category', '2 categories'],
    ['people', '1 person', '2 people'],
    ['account_anchors', '1 balance check', '2 balance checks'],
    ['portfolioHoldings', '1 holding', '2 holdings'],
    ['tags', '1 tag', '2 tags'],
  ])('names what was added to %s', async (store, one, two) => {
    const later = new Date(Date.now() + 120_000).toISOString()
    const profile_id = (await profiles()).get('Example Mid Income')
    const db = await getDB()
    const said: string[][] = []
    for (const id of [900_001, 900_002]) {
      await db.put(store as never, { id, profile_id, created_at: later } as never)
      said.push(await exampleEdits())
    }
    expect(said).toEqual([[one], [two]])
  })

  it('replaces only the examples, and keeps the one in use', async () => {
    const db = await getDB()
    const own = (await db.add('profiles', {
      name: 'Our flat',
      created_at: new Date().toISOString(),
    })) as number
    localStorage.setItem('currentProfileId', String(own))
    const created = await call('POST', '/transactions', {
      description: 'Our groceries',
      amount: 42,
      type: 'expense',
      date: '2026-12-01',
    })
    expect(created.status).toBeLessThan(300)

    const before = await profiles()
    const oldRowIds = new Set(
      ((await db.getAll('transactions')) as Row[])
        .filter((r) => r.profile_id !== own)
        .map((r) => r.id as number)
    )
    localStorage.setItem('currentProfileId', String(before.get('Example High Income')))
    localStorage.setItem(
      'selectedProfileIds',
      JSON.stringify([before.get('Example Low Income'), before.get('Example Mid Income'), own])
    )
    await db.delete('settings', EXAMPLE_SEED_KEY)

    await refreshExampleProfiles()

    const after = await profiles()
    expect([...after.keys()].sort()).toEqual([
      'Example High Income',
      'Example Low Income',
      'Example Mid Income',
      'Our flat',
    ])
    expect(after.get('Our flat')).toBe(own)
    // The fresh copy is made on the same profile, so everything that names it still does.
    expect(after.get('Example High Income')).toBe(before.get('Example High Income'))
    expect(localStorage.getItem('currentProfileId')).toBe(String(after.get('Example High Income')))
    expect(JSON.parse(localStorage.getItem('selectedProfileIds')!)).toEqual([
      after.get('Example Low Income'),
      after.get('Example Mid Income'),
      own,
    ])
    const ownRows = (await db.getAllFromIndex('transactions', 'by_profile', own)) as Row[]
    expect(ownRows.map((r) => r.description)).toEqual(['Our groceries'])
    // Nothing of the old examples is left, and the new ones are whole.
    const leftovers = ((await db.getAll('transactions')) as Row[]).filter((r) =>
      oldRowIds.has(r.id)
    )
    expect(leftovers).toEqual([])
    const fresh = await db.getAllFromIndex(
      'transactions',
      'by_profile',
      after.get('Example Mid Income')
    )
    expect(fresh.length).toBeGreaterThan(2000)
    expect(await exampleDataStale()).toBe(false)
    expect(await exampleEdits()).toEqual([])
  }, 120_000)

  it('from version 2, leaves every row of the person’s own profile as it was', async () => {
    const db = await getDB()
    const own = (await db.add('profiles', {
      name: 'Our flat',
      created_at: '2026-06-01T00:00:00.000Z',
    })) as number
    localStorage.setItem('currentProfileId', String(own))
    // The same names the examples use, so that nothing can be told apart by its name.
    const posts: [string, unknown][] = [
      ['/categories', { name: 'Transportation', type: 'expense' }],
      [
        '/transactions',
        {
          description: 'Transport pass',
          beneficiary: 'Transportation',
          amount: 30,
          type: 'expense',
          date: '2026-12-01',
        },
      ],
      [
        '/bills',
        { name: 'Car Insurance', amount: 55, frequency: 'monthly', due_date: '2026-12-10' },
      ],
    ]
    for (const [path, body] of posts)
      expect((await call('POST', path, body)).status).toBeLessThan(300)
    await db.put('settings', { key: `car_costs:${own}`, value: { cars: [{ name: 'Our car' }] } })
    await db.put('settings', { key: EXAMPLE_SEED_KEY, value: { version: 2 } })

    const ownRows = async () => {
      const rows: Row = {}
      for (const store of Array.from(db.objectStoreNames)) {
        rows[store] = ((await db.getAll(store)) as Row[]).filter(
          (r) =>
            r.profile_id === own ||
            (store === 'profiles' && r.id === own) ||
            (typeof r.key === 'string' && r.key.endsWith(`:${own}`))
        )
      }
      return rows
    }
    const before = await ownRows()
    expect(['profiles', 'transactions', 'bills', 'settings'].map((s) => before[s].length)).toEqual([
      1, 1, 1, 1,
    ])
    expect(await exampleDataStale()).toBe(true)

    await refreshExampleProfiles()

    expect(await ownRows()).toEqual(before)
    expect(((await db.get('settings', EXAMPLE_SEED_KEY)) as Row).value.version).toBe(
      EXAMPLE_SEED_VERSION
    )
    const mid = (await profiles()).get('Example Mid Income')
    const rows = (await db.getAllFromIndex('transactions', 'by_profile', mid)) as Row[]
    expect(rows.filter((r) => r.beneficiary === 'Tidemark Petrol')).toHaveLength(24)
  }, 120_000)
})
