/**
 * The signed-in side of a backup, on a deployed site: the API has an address of its own, and the
 * page's address answers 404 for it. A restore, and moving data between this browser and the
 * account, asked the page's until 6.0.3, so neither ever worked there.
 *
 * Every value here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExportData } from '../../../types/storage'

const API = 'https://api.example.com'

const file = {
  version: '3.0.0',
  export_date: '2026-03-01T00:00:00.000Z',
  storage_mode: 'self-hosted',
  profiles: ['Home', 'Lake house'].map((name, i) => ({ id: 41 + i, name, created_at: '' })),
  categories: [],
  transactions: [],
  accounts: [],
  budgets: [],
  goals: [],
  loans: [],
  settings: {},
} as unknown as ExportData

const addressOf = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

const asked = () =>
  vi
    .mocked(globalThis.fetch)
    .mock.calls.map(([input, init]) => `${init?.method ?? 'GET'} ${addressOf(input)}`)

async function load(answer: (url: string, init?: RequestInit) => Promise<Response>) {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', API)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => answer(addressOf(input), init))
  )
  const factory = await import('../storageFactory')
  const { WriteUnconfirmedError } = await import('../../apiError')
  return { ...factory, WriteUnconfirmedError }
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('currentProfileId', '42')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
  localStorage.clear()
})

describe("the account's backup, where the API has its own address", () => {
  it('is restored to that address, with the session, and opens its first profile', async () => {
    const { getStorageAdapter } = await load(async () =>
      Response.json({ first_profile_id: 71, receipts_without_file: ['till.png'] })
    )
    const outcome = await (await getStorageAdapter()).importData(file)

    expect(asked()).toEqual([`POST ${API}/api/import`])
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(init?.credentials).toBe('include')
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
    expect(JSON.parse(init?.body as string)).toEqual(file)
    expect(outcome).toEqual({
      first_profile_id: 71,
      profiles_made_private: [],
      receipts_without_file: ['till.png'],
    })
    expect(localStorage.getItem('currentProfileId')).toBe('71')
  })

  it('is read from that address when the data moves to this browser', async () => {
    const { getStorageAdapter } = await load(async () => Response.json(file))
    expect(await (await getStorageAdapter()).exportData()).toEqual(file)
    expect(asked()).toEqual([`GET ${API}/api/export`])
    expect(vi.mocked(globalThis.fetch).mock.calls[0][1]?.credentials).toBe('include')
  })

  it('opens nothing when the answer is lost, and says it may still go through', async () => {
    const { getStorageAdapter, WriteUnconfirmedError } = await load(async () => {
      throw new TypeError('Failed to fetch')
    })
    const lost = await (await getStorageAdapter()).importData(file).catch((e: unknown) => e)
    expect(lost).toBeInstanceOf(WriteUnconfirmedError)
    expect(localStorage.getItem('currentProfileId')).toBe('42')
  })

  it('opens nothing when it is restored on the side the app is not on', async () => {
    const { getStorageAdapter } = await load(async () => Response.json({ first_profile_id: 71 }))
    const outcome = await (await getStorageAdapter()).importData(file, null)
    expect(outcome.first_profile_id).toBe(71)
    expect(localStorage.getItem('currentProfileId')).toBe('42')
  })

  // A 2xx is a restore that is done: only what it says is lost with the end of its answer.
  it('is restored when its answer is cut, and opens what the app finds', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { getStorageAdapter } = await load(
      async () =>
        new Response('{"profiles_restored":2,"first_prof', {
          headers: { 'content-type': 'application/json' },
        })
    )
    await expect((await getStorageAdapter()).importData(file)).resolves.toEqual({
      first_profile_id: undefined,
      profiles_made_private: [],
      receipts_without_file: [],
    })
    expect(localStorage.getItem('currentProfileId')).toBe('42')
  })

  it.each([
    ['the server broke off', 502],
    ['nobody knows who answered', 200],
  ])('may still go through when a page comes back: %s', async (_, status) => {
    const { getStorageAdapter, WriteUnconfirmedError } = await load(
      async () =>
        new Response('<!doctype html><title>Error</title>', {
          status,
          headers: { 'content-type': 'text/html' },
        })
    )
    const lost = await (await getStorageAdapter()).importData(file).catch((e: unknown) => e)
    expect(lost).toBeInstanceOf(WriteUnconfirmedError)
  })

  it("passes on the Worker's words when it fails, and when it refuses", async () => {
    const answers = [
      Response.json({ error: 'Receipt storage is unavailable' }, { status: 503 }),
      new Response('<title>Blocked</title>', {
        status: 403,
        headers: { 'content-type': 'text/html' },
      }),
    ]
    const { getStorageAdapter } = await load(async () => answers.shift()!)
    const adapter = await getStorageAdapter()
    await expect(adapter.importData(file)).rejects.toMatchObject({
      status: 503,
      message: 'Receipt storage is unavailable',
    })
    await expect(adapter.importData(file)).rejects.toMatchObject({ status: 403 })
  })

  it("passes on the Worker's words when there is nothing to back up", async () => {
    const { getStorageAdapter } = await load(async () =>
      Response.json({ error: 'There is nothing to back up yet' }, { status: 404 })
    )
    await expect((await getStorageAdapter()).exportData()).rejects.toMatchObject({
      status: 404,
      message: 'There is nothing to back up yet',
    })
  })
})
