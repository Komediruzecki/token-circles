/**
 * Reseed Demo Data, the cases review of #893 found (each failed on its first head):
 *
 * - P1: a backup restore keeps which profiles are examples: a profile the person named after an
 *   example stays theirs, and the examples stay examples.
 * - P2: "Only Example Mid Income" on a second example of that tier fills it again in place.
 * - P3: a reset that fails part-way leaves the old examples whole, with no lone transfer half.
 * - P5: a reset of one example months after the seed reports no changes the person did not make.
 *
 * Every value is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  exampleEdits,
  exampleResetPreview,
  getDB,
  IndexedDBAdapter,
  seedDemoProfiles,
} from '../idb'
import { routeApiRequest } from '../localApiRouter'

type Row = Record<string, any>

const LOW = 'Example Low Income'
const MID = 'Example Mid Income'
const HIGH = 'Example High Income'

async function send(method: string, path: string, body?: unknown, profile?: number) {
  if (profile !== undefined) {
    localStorage.setItem('currentProfileId', String(profile))
    localStorage.setItem('selectedProfileIds', JSON.stringify([profile]))
  }
  const res = await routeApiRequest(`http://localhost/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(profile !== undefined ? { 'X-Profile-Id': String(profile) } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}

async function profilesByName(): Promise<Map<string, Row>> {
  const db = await getDB()
  return new Map(((await db.getAll('profiles')) as Row[]).map((p) => [p.name, p]))
}

/** A profile the person makes and fills through the router, as the app does. */
async function personProfile(name: string): Promise<number> {
  const made = await send('POST', '/profiles', { name })
  expect(made.status, JSON.stringify(made.body)).toBe(201)
  const id = made.body.id as number
  const account = await send(
    'POST',
    '/accounts',
    { name: 'Invented giro', type: 'giro', currency: 'EUR', balance: 250 },
    id
  )
  expect(account.status, JSON.stringify(account.body)).toBe(201)
  for (const [n, amount] of [
    [1, 12.5],
    [2, 40],
    [3, 7.25],
  ] as const) {
    const tx = await send(
      'POST',
      '/transactions',
      {
        description: `Invented purchase ${n}`,
        amount,
        type: 'expense',
        date: `2026-11-0${n}`,
        account_id: account.body.id,
      },
      id
    )
    expect(tx.status, JSON.stringify(tx.body)).toBe(201)
  }
  return id
}

async function rowsOfProfile(id: number) {
  const db = await getDB()
  const transactions = (await db.getAllFromIndex('transactions', 'by_profile', id)) as Row[]
  const accounts = (await db.getAllFromIndex('accounts', 'by_profile', id)) as Row[]
  return {
    profile: ((await db.get('profiles', id)) as Row | undefined)?.example_tier ?? 'no mark',
    transactionCount: transactions.length,
    invented: transactions
      .filter((r) => String(r.description).startsWith('Invented'))
      .map((r) => `${r.description} ${r.amount}`)
      .sort(),
    accounts: accounts.map((r) => `${r.name} ${r.balance}`).sort(),
  }
}

/** Settings, Export a backup, then Restore it, as the person does on a new device. */
async function backupRoundTrip(): Promise<void> {
  const adapter = new IndexedDBAdapter()
  const data = await adapter.exportData()
  await adapter.importData(JSON.parse(JSON.stringify(data)))
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store as never)
  await seedDemoProfiles()
}, 120_000)

describe('P1: after a backup restore', () => {
  it("keeps the person's own profile named after an example", async () => {
    // The PR's own case: the person deleted an example and made a profile with its name.
    const ids = await profilesByName()
    expect((await send('DELETE', `/profiles/${ids.get(HIGH)!.id}`)).status).toBe(200)
    await personProfile(HIGH)
    // Before the restore the mark decides, and it is theirs.
    expect((await exampleResetPreview()).own.map((p) => p.name)).toContain(HIGH)

    await backupRoundTrip()

    const theirs = (await profilesByName()).get(HIGH)!
    const before = await rowsOfProfile(theirs.id)
    expect(before.invented).toHaveLength(3)
    // The Danger Zone's preview still calls it theirs.
    expect.soft((await exampleResetPreview()).own.map((p) => p.name)).toContain(HIGH)

    const reply = await send('POST', '/profiles/reseed-demo', { scope: 'all' })
    expect(reply.status).toBe(200)
    expect(await rowsOfProfile(theirs.id)).toEqual(before)
  }, 120_000)

  it('still treats the examples as examples', async () => {
    const ids = await profilesByName()
    expect((await send('DELETE', `/profiles/${ids.get(MID)!.id}`)).status).toBe(200)
    expect((await exampleResetPreview()).examples.map((p) => p.name)).toEqual([LOW, HIGH])

    await backupRoundTrip()

    expect((await exampleResetPreview()).examples.map((p) => p.name)).toEqual([LOW, HIGH])
  }, 120_000)
})

