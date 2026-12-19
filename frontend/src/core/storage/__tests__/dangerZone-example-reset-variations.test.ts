/**
 * Reseed Demo Data, the second review of #893: variations of the first round's cases.
 *
 * - V1: a browser seeded before the mark, restored from its backup, keeps the person's profile.
 * - V2: the seed-run rule's boundary: 50 s per tier step is one run, 70 s is not (SEED_RUN_GAP_MS).
 * - V3: two example sets reset one profile at a time end with one set of transfers each.
 * - V4: a reset that fails at any step leaves everything as it was.
 * - V5: a reset of Low months after the seed lists no changes on Mid.
 *
 * Every value is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { planExampleProfiles } from '../exampleSeed'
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

async function profileRows(): Promise<Row[]> {
  return (await (await getDB()).getAll('profiles')) as Row[]
}

/** Every store's rows, by store. */
async function everything(): Promise<Record<string, Row[]>> {
  const db = await getDB()
  const out: Record<string, Row[]> = {}
  for (const store of Array.from(db.objectStoreNames)) {
    out[store] = (await db.getAll(store as never)) as Row[]
  }
  return out
}

function localStorageCopy(): Record<string, string> {
  const out: Record<string, string> = {}
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!
    out[key] = localStorage.getItem(key)!
  }
  return out
}

/** A browser seeded before the mark: the profiles as `layout` says, unmarked, with no rows. */
async function unmarkedProfiles(
  layout: Array<[name: string, createdAt: string]>
): Promise<number[]> {
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store as never)
  const ids: number[] = []
  for (const [name, created_at] of layout) {
    ids.push((await db.add('profiles', { name, created_at })) as number)
  }
  return ids
}

/** Strips the mark from every profile and dates them as one seed run would have. */
async function asSeededBeforeTheMark(times: Record<string, string>): Promise<void> {
  const db = await getDB()
  for (const row of await profileRows()) {
    const { example_tier: _mark, ...unmarked } = row
    await db.put('profiles', { ...unmarked, created_at: times[row.name] ?? row.created_at })
  }
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store as never)
  await seedDemoProfiles()
}, 120_000)

describe('V1: a prod browser (no mark) restored from its backup', () => {
  it("keeps the person's own profile named after an example", async () => {
    await asSeededBeforeTheMark({
      [LOW]: '2026-07-20T10:00:00.000Z',
      [MID]: '2026-07-20T10:00:00.004Z',
      [HIGH]: '2026-07-20T10:00:00.008Z',
    })
    const high = (await profileRows()).find((p) => p.name === HIGH)!
    expect((await send('DELETE', `/profiles/${high.id}`)).status).toBe(200)
    const made = await send('POST', '/profiles', { name: HIGH })
    expect(made.status).toBe(201)
    const account = await send(
      'POST',
      '/accounts',
      { name: 'Invented giro', type: 'giro', currency: 'EUR', balance: 80 },
      made.body.id
    )
    expect(account.status).toBe(201)
    const adapter = new IndexedDBAdapter()
    await adapter.importData(JSON.parse(JSON.stringify(await adapter.exportData())))

    const theirs = (await profileRows()).find((p) => p.name === HIGH)!
    const db = await getDB()
    const before = await db.getAllFromIndex('accounts', 'by_profile', theirs.id)
    expect((await send('POST', '/profiles/reseed-demo', { scope: 'all' })).status).toBe(200)
    expect(await db.getAllFromIndex('accounts', 'by_profile', theirs.id)).toEqual(before)
  }, 120_000)
})

describe('V2: a prod browser seeded by the per-row seed (12 May to 15 Jul 2026)', () => {
  // That seed wrote about 2,900 rows, one IndexedDB transaction each, between one profile and the
  // next: the gap is however long that took on the device.
  it('recognises a run 50 s per profile apart', async () => {
    await unmarkedProfiles([
      [LOW, '2026-06-01T10:00:00.000Z'],
      [MID, '2026-06-01T10:00:50.000Z'],
      [HIGH, '2026-06-01T10:01:40.000Z'],
    ])
    expect((await exampleResetPreview()).examples.map((p) => p.name)).toEqual([LOW, MID, HIGH])
  })

  // Past the gap, a run cannot be told from profiles the person made one by one, so they are the
  // person's: kept, and "All" adds no example with their names (exampleProfiles.ts).
  it("keeps a run 70 s per profile apart as the person's profiles", async () => {
    await unmarkedProfiles([
      [LOW, '2026-06-01T10:00:00.000Z'],
      [MID, '2026-06-01T10:01:10.000Z'],
      [HIGH, '2026-06-01T10:02:20.000Z'],
    ])
    const preview = await exampleResetPreview()
    expect(preview.examples).toEqual([])
    expect(preview.own.map((p) => p.name)).toEqual([LOW, MID, HIGH])
    expect(preview.blocked).toEqual([LOW, MID, HIGH])
  })
})

