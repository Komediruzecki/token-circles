/**
 * The Danger Zone's Reseed Demo Data resets the example profiles and never a profile the person
 * made (maff's decision: "it deletes only that selected profile or all demo profiles, no user extra
 * profiles").
 *
 * - `{ scope: 'profile', profile_id }` starts that one example over; `{ scope: 'all' }` every
 *   example, and brings back the ones the person deleted.
 * - Every row of the person's profiles is the same afterwards, in every store.
 * - Every row of a reset example is gone, and fresh ones are there, on the same profile id.
 * - A profile the person made with an example's name is theirs; so is an example they renamed.
 * - The profile in use stays in use.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { exampleProfilesAmong } from '../exampleProfiles'
import { EXAMPLE_SEED_VERSION } from '../exampleSeed'
import { EXAMPLE_SEED_KEY, exampleResetPreview, getDB, seedDemoProfiles } from '../idb'
import { routeApiRequest } from '../localApiRouter'

type Row = Record<string, any>

const LOW = 'Example Low Income'
const MID = 'Example Mid Income'
const HIGH = 'Example High Income'

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  return routeApiRequest(`/api${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

async function profileIds(): Promise<Map<string, number>> {
  const db = await getDB()
  return new Map(((await db.getAll('profiles')) as Row[]).map((p) => [p.name, p.id]))
}

/** Every store's rows, by store, in key order. */
async function everything(): Promise<Record<string, Row[]>> {
  const db = await getDB()
  const out: Record<string, Row[]> = {}
  for (const store of Array.from(db.objectStoreNames)) {
    out[store] = (await db.getAll(store as never)) as Row[]
  }
  return out
}

/** The rows that belong to the profiles `ids`: by profile, by account, or by settings key. */
function rowsOf(all: Record<string, Row[]>, ids: ReadonlySet<number>): Record<string, Row[]> {
  const accounts = new Set(
    (all.accounts ?? []).filter((a) => ids.has(a.profile_id)).map((a) => a.id as number)
  )
  const keyOfProfile = (key: string) => {
    const match = /[:_](\d+)$/.exec(key)
    return match ? Number(match[1]) : null
  }
  const out: Record<string, Row[]> = {}
  for (const [store, rows] of Object.entries(all)) {
    if (store === 'logs') continue
    out[store] = rows.filter((row) => {
      if (store === 'profiles') return ids.has(row.id)
      if (store === 'settings') {
        const owner = keyOfProfile(String(row.key))
        return owner !== null && ids.has(owner)
      }
      if (store === 'balanceHistory') return accounts.has(row.account_id)
      return ids.has(row.profile_id)
    })
  }
  return out
}

/** The ids of every row of the profiles `ids`, by store. */
function rowIdsOf(all: Record<string, Row[]>, ids: ReadonlySet<number>): Map<string, Set<unknown>> {
  const rows = rowsOf(all, ids)
  return new Map(
    Object.entries(rows)
      .filter(([store]) => store !== 'profiles' && store !== 'settings')
      .map(([store, list]) => [store, new Set(list.map((r) => r.id))])
  )
}

/**
 * A profile the person made, with a row in every store a profile has rows in, a settings row of
 * each per-profile kind, and a localStorage key. Every value is invented.
 */
async function ownProfile(name = 'Our flat'): Promise<number> {
  const created = await call('POST', '/profiles', { name })
  expect(created.status).toBe(201)
  const id = ((await created.json()) as Row).id as number
  const db = await getDB()
  let n = 0
  for (const store of Array.from(db.objectStoreNames)) {
    if (store === 'profiles' || store === 'settings' || store === 'logs') continue
    if (store === 'balanceHistory') continue
    const indexes = Array.from(db.transaction(store as never).store.indexNames)
    if (!indexes.includes('by_profile')) continue
    n += 1
    await db.add(
      store as never,
      {
        profile_id: id,
        name: `${store} of ${name}`,
        name_key: `${store}-${n}`,
        description: `Invented row ${n}`,
        pair_key: `pair-${n}`,
        sheet_id: `sheet-${n}`,
        tab: `tab-${n}`,
        account_id: 900_000 + n,
        as_of_date: '2026-03-01',
        bill_id: 800_000 + n,
        occurrence: '2026-03-01',
        // The key a deleted row left (KEY_TOMBSTONES_STORE), and a row's own key elsewhere.
        client_key: `invented-key-${n}`,
        transaction_id: 700_000 + n,
        amount: 12.5,
        type: 'expense',
        date: '2026-03-02',
        created_at: '2026-03-02T10:00:00.000Z',
      } as never
    )
  }
  const [account] = (await db.getAllFromIndex('accounts', 'by_profile', id)) as Row[]
  await db.add('balanceHistory', { account_id: account!.id, balance: 40, date: '2026-03-02' })
  for (const key of [
    `retirement_settings:${id}`,
    `achievements:${id}`,
    `guidance:${id}`,
    `__bank_import_rules__:${id}`,
    `emergency_fund_config_${id}`,
  ]) {
    await db.put('settings', { key, value: { invented: key } })
  }
  localStorage.setItem(`lastAccountId:${id}`, String(account!.id))
  return id
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store as never)
  await seedDemoProfiles()
}, 120_000)

