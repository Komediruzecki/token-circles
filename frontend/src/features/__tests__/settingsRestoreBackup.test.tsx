/**
 * Settings, Data, Backup: a backup that is not restored says why in words a person can act on.
 *
 * The question that asked for it holds the page until the restore is over, and says it there: the
 * Worker's refusal as it is (the cloud adapter throws it as an ApiError), and anything else as what
 * to check (core/storage/restoreFailure.ts). When nobody can tell whether the account took it, the
 * page starts again on what the account holds.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../core/apiError'
import { setCurrentProfile } from '../../core/appStore'
import { acceptConfirm, confirmRequests, resolveConfirm } from '../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { reloadPage } from '../../core/reloadPage'
import { keepRestoreNotice, takeRestoreNotice } from '../../core/restoreNotice'
import { setSettingsTab } from '../../core/settingsStore'
import { getDB, IndexedDBAdapter } from '../../core/storage/idb'
import { getStorageAdapter, resetAdapter } from '../../core/storage/storageFactory'
import { removeToast, toasts } from '../../core/toastStore'

const RESTORE_FAILED =
  "Couldn't restore that backup. Check it's a backup file Token Circles saved. Your data is as it was."

/** The page goes when it reloads: jsdom's cannot, and the question would hold it for ten seconds. */
vi.mock('../../core/reloadPage', () => ({ reloadPage: vi.fn(async () => undefined) }))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../Settings'), import('../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  resetAdapter()
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  for (const toast of toasts()) removeToast(toast.id)
  vi.mocked(reloadPage).mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  for (const request of confirmRequests()) resolveConfirm(request.id, false)
  dispose?.()
  dispose = undefined
  host.remove()
  resetAdapter()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** What the question says went wrong. */
const failure = () => confirmRequests()[0]?.error

/** Picks a backup holding `data` on Settings, Data, and says yes to restoring it. */
async function restore(data: unknown) {
  setSettingsTab('data')
  const { default: Settings } = await import('../Settings')
  dispose = render(() => <Settings />, host)
  const input = await vi.waitFor(() => {
    const found = host.querySelector<HTMLInputElement>('input[type="file"][accept*="json"]')
    expect(found).not.toBeNull()
    return found!
  })
  const file = new File([JSON.stringify(data)], 'backup.json', { type: 'application/json' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))

  const request = await vi.waitFor(() => {
    const [open] = confirmRequests()
    expect(open).toBeDefined()
    return open!
  })
  void acceptConfirm(request.id)
}

describe('a backup restored in Settings', () => {
  it('opens the profile that was open', async () => {
    const adapter = new IndexedDBAdapter()
    await adapter.createProfile('Cabin')
    const db = await getDB()
    const cabin = async () =>
      ((await db.getAll('profiles')) as { id: number; name: string }[]).find(
        (p) => p.name === 'Cabin'
      )!
    const before = await cabin()
    setCurrentProfile({ id: before.id, name: 'Cabin', created_at: '' })
    const file = await adapter.exportData()
    localStorage.setItem('currentProfileId', '1')

    await restore(file)
    await vi.waitFor(async () => {
      const { id } = await cabin()
      expect(id).not.toBe(before.id)
      expect(localStorage.getItem('currentProfileId')).toBe(String(id))
      expect(localStorage.getItem('selectedProfileIds')).toBe(`[${id}]`)
    })
    // The question stays until the page goes.
    await vi.waitFor(() => {
      expect(reloadPage).toHaveBeenCalledTimes(1)
      expect(confirmRequests()).toEqual([])
    })
  })
})

