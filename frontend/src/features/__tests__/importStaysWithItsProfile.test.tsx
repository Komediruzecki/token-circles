/**
 * An import, a Sync and a sheet being added belong to the profile they were started on, also when
 * another one opens before they are done.
 *
 * Each sends several requests, and each request named the profile open at that moment. An import's
 * line in History, the choices kept for its sheet and the budgets made from it went to the profile
 * switched to, and a Sync still reading its sheet brought every row of it in there.
 *
 * The Import page in the host App gives it (core/openPages.ts), against the real local-first router
 * on fake-indexeddb, with only Google's side stubbed and one request held on cue.
 */
import { batch, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSEHOLD_ACCESS } from '../../../../shared/householdAccess'
import { openProfile } from '../../core/apiProfileScope'
import { bumpProfileVersion, setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { createOpenPages } from '../../core/openPages'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import type { apiFetch as ApiFetch } from '../../core/apiFetch'

const LINK = 'https://docs.google.com/spreadsheets/d/example-ledger/edit#gid=0'
const LEDGER =
  'Date,Description,Amount,Category\n' +
  '2026-08-01,Example coffee,5.00,Coffee\n' +
  '2026-08-02,Example pay,1000.00,Salary\n'
const PROFILES = [
  { id: 1, name: 'Personal', created_at: '2026-01-01T00:00:00.000Z' },
  { id: 2, name: 'Cabin', created_at: '2026-01-01T00:00:00.000Z' },
]

const net = vi.hoisted(() => ({
  /** A request to this path waits until `gate` settles. */
  held: null as string | null,
  gate: Promise.resolve(),
  reached: false,
}))

vi.mock('../../core/apiFetch', async (importOriginal) => {
  const real = await importOriginal<{ apiFetch: typeof ApiFetch }>()
  return {
    ...real,
    apiFetch: async (url: string, init: RequestInit = {}) => {
      if (url === net.held) {
        net.reached = true
        await net.gate
      }
      return real.apiFetch(url, init)
    },
  }
})

/** Holds the next request to `path`, and returns what lets it go. */
function hold(path: string): () => void {
  let release: () => void = () => undefined
  net.held = path
  net.reached = false
  net.gate = new Promise((resolve) => (release = resolve))
  return () => {
    net.held = null
    release()
  }
}
const reached = () =>
  vi.waitFor(
    () => {
      expect(net.reached).toBe(true)
    },
    { timeout: 8_000 }
  )

async function google(input: RequestInfo | URL): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input)
  if (url.includes('/d/example-ledger/') && !url.includes('/gviz/')) {
    return new Response(LEDGER, { status: 200 })
  }
  return new Response('<!DOCTYPE html><title>Sign in</title>', { status: 401 })
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../Import'), import('../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  net.held = null
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  for (const profile of PROFILES) await db.add('profiles', profile)
  setProfiles(PROFILES as never)
  openProfile(1, [1])
  setCurrentProfile(PROFILES[0] as never)
  for (const toast of toasts()) removeToast(toast.id)
  vi.stubGlobal('fetch', vi.fn(google))
  Element.prototype.scrollIntoView = () => {}
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  setCurrentProfile(null)
  setPage('dashboard')
})

const byTestId = (id: string): HTMLElement | null =>
  host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const until = <T,>(id: string, read: (el: HTMLElement) => T | false | undefined | null) =>
  vi.waitFor(
    () => {
      const el = byTestId(id)
      expect(el, id).not.toBeNull()
      const got = read(el!)
      expect(got, id).toBeTruthy()
      return got as T
    },
    { timeout: 8_000 }
  )

async function openImport(): Promise<void> {
  setPage('import')
  const { default: Import } = await import('../Import')
  dispose = render(() => {
    const openFor = createOpenPages()
    return (
      <Show when={openFor('import')} keyed>
        <Import />
      </Show>
    )
  }, host)
  await until('import-tab-google-sheets', () => true)
}

/** What picking the second profile in the menu does (App.tsx applyProfileSelection). */
function openTheCabin(): void {
  batch(() => {
    openProfile(2, [2])
    setCurrentProfile(PROFILES[1] as never)
    bumpProfileVersion()
  })
}