describe('P2: a browser seeded twice before the mark (two tabs, old builds)', () => {
  it('reseeds the second Example Mid Income it was asked to, rather than deleting it', async () => {
    const db = await getDB()
    for (const row of (await db.getAll('profiles')) as Row[]) {
      const { example_tier: _mark, ...unmarked } = row
      await db.put('profiles', unmarked)
    }
    const second: number[] = []
    for (const name of [LOW, MID, HIGH]) {
      second.push(
        (await db.add('profiles', { name, created_at: '2026-06-01T00:00:00.000Z' })) as number
      )
    }
    const target = second[1]!
    // The Danger Zone offers it as an example, so it shows "Only Example Mid Income".
    expect((await exampleResetPreview()).examples.map((p) => p.id)).toContain(target)

    const reply = await send('POST', '/profiles/reseed-demo', {
      scope: 'profile',
      profile_id: target,
    })
    expect(reply.status).toBe(200)
    // The confirmation said: "Deletes everything in Example Mid Income and fills it with fresh
    // sample data."
    expect(await db.get('profiles', target), 'profile row').toBeDefined()
    expect(await db.countFromIndex('transactions', 'by_profile', target)).toBeGreaterThan(500)
  }, 120_000)
})

describe('P3: a reset that fails part-way (storage full)', () => {
  const proto = (globalThis as any).IDBObjectStore.prototype
  const realAdd = proto.add
  afterEach(() => {
    proto.add = realAdd
  })

  it('leaves no transfer half without its other half', async () => {
    const ids = await profilesByName()
    const low = ids.get(LOW)!.id as number
    const mid = ids.get(MID)!.id as number
    // Reset Low alone. Low's fresh plan is written first (tier order), then Mid's halves of their
    // household transfers; writing those runs out of room, as a device low on storage can.
    proto.add = function (this: any, value: any, ...rest: unknown[]) {
      if (this.name === 'transactions' && value?.profile_id === mid) {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      }
      return realAdd.call(this, value, ...rest)
    }

    const db = await getDB()
    const before = ((await db.getAll('transactions')) as Row[]).map((r) => r.id).sort()
    const reply = await send('POST', '/profiles/reseed-demo', { scope: 'profile', profile_id: low })
    proto.add = realAdd
    // It failed, and left the old examples as they were: one transaction, rolled back whole.
    expect(reply.status).toBe(500)
    expect(((await db.getAll('transactions')) as Row[]).map((r) => r.id).sort()).toEqual(before)

    const all = (await db.getAll('transactions')) as Row[]
    const members = new Map<string, number[]>()
    for (const row of all) {
      if (typeof row.transfer_group_id !== 'string') continue
      members.set(row.transfer_group_id, [
        ...(members.get(row.transfer_group_id) ?? []),
        row.profile_id,
      ])
    }
    const lone = [...members.entries()].filter(([, profiles]) => profiles.length < 2)
    expect(lone).toEqual([])

    // Running it again, with room to write, puts it right.
    const again = await send('POST', '/profiles/reseed-demo', { scope: 'profile', profile_id: low })
    const rows = (await db.getAll('transactions')) as Row[]
    const groups = new Map<string, number>()
    for (const row of rows) {
      if (typeof row.transfer_group_id !== 'string') continue
      groups.set(row.transfer_group_id, (groups.get(row.transfer_group_id) ?? 0) + 1)
    }
    expect(again.status).toBe(200)
    expect([...groups.values()].filter((n) => n < 2)).toEqual([])
    expect(await db.countFromIndex('transactions', 'by_profile', low)).toBeGreaterThan(500)
  }, 120_000)
})

describe('P5: a reset of one example months after the seed', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reports no changes the person did not make', async () => {
    const db = await getDB()
    for (const store of Array.from(db.objectStoreNames)) await db.clear(store as never)
    localStorage.clear()
    localStorage.setItem('finance_storage_mode', 'serverless')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-06-01T09:00:00.000Z'))
    await seedDemoProfiles()
    expect(await exampleEdits()).toEqual([])

    vi.setSystemTime(new Date('2026-12-19T09:00:00.000Z'))
    const mid = (await profilesByName()).get(MID)!.id as number
    expect(
      (await send('POST', '/profiles/reseed-demo', { scope: 'profile', profile_id: mid })).status
    ).toBe(200)
    // The strip's Refresh asks "Your changes to them go too: ..." from this list.
    expect(await exampleEdits()).toEqual([])
  }, 120_000)
})
