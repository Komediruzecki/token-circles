import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDB, IndexedDBAdapter } from '../idb'
import { __resetMoveForTest, migrateData } from '../moveData'
import { getStorageMode, resetAdapter, setStorageMode } from '../storageFactory'
import type { ExportData } from '../../../types/storage'

const originalFetch = globalThis.fetch
const NOT_CONFIRMED =
  "Token Circles hasn't confirmed the copy, so the app stays here. Your account may have it already. You can try again: it replaces everything there once more."
const BEHIND =
  "Something was saved while your data was being copied, and the copy doesn't have it, so the app stays here."

function emptyBackup(profiles: ExportData['profiles']): ExportData {
  return {
    version: '3.0.0',
    export_date: '2026-07-23T00:00:00.000Z',
    storage_mode: 'self-hosted',
    profiles,
    categories: [],
    transactions: [],
    accounts: [],
    budgets: [],
    goals: [],
    loans: [],
    settings: { currency: 'EUR', primary_currency: 'EUR', theme: 'dark', language: 'en' },
  }
}

async function wipe(): Promise<void> {
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
}

/** Where the app would open next: the stored setting, which a page that closes now leaves. */
const nextOpensOn = () => localStorage.getItem('finance_storage_mode')
const names = async () =>
  ((await (await getDB()).getAll('profiles')) as { name: string }[]).map((p) => p.name)
const addressOf = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

beforeEach(async () => {
  localStorage.clear()
  resetAdapter()
  __resetMoveForTest(1)
  await wipe()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
  resetAdapter()
})

describe('storage-mode migration uses the complete backup contract', () => {
  it('exports every server profile before restoring into IndexedDB', async () => {
    setStorageMode('self-hosted')
    const profiles = [
      { id: 11, name: 'Home', created_at: '2026-01-01', updated_at: '2026-01-01' },
      { id: 22, name: 'Joint', created_at: '2026-01-02', updated_at: '2026-01-02' },
    ]
    // The Worker's backup holds every profile the account owns, whichever is open.
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (path === '/api/export') return Response.json(emptyBackup(profiles))
      throw new Error(`Unexpected request: ${path}`)
    })
    globalThis.fetch = fetchMock as typeof fetch

    await expect(migrateData('serverless')).resolves.toMatchObject({
      success: true,
      outcome: { profiles_made_private: [], receipts_without_file: [] },
    })
    expect(getStorageMode()).toBe('serverless')
    expect(await (await getDB()).getAll('profiles')).toHaveLength(2)
  })

  it('sends a v3 all-profile browser backup to the Worker restore endpoint', async () => {
    setStorageMode('serverless')
    localStorage.setItem('currentProfileId', '1')
    const db = await getDB()
    await db.add('profiles', { id: 1, name: 'Home', created_at: '2026-01-01' })
    await db.add('profiles', { id: 2, name: 'Joint', created_at: '2026-01-02' })

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      expect(path).toBe('/api/import')
      expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
      if (typeof init?.body !== 'string') throw new Error('Expected a JSON request body')
      const backup = JSON.parse(init.body) as ExportData
      expect(backup.version).toBe('3.0.0')
      expect(backup.profiles.map((profile) => profile.name)).toEqual(['Home', 'Joint'])
      return Response.json({
        profiles_restored: 2,
        first_profile_id: 77,
        profiles_made_private: ['Joint'],
        receipts_without_file: ['lamp.png'],
        accounts_relabelled: [{ name: 'Cash box', profile: 'Shared', from: 'EUR', to: 'USD' }],
      })
    })
    globalThis.fetch = fetchMock as typeof fetch

    // What the restore could not bring back comes out, for Settings to say (restoreNotice.ts).
    await expect(migrateData('self-hosted')).resolves.toEqual({
      success: true,
      outcome: {
        profile_ids: [77],
        profiles_made_private: ['Joint'],
        receipts_without_file: ['lamp.png'],
        accounts_relabelled: [{ name: 'Cash box', profile: 'Shared', from: 'EUR', to: 'USD' }],
      },
      profiles: [expect.objectContaining({ name: 'Home' }), expect.anything()],
    })
    expect(getStorageMode()).toBe('self-hosted')
    expect(localStorage.getItem('currentProfileId')).toBe('77')
    expect(localStorage.getItem('selectedProfileIds')).toBe('[77]')
  })

  it('reverts the mode and preserves browser data when server restore rejects the backup', async () => {
    setStorageMode('serverless')
    localStorage.setItem('currentProfileId', '1')
    const db = await getDB()
    await db.add('profiles', { id: 1, name: 'Home', created_at: '2026-01-01' })
    globalThis.fetch = vi.fn(async () =>
      Response.json({ error: 'Backup graph is invalid' }, { status: 422 })
    ) as typeof fetch

    const result = await migrateData('self-hosted')
    expect(result).toEqual({
      success: false,
      error: 'Nothing was moved. Backup graph is invalid',
    })
    expect(getStorageMode()).toBe('serverless')
    expect(await db.getAll('profiles')).toHaveLength(1)
  })
})

