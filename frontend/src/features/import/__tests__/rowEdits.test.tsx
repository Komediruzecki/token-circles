/**
 * Rows changed in the sheet since an import brought them in (shared/editedRows.ts), on the
 * preview: each with what the app has and what the sheet says now, a button that counts what it
 * updates, the changed cell's earlier value in the table, and an untick that keeps a transaction
 * as it is. A Sync does the same without a preview. Through the real flow and the local-first
 * router; only Google is faked. Every payee, amount and link is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { ImportFindings } from '../ImportFindings'
import type { ImportFlow, ImportSummary } from '../importFlow'

const LINK = 'https://docs.google.com/spreadsheets/d/example-edited-sheet/edit#gid=0'
const HEADER = 'Date,Description,Amount,Category,Means of Payment,Type'
const ROWS = [
  '2026-03-01,Rent,650.00,Home,Everyday,Expense',
  '2026-03-03,Bakery,3.40,Food,Everyday,Expense',
  '2026-03-05,Cinema,12.00,Fun,Everyday,Expense',
  '2026-03-07,Market,21.50,Food,Cash,Expense',
  '2026-03-09,Parking,1.60,Car,Everyday,Expense',
]
let sheet: string[] = ROWS

async function google(input: RequestInfo | URL): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input)
  if (url.includes('/d/example-edited-sheet/') && !url.includes('/gviz/')) {
    return new Response([HEADER, ...sheet].join('\n'), { status: 200 })
  }
  return new Response('<!DOCTYPE html><title>Sign in</title>', { status: 401 })
}

let dispose: (() => void) | undefined
let host: HTMLElement
let summaries: ImportSummary[] = []

beforeAll(async () => {
  await Promise.all([import('../importFlow'), import('../../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  // In the rows' own year: a date of any other names its year.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 6, 2, 12) })
  sheet = ROWS
  summaries = []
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
  for (const name of ['Everyday', 'Cash']) {
    await db.add('accounts', {
      name,
      type: 'giro',
      currency: 'EUR',
      balance: 1000,
      starting_balance: 1000,
      profile_id: 1,
    })
  }
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const all = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)]
const text = (id: string) => all(id).map((el) => el.textContent?.replace(/\u00a0/g, ' ').trim())

/** A flow with the sheet read and its preview counted, the findings on the page. */
async function preview(): Promise<ImportFlow> {
  dispose?.()
  setPage('import')
  const { createImportFlow } = await import('../importFlow')
  let flow!: ImportFlow
  dispose = render(() => {
    flow = createImportFlow({
      initialTab: 'google-sheets',
      onImported: (summary) => summaries.push(summary),
      autoResetAfterImport: false,
    })
    return <ImportFindings flow={flow} />
  }, host)
  flow.setSheetUrl(LINK)
  await flow.fetchGoogleSheet()
  await vi.waitFor(() => {
    expect(flow.currentRows()).toHaveLength(sheet.length)
  })
  await flow.goToPreview()
  await vi.waitFor(() => {
    expect(flow.newRowCount()).not.toBeNull()
    expect(flow.importAction().disabled && flow.importAction().label.startsWith('Counting')).toBe(
      false
    )
  })
  return flow
}

const stored = async () =>
  (await (await getDB()).getAll('transactions'))
    .map((t) => `${String(t.date).slice(0, 10)} ${t.description} ${Number(t.amount).toFixed(2)}`)
    .sort()