describe('which profiles are examples', () => {
  const p = (id: number, name: string, example_tier?: string) => ({ id, name, example_tier })

  it('takes a marked profile with its tier name, and no other once one is marked', () => {
    expect(
      exampleProfilesAmong([
        p(1, LOW, 'low'),
        p(2, MID, 'mid'),
        p(3, 'Our budget', 'high'), // renamed
        p(4, HIGH), // made by the person
        p(5, MID, 'high'), // renamed to another tier's name
      ]).map((e) => [e.id, e.tier])
    ).toEqual([
      [1, 'low'],
      [2, 'mid'],
    ])
  })

  it('takes unmarked ones only when made in one seed run, in tier order', () => {
    const at = (seconds: number) => new Date(Date.UTC(2026, 5, 1, 9, 0, seconds)).toISOString()
    const u = (id: number, name: string, created_at?: string) => ({ id, name, created_at })
    // One run: ids renumbered by a restore, made a second or two apart.
    expect(
      exampleProfilesAmong([u(9, LOW, at(0)), u(4, MID, at(2)), u(7, HIGH, at(3))]).map((e) => e.id)
    ).toEqual([4, 7, 9])
    // Mid deleted: Low and High still make one run, two steps apart.
    expect(exampleProfilesAmong([u(1, LOW, at(0)), u(3, HIGH, at(50))]).map((e) => e.id)).toEqual([
      1, 3,
    ])
    // The person made "Example High Income" a day later, next to the seeded Mid: it is theirs.
    const nextDay = new Date(Date.UTC(2026, 5, 2, 9)).toISOString()
    expect(
      exampleProfilesAmong([u(1, LOW, at(0)), u(2, MID, at(1)), u(4, HIGH, nextDay)]).map(
        (e) => e.id
      )
    ).toEqual([1, 2])
    // Out of tier order, a lone one, or one with no time: the person's.
    expect(exampleProfilesAmong([u(1, LOW, at(30)), u(2, MID, at(0))])).toEqual([])
    expect(exampleProfilesAmong([u(2, MID, at(0)), u(5, 'Our flat', at(1))])).toEqual([])
    expect(exampleProfilesAmong([u(1, LOW), u(2, MID), u(3, HIGH)])).toEqual([])
  })

  it('marks the profiles the seed makes', async () => {
    const db = await getDB()
    const rows = (await db.getAll('profiles')) as Row[]
    expect(rows.map((r) => [r.name, r.example_tier])).toEqual([
      [LOW, 'low'],
      [MID, 'mid'],
      [HIGH, 'high'],
    ])
  })
})

