/**
 * A statement row that looks like a payment the person added (shared/joinedLines.ts), on the
 * summary a bank file opens on and in the preview's findings: the pair itself, with Same payment
 * and Two payments, the sentence that says what happens, the import's count without the rows that
 * join, one button for every pair, and the untick that still leaves a row out with nothing kept.
 * The real flow and the local-first router run behind both. Every line, name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { BankImportSummary } from '../BankImportSummary'
import { ImportFindings } from '../ImportFindings'
import type { ImportFlow, ImportSummary } from '../importFlow'

type Db = { add(store: string, row: unknown): Promise<unknown> }

const N26_HEADER =
  '"Booking Date","Value Date","Partner Name","Partner Iban",Type,"Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency","Exchange Rate"'
const line = (day: string, partner: string, amount: string) =>
  `${day},${day},"${partner}",,Presentment,,"Main Account",${amount},,,`

let dispose: (() => void) | undefined
let host: HTMLElement

beforeAll(async () => {
  await Promise.all([import('../importFlow'), import('../../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  // In the rows' own year: a date of any other names its year.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 6, 2, 12) })
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  const add = (db as unknown as Db).add.bind(db)
  await add('profiles', { id: 1, name: 'Home', created_at: '2026-01-01T00:00:00.000Z' })
  await add('accounts', {
    id: 5,
    profile_id: 1,
    name: 'Test Giro',
    type: 'giro',
    currency: 'EUR',
    balance: 0,
  })
  // Added in the app the day before the bank books it.
  await add('transactions', {
    profile_id: 1,
    account_id: 5,
    type: 'expense',
    description: 'Bread',
    amount: 4.85,
    amount_local: 4.85,
    exchange_rate: 1,
    currency: 'EUR',
    date: '2026-06-11',
    category_id: null,
    import_id: null,
  })
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.innerHTML = ''
  vi.useRealTimers()
})

/** The statement read and dry-run, with the summary and the findings on the page. */
async function openStatement(
  lines: string[],
  onImported?: (summary: ImportSummary) => void
): Promise<ImportFlow> {
  setPage('import')
  const { createImportFlow } = await import('../importFlow')
  let flow!: ImportFlow
  dispose = render(() => {
    flow = createImportFlow({ initialTab: 'bank-imports', onImported })
    flow.init()
    return (
      <>
        <BankImportSummary
          flow={flow}
          imported={() => false}
          onOtherAccount={() => undefined}
          onCheckColumns={() => undefined}
          onCancel={() => undefined}
        />
        <ImportFindings flow={flow} />
      </>
    )
  }, host)
  await vi.waitFor(() => {
    expect(flow.bankAccounts().map((a) => a.name)).toContain('Test Giro')
  })
  const file = new File([[N26_HEADER, ...lines].join('\n')], 'n26.csv', { type: 'text/csv' })
  flow.handleBankFileSelect({ target: { files: [file], value: '' } } as unknown as Event)
  await vi.waitFor(() => {
    expect(flow.bankFiles().map((f) => f.bankId)).toEqual(['n26'])
    expect(flow.loading()).toBe(false)
  })
  flow.updateBankFile(0, { targetAccount: 'Test Giro' })
  await flow.processBankFiles()
  await flow.goToPreview()
  await vi.waitFor(() => {
    expect(flow.newRowCount()).not.toBeNull()
  })
  return flow
}

