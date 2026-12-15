/**
 * F4: an import of a Google Sheet remembers every choice it asked, for that sheet's tab, and the
 * next import of it starts from them: Map columns on the Google Sheet tab, and a saved sheet's Sync
 * (shared/importChoices.ts). The person changes any of them, and that import keeps the change.
 * Delete all transactions leaves the choices alone. Through the real local-first router; only
 * Google is faked. Every name, link and amount is invented.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mappingByHeader } from '../../../../../shared/importChoices'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import type * as ApiFetchModule from '../../../core/apiFetch'
import type { ImportFlow, ImportFlowOptions } from '../importFlow'

/** The body of every import and choices write the flow sent, dry runs left out. */
const sent = vi.hoisted(() => ({
  imports: [] as Array<Record<string, unknown>>,
  choicesPuts: [] as Array<Record<string, unknown>>,
}))

vi.mock('../../../core/apiFetch', async (importOriginal) => {
  const real = await importOriginal<typeof ApiFetchModule>()
  return {
    ...real,
    apiFetch: (url: string, init?: RequestInit) => {
      // A dry run says so in its URL (importFlow.ts fetchDryRunPreview).
      if (url === '/api/import/execute' && typeof init?.body === 'string') {
        sent.imports.push(JSON.parse(init.body) as Record<string, unknown>)
      }
      if (
        url === '/api/import-choices' &&
        init?.method === 'PUT' &&
        typeof init?.body === 'string'
      ) {
        sent.choicesPuts.push(JSON.parse(init.body) as Record<string, unknown>)
      }
      return real.apiFetch(url, init)
    },
  }
})

const LINK = 'https://docs.google.com/spreadsheets/d/example-choices-sheet/edit#gid=0'
const HEADERS = ['Date', 'Description', 'Amount', 'Category', 'Means of Payment', 'Type', 'Note']
const CSV = [
  HEADERS.join(','),
  '2026-09-14,Put aside,-60.00,Savings,Checking,Expense,first',
  '2026-09-15,Bakery,-4.50,Cafes,Checking,Expense,',
  '2026-09-16,Pay,1500.00,Salary,Checking,Income,',
].join('\n')

/** Google, as local-first's sheet reader meets it: the published CSV answers. */
async function google(input: RequestInfo | URL): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input)
  if (url.includes('/d/example-choices-sheet/') && !url.includes('/gviz/')) {
    return new Response(CSV, { status: 200 })
  }
  return new Response('<!DOCTYPE html><title>Sign in</title>', { status: 401 })
}

let api: typeof ApiFetchModule.apiFetch
const flows: Array<() => void> = []

beforeAll(async () => {
  await Promise.all([import('../importFlow'), import('../../../core/storage/localApiRouter')])
  api = (await import('../../../core/apiFetch')).apiFetch
}, 120_000)

beforeEach(async () => {
  sent.imports = []
  sent.choicesPuts = []
  vi.stubGlobal('fetch', vi.fn(google))
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  await db.add('accounts', {
    name: 'Checking',
    type: 'giro',
    balance: 0,
    starting_balance: 0,
    profile_id: 1,
  })
})

afterEach(() => {
  for (const dispose of flows.splice(0)) dispose()
  vi.unstubAllGlobals()
})

/** A flow as a screen makes one: the Import page's, or Connected Sources' hidden one. */
async function aFlow(options: ImportFlowOptions) {
  const { createImportFlow } = await import('../importFlow')
  return createRoot((dispose) => {
    flows.push(dispose)
    return createImportFlow(options)
  })
}