describe('reseed one example profile', () => {
  it("replaces that profile's rows and leaves the person's profile and the other examples", async () => {
    const own = await ownProfile()
    const ids = await profileIds()
    const mid = ids.get(MID)!
    const low = ids.get(LOW)!
    const high = ids.get(HIGH)!
    localStorage.setItem(`lastAccountId:${mid}`, '1')
    const before = await everything()
    const filled = Object.entries(rowsOf(before, new Set([own])))
      .filter(([, rows]) => rows.length > 0)
      .map(([store]) => store)
    // The person's profile has rows in every store but the log, which no profile owns.
    expect(filled.sort()).toEqual(
      Object.keys(before)
        .filter((store) => store !== 'logs')
        .sort()
    )

    const reply = await call('POST', '/profiles/reseed-demo', { scope: 'profile', profile_id: mid })
    expect(reply.status).toBe(200)

    const after = await everything()
    expect(rowsOf(after, new Set([own]))).toEqual(rowsOf(before, new Set([own])))
    expect(rowsOf(after, new Set([high]))).toEqual(rowsOf(before, new Set([high])))
    expect(await profileIds()).toEqual(ids)

    // Not one of Mid's old rows is left, and it has a fresh set.
    for (const [store, old] of rowIdsOf(before, new Set([mid]))) {
      const still = rowsOf(after, new Set([mid]))[store]!.filter((r) => old.has(r.id))
      expect(still, store).toEqual([])
    }
    const midRows = rowsOf(after, new Set([mid]))
    expect(midRows.transactions!.length).toBeGreaterThan(1000)
    expect(midRows.accounts!.length).toBeGreaterThan(0)
    expect(midRows.people!.length).toBeGreaterThan(0)
    expect(localStorage.getItem(`lastAccountId:${mid}`)).toBeNull()
    expect(localStorage.getItem(`lastAccountId:${own}`)).not.toBeNull()

    // Low keeps its rows, but for its halves of the transfers with Mid, made again with Mid's.
    const group = (r: Row) => (typeof r.transfer_group_id === 'string' ? r.transfer_group_id : null)
    const lowBefore = rowsOf(before, new Set([low]))
    const lowAfter = rowsOf(after, new Set([low]))
    const plain = (rows: Row[]) => rows.filter((r) => group(r) === null)
    expect(plain(lowAfter.transactions!)).toEqual(plain(lowBefore.transactions!))
    const halves = lowAfter.transactions!.filter((r) => group(r) !== null)
    expect(halves).toHaveLength(lowBefore.transactions!.filter((r) => group(r) !== null).length)
    const midGroups = new Set(midRows.transactions!.map(group).filter(Boolean))
    for (const half of halves) expect(midGroups.has(group(half))).toBe(true)
    // Its balances still add up to the same today.
    expect(lowAfter.accounts!.map((a) => a.balance)).toEqual(
      lowBefore.accounts!.map((a) => a.balance)
    )
  }, 120_000)

  it("refuses the person's own profile and changes nothing", async () => {
    const own = await ownProfile()
    const before = await everything()

    const reply = await call('POST', '/profiles/reseed-demo', { scope: 'profile', profile_id: own })
    expect(reply.status).toBe(400)
    expect(((await reply.json()) as Row).fields).toHaveProperty('profile_id')
    expect(await everything()).toEqual(before)
  }, 120_000)

  it('keeps the example in use, on its fresh copy', async () => {
    const ids = await profileIds()
    const mid = ids.get(MID)!
    localStorage.setItem('currentProfileId', String(mid))
    localStorage.setItem('selectedProfileIds', JSON.stringify([ids.get(LOW), mid]))

    await call('POST', '/profiles/reseed-demo', { scope: 'profile', profile_id: mid })

    expect(localStorage.getItem('currentProfileId')).toBe(String(mid))
    expect(JSON.parse(localStorage.getItem('selectedProfileIds')!)).toEqual([ids.get(LOW), mid])
    const db = await getDB()
    expect(await db.countFromIndex('transactions', 'by_profile', mid)).toBeGreaterThan(1000)
  }, 120_000)
})