function type(control: HTMLElement, text: string): void {
  ;(control as HTMLInputElement).value = text
  control.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

/** The ledger read from its link, its columns matched, up to the button that imports it. */
async function readyToImport(): Promise<HTMLButtonElement> {
  byTestId('import-tab-google-sheets')!.click()
  await until('import-sheet-url', () => true)
  type(byTestId('import-sheet-url')!, LINK)
  byTestId('import-sheet-fetch')!.click()
  await until('import-continue-preview', () => true)
  byTestId('import-continue-preview')!.click()
  await until('import-execute', (el) => !(el as HTMLButtonElement).disabled)
  return byTestId('import-execute') as HTMLButtonElement
}

/** How many rows of a store each profile has: { profile: count }. */
async function rowsOf(store: string): Promise<Record<number, number>> {
  const rows = (await (await getDB()).getAll(store as never)) as { profile_id: number }[]
  const count: Record<number, number> = {}
  for (const row of rows) count[row.profile_id] = (count[row.profile_id] ?? 0) + 1
  return count
}
const said = () => toasts().map((toast) => toast.message)

describe('an import that is still running at a switch', () => {
  it('keeps its History line, its choices and its budgets with its own profile', async () => {
    await openImport()
    const execute = await readyToImport()
    const budgets = [...host.querySelectorAll('label')].find((label) =>
      label.textContent?.includes('budget')
    )
    budgets!.querySelector('input')!.click()
    const release = hold('/api/import/execute')
    execute.click()
    await reached()

    openTheCabin()
    release()

    await vi.waitFor(
      () => {
        expect(said()).toContain('Personal: Imported 2 transactions')
      },
      { timeout: 5_000 }
    )
    expect(await rowsOf('transactions')).toEqual({ 1: 2 })
    expect(await rowsOf('import_logs')).toEqual({ 1: 1 })
    expect(await rowsOf('import_choices')).toEqual({ 1: 1 })
    expect(Object.keys(await rowsOf('budgets'))).toEqual(['1'])
    // The page open now is the Cabin's: no card of an import that was not its own.
    expect(byTestId('import-after')).toBeNull()
  }, 40_000)

  it('says it failed, and for which profile', async () => {
    await openImport()
    const execute = await readyToImport()
    const release = hold('/api/import/execute')
    execute.click()
    await reached()

    openTheCabin()
    await (await getDB()).delete('profiles', 1)
    release()

    await vi.waitFor(
      () => {
        expect(said()).toEqual([`Personal: ${HOUSEHOLD_ACCESS.profileGone}`])
      },
      { timeout: 5_000 }
    )
    expect(await rowsOf('transactions')).toEqual({})
  }, 40_000)
})

describe('a saved sheet', () => {
  const save = async () => {
    const db = await getDB()
    await db.add('import_sources', {
      profile_id: 1,
      kind: 'google_sheet',
      label: 'Example ledger',
      config: { url: LINK, sheetName: '' },
      mapping: null,
      category_types: null,
      schedule: 'manual',
      last_synced_at: null,
      created_at: '2026-08-01T00:00:00.000Z',
      updated_at: '2026-08-01T00:00:00.000Z',
    } as never)
  }

  it('is synced into the profile Sync was pressed on', async () => {
    await save()
    await openImport()
    const sync = await vi.waitFor(
      () => {
        const found = host.querySelector<HTMLElement>('[aria-label="Sync Example ledger"]')
        expect(found).not.toBeNull()
        return found!
      },
      { timeout: 8_000 }
    )
    const release = hold('/api/import/googlesheet')
    sync.click()
    await reached()

    openTheCabin()
    release()

    await vi.waitFor(
      () => {
        expect(said()).toContain('Personal: Imported 2 transactions')
      },
      { timeout: 5_000 }
    )
    expect(await rowsOf('transactions')).toEqual({ 1: 2 })
    // Said once, by name: not again as "2 imported", which would read as the Cabin's.
    expect(said()).toHaveLength(1)
    await vi.waitFor(async () => {
      const [source] = (await (await getDB()).getAll('import_sources')) as {
        last_synced_at: string | null
      }[]
      expect(source.last_synced_at).not.toBeNull()
    })
  }, 40_000)

  it('is added to the profile it was typed on', async () => {
    await openImport()
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Add a sheet')
    add!.click()
    type(await until('source-url-input', (el) => el), LINK)
    const release = hold('/api/import/googlesheet')
    host
      .querySelector<HTMLFormElement>('[data-test-id="source-add-form"] form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await reached()

    openTheCabin()
    release()

    await vi.waitFor(
      async () => {
        expect(await rowsOf('import_sources')).toEqual({ 1: 1 })
      },
      { timeout: 8_000 }
    )
    await vi.waitFor(() => {
      expect(said()).toEqual(['Personal: Saved "Google Sheet".'])
    })
  }, 40_000)
})