describe('V3: a browser with two example sets (the old two-tab race), reset one profile at a time', () => {
  it('leaves Example Low Income with one set of household transfers', async () => {
    // Two tabs seeding at once, interleaved, a second apart: both sets are one run each.
    const [low1, , mid1, mid2] = await unmarkedProfiles([
      [LOW, '2026-06-01T10:00:00.000Z'],
      [LOW, '2026-06-01T10:00:01.000Z'],
      [MID, '2026-06-01T10:00:02.000Z'],
      [MID, '2026-06-01T10:00:03.000Z'],
      [HIGH, '2026-06-01T10:00:04.000Z'],
      [HIGH, '2026-06-01T10:00:05.000Z'],
    ])
    const db = await getDB()
    const halvesOf = async (id: number) =>
      ((await db.getAllFromIndex('transactions', 'by_profile', id)) as Row[]).filter(
        (r) => typeof r.transfer_group_id === 'string'
      ).length
    // The person resets Example Low Income, then each Example Mid Income ("Only ...").
    for (const id of [low1!, mid2!, mid1!]) {
      const reply = await send('POST', '/profiles/reseed-demo', {
        scope: 'profile',
        profile_id: id,
      })
      expect(reply.status, JSON.stringify(reply.body)).toBe(200)
    }
    expect(await halvesOf(low1!)).toBe(4)
    expect(await halvesOf(mid1!)).toBe(4)
    expect(await halvesOf(mid2!)).toBe(4)

    // Resetting Low again leaves each Mid its one set, and every half has its other half.
    expect(
      (await send('POST', '/profiles/reseed-demo', { scope: 'profile', profile_id: low1 })).status
    ).toBe(200)
    for (const id of [low1!, mid1!, mid2!]) expect(await halvesOf(id)).toBe(4)
    const groups = new Map<string, number>()
    for (const row of (await db.getAll('transactions')) as Row[]) {
      if (typeof row.transfer_group_id !== 'string') continue
      groups.set(row.transfer_group_id, (groups.get(row.transfer_group_id) ?? 0) + 1)
    }
    expect([...groups.values()].filter((n) => n !== 2)).toEqual([])
    // Low's balances are the plan's, each counting one set.
    const plan = planExampleProfiles(new Date()).find((p) => p.tier === 'low')!
    const accounts = (await db.getAllFromIndex('accounts', 'by_profile', low1!)) as Row[]
    for (const planned of plan.accounts) {
      expect(accounts.find((a) => a.name === planned.name)?.balance, planned.name).toBeCloseTo(
        planned.balance,
        2
      )
    }
  }, 120_000)
})

describe('V4: a reset that fails at another point leaves everything as it was', () => {
  const proto = (globalThis as any).IDBObjectStore.prototype
  const real = { add: proto.add, put: proto.put, delete: proto.delete }
  afterEach(() => {
    Object.assign(proto, real)
  })

  /** Throws on the `nth` call of `method` on `store`, as a full disk can. */
  function failOn(method: 'add' | 'put' | 'delete', store: string, nth: number) {
    let calls = 0
    proto[method] = function (this: any, ...args: unknown[]) {
      if (this.name === store && ++calls === nth) {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      }
      return real[method].apply(this, args)
    }
  }

  const cases: Array<
    [
      label: string,
      method: 'add' | 'put' | 'delete',
      store: string,
      nth: number,
      scope: 'all' | 'mid',
      setup?: 'unmarked' | 'duplicate',
    ]
  > = [
    ['marking a pre-mark example', 'put', 'profiles', 2, 'all', 'unmarked'],
    ['deleting the old rows', 'delete', 'transactions', 500, 'mid'],
    ['writing a fresh account', 'add', 'accounts', 2, 'mid'],
    ['writing the seed record', 'put', 'settings', 7, 'all'],
    ['deleting a second copy', 'delete', 'profiles', 1, 'all', 'duplicate'],
  ]
  for (const [label, method, store, nth, scope, setup] of cases) {
    it(`when ${label}`, async () => {
      const db = await getDB()
      if (setup === 'unmarked') {
        await asSeededBeforeTheMark({
          [LOW]: '2026-07-20T10:00:00.000Z',
          [MID]: '2026-07-20T10:00:00.004Z',
          [HIGH]: '2026-07-20T10:00:00.008Z',
        })
      }
      if (setup === 'duplicate') {
        const {
          example_tier: _m,
          id: _id,
          ...mid
        } = (await profileRows()).find((p) => p.name === MID)!
        await asSeededBeforeTheMark({
          [LOW]: '2026-07-20T10:00:00.000Z',
          [MID]: '2026-07-20T10:00:00.004Z',
          [HIGH]: '2026-07-20T10:00:00.008Z',
        })
        await db.add('profiles', { ...mid, created_at: '2026-07-20T10:00:00.005Z' })
      }
      const mid = (await profileRows()).find((p) => p.name === MID)!.id as number
      localStorage.setItem(`lastAccountId:${mid}`, '7')
      localStorage.setItem('currentProfileId', String(mid))
      const before = await everything()
      const storageBefore = localStorageCopy()

      failOn(method, store, nth)
      const reply = await send(
        'POST',
        '/profiles/reseed-demo',
        scope === 'all' ? { scope: 'all' } : { scope: 'profile', profile_id: mid }
      )
      Object.assign(proto, real)

      expect(reply.status).toBe(500)
      expect(localStorageCopy()).toEqual(storageBefore)
      const after = await everything()
      for (const name of Object.keys(before)) {
        expect(after[name]!.length, `${name} rows`).toBe(before[name]!.length)
      }
      expect(after).toEqual(before)
    }, 120_000)
  }
})

describe('V5: P5 the other way round', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('a reset of Example Low Income months later lists no changes on Example Mid Income', async () => {
    const db = await getDB()
    for (const store of Array.from(db.objectStoreNames)) await db.clear(store as never)
    localStorage.clear()
    localStorage.setItem('finance_storage_mode', 'serverless')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-06-01T09:00:00.000Z'))
    await seedDemoProfiles()
    vi.setSystemTime(new Date('2026-12-19T09:00:00.000Z'))
    const low = (await profileRows()).find((p) => p.name === LOW)!.id as number
    expect(
      (await send('POST', '/profiles/reseed-demo', { scope: 'profile', profile_id: low })).status
    ).toBe(200)
    expect(await exampleEdits()).toEqual([])
  }, 120_000)
})