/**
 * The app switched to the other side first and copied afterwards until 6.0.3. A page that closed
 * in between, as a phone closes a tab, opened next on the other side, with nothing moved and
 * nothing said: on the account as it was, or on the examples of a browser never used before.
 */
describe('a move that breaks off leaves the app where the data is', () => {
  const account = emptyBackup([
    { id: 11, name: 'Home', created_at: '2026-01-01', updated_at: '2026-01-01' },
  ])

  it('to the account: it is still on the browser while the account works', async () => {
    setStorageMode('serverless')
    localStorage.setItem('currentProfileId', '1')
    await (await getDB()).add('profiles', { id: 1, name: 'Cabin', created_at: '2026-01-01' })
    const during: unknown[] = []
    globalThis.fetch = vi.fn(async () => {
      during.push(nextOpensOn(), localStorage.getItem('currentProfileId'))
      return Response.json({ profile_ids: [77] })
    }) as typeof fetch

    await expect(migrateData('self-hosted')).resolves.toMatchObject({ success: true })
    expect(during).toEqual(['serverless', '1'])
    expect(nextOpensOn()).toBe('self-hosted')
    expect(localStorage.getItem('currentProfileId')).toBe('77')
  })

  it('to the browser: it is still on the account until the copy is whole', async () => {
    setStorageMode('self-hosted')
    const during: unknown[] = []
    globalThis.fetch = vi.fn(async () => {
      during.push(nextOpensOn())
      return Response.json(account)
    }) as typeof fetch
    const browser = new IndexedDBAdapter()
    const restore = browser.importData.bind(browser)
    vi.spyOn(IndexedDBAdapter.prototype, 'importData').mockImplementation(async (...args) => {
      const outcome = await restore(...args)
      during.push(await names(), nextOpensOn())
      return outcome
    })

    await expect(migrateData('serverless')).resolves.toMatchObject({ success: true })
    expect(during).toEqual(['self-hosted', ['Home'], 'self-hosted', 'self-hosted'])
    expect(nextOpensOn()).toBe('serverless')
  })

  it("the account's answer is lost: it stays on the browser and says what it cannot know", async () => {
    setStorageMode('serverless')
    await (await getDB()).add('profiles', { id: 1, name: 'Cabin', created_at: '2026-01-01' })
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }) as typeof fetch

    await expect(migrateData('self-hosted')).resolves.toEqual({
      success: false,
      error: NOT_CONFIRMED,
    })
    expect(nextOpensOn()).toBe('serverless')
    expect(await names()).toEqual(['Cabin'])
  })

  it.each([
    [
      'the account cannot say whether it went through',
      () => Response.json({ error: 'It may have gone through all the same.' }, { status: 503 }),
    ],
    [
      'a page comes back instead of its answer',
      () => new Response('<html>', { status: 502, headers: { 'content-type': 'text/html' } }),
    ],
  ])('%s: neither does the message', async (_, answer) => {
    setStorageMode('serverless')
    localStorage.setItem('currentProfileId', '1')
    await (await getDB()).add('profiles', { id: 1, name: 'Cabin', created_at: '2026-01-01' })
    globalThis.fetch = vi.fn(async () => answer()) as typeof fetch

    await expect(migrateData('self-hosted')).resolves.toEqual({
      success: false,
      error: NOT_CONFIRMED,
    })
    expect(nextOpensOn()).toBe('serverless')
    expect(localStorage.getItem('currentProfileId')).toBe('1')
  })

  // The account holds everything by then. Called a failure, it said that nothing had moved.
  it("the account's answer is cut: the copy is there, and the app goes to it", async () => {
    setStorageMode('serverless')
    localStorage.setItem('currentProfileId', '1')
    await (await getDB()).add('profiles', { id: 1, name: 'Cabin', created_at: '2026-01-01' })
    globalThis.fetch = vi.fn(
      async () => new Response('{"profile_', { headers: { 'content-type': 'application/json' } })
    ) as typeof fetch

    await expect(migrateData('self-hosted')).resolves.toMatchObject({ success: true })
    expect(nextOpensOn()).toBe('self-hosted')
  })

  it("the account's data cannot be read: nothing was moved, for certain", async () => {
    setStorageMode('self-hosted')
    await (await getDB()).add('profiles', { id: 1, name: 'Cabin', created_at: '2026-01-01' })
    globalThis.fetch = vi.fn(async () => new Response('<html>', { status: 502 })) as typeof fetch

    await expect(migrateData('serverless')).resolves.toEqual({
      success: false,
      error: "Nothing was moved. Token Circles isn't answering right now. Try again in a moment.",
    })
    expect(nextOpensOn()).toBe('self-hosted')
    expect(await names()).toEqual(['Cabin'])
  })

  it('the browser refuses the copy: its own data is as it was, and the app stays', async () => {
    setStorageMode('self-hosted')
    await (await getDB()).add('profiles', { id: 1, name: 'Cabin', created_at: '2026-01-01' })
    const broken = {
      ...account,
      categories: [{ id: 5, profile_id: 99, name: 'Tools', type: 'expense' }],
    }
    globalThis.fetch = vi.fn(async () => Response.json(broken)) as typeof fetch

    await expect(migrateData('serverless')).resolves.toEqual({
      success: false,
      error: 'Nothing was moved. Try again.',
    })
    expect(nextOpensOn()).toBe('self-hosted')
    expect(await names()).toEqual(['Cabin'])
  })

  it('the browser is full: its own data is as it was, and the message says what to do', async () => {
    setStorageMode('self-hosted')
    await (await getDB()).add('profiles', { id: 1, name: 'Cabin', created_at: '2026-01-01' })
    globalThis.fetch = vi.fn(async () => Response.json(account)) as typeof fetch
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })

    await expect(migrateData('serverless')).resolves.toEqual({
      success: false,
      error:
        'Nothing was moved. This browser has no room left for your data. Free up some space on this device, then try again.',
    })
    vi.restoreAllMocks()
    expect(nextOpensOn()).toBe('self-hosted')
    expect(await names()).toEqual(['Cabin'])
  })

  it.each(['serverless', 'self-hosted'] as const)(
    'the data is on %s already: nothing is asked, and it is no success',
    async (mode) => {
      setStorageMode(mode)
      globalThis.fetch = vi.fn() as typeof fetch
      await expect(migrateData(mode)).resolves.toMatchObject({ success: false })
      expect(globalThis.fetch).not.toHaveBeenCalled()
    }
  )
})