describe('a backup with an account in another currency, restored in Settings', () => {
  it('is said for twenty seconds: there are names to read and balances to go and look at', async () => {
    keepRestoreNotice([], 0, [{ name: 'Dollar savings', profile: 'Me', from: 'USD', to: 'EUR' }])
    const { default: Settings } = await import('../Settings')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      dispose = render(() => <Settings />, host)
      const said = () => toasts().map((toast) => toast.message)
      expect(said()).toEqual([expect.stringContaining('Dollar savings was in USD')])
      vi.advanceTimersByTime(19_000)
      expect(said()).toHaveLength(1)
      vi.advanceTimersByTime(2_000)
      expect(said()).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('comes back, and the account is named once the page is back', async () => {
    const db = await getDB()
    await db.put('settings', { key: 'currency', value: 'EUR' })
    const file = await new IndexedDBAdapter().exportData()
    const account = { profile_id: 1, type: 'giro', balance: 100, starting_balance: 100 }

    await restore({
      ...file,
      accounts: [
        { ...account, id: 1, name: 'Everyday', currency: 'EUR' },
        { ...account, id: 2, name: 'Dollar savings', currency: 'USD' },
      ],
    })
    await vi.waitFor(() => {
      expect(reloadPage).toHaveBeenCalledTimes(1)
    })
    expect((await db.getAll('accounts')).map((a) => [a.name, a.currency, a.balance])).toEqual([
      ['Everyday', 'EUR', 100],
      ['Dollar savings', 'EUR', 100],
    ])
    expect(takeRestoreNotice()).toBe(
      'Dollar savings was in USD and now counts in EUR. Its balance is still the same number, so check it.'
    )
  })
})

describe('a backup that is not restored, in Settings', () => {
  it('says what to check, not what the check of the file said', async () => {
    await restore({ profiles: 'not a list' })

    await vi.waitFor(() => {
      expect(failure()).toBe(RESTORE_FAILED)
    })
    // Nothing was put back: the profile is as it was.
    expect(await (await getDB()).getAll('profiles')).toEqual([
      expect.objectContaining({ id: 1, name: 'Household' }),
    ])
    resolveConfirm(confirmRequests()[0]!.id, false)
    expect(reloadPage).not.toHaveBeenCalled()
  })

  const signedIn = (answer: () => Response) => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    resetAdapter()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        return url.endsWith('/api/import') ? answer() : Response.json([])
      })
    )
  }

  it("refused by the account, in the Worker's words, and the page stays as it is", async () => {
    signedIn(() =>
      Response.json({ error: 'A backup must contain at least one profile' }, { status: 422 })
    )
    await restore({ profiles: [] })
    await vi.waitFor(() => {
      expect(failure()).toBe('Nothing was replaced. A backup must contain at least one profile')
    })
    resolveConfirm(confirmRequests()[0]!.id, false)
    await Promise.resolve()
    expect(reloadPage).not.toHaveBeenCalled()
  })

  // Every profile has a new id if it did, so nothing on the page may be used as it stands.
  it('may be restored without an answer: it says so, and closing it starts the page again', async () => {
    let tries = 0
    signedIn(() => {
      tries += 1
      return tries === 1
        ? new Response('<html>', { status: 502, headers: { 'content-type': 'text/html' } })
        : Response.json({ error: 'Too many attempts.' }, { status: 429 })
    })
    await restore({ profiles: [{ id: 1, name: 'Household' }] })
    await vi.waitFor(() => {
      expect(failure()).toBe(
        "Token Circles hasn't confirmed this change. It may still go through, so check before you try it again."
      )
    })
    // Tried again and refused: that says nothing about the first try.
    void acceptConfirm(confirmRequests()[0]!.id)
    await vi.waitFor(() => {
      expect(failure()).toBe(
        'An earlier try may have gone through. Close this to see. Too many attempts.'
      )
    })
    expect(reloadPage).not.toHaveBeenCalled()
    resolveConfirm(confirmRequests()[0]!.id, false)
    await vi.waitFor(() => {
      expect(reloadPage).toHaveBeenCalledTimes(1)
    })
  })
})

describe("the cloud's restore", () => {
  it("throws the Worker's refusal as an ApiError, in the Worker's words", async () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    resetAdapter()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'A backup must contain at least one profile' }), {
            status: 422,
            headers: { 'content-type': 'application/json' },
          })
      )
    )
    const adapter = await getStorageAdapter()
    const refused = await adapter.importData({ profiles: [] } as never).catch((e: unknown) => e)
    expect(refused).toBeInstanceOf(ApiError)
    expect(refused).toMatchObject({
      status: 422,
      message: 'A backup must contain at least one profile',
    })
  })
})