const all = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-test-id="${id}"]`)]
const text = (id: string) => all(id).map((el) => el.textContent?.replace(/\u00a0/g, ' ').trim())

const pressed = (label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('[data-test-id="import-join-pair"] button')]
    .filter((button) => button.textContent === label)
    .map((button) => button.getAttribute('aria-pressed'))
const press = (label: string, at = 0) => {
  const buttons = [
    ...host.querySelectorAll<HTMLButtonElement>('[data-test-id="import-join-pair"] button'),
  ].filter((button) => button.textContent === label)
  buttons[at].click()
}

async function sourcesOf(description: string): Promise<number> {
  const db = await getDB()
  const row = (await db.getAll('transactions')).find((t) => t.description === description)
  return (await db.getAll('transaction_sources')).filter((s) => s.transaction_id === row?.id).length
}

describe('a statement row that looks like a payment the person added', () => {
  it('is the pair itself, Same payment, and not a new row', async () => {
    const flow = await openStatement([
      line('2026-06-12', 'Quimby Bakery', '-4.85'),
      line('2026-06-12', 'Zorblatt Trams', '-1.50'),
      line('2026-06-12', 'Zorblatt Trams', '-1.50'),
    ])
    expect([...flow.selectedRows()]).toEqual([0, 1, 2])
    expect(text('import-summary-joins')).toEqual(['1 entry joins a payment you added (Bread).'])
    // On the summary and in the findings, each the same pair.
    expect(all('import-join-pair')).toHaveLength(2)
    expect(text('import-join-pair')[0]).toContain('Quimby Bakery')
    expect(text('import-join-pair')[0]).toContain('Bread')
    expect(pressed('Same payment')).toEqual(['true', 'true'])
    await vi.waitFor(() => {
      expect(text('import-summary-import')).toEqual(['Import 2 new rows'])
    })
    // The list says what the row does instead of asking for a category.
    expect(flow.categoryCell(0)).toBe('Joins Bread, 11\u00a0Jun')

    press('Two payments')
    await vi.waitFor(() => {
      expect(text('import-summary-import')).toEqual(['Import 3 new rows'])
    })
    expect(text('import-summary-joins')).toEqual(['1 entry may be a payment you added.'])
    press('Same payment', 1)
    await vi.waitFor(() => {
      expect(text('import-summary-import')).toEqual(['Import 2 new rows'])
    })

    await flow.handleImport('selected')
    const stored = await (await getDB()).getAll('transactions')
    expect(stored.map((t) => t.description).sort()).toEqual([
      'Bread',
      'Zorblatt Trams',
      'Zorblatt Trams',
    ])
    expect(await sourcesOf('Bread')).toBe(1)
  })

  it('turns every pair with one button, and an unticked row stays out with nothing kept', async () => {
    const flow = await openStatement([
      line('2026-06-12', 'Quimby Bakery', '-4.85'),
      line('2026-06-12', 'Zorblatt Trams', '-1.50'),
    ])
    expect(text('import-join-all')).toEqual(['Join none', 'Join none'])
    all('import-join-all')[0].click()
    expect(pressed('Two payments')).toEqual(['true', 'true'])
    expect(text('import-join-all')).toEqual(['Join all', 'Join all'])
    all('import-join-all')[1].click()
    expect(pressed('Same payment')).toEqual(['true', 'true'])

    flow.toggleRow(0)
    await vi.waitFor(() => {
      expect(text('import-summary-import')).toEqual(['Import 1 new row'])
    })
    expect(all('import-summary-joins')).toEqual([])
    await flow.handleImport('selected')
    const db = await getDB()
    expect((await db.getAll('transactions')).map((t) => t.description).sort()).toEqual([
      'Bread',
      'Zorblatt Trams',
    ])
    expect(await sourcesOf('Bread')).toBe(0)
  })

  it('says there is nothing new when it was the only one, and still joins it', async () => {
    const summaries: ImportSummary[] = []
    const flow = await openStatement([line('2026-06-12', 'Quimby Bakery', '-4.85')], (summary) =>
      summaries.push(summary)
    )
    await vi.waitFor(() => {
      expect(text('import-summary-line')).toEqual(['N26 file recognised: nothing new to import.'])
      expect(text('import-summary-import')).toEqual(['Import (no new rows)'])
    })
    await flow.handleImport('selected')
    expect(summaries.map((s) => [s.text, s.joined])).toEqual([['0 added, 1 joined.', 1]])
    expect(await sourcesOf('Bread')).toBe(1)
  })

  it('joins after a Sync, which has no preview, when nothing speaks against it', async () => {
    const summaries: ImportSummary[] = []
    const flow = await openStatement(
      [line('2026-06-12', 'Quimby Bakery', '-4.85'), line('2026-06-12', 'Zorblatt Trams', '-1.50')],
      (summary) => summaries.push(summary)
    )
    // Sync sends every row (ConnectedSources), the preview's button the ticked ones.
    await flow.handleImport('all')
    expect(summaries.map((s) => [s.text, s.joined, s.lookAlike])).toEqual([
      ['1 added, 1 joined.', 1, ''],
    ])
  })

  it('has no pairs without one', async () => {
    await openStatement([line('2026-06-12', 'Zorblatt Trams', '-1.50')])
    expect(all('import-join-pairs')).toEqual([])
    expect(all('import-summary-joins')).toEqual([])
  })
})