/**
 * Another tab, or another device on the same account, can save an entry after the copy was taken.
 * It stayed behind on the side the app left, and the next move back deleted it, without a word.
 */
describe('something is saved on the side in use while it is copied', () => {
  const home = { id: 11, name: 'Home', created_at: '2026-01-01', updated_at: '2026-01-01' }
  const saves = (...rows: string[]) => ({
    ...emptyBackup([home]),
    people: rows.map((name, i) => ({ id: i + 1, profile_id: 11, name })),
  })

  it('in this browser: it goes along to the account', async () => {
    setStorageMode('serverless')
    localStorage.setItem('currentProfileId', '1')
    const db = await getDB()
    await db.add('profiles', { id: 1, name: 'Cabin', created_at: '2026-01-01' })
    const sent: string[][] = []
    const opened: (string | null)[] = []
    globalThis.fetch = vi.fn(async (_: RequestInfo | URL, init?: RequestInit) => {
      const file = JSON.parse(init!.body as string) as ExportData
      sent.push((file.people ?? []).map((person) => String((person as { name?: unknown }).name)))
      opened.push(localStorage.getItem('currentProfileId'))
      if (sent.length === 1) await db.add('people', { profile_id: 1, name: 'Ada', name_key: 'ada' })
      // The first copy took it from its household, so to the second one it was private already.
      return Response.json({
        profile_ids: [70 + sent.length],
        profiles_made_private: sent.length === 1 ? ['Cabin'] : [],
      })
    }) as typeof fetch

    await expect(migrateData('self-hosted')).resolves.toMatchObject({
      success: true,
      outcome: { profiles_made_private: ['Cabin'] },
    })
    expect(sent).toEqual([[], ['Ada']])
    // The app kept its own profile open until it moved, and then the last copy's.
    expect(opened).toEqual(['1', '1'])
    expect(localStorage.getItem('currentProfileId')).toBe('72')
    expect(nextOpensOn()).toBe('self-hosted')
  })

  it('in the account: it comes along to this browser', async () => {
    setStorageMode('self-hosted')
    localStorage.setItem('currentProfileId', '11')
    // Copied, read again, and then copied and read again once more.
    const answers = [saves(), saves('Ada'), saves('Ada'), saves('Ada')]
    globalThis.fetch = vi.fn(async () => Response.json(answers.shift())) as typeof fetch

    await expect(migrateData('serverless')).resolves.toMatchObject({ success: true })
    expect(answers).toEqual([])
    const kept = (await (await getDB()).getAll('people')) as { name: string }[]
    expect(kept.map((person) => person.name)).toEqual(['Ada'])
    expect(nextOpensOn()).toBe('serverless')
  })

  // The app does this by itself in its first seconds, and it made the move copy everything twice.
  it('by the app itself, its badges and tours: that is copied once', async () => {
    setStorageMode('self-hosted')
    const badge = (n: number) => ({ key: 'achievements', profile_id: 11, value: `{"v":${n}}` })
    const currency = { key: 'currency', profile_id: 11, value: 'EUR' }
    const language = { key: 'language', profile_id: 11, value: 'en' }
    let reads = 0
    globalThis.fetch = vi.fn(async () => {
      reads += 1
      return Response.json({
        ...saves('Ada'),
        export_date: `2026-07-23T00:00:0${reads}.000Z`,
        settings: { currency: 'EUR', achievements: `{"v":${reads}}` },
        // Stored again as it was, a setting goes to the end of the account's list.
        settingsRows: reads === 1 ? [currency, language] : [badge(reads), language, currency],
        userState: reads === 1 ? [] : [{ key: 'tours', value: '{}', updated_at: '' }],
      })
    }) as typeof fetch

    await expect(migrateData('serverless')).resolves.toMatchObject({ success: true })
    expect(reads).toBe(2)
  })

  it('a setting: it is copied again', async () => {
    setStorageMode('self-hosted')
    let reads = 0
    globalThis.fetch = vi.fn(async () => {
      reads += 1
      return Response.json({ ...saves(), settings: { currency: reads === 1 ? 'EUR' : 'CHF' } })
    }) as typeof fetch

    await expect(migrateData('serverless')).resolves.toMatchObject({ success: true })
    expect(reads).toBe(4)
  })

  it('every time: it gives up after two copies, stays, and says how to stop it', async () => {
    setStorageMode('self-hosted')
    localStorage.setItem('currentProfileId', '11')
    let reads = 0
    globalThis.fetch = vi.fn(async () => {
      reads += 1
      return Response.json(saves(...Array.from({ length: reads }, (__, i) => `Person ${i}`)))
    }) as typeof fetch

    await expect(migrateData('serverless')).resolves.toEqual({
      success: false,
      error: `${BEHIND} Close Token Circles in your other tabs and on your other devices, then try again.`,
    })
    expect(reads).toBe(4)
    expect(nextOpensOn()).toBe('self-hosted')
    expect(localStorage.getItem('currentProfileId')).toBe('11')

    // Tried again too soon: what this browser held is gone all the same.
    globalThis.fetch = vi.fn(async () =>
      Response.json({ error: 'Too many exports.' }, { status: 429 })
    ) as typeof fetch
    await expect(migrateData('serverless')).resolves.toEqual({
      success: false,
      error:
        'The app stays here, and this browser may have an earlier copy of your data. Too many exports.',
    })
  })

  it('and the second copy is refused: it stays, and does not say that nothing moved', async () => {
    setStorageMode('serverless')
    localStorage.setItem('currentProfileId', '1')
    const db = await getDB()
    await db.add('profiles', { id: 1, name: 'Cabin', created_at: '2026-01-01' })
    let copies = 0
    globalThis.fetch = vi.fn(async () => {
      copies += 1
      if (copies > 1) return Response.json({ error: 'Too many restores.' }, { status: 429 })
      await db.add('people', { profile_id: 1, name: 'Ada', name_key: 'ada' })
      return Response.json({ profile_ids: [71] })
    }) as typeof fetch

    await expect(migrateData('self-hosted')).resolves.toEqual({
      success: false,
      error: `${BEHIND} Too many restores.`,
    })
    expect(nextOpensOn()).toBe('serverless')
    expect(localStorage.getItem('currentProfileId')).toBe('1')

    // Tried again too soon: what the account held is gone all the same.
    await expect(migrateData('self-hosted')).resolves.toEqual({
      success: false,
      error:
        'The app stays here, and your account may have an earlier copy of your data. Too many restores.',
    })
  })

  it('or nobody can tell: it stays, and says so', async () => {
    setStorageMode('self-hosted')
    localStorage.setItem('currentProfileId', '11')
    let reads = 0
    globalThis.fetch = vi.fn(async () => {
      reads += 1
      if (reads > 1) throw new TypeError('Failed to fetch')
      return Response.json(saves())
    }) as typeof fetch

    const moved = await migrateData('serverless')
    expect(moved).toMatchObject({
      success: false,
      error: expect.stringMatching(
        /^Your data was copied, but Token Circles couldn't check that nothing is missing, so the app stays here\. /
      ),
    })
    expect(nextOpensOn()).toBe('self-hosted')
    expect(localStorage.getItem('currentProfileId')).toBe('11')
  })
})

