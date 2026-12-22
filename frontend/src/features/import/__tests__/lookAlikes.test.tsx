/**
 * A statement row that looks like a transaction already here (shared/lookAlikes.ts), on the
 * summary a bank file opens on and in the preview's findings: named, still picked, and left out of
 * the import with one press, which another press takes back. The real flow and the local-first
 * router run behind both. Every line, name and amount is invented.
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

describe('a statement row that looks like a transaction already here', () => {
  it('is named, and one press leaves it out of the import', async () => {
    const flow = await openStatement([
      line('2026-06-12', 'Quimby Bakery', '-4.85'),
      line('2026-06-12', 'Zorblatt Trams', '-1.50'),
      line('2026-06-12', 'Zorblatt Trams', '-1.50'),
    ])
    // Both tram tickets are picked, and so is the row in question.
    expect([...flow.selectedRows()]).toEqual([0, 1, 2])
    expect(text('import-summary-import')).toEqual(['Import 3 new rows'])
    expect(text('import-summary-look-alike')).toEqual([
      '1 entry looks like a transaction you already have (Bread). Leave it out if it is the same payment.',
    ])
    expect(text('import-issue-notes')).toEqual([expect.stringContaining('1 row looks like')])
    expect(text('import-look-alike-toggle')).toEqual(['Leave it out', 'Leave it out'])

    all('import-look-alike-toggle')[0].click()
    await vi.waitFor(() => {
      expect(text('import-summary-import')).toEqual(['Import 2 new rows'])
    })
    expect(text('import-summary-look-alike')).toEqual([
      '1 entry that looks like a transaction you already have (Bread) stays out.',
    ])
    expect(text('import-look-alike-toggle')).toEqual(['Bring it in', 'Bring it in'])

    // And back, from the findings.
    all('import-look-alike-toggle')[1].click()
    await vi.waitFor(() => {
      expect(text('import-summary-import')).toEqual(['Import 3 new rows'])
    })
    all('import-look-alike-toggle')[1].click()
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
  })

  it('stays out when the preview is opened again, by the columns, and another file starts afresh', async () => {
    const lines = [
      line('2026-06-12', 'Quimby Bakery', '-4.85'),
      line('2026-06-12', 'Zorblatt Trams', '-1.50'),
    ]
    const flow = await openStatement(lines)
    all('import-look-alike-toggle')[0].click()
    // Check the columns, then on to the preview, which reads the same rows again.
    flow.setActiveStep('mapping')
    await flow.goToPreview()
    expect([...flow.selectedRows()]).toEqual([1])
    expect(text('import-look-alike-toggle')).toEqual(['Bring it in', 'Bring it in'])

    // Brought in again, it stays in.
    all('import-look-alike-toggle')[0].click()
    flow.setActiveStep('mapping')
    await flow.goToPreview()
    expect([...flow.selectedRows()]).toEqual([0, 1])

    // The same file read again is another import: nothing is carried over.
    all('import-look-alike-toggle')[0].click()
    expect([...flow.selectedRows()]).toEqual([1])
    await flow.processBankFiles()
    await flow.goToPreview()
    expect([...flow.selectedRows()]).toEqual([0, 1])
  })

  it('says there is nothing new when it was the only one, and still brings it in', async () => {
    const flow = await openStatement([line('2026-06-12', 'Quimby Bakery', '-4.85')])
    all('import-look-alike-toggle')[0].click()
    await vi.waitFor(() => {
      expect(text('import-summary-line')).toEqual(['N26 file recognised: nothing new to import.'])
    })
    expect(flow.importAction().disabled).toBe(true)
    all('import-look-alike-toggle')[0].click()
    await vi.waitFor(() => {
      expect(text('import-summary-import')).toEqual(['Import 1 new row'])
    })
  })

  it('is said after a Sync, which has no preview, and not again after an import that had one', async () => {
    const summaries: ImportSummary[] = []
    const flow = await openStatement([line('2026-06-12', 'Quimby Bakery', '-4.85')], (summary) =>
      summaries.push(summary)
    )
    // Sync sends every row (ConnectedSources), the preview's button the ticked ones.
    await flow.handleImport('all')
    expect(summaries.map((s) => s.lookAlike)).toEqual([
      '1 row looks like a transaction you already had (Bread): same account and amount, at most 5 days apart. If it is the same payment, delete one of the two in Transactions, or it counts twice.',
    ])
    dispose?.()
    const db = await getDB()
    for (const store of ['transactions', 'transaction_sources'] as const) {
      for (const row of await db.getAll(store)) {
        if (store === 'transaction_sources' || row.import_id) await db.delete(store, row.id)
      }
    }
    const again = await openStatement([line('2026-06-12', 'Quimby Bakery', '-4.85')], (summary) =>
      summaries.push(summary)
    )
    await again.handleImport('selected')
    expect(summaries.map((s) => [s.imported, s.lookAlike])).toEqual([
      [1, expect.any(String)],
      [1, ''],
    ])
  })

  it('has no such line without one', async () => {
    await openStatement([line('2026-06-12', 'Zorblatt Trams', '-1.50')])
    expect(all('import-summary-look-alike')).toEqual([])
    expect(all('import-look-alike-toggle')).toEqual([])
  })
})
