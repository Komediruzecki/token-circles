/**
 * F4 Round 1 on Connected Sources:
 *   - Sync on a marked sheet (`check_reason: 'deleted' | 'removed'`) opens Map columns filled in
 *     from memory and runs no import write; importing from there clears the row's check banner.
 *   - Sync on an unmarked sheet imports directly in one click.
 *   - Sync on a sheet whose memory names no column opens Map columns with none filled in and runs no
 *     import write; one named column is enough to import at once.
 *   - Fetch & preview always opens Map columns filled in before dry-running or importing.
 *   - A marked row shows `data-test-id="source-check"`, adding the daily-sync pause note when the
 *     sheet is on the daily schedule.
 *   - Connected Sources loads accounts, categories and import-rule roles so `typeHints()` types
 *     unlisted values on Sync (Finding 1 regression).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mappingByHeader } from '../../../../../shared/importChoices'
import { setPage } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { SOURCES } from '../connectedSources.messages'
import { IMPORT_MAPPING } from '../importMappingStep.messages'
import type { ImportCheckReason, ImportChoicesRecord } from '../../../../../shared/importChoices'
import type { ImportSource } from '../../../core/importSources'

const SHEET_URL = 'https://docs.google.com/spreadsheets/d/example-connected-check/edit#gid=0'

const BASE_SOURCE: ImportSource = {
  id: 1,
  profile_id: 7,
  kind: 'google_sheet',
  label: 'Ledger',
  config: { url: SHEET_URL, sheetName: 'Sheet1' },
  mapping: {
    date: 'Date',
    description: 'Description',
    amount: 'Amount',
    category: 'Category',
    means_of_payment: 'Means of Payment',
  },
  category_types: null,
  schedule: 'manual',
  last_synced_at: null,
  check_reason: null,
}

const SHEET_DATA = {
  headers: ['Date', 'Description', 'Amount', 'Category', 'Means of Payment'],
  rows: [
    ['2026-09-01', 'Move to savings', '-50.00', 'Savings', 'Checking'],
    ['2026-09-02', 'Move to jar', '-20.00', 'Jar', 'Checking'],
    ['2026-09-03', 'Client work', '800.00', 'Freelance', 'Checking'],
    ['2026-09-04', 'Shared dinner split', '-30.00', 'PassThrough', 'Checking'],
  ],
  sheetNames: ['Sheet1'],
  selectedSheet: 'Sheet1',
}

let sources: ImportSource[] = []
let remembered: ImportChoicesRecord | null = null
let accounts: Array<{ id: number; name: string; bank_name: string | null }> = []
let categories: Array<{ id: number; name: string; type: string }> = []
let importRules: Record<string, unknown> = { baseGroup: 'default', nameRoles: {} }
let executeBodies: Array<Record<string, unknown>> = []

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const apiFetch = vi.fn(async (url: string, init?: RequestInit) => {
  const method = (init?.method ?? 'GET').toUpperCase()
  const path = url.split('?')[0]
  if (path === '/api/import-sources' && method === 'GET') return json(sources)
  if (path.startsWith('/api/import-sources/') && method === 'PUT') return json(sources[0] ?? null)
  if (path === '/api/accounts' && method === 'GET') return json(accounts)
  if (path === '/api/categories' && method === 'GET') return json(categories)
  if (path === '/api/import-rules' && method === 'GET') return json(importRules)
  if (path === '/api/import-choices' && method === 'GET') return json({ choices: remembered })
  if (path === '/api/import-choices' && method === 'PUT') {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
    if (remembered && body.check_reason === null) {
      remembered = { ...remembered, check_reason: null }
    }
    return json({ choices: remembered })
  }
  if (path === '/api/import/googlesheet' && method === 'POST') return json(SHEET_DATA)
  if (path === '/api/import/execute' && method === 'POST') {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
    if (!url.includes('dry_run=1')) executeBodies.push(body as Record<string, unknown>)
    const sent: unknown[] = Array.isArray(body.rows) ? body.rows : []
    return json({
      imported: sent.length,
      imported_indices: sent.map((_, i) => i),
      duplicates: 0,
      skipped: 0,
    })
  }
  if (path === '/api/import-logs' && method === 'POST') return json({ ok: true })
  return json({ ok: true })
})

const addToast = vi.fn()
vi.mock('../../../core/apiFetch', () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...(args as [string, RequestInit?])),
}))
vi.mock('../../../core/toastStore', () => ({
  addToast: (...args: unknown[]) => addToast(...args),
}))
vi.mock('../../../core/api', () => ({ toast: vi.fn(), getLocalCurrency: () => 'EUR' }))

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

async function waitFor(predicate: () => boolean, label: string, turns = 80): Promise<void> {
  for (let i = 0; i < turns; i++) {
    if (predicate()) return
    await flush()
  }
  throw new Error(`timed out waiting for: ${label}`)
}

function rememberedWith(reason: ImportCheckReason | null): ImportChoicesRecord {
  return {
    sheet_id: 'example-connected-check',
    tab: '0',
    mapping: {
      date: 'Date',
      description: 'Description',
      amount: 'Amount',
      category: 'Category',
      means_of_payment: 'Means of Payment',
    },
    category_types: {
      Savings: 'account',
      Jar: 'expense',
      Freelance: 'income',
      PassThrough: 'excluded',
      Checking: 'account',
    },
    picked_types: ['Savings'],
    account_types: { Savings: 'savings' },
    account_balances: { Savings: '120.00' },
    account_balance_dates: { Savings: '2026-08-31' },
    start_date: '2026-08-01',
    handling: { mirroredMoves: 'keep-both' },
    check_reason: reason,
  }
}

beforeAll(async () => {
  await import('../ConnectedSources')
}, 120_000)

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  __resetDataVersionsForTest()
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  sources = [{ ...BASE_SOURCE }]
  remembered = null
  accounts = [
    { id: 1, name: 'Checking', bank_name: null },
    { id: 2, name: 'Savings', bank_name: null },
    { id: 3, name: 'Jar', bank_name: null },
  ]
  categories = [{ id: 10, name: 'Freelance', type: 'income' }]
  importRules = { baseGroup: 'default', nameRoles: { PassThrough: 'excluded' } }
  executeBodies = []
  apiFetch.mockClear()
  addToast.mockClear()
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
})

const syncButton = () => host.querySelector<HTMLButtonElement>('button[aria-label="Sync Ledger"]')
const previewButton = () =>
  host.querySelector<HTMLButtonElement>('button[aria-label="Fetch and preview Ledger"]')
const rowCheck = () => host.querySelector<HTMLElement>('[data-test-id="source-check"]')
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const modalCheck = () =>
  document.querySelector<HTMLElement>('[role="dialog"] [data-test-id="import-map-check"]')
const modalRemembered = () =>
  document.querySelector<HTMLElement>('[role="dialog"] [data-test-id="import-map-remembered"]')
const continueButton = () =>
  document.querySelector<HTMLButtonElement>(
    '[role="dialog"] [data-test-id="import-continue-preview"]'
  )

async function mount() {
  setPage('import')
  const { ConnectedSources } = await import('../ConnectedSources')
  dispose = render(() => <ConnectedSources />, host)
  await waitFor(() => syncButton() !== null, 'the saved source row to render')
  // Wait until the three type-hint loaders have settled.
  await waitFor(
    () =>
      apiFetch.mock.calls.some(([u]) => u === '/api/accounts') &&
      apiFetch.mock.calls.some(([u]) => u === '/api/categories') &&
      apiFetch.mock.calls.some(([u]) => u === '/api/import-rules'),
    'ConnectedSources type-hint loaders'
  )
  await flush()
}

describe('ConnectedSources check_reason and Map columns flow', () => {
  it.each(['deleted', 'removed'] as const)(
    'Sync on a %s-marked sheet opens Map columns filled in without writing, and importing clears the row banner',
    async (reason) => {
      sources = [{ ...BASE_SOURCE, check_reason: reason }]
      remembered = rememberedWith(reason)
      await mount()

      expect(rowCheck()?.textContent).toBe(SOURCES.check(reason))

      syncButton()!.click()
      await waitFor(() => continueButton() !== null, 'Map columns to open on Sync')
      expect(executeBodies).toHaveLength(0)
      expect(modalCheck()?.textContent).toBe(IMPORT_MAPPING.check(reason))
      expect(modalRemembered()).not.toBeNull()

      // Continue to preview, then import -> clears the check banner on the row.
      continueButton()!.click()
      const importButton = () =>
        document.querySelector<HTMLButtonElement>('[role="dialog"] [data-test-id="import-execute"]')
      await waitFor(
        () => importButton() !== null && !importButton()!.disabled,
        'the import button',
        3000
      )
      importButton()!.click()
      await waitFor(() => executeBodies.length === 1 && dialog() === null, 'import completion')
      await waitFor(() => rowCheck() === null, 'the check to leave the row')
    }
  )

  it('Sync on an unmarked sheet imports directly in one click without opening Map columns', async () => {
    sources = [{ ...BASE_SOURCE, check_reason: null }]
    remembered = rememberedWith(null)
    await mount()

    expect(rowCheck()).toBeNull()

    syncButton()!.click()
    await waitFor(() => addToast.mock.calls.length > 0, 'direct sync toast')
    expect(dialog()).toBeNull()
    expect(executeBodies).toHaveLength(1)
  })

  it('Sync on a sheet remembered without a column opens Map columns, with none filled in, and writes nothing', async () => {
    remembered = { ...rememberedWith(null), mapping: mappingByHeader({}, []) }
    await mount()

    syncButton()!.click()
    await waitFor(() => continueButton() !== null, 'Map columns to open on Sync')
    const picks = [
      ...document.querySelectorAll<HTMLSelectElement>('[role="dialog"] select[data-test-id]'),
    ].filter((select) => select.dataset.testId?.startsWith('import-map-'))
    expect(picks).toHaveLength(12)
    expect(picks.filter((select) => select.value !== '')).toEqual([])
    expect(modalRemembered()).toBeNull()
    expect(executeBodies).toHaveLength(0)
    expect(addToast).not.toHaveBeenCalled()
  })

  it('Sync on a sheet remembered without a column opens nothing once another profile is open', async () => {
    remembered = { ...rememberedWith(null), mapping: mappingByHeader({}, []) }
    await mount()

    syncButton()!.click()
    // Another profile opens while the sheet is read: its page is no place for this sheet's columns.
    localStorage.setItem('currentProfileId', '8')
    await waitFor(() => executeBodies.length === 1, 'the sync to run as before')
    await flush()
    expect(executeBodies[0]!.mapping).toEqual({})
    expect(dialog()).toBeNull()
  })

  it.each([
    ['one column', { ...mappingByHeader({}, []), amount: 'Amount' }, { amount: 2 }],
    [
      'no mapping at all (its columns are found by name)',
      {},
      { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4 },
    ],
  ])('Sync on a sheet remembered with %s imports at once', async (_what, mapping, taken) => {
    remembered = { ...rememberedWith(null), mapping }
    await mount()

    syncButton()!.click()
    await waitFor(() => addToast.mock.calls.length > 0, 'direct sync toast')
    expect(dialog()).toBeNull()
    expect(executeBodies.map((body) => body.mapping)).toEqual([taken])
  })

  it('Fetch and preview always opens Map columns filled in, even when unmarked', async () => {
    sources = [{ ...BASE_SOURCE, check_reason: null }]
    remembered = rememberedWith(null)
    await mount()

    previewButton()!.click()
    await waitFor(() => continueButton() !== null, 'Map columns in preview modal')
    expect(modalRemembered()).not.toBeNull()
    expect(modalCheck()).toBeNull()
    expect(executeBodies).toHaveLength(0)
  })

  it('shows the daily-sync pause note on a marked row only when schedule is daily', async () => {
    sources = [{ ...BASE_SOURCE, schedule: 'daily', check_reason: 'deleted' }]
    await mount()
    expect(rowCheck()?.textContent).toBe(`${SOURCES.check('deleted')} ${SOURCES.dailyWaits}`)
  })

  it('uses loaded accounts, categories and import-rule roles for typeHints on Sync', async () => {
    sources = [{ ...BASE_SOURCE, category_types: null, check_reason: null }]
    remembered = null
    await mount()

    syncButton()!.click()
    await waitFor(() => executeBodies.length === 1, 'sync execute request')

    const categoryTypes = executeBodies[0].categoryTypes as Record<string, string>
    expect(categoryTypes.Savings).toBe('account')
    // Non-keyword names prove each loader actually reached typeHints():
    expect(categoryTypes.Jar).toBe('account')
    expect(categoryTypes.Freelance).toBe('income')
    expect(categoryTypes.PassThrough).toBe('excluded')
  })
})