async function waitUntil(predicate: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

const headers = { 'Content-Type': 'application/json', 'X-Profile-Id': '1' }

async function remembered(): Promise<Record<string, unknown> | null> {
  const reply = await api(`/api/import-choices?url=${encodeURIComponent(LINK)}`, { headers })
  return ((await reply.json()) as { choices: Record<string, unknown> | null }).choices
}

/** What Map columns shows, as the next import would send it. */
function shown(flow: ImportFlow) {
  return {
    mapping: mappingByHeader(flow.columnMapping(), flow.currentHeaders()),
    categoryTypes: flow.categoryTypes(),
    accountTypes: flow.accountTypes(),
    accountBalances: flow.accountBalances(),
    accountBalanceDates: flow.accountBalanceDates(),
    startDate: flow.universalStartDate(),
    mirroredMoves: flow.mirroredMoves(),
  }
}

/** The Google Sheet tab: the link pasted, Fetch, and on to Map columns. */
async function readOnTheSheetTab(flow: ImportFlow): Promise<void> {
  flow.setSheetUrl(LINK)
  expect(await flow.fetchGoogleSheet()).toBe(true)
  expect(flow.activeStep()).toBe('mapping')
}

async function importAll(flow: ImportFlow): Promise<void> {
  await flow.goToPreview()
  await flow.handleImport('all')
  await waitUntil(() => !flow.loading(), 'the import')
  expect(flow.error()).toBeNull()
}

describe('the choices an import of a sheet made', () => {
  it('fill in Map columns the next time the sheet is read, after Delete all too, and a change is kept', async () => {
    const page = await aFlow({ initialTab: 'google-sheets' })
    await readOnTheSheetTab(page)
    expect(page.rememberedChoices()).toBeNull()
    expect(page.columnMapping().notes).toBe(6)

    // Every choice Map columns and the preview ask.
    page.handleColumnMappingChange('notes', Number.NaN)
    page.handleCategoryTypeToggle('Savings', 'account')
    page.setAccountTypes({ Savings: 'savings' })
    page.setAccountBalances({ Savings: '250.00' })
    page.applyUniversalStartDate('2026-09-01')
    page.setAccountBalanceDates({ ...page.accountBalanceDates(), Savings: '2026-08-31' })
    await page.goToPreview()
    await page.setMirroredMovesAndPreview('keep-both')
    const chosen = shown(page)
    expect(chosen.mapping.notes).toBe('')
    expect(chosen.accountBalanceDates).toEqual({ Savings: '2026-08-31', Checking: '2026-09-01' })
    await page.handleImport('all')
    await waitUntil(() => !page.loading(), 'the import')
    expect(page.error()).toBeNull()
    // The page starts over after an import.
    expect(page.activeStep()).toBe('upload')

    expect(await remembered()).toEqual({
      sheet_id: 'example-choices-sheet',
      tab: '0',
      mapping: chosen.mapping,
      category_types: chosen.categoryTypes,
      picked_types: ['Savings'],
      account_types: { Savings: 'savings' },
      account_balances: { Savings: '250.00' },
      account_balance_dates: chosen.accountBalanceDates,
      start_date: '2026-09-01',
      handling: { mirroredMoves: 'keep-both' },
      check_reason: null,
    })

    const cleared = await api('/api/transactions', { method: 'DELETE', headers })
    expect(cleared.ok).toBe(true)
    expect(await remembered()).toMatchObject({ check_reason: 'deleted' })

    await readOnTheSheetTab(page)
    expect(page.rememberedChoices()).toMatchObject({ check_reason: 'deleted' })
    expect(shown(page)).toEqual(chosen)
    sent.choicesPuts = []
    await importAll(page)
    // The import sends check_reason: null and clears the deleted mark.
    expect(sent.choicesPuts).toHaveLength(1)
    expect(sent.choicesPuts[0]).toMatchObject({ check_reason: null })
    expect(await remembered()).toMatchObject({ check_reason: null })
    // The pick goes with the import as the person's choice, as it did the first time.
    expect(sent.imports.map((body) => body.pickedCategoryTypes)).toEqual([['Savings'], ['Savings']])

    // Savings, an expense this time: the next read starts from that, with no check mark.
    await readOnTheSheetTab(page)
    expect(page.rememberedChoices()?.check_reason).toBeNull()
    page.handleCategoryTypeToggle('Savings', 'expense')
    await importAll(page)
    expect(await remembered()).toMatchObject({
      category_types: { ...chosen.categoryTypes, Savings: 'expense' },
      picked_types: ['Savings'],
      check_reason: null,
    })
    await readOnTheSheetTab(page)
    expect(page.categoryTypes().Savings).toBe('expense')
  })

  it("go with a saved sheet's Sync: its picks, account choices and handling, over the sheet's own saved types", async () => {
    const choices = await api('/api/import-choices', {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        url: LINK,
        mapping: mappingByHeader(
          { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
          HEADERS
        ),
        category_types: { Savings: 'account', Cafes: 'expense', Salary: 'income' },
        picked_types: ['Savings'],
        account_types: { Savings: 'savings' },
        account_balances: { Savings: '250.00' },
        account_balance_dates: { Savings: '2026-08-31' },
        start_date: '2026-09-01',
        handling: { mirroredMoves: 'keep-both' },
      }),
    })
    expect(choices.ok).toBe(true)
    // Saved before the import above remembered anything: no account column, Savings an expense.
    const source = {
      id: 9,
      config: { url: LINK, sheetName: '' },
      mapping: { date: 'Date', description: 'Description', amount: 'Amount', category: 'Category' },
      category_types: { Savings: 'expense' } as Record<string, 'expense'>,
    }

    // Connected Sources' Sync (ConnectedSources.tsx autoSync).
    const hidden = await aFlow({ autoResetAfterImport: false })
    hidden.resetForm()
    hidden.setConnectionRef(String(source.id))
    hidden.setActiveImportTab('google-sheets')
    hidden.setSheetUrl(source.config.url)
    hidden.setSelectedSheet(source.config.sheetName)
    expect(await hidden.fetchGoogleSheet({ navigate: false })).toBe(true)
    hidden.applySheetChoices(source.mapping, source.category_types)
    await hidden.handleImport('all')
    await waitUntil(() => !hidden.loading(), 'the sync')
    expect(hidden.error()).toBeNull()

    expect(sent.imports).toHaveLength(1)
    expect(sent.imports[0]).toMatchObject({
      mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
      categoryTypes: {
        Savings: 'account',
        Cafes: 'expense',
        Salary: 'income',
        Checking: 'account',
      },
      pickedCategoryTypes: ['Savings'],
      accountTypes: { Savings: 'savings' },
      accountBalances: { Savings: '250.00' },
      // The tracking start date goes to an account the rows name with no date of its own.
      accountBalanceDates: { Savings: '2026-08-31', Checking: '2026-09-01' },
      handling: { mirroredMoves: 'keep-both' },
      source: { kind: 'sheet', ref: '9' },
    })
    const db = await getDB()
    const accounts = (await db.getAll('accounts')) as Array<Record<string, unknown>>
    expect(accounts.find((a) => a.name === 'Savings')).toMatchObject({ type: 'savings' })
  })

  it('leave a sheet no import has remembered to its own saved mapping and types, and Sync then remembers them', async () => {
    const source = {
      mapping: { date: 'Date', description: 'Description', amount: 'Amount', category: 'Category' },
      category_types: { Savings: 'expense' } as Record<string, 'expense'>,
    }
    const hidden = await aFlow({ autoResetAfterImport: false })
    hidden.setActiveImportTab('google-sheets')
    hidden.setSheetUrl(LINK)
    expect(await hidden.fetchGoogleSheet({ navigate: false })).toBe(true)
    expect(hidden.rememberedChoices()).toBeNull()
    hidden.applySheetChoices(source.mapping, source.category_types)
    await hidden.handleImport('all')
    await waitUntil(() => !hidden.loading(), 'the sync')
    expect(hidden.error()).toBeNull()

    expect(sent.imports[0]).toMatchObject({
      mapping: { date: 0, description: 1, amount: 2, category: 3 },
      pickedCategoryTypes: [],
    })
    expect((sent.imports[0].categoryTypes as Record<string, string>).Savings).toBe('expense')
    expect(await remembered()).toMatchObject({
      mapping: { date: 'Date', category: 'Category', means_of_payment: '', notes: '' },
      category_types: { Savings: 'expense' },
      picked_types: [],
    })
  })
})