describe('reseed all example profiles', () => {
  it("replaces every example's rows and leaves the person's profile as it is", async () => {
    const own = await ownProfile()
    localStorage.setItem('currentProfileId', String(own))
    const ids = await profileIds()
    const examples = new Set([ids.get(LOW)!, ids.get(MID)!, ids.get(HIGH)!])
    const db = await getDB()
    await db.put('settings', {
      key: EXAMPLE_SEED_KEY,
      value: { version: EXAMPLE_SEED_VERSION - 1, seeded_at: '2026-01-01T00:00:00.000Z' },
    })
    const before = await everything()

    const reply = await call('POST', '/profiles/reseed-demo', { scope: 'all' })
    expect(reply.status).toBe(200)

    const after = await everything()
    expect(rowsOf(after, new Set([own]))).toEqual(rowsOf(before, new Set([own])))
    expect(await profileIds()).toEqual(ids)
    expect(localStorage.getItem('currentProfileId')).toBe(String(own))
    for (const [store, old] of rowIdsOf(before, examples)) {
      const still = rowsOf(after, examples)[store]!.filter((r) => old.has(r.id))
      expect(still, store).toEqual([])
    }
    for (const id of examples) {
      expect(await db.countFromIndex('transactions', 'by_profile', id)).toBeGreaterThan(500)
    }
    const record = (await db.get('settings', EXAMPLE_SEED_KEY)) as Row
    expect(record.value.version).toBe(EXAMPLE_SEED_VERSION)
  }, 120_000)

  it('is what a request with no body does', async () => {
    const own = await ownProfile()
    const before = await everything()
    expect((await call('POST', '/profiles/reseed-demo')).status).toBe(200)
    expect(rowsOf(await everything(), new Set([own]))).toEqual(rowsOf(before, new Set([own])))
    expect([...(await profileIds()).keys()].sort()).toEqual([HIGH, LOW, MID, 'Our flat'])
  }, 120_000)

  it('brings back an example the person deleted', async () => {
    const ids = await profileIds()
    expect((await call('DELETE', `/profiles/${ids.get(HIGH)}`)).status).toBe(200)

    const reply = await call('POST', '/profiles/reseed-demo', { scope: 'all' })
    expect(((await reply.json()) as Row).restored).toHaveLength(1)

    const db = await getDB()
    const rows = (await db.getAll('profiles')) as Row[]
    const high = rows.find((r) => r.name === HIGH)!
    expect(high.example_tier).toBe('high')
    expect(high.id).not.toBe(ids.get(HIGH))
    expect(await db.countFromIndex('transactions', 'by_profile', high.id)).toBeGreaterThan(500)
  }, 120_000)

  it('never deletes a profile the person named after an example, and adds none with its name', async () => {
    const ids = await profileIds()
    expect((await call('DELETE', `/profiles/${ids.get(MID)}`)).status).toBe(200)
    const theirs = await ownProfile(MID)
    const before = await everything()

    await call('POST', '/profiles/reseed-demo', { scope: 'all' })

    const after = await everything()
    expect(rowsOf(after, new Set([theirs]))).toEqual(rowsOf(before, new Set([theirs])))
    const names = ((after.profiles ?? []) as Row[]).map((p) => p.name)
    expect(names.filter((n) => n === MID)).toHaveLength(1)
    expect(
      (await call('POST', '/profiles/reseed-demo', { scope: 'profile', profile_id: theirs })).status
    ).toBe(400)
  }, 120_000)

  it('keeps an example the person renamed as theirs, and brings a fresh one back', async () => {
    const ids = await profileIds()
    const low = ids.get(LOW)!
    expect((await call('PUT', `/profiles/${low}`, { name: 'Our budget' })).status).toBe(200)
    const before = await everything()

    await call('POST', '/profiles/reseed-demo', { scope: 'all' })

    const after = await everything()
    // The renamed profile's own rows are as they were. Its halves of the transfers with Mid
    // become ordinary rows, as a profile delete leaves them, since Mid's halves went.
    const strip = (rows: Record<string, Row[]>) => ({
      ...rows,
      transactions: rows.transactions!.map(
        ({ transfer_group_id: _group, transfer_role: _role, ...r }) => r
      ),
    })
    expect(strip(rowsOf(after, new Set([low])))).toEqual(strip(rowsOf(before, new Set([low]))))
    const fresh = ((after.profiles ?? []) as Row[]).find((p) => p.name === LOW)!
    expect(fresh.id).not.toBe(low)
    expect(fresh.example_tier).toBe('low')
  }, 120_000)
})

describe("rows the person's profile shares with an example", () => {
  it('keeps their person linked to it, and turns their half of a transfer into a plain row', async () => {
    const own = await ownProfile()
    const mid = (await profileIds()).get(MID)!
    const db = await getDB()
    const friend = (await db.add('people', {
      profile_id: own,
      name: 'Invented Friend',
      name_key: 'invented friend',
      note: '',
      linked_profile_id: mid,
    })) as number
    const half = {
      profile_id: own,
      description: 'Invented shared transfer',
      amount: 25,
      type: 'income',
      date: '2026-03-04',
      transfer_group_id: 'invented-group',
      transfer_role: 'borrowed',
    }
    const ownHalf = (await db.add('transactions', half)) as number
    await db.add('transactions', {
      ...half,
      profile_id: mid,
      type: 'expense',
    })

    await call('POST', '/profiles/reseed-demo', { scope: 'profile', profile_id: mid })

    expect(await db.get('people', friend)).toMatchObject({ linked_profile_id: mid })
    expect(await db.get('transactions', ownHalf)).toEqual({
      ...half,
      id: ownHalf,
      transfer_group_id: null,
      transfer_role: null,
    })
  }, 120_000)
})