describe('rows changed in the sheet since they were imported', () => {
  it('stand with what the app has, and update their transactions', async () => {
    const first = await preview()
    expect(first.importAction().label).toBe('Import 5 new rows')
    expect(all('import-row-edits')).toEqual([])
    await first.handleImport('selected')
    const ids = (await (await getDB()).getAllKeys('transactions')).length
    expect(ids).toBe(5)

    // The cinema was a day earlier, the bakery cost more, and there is one new payment.
    sheet = [
      ...ROWS.with(1, '2026-03-03,Bakery,4.30,Food,Everyday,Expense').with(
        2,
        '2026-03-04,Cinema,12.00,Fun,Everyday,Expense'
      ),
      '2026-03-10,Library,2.00,Fun,Everyday,Expense',
    ]
    const flow = await preview()
    expect(flow.importAction()).toEqual({ label: 'Import 1 new row, update 2', disabled: false })
    expect(text('import-row-edit')).toEqual(['3 MarBakery3.40 EUR4.30 EUR', 'Cinema5 Mar4 Mar'])
    // In the table, under the cell that changed and no other.
    const column = flow.columnMapping()
    expect(flow.cellWas(2, column.date!)?.replace(/\u00a0/g, ' ')).toBe('5 Mar')
    expect(flow.cellWas(2, column.amount!)).toBeNull()
    expect(flow.cellWas(1, column.amount!)).toBe('3.40 EUR')
    expect(flow.cellWas(0, column.date!)).toBeNull()
    expect(flow.filterCounts()).toMatchObject({ new: 1, changed: 2, existing: 3 })

    await flow.handleImport('selected')
    expect(summaries.at(-1)).toMatchObject({
      imported: 1,
      edited: 2,
      keptEdits: [],
      text: '1 added, 2 updated, 3 already here.',
    })
    expect(await stored()).toEqual([
      '2026-03-01 Rent 650.00',
      '2026-03-03 Bakery 4.30',
      '2026-03-04 Cinema 12.00',
      '2026-03-07 Market 21.50',
      '2026-03-09 Parking 1.60',
      '2026-03-10 Library 2.00',
    ])
    // The history entry is written beside the answer.
    await vi.waitFor(async () => {
      const logs = await (await getDB()).getAll('import_logs')
      const edited = logs.map((log) => JSON.parse(String(log.details)).rows_edited as number)
      expect(edited).toEqual([0, 2])
    })
  })

  it('leaves a transaction as it is when its row is unticked', async () => {
    await (await preview()).handleImport('selected')
    sheet = ROWS.with(2, '2026-03-04,Cinema,12.00,Fun,Everyday,Expense').with(
      4,
      '2026-03-09,Garage Example,1.60,Car,Everyday,Expense'
    )
    const flow = await preview()
    expect(flow.importAction().label).toBe('Update 2 transactions')
    flow.toggleRow(2)
    await vi.waitFor(() => {
      expect(flow.importAction()).toEqual({ label: 'Update 1 transaction', disabled: false })
    })
    await flow.handleImport('selected')
    expect(summaries.at(-1)!.text).toBe('1 updated, 3 already here.')
    expect(await stored()).toContain('2026-03-05 Cinema 12.00')
    expect(await stored()).toContain('2026-03-09 Garage Example 1.60')

    // Offered again: the sheet still says otherwise.
    const again = await preview()
    expect(again.importAction().label).toBe('Update 1 transaction')
    expect(text('import-row-edit')).toEqual(['Cinema5 Mar4 Mar'])
  })

  it('leaves the rows outside the date range alone', async () => {
    await (await preview()).handleImport('selected')
    sheet = ROWS.with(2, '2026-03-04,Cinema,12.00,Fun,Everyday,Expense')
    const flow = await preview()
    flow.setImportStartDate('2026-03-06')
    await vi.waitFor(() => {
      expect(flow.importAction()).toEqual({ label: 'Nothing new to import', disabled: true })
    })
    flow.setImportStartDate('')
    await vi.waitFor(() => {
      expect(flow.importAction()).toEqual({ label: 'Update 1 transaction', disabled: false })
    })
  })

  it('takes the changes with a Sync, which has no preview', async () => {
    await (await preview()).handleImport('selected')
    sheet = ROWS.with(2, '2026-03-04,Cinema,12.00,Fun,Everyday,Expense')
    const flow = await preview()
    await flow.handleImport('all')
    expect(summaries.at(-1)).toMatchObject({ imported: 0, edited: 1 })
    expect(summaries.at(-1)!.text).toBe('1 updated, 4 already here.')
    expect(await stored()).toContain('2026-03-04 Cinema 12.00')
    expect(await stored()).toHaveLength(5)
  })

  it('shows five, and the rest behind Show all', async () => {
    sheet = Array.from(
      { length: 9 },
      (_, i) => `2026-03-0${i + 1},Shop ${i},${10 + i}.00,Food,Everyday,Expense`
    )
    await (await preview()).handleImport('selected')
    sheet = sheet.map((row, i) => (i < 7 ? row.replace(`Shop ${i}`, `Store ${i}`) : row))
    const flow = await preview()
    expect(flow.importAction().label).toBe('Update 7 transactions')
    expect(text('import-row-edit')).toHaveLength(5)
    expect(text('import-row-edits-show-all')).toEqual(['Show all 7'])
    all('import-row-edits-show-all')[0]!.click()
    expect(text('import-row-edit')).toHaveLength(7)
    expect(text('import-row-edit')[6]).toBe('7 MarShop 6Store 6')
    expect(all('import-row-edits-show-all')).toEqual([])
  })
})
