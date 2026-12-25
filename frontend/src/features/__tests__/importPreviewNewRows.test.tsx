/**
 * The import preview's New filter, its counts and its one action: New lists exactly the rows the
 * import then adds, "Import N new rows" says the same N, and every number above the table is the
 * count of the filter that lists those rows. Run
 * against the real local-first router on fake-indexeddb, with only Google's side stubbed, as
 * importPageTop.test.tsx is.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import importStyles from '../Import.module.css'
import shell from '../redesignShell/RedesignShell.module.css'

const LINK = 'https://docs.google.com/spreadsheets/d/example-preview/edit#gid=0'
const HEADER = 'Date,Description,Amount,Means of Payment\n'
/** Three rows imported first: the app holds them when the whole sheet is read. */
const FIRST_ROWS =
  '2026-09-01,Example rent share,-46.25,Example Checking\n' +
  '2026-09-02,Example bakery,-7.75,Example Checking\n' +
  '2026-09-03,Example payout,13.25,Example Checking\n'
/** The sheet later: the three, three new rows, a repeat of one of them and an unreadable amount. */
const LATER_ROWS =
  '2026-09-04,Example tram pass,-13.25,Example Checking\n' +
  '2026-09-05,Example market,-7.75,Example Checking\n' +
  '2026-09-05,Example market,-7.75,Example Checking\n' +
  '2026-09-06,Example lamp,not a number,Example Checking\n' +
  '2026-09-07,Example refund,46.25,Example Checking\n'
const WHOLE_SHEET = FIRST_ROWS + LATER_ROWS

/** What Google answers for the sheet's published CSV right now. */
const sheet = { csv: HEADER + FIRST_ROWS }

async function google(input: RequestInfo | URL): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input)
  if (url.includes('/d/example-preview/') && !url.includes('/gviz/')) {
    return new Response(sheet.csv, { status: 200 })
  }
  return new Response('<!DOCTYPE html><title>Sign in</title>', { status: 401 })
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../Import'), import('../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  sheet.csv = HEADER + FIRST_ROWS
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('accounts', {
    name: 'Example Checking',
    type: 'giro',
    currency: 'EUR',
    balance: 100,
    starting_balance: 100,
    profile_id: 1,
  })
  setProfiles([{ id: 1, name: 'Personal' }] as never)
  setCurrentProfile({ id: 1, name: 'Personal' } as never)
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

const textOf = (id: string): string => byTestId(id)?.textContent?.trim() ?? ''

/** A filter pill's count, from its "Label (N)" text; null when the pill is not shown. */
function pillCount(id: string): number | null {
  const match = /\((\d+)\)$/.exec(textOf(`import-filter-${id}`))
  return match ? Number(match[1]) : null
}

async function storedTransactions(): Promise<number> {
  const db = await getDB()
  return (await db.getAll('transactions')).length
}

async function mountImport(): Promise<void> {
  setPage('import')
  const { default: Import } = await import('../Import')
  dispose = render(() => <Import />, host)
  await vi.waitFor(() => {
    expect(byTestId('import-tab-google-sheets')).not.toBeNull()
  })
}