describe('a shared profile that visits the browser', () => {
  it('goes back to the account shared with the same household, and is private here', async () => {
    setStorageMode('self-hosted')
    const shared = emptyBackup([
      {
        id: 11,
        name: 'Joint',
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
        visibility: 'household_shared',
        household_id: 9,
      },
      {
        id: 22,
        name: 'Mine',
        created_at: '2026-01-02',
        updated_at: '2026-01-02',
        visibility: 'private',
        household_id: null,
      },
    ])
    let sentBack: ExportData | undefined
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (addressOf(input) === '/api/export') return Response.json(shared)
      sentBack = JSON.parse(init!.body as string) as ExportData
      return Response.json({ profile_ids: [71, 72] })
    }) as typeof fetch

    await expect(migrateData('serverless')).resolves.toMatchObject({ success: true })
    // The browser has no households: nothing here takes the profile for a shared one.
    for (const profile of await (await getDB()).getAll('profiles')) {
      expect(Object.keys(profile as object)).not.toContain('visibility')
      expect(Object.keys(profile as object)).not.toContain('household_id')
    }

    await expect(migrateData('self-hosted')).resolves.toMatchObject({ success: true })
    expect(sentBack?.profiles.map((p) => [p.name, p.visibility, p.household_id])).toEqual([
      ['Joint', 'household_shared', 9],
      ['Mine', undefined, undefined],
    ])
    expect(JSON.stringify(sentBack?.profiles)).not.toContain('shared_in_account')
  })
})
