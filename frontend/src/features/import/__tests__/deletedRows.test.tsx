/**
 * The Import page's list of deleted rows that imports skip, through the real local-first router:
 * each row shows its date, description, amount and account; Import again lifts one, Import all
 * again every one, and the next import brings them back. Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../../core/appStore'
import { showConfirm } from '../../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB, SOURCES_STORE } from '../../../core/storage/idb'
import { importAgainToast } from '../DeletedRows'
import { IMPORT_PAGE } from '../importPage.messages'
import type { ConfirmOptions } from '../../../core/confirmStore'

vi.mock('../../../core/confirmStore', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  showConfirm: vi.fn(async (_message: unknown, _options?: ConfirmOptions) => true),
}))

const MAPPING = { date: 0, description: 1, amount: 2, means_of_payment: 3 }
const FILE = [
  ['2026-05-01', 'Bakery', '-3.80', 'Everyday'],
  ['2026-05-02', 'Bus ticket', '-2.10', 'Everyday'],
  ['2026-05-03', 'Refund from shop', '15', 'Everyday'],
]

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../DeletedRows'), import('../../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  vi.mocked(showConfirm).mockClear()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  await db.add('accounts', {
    name: 'Everyday',
    type: 'giro',
    balance: 0,
    starting_balance: 0,
    currency: 'EUR',
    profile_id: 1,
  })
  setPage('import')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  host.remove()
})

async function call(method: string, path: string, body?: unknown): Promise<any> {
  const { apiFetch } = await import('../../../core/apiFetch')
  const res = await apiFetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return res.json()
}

async function importFile(importId: string): Promise<any> {
  return call('POST', '/api/import/execute', {
    rows: FILE,
    mapping: MAPPING,
    defaultCurrency: 'EUR',
    importId,
  })
}

async function deleteRow(description: string): Promise<void> {
  const rows = (await (await getDB()).getAll('transactions')) as Array<Record<string, any>>
  const row = rows.find((r) => r.description === description)!
  await call('DELETE', `/api/transactions/${row.id}`)
}

async function waitUntil(predicate: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

async function mount(): Promise<void> {
  const { DeletedRows } = await import('../DeletedRows')
  dispose = render(() => <DeletedRows />, host)
}

const listed = () =>
  Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="deleted-row"]')).map((row) =>
    row.textContent?.replace(/\s+/g, ' ').trim()
  )

describe('deleted rows that imports skip', () => {
  it('shows nothing while no imported row was deleted', async () => {
    await importFile('rows-none')
    await mount()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(host.querySelector('[data-test-id="deleted-rows"]')).toBeNull()
  })

  it('lists each with its date, description, amount and account, and says what Import again does', async () => {
    await importFile('rows-list')
    await deleteRow('Bakery')
    await deleteRow('Bus ticket')
    await mount()
    await waitUntil(() => listed().length === 2, 'two deleted rows')
    const card = host.querySelector('[data-test-id="deleted-rows"]')!
    expect(card.querySelector('h2')?.textContent).toBe('Deleted rows your imports skip (2)')
    // What Import again does is the heading's info.
    expect(card.textContent).not.toContain(IMPORT_PAGE.deletedRowsInfo)
    card.querySelector<HTMLButtonElement>('[data-test-id="deleted-rows-info"]')!.click()
    expect(document.querySelector('[data-test-id="deleted-rows-info-panel"]')?.textContent).toBe(
      IMPORT_PAGE.deletedRowsInfo
    )
    // The most recently deleted first.
    expect(listed()[0]).toContain('Bus ticket')
    expect(listed()[1]).toContain('Bakery')
    expect(listed()[1]).toContain('1 May 2026')
    expect(listed()[1]).toContain('Everyday')
    expect(listed()[1]).toMatch(/3\.80/)
    const again = card.querySelectorAll<HTMLButtonElement>(
      '[data-test-id="deleted-row-import-again"]'
    )
    expect(Array.from(again).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Import again: Bus ticket, 2 May 2026',
      'Import again: Bakery, 1 May 2026',
    ])
  })

  it('Import again lifts one row, and the next import brings it back', async () => {
    await importFile('rows-one')
    await deleteRow('Bakery')
    await deleteRow('Bus ticket')
    await mount()
    await waitUntil(() => listed().length === 2, 'two deleted rows')

    host
      .querySelectorAll<HTMLButtonElement>('[data-test-id="deleted-row-import-again"]')[1]!
      .click()
    await waitUntil(() => listed().length === 1, 'one deleted row left')
    expect(listed()[0]).toContain('Bus ticket')
    const sources = (await (await getDB()).getAll(SOURCES_STORE)) as Array<Record<string, any>>
    expect(sources.filter((s) => s.status === 'deleted').map((s) => s.raw_description)).toEqual([
      'Bus ticket',
    ])

    expect(await importFile('rows-one-again')).toMatchObject({ imported: 1, duplicates: 2 })
  })

  it('Import all again asks first, then lifts every row', async () => {
    await importFile('rows-all')
    await deleteRow('Bakery')
    await deleteRow('Bus ticket')
    await mount()
    await waitUntil(() => listed().length === 2, 'two deleted rows')

    host.querySelector<HTMLButtonElement>('[data-test-id="deleted-rows-import-all"]')!.click()
    await waitUntil(() => host.querySelector('[data-test-id="deleted-rows"]') === null, 'no list')
    expect(vi.mocked(showConfirm).mock.calls[0]?.[1]?.title).toBe(
      'Let all 2 deleted rows import again?'
    )
    expect(await importFile('rows-all-again')).toMatchObject({ imported: 2, duplicates: 1 })
  })

  it('says in the toast what comes back, and when', () => {
    expect(importAgainToast(1, 'Bakery')).toBe(
      'Bakery comes back with the next import of its file or sheet.'
    )
    expect(importAgainToast(3, '')).toBe(
      '3 rows come back with the next import of their files or sheets.'
    )
  })
})