describe('a browser seeded before the mark', () => {
  it('resets the examples it can confirm and marks them, and keeps a lone one', async () => {
    const db = await getDB()
    const ids = await profileIds()
    for (const row of (await db.getAll('profiles')) as Row[]) {
      const { example_tier: _mark, ...unmarked } = row
      await db.put('profiles', unmarked)
    }
    expect((await call('DELETE', `/profiles/${ids.get(HIGH)}`)).status).toBe(200)
    const theirs = await ownProfile(HIGH)
    // Made by hand, a day after the seed.
    await db.put('profiles', {
      ...((await db.get('profiles', theirs)) as Row),
      created_at: new Date(Date.now() + 86_400_000).toISOString(),
    })
    const before = await everything()

    await call('POST', '/profiles/reseed-demo', { scope: 'all' })

    const after = await everything()
    expect(rowsOf(after, new Set([theirs]))).toEqual(rowsOf(before, new Set([theirs])))
    const marks = new Map(((after.profiles ?? []) as Row[]).map((p) => [p.id, p.example_tier]))
    expect(marks.get(ids.get(LOW)!)).toBe('low')
    expect(marks.get(ids.get(MID)!)).toBe('mid')
    expect(marks.get(theirs)).toBeUndefined()
    const lowOld = rowIdsOf(before, new Set([ids.get(LOW)!])).get('transactions')!
    expect(
      rowsOf(after, new Set([ids.get(LOW)!])).transactions!.filter((r) => lowOld.has(r.id))
    ).toEqual([])
  }, 120_000)
})

describe('a second example of a tier', () => {
  /** A second set, as two tabs seeding at once could make before the claim. */
  async function secondSet(): Promise<number[]> {
    const db = await getDB()
    const ids: number[] = []
    for (const [name, tier] of [
      [LOW, 'low'],
      [MID, 'mid'],
      [HIGH, 'high'],
    ] as const) {
      ids.push(
        (await db.add('profiles', {
          name,
          created_at: '2026-06-01T00:00:00.000Z',
          example_tier: tier,
        })) as number
      )
    }
    return ids
  }

  it('is listed with when it was made and its rows, and "All" deletes it', async () => {
    const first = await profileIds()
    const second = await secondSet()
    const preview = await exampleResetPreview()
    expect(preview.duplicates.map((p) => p.id)).toEqual(second)
    const mid = preview.examples.find((p) => p.id === first.get(MID))!
    expect(mid.created_at).toEqual(expect.any(String))
    expect(mid.transaction_count).toBeGreaterThan(1000)

    localStorage.setItem('currentProfileId', String(second[1]))
    localStorage.setItem('selectedProfileIds', JSON.stringify([second[1], first.get(LOW)]))
    const reply = await call('POST', '/profiles/reseed-demo', { scope: 'all' })
    expect(((await reply.json()) as Row).removed).toEqual(second)

    const db = await getDB()
    for (const id of second) expect(await db.get('profiles', id)).toBeUndefined()
    // What named a deleted copy names the first of its tier, as a profile delete moves them.
    expect(localStorage.getItem('currentProfileId')).toBe(String(first.get(MID)))
    expect(JSON.parse(localStorage.getItem('selectedProfileIds')!)).toEqual([
      first.get(MID),
      first.get(LOW),
    ])
  }, 120_000)
})

describe('a reset with nothing to do', () => {
  it('changes nothing, tells no tab, and says so', async () => {
    const db = await getDB()
    // Every example deleted, and the person has profiles with all three names.
    for (const id of (await profileIds()).values()) await db.delete('profiles', id)
    // Made by hand, days apart, so no seed run.
    for (const [day, name] of [LOW, MID, HIGH].entries()) {
      await db.add('profiles', { name, created_at: `2026-03-0${day + 1}T10:00:00.000Z` })
    }
    const heard: unknown[] = []
    const otherTab = new BroadcastChannel('tc-local-examples-reset')
    otherTab.onmessage = (event) => {
      heard.push(event.data)
    }
    const before = await everything()

    const reply = await call('POST', '/profiles/reseed-demo', { scope: 'all' })
    await new Promise((r) => setTimeout(r, 50))
    otherTab.close()

    expect(await reply.json()).toMatchObject({ message: 'Nothing to reset', reset: [] })
    expect(await everything()).toEqual(before)
    expect(heard).toEqual([])
  }, 120_000)
})
