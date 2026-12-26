/**
 * Settings, Data, Storage: what the buttons do before, during and after the data moves.
 *
 * Picking the other side and then the one in use again kept the box with its switch open. With the
 * switch on, the app asked to replace everything, moved nothing and said it had switched.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { acceptConfirm, confirmRequests, pageHeld, resolveConfirm } from '../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { lastBackup, recordBackup } from '../../core/lastBackup'
import { reloadPage } from '../../core/reloadPage'
import { takeRestoreNotice } from '../../core/restoreNotice'
import { setSettingsTab } from '../../core/settingsStore'
import { getDB } from '../../core/storage/idb'
import { resetAdapter } from '../../core/storage/storageFactory'
import { removeToast, toasts } from '../../core/toastStore'

/** The page goes when it reloads: jsdom's cannot, and the question would hold it for ten seconds. */
vi.mock('../../core/reloadPage', () => ({ reloadPage: vi.fn(async () => undefined) }))

let host: HTMLDivElement
let dispose: (() => void) | undefined
let answer: (init?: RequestInit) => Promise<Response>
/** What the account holds, for a move to this browser. */
let account: unknown
const moves: string[] = []

beforeAll(async () => {
  await Promise.all([import('../Settings'), import('../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  resetAdapter()
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Cabin', created_at: '2026-01-01T00:00:00.000Z' })
  for (const toast of toasts()) removeToast(toast.id)
  Element.prototype.scrollIntoView = () => {}
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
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
  moves.length = 0
  vi.mocked(reloadPage).mockClear()
  account = null
  answer = async () => Response.json({ profile_ids: [77] })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/api/export') && account !== null) return Response.json(account)
      if (!url.endsWith('/api/import')) return Response.json([])
      moves.push(url)
      return answer(init)
    })
  )
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  resetAdapter()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const card = () => host.querySelector<HTMLElement>('[data-tour="settings-storage"]')!
const select = () => card().querySelector('select')!
const button = () =>
  [...card().querySelectorAll('button')].find((b) => /switch/i.test(b.textContent))
const pick = (mode: string) => {
  select().value = mode
  select().dispatchEvent(new Event('change', { bubbles: true }))
}

async function openStorage() {
  setSettingsTab('data')
  const { default: Settings } = await import('../Settings')
  dispose = render(() => <Settings />, host)
  await vi.waitFor(() => {
    expect(card()).not.toBeNull()
  })
}

/** Picks the other side, takes the data along and says yes. Answers the question it asked. */
async function moveTo(mode: string) {
  pick(mode)
  card().querySelector<HTMLElement>('[role="switch"]')!.click()
  button()!.click()
  // Pressed again before anybody could read the question: it is asked once.
  button()!.click()
  const { id } = await vi.waitFor(() => {
    expect(confirmRequests()).toHaveLength(1)
    return confirmRequests()[0]!
  })
  void acceptConfirm(id)
  return () => confirmRequests().find((r) => r.id === id)
}

describe('where the data is kept, in Settings', () => {
  it('offers nothing for the side in use, also after the other one was picked', async () => {
    await openStorage()
    expect(button()).toBeUndefined()

    pick('self-hosted')
    expect(button()?.textContent).toBe('Switch to server mode')

    pick('serverless')
    expect(button()).toBeUndefined()
    expect(card().querySelector('[role="switch"]')).toBeNull()
    expect(confirmRequests()).toEqual([])
  })

  it('stays put while the account works, and nothing can be picked meanwhile', async () => {
    let finish = (_: Response) => {}
    answer = () =>
      new Promise((resolve) => {
        finish = resolve
      })
    await openStorage()
    const question = await moveTo('self-hosted')

    await vi.waitFor(() => {
      expect(moves).toHaveLength(1)
    })
    expect(localStorage.getItem('finance_storage_mode')).toBe('serverless')
    expect(select().disabled).toBe(true)
    expect(button()).toBeUndefined()
    expect(card().textContent).toContain('Migrating...')
    // The question holds the page: an entry made behind it would not be in the copy.
    expect(question()?.progress?.label).toBe('Copying your data to your account...')
    expect(pageHeld()).toBe(true)
    resolveConfirm(question()!.id, false)
    expect(question()?.busy).toBe(true)

    finish(
      Response.json({
        profile_ids: [77],
        profiles_made_private: ['Cabin'],
        accounts_relabelled: [{ name: 'Cash box', from: 'EUR', to: 'USD' }],
      })
    )
    await vi.waitFor(() => {
      expect(question()).toBeUndefined()
    })
    expect(reloadPage).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('finance_storage_mode')).toBe('self-hosted')
    // What came back private or in another currency is named once the page is back, as after a restore.
    const notice = takeRestoreNotice()
    expect(notice).toContain('Cabin came back private')
    expect(notice).toContain('Cash box was in EUR and now counts in USD.')
  })

  it('moved to this browser, its last backup is no longer the one of what was here', async () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    recordBackup('2026-02-01T12:00:00.000Z')
    account = {
      version: '3.0.0',
      export_date: '2026-03-01T00:00:00.000Z',
      storage_mode: 'self-hosted',
      profiles: [{ id: 41, name: 'Harbour', created_at: '2026-01-01', updated_at: '2026-01-01' }],
      categories: [],
      transactions: [],
      accounts: [],
      budgets: [],
      goals: [],
      loans: [],
      settings: {},
    }
    await openStorage()
    await moveTo('serverless')
    await vi.waitFor(() => {
      expect(reloadPage).toHaveBeenCalledTimes(1)
    })
    expect(localStorage.getItem('finance_storage_mode')).toBe('serverless')
    const names = (await (await getDB()).getAll('profiles')).map(
      (p) => (p as { name: string }).name
    )
    expect(names).toEqual(['Harbour'])
    expect(lastBackup()).toBeNull()
  })

  it('says why nothing was moved, and keeps the box to try again', async () => {
    answer = async () => Response.json({ error: 'Too many restores.' }, { status: 429 })
    await openStorage()
    const question = await moveTo('self-hosted')

    // In the question, which nobody has to look for behind it.
    await vi.waitFor(() => {
      expect(question()?.error).toBe('Nothing was moved. Too many restores.')
    })
    expect(pageHeld()).toBe(false)
    resolveConfirm(question()!.id, false)
    expect(question()).toBeUndefined()
    expect(reloadPage).not.toHaveBeenCalled()
    expect(localStorage.getItem('finance_storage_mode')).toBe('serverless')
    expect(select().disabled).toBe(false)
    expect(button()?.textContent).toBe('Migrate & switch')

    // And it can be asked again, once the question is gone.
    await Promise.resolve()
    button()!.click()
    expect(confirmRequests()).toHaveLength(1)
    resolveConfirm(confirmRequests()[0]!.id, false)
  })
})