function type(control: HTMLInputElement, text: string): void {
  control.value = text
  control.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

/** Read the sheet from its link and open its preview, once the New count has its answer. */
async function previewTheSheet(): Promise<void> {
  byTestId('import-tab-google-sheets')!.click()
  await vi.waitFor(() => {
    expect(byTestId('import-sheet-url')).not.toBeNull()
  })
  type(byTestId('import-sheet-url') as HTMLInputElement, LINK)
  byTestId('import-sheet-fetch')!.click()
  await vi.waitFor(
    () => {
      expect(byTestId('import-continue-preview')).not.toBeNull()
    },
    { timeout: 8_000 }
  )
  byTestId('import-continue-preview')!.click()
  await vi.waitFor(
    () => {
      expect(textOf('import-preview-new')).toMatch(/^\d+$/)
      const button = executeButton()
      expect(button?.textContent).not.toBe('Counting new rows')
      expect(button?.disabled === false || button?.textContent === 'Nothing new to import').toBe(
        true
      )
    },
    { timeout: 8_000 }
  )
}

function executeButton(): HTMLButtonElement | null {
  return byTestId('import-execute') as HTMLButtonElement | null
}

/** Run the import, and wait for the flow to start over. */
async function importAndStartOver(): Promise<void> {
  executeButton()!.click()
  await vi.waitFor(
    () => {
      expect(byTestId('import-result')?.textContent).toContain('Imported')
    },
    { timeout: 8_000 }
  )
  await vi.waitFor(
    () => {
      expect(byTestId('import-sheet-url')).not.toBeNull()
    },
    { timeout: 6_000 }
  )
}

/** The descriptions of the rows the table shows, in its order. */
function tableDescriptions(): string[] {
  return [...host.querySelectorAll('tbody tr')].map((row) => row.children[2]?.textContent ?? '')
}

/** The row checkbox of the first shown row with this description. */
function rowBox(description: string): HTMLInputElement {
  const row = [...host.querySelectorAll('tbody tr')].find(
    (tr) => tr.children[2]?.textContent === description
  )
  return row!.querySelector<HTMLInputElement>('input[type="checkbox"]')!
}

describe('the New filter', () => {
  it('lists the rows the import adds, and every stat is its filter count', async () => {
    await mountImport()
    await previewTheSheet()
    await importAndStartOver()
    expect(await storedTransactions()).toBe(3)

    sheet.csv = HEADER + WHOLE_SHEET
    await previewTheSheet()

    // Four new rows: the tram pass, the market and its repeat (a sheet's repeats both come in),
    // the refund. Not the three the app holds, not the row whose amount does not read.
    expect(pillCount('new')).toBe(4)
    expect(pillCount('all')).toBe(8)
    expect(pillCount('existing')).toBe(3)
    expect(pillCount('waiting')).toBe(1)
    expect(pillCount('duplicates')).toBe(1)

    // Every stat is the count of its filter.
    expect(Number(textOf('import-preview-total'))).toBe(pillCount('all'))
    expect(Number(textOf('import-preview-new'))).toBe(pillCount('new'))
    expect(Number(textOf('import-preview-existing'))).toBe(pillCount('existing'))
    expect(Number(textOf('import-preview-waiting'))).toBe(pillCount('waiting'))

    // The import's one action says the same N.
    expect(executeButton()!.textContent).toBe('Import 4 new rows')
    expect(byTestId('import-execute-all')).toBeNull()
    expect(byTestId('import-execute-selected')).toBeNull()
    expect(byTestId('import-execute-new')).toBeNull()

    // The New filter lists those rows, and only them.
    byTestId('import-filter-new')!.click()
    await vi.waitFor(() => {
      expect(byTestId('import-filter-new')?.getAttribute('aria-pressed')).toBe('true')
    })
    expect(tableDescriptions()).toEqual([
      'Example tram pass',
      'Example market',
      'Example market',
      'Example refund',
    ])

    // The import adds what the New filter lists.
    await importAndStartOver()
    expect(await storedTransactions()).toBe(3 + 4)
  }, 30_000)

  it('drops by one when a new row is unticked, and comes back when it is ticked again', async () => {
    await mountImport()
    await previewTheSheet()
    await importAndStartOver()
    sheet.csv = HEADER + WHOLE_SHEET
    await previewTheSheet()
    expect(pillCount('new')).toBe(4)

    rowBox('Example refund').click()
    // It never imports under a stale count: the button waits for the recount.
    expect(executeButton()!.disabled).toBe(true)
    await vi.waitFor(() => {
      expect(pillCount('new')).toBe(3)
      expect(Number(textOf('import-preview-new'))).toBe(3)
      expect(executeButton()!.textContent).toBe('Import 3 new rows')
      expect(executeButton()!.disabled).toBe(false)
    })

    // Unticking a row the app holds already adds nothing and takes nothing away.
    rowBox('Example bakery').click()
    await vi.waitFor(() => {
      expect(executeButton()?.disabled).toBe(false)
    })
    expect(pillCount('new')).toBe(3)

    rowBox('Example refund').click()
    await vi.waitFor(() => {
      expect(pillCount('new')).toBe(4)
      expect(executeButton()!.textContent).toBe('Import 4 new rows')
    })

    await importAndStartOver()
    expect(await storedTransactions()).toBe(3 + 4)
  }, 30_000)

  it('says there is nothing new to import when the same sheet comes in again', async () => {
    sheet.csv = HEADER + WHOLE_SHEET
    await mountImport()
    await previewTheSheet()
    expect(executeButton()!.textContent).toBe('Import 7 new rows')
    await importAndStartOver()
    expect(await storedTransactions()).toBe(7)

    await previewTheSheet()
    expect(executeButton()!.textContent).toBe('Nothing new to import')
    expect(executeButton()!.disabled).toBe(true)
    expect(Number(textOf('import-preview-new'))).toBe(0)
    expect(byTestId('import-filter-new')).toBeNull()
    expect(pillCount('existing')).toBe(7)
  }, 30_000)
})

describe("the preview's buttons and pills", () => {
  it("are the redesign shell's, and the pills say which one is on", async () => {
    sheet.csv = HEADER + WHOLE_SHEET
    await mountImport()
    await previewTheSheet()

    const action = executeButton()!
    expect([...action.classList]).toEqual(expect.arrayContaining(shell.btnPrimary.split(' ')))
    const cancel = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Cancel'
    )!
    expect(cancel.classList.contains(shell.ctrlBtn)).toBe(true)
    expect(cancel.parentElement).toBe(action.parentElement)

    // Read again after each change: the pills are drawn again when the filter changes.
    const pillsNow = () => [
      ...byTestId('import-preview-filter')!.querySelectorAll<HTMLButtonElement>('button'),
    ]
    const pills = pillsNow()
    expect(pills.map((pill) => pill.textContent)).toEqual([
      'All (8)',
      'New (7)',
      'Waiting for you (1)',
      'Repeats (1)',
    ])
    for (const pill of pills) {
      expect(pill.classList.contains(shell.tabPill.split(' ')[0]!)).toBe(true)
      expect(pill.parentElement!.classList.contains(importStyles.filterPills.split(' ')[0]!)).toBe(
        true
      )
    }
    const on = () =>
      pillsNow()
        .filter((pill) => pill.classList.contains(shell.tabPillActive.split(' ')[0]!))
        .map((pill) => pill.textContent)
    expect(on()).toEqual(['All (8)'])
    expect(pills.map((pill) => pill.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
      'false',
    ])

    pills[1].click()
    await vi.waitFor(() => {
      expect(on()).toEqual(['New (7)'])
    })
    expect(pillsNow().map((pill) => pill.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
      'false',
    ])
  }, 30_000)
})
