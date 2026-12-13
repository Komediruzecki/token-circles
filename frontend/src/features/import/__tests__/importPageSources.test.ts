/**
 * The Import page says where its rows came from, so each row it imports keeps a source record
 * (shared/transactionSources.ts) that the next import recognises it by: an uploaded file by its
 * name, and a bank statement by its name too, each line recording one side of a move, as a row
 * of one account's statement does. Through the page's own flow (createImportFlow) and the
 * local-first router on fake-indexeddb. Every line of the statement is made up.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB, SOURCES_STORE } from '../../../core/storage/idb'
import type { ImportFlow } from '../importFlow'

let dispose: (() => void) | undefined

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
  await db.add('profiles', { id: 1, name: 'Home', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  await db.add('accounts', {
    id: 5,
    profile_id: 1,
    name: 'Test Giro',
    type: 'giro',
    currency: 'EUR',
    balance: 0,
  })
})

afterEach(() => {
  dispose?.()
  dispose = undefined
})

async function open(tab: 'file-upload' | 'bank-imports'): Promise<ImportFlow> {
  setPage('import')
  const { createImportFlow } = await import('../importFlow')
  let flow!: ImportFlow
  dispose = createRoot((done) => {
    flow = createImportFlow({ initialTab: tab, autoResetAfterImport: false })
    return done
  })
  return flow
}

/** Each stored source: the description it was read with, its connection and its side. */
async function sources(): Promise<Record<string, unknown>[]> {
  const rows = (await (await getDB()).getAll(SOURCES_STORE)) as Record<string, unknown>[]
  return rows.map((s) => ({
    description: s.raw_description,
    kind: s.kind,
    ref: s.source_ref,
    side: s.side,
  }))
}

const CSV = ['Date,Description,Amount', '2026-02-01,Bakery,-3.80', '2026-02-02,Refund,12.00'].join(
  '\n'
)

const REVOLUT_HEADER =
  'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance'

function statement(): File {
  const rows = [
    'CARD_PAYMENT,Current,2026-02-03 09:00:00,2026-02-03 09:00:05,KONZUM TEST STORE 0000,-12.00,0.00,EUR,COMPLETED,0.00',
    'CARD_REFUND,Current,2026-02-04 09:00:00,2026-02-04 09:00:05,TEST SHOP REFUND 0000,7.50,0.00,EUR,COMPLETED,0.00',
  ]
  return new File([[REVOLUT_HEADER, ...rows].join('\n')], 'statement-2026-02.csv', {
    type: 'text/csv',
  })
}

describe('the Import page names the source of each row it imports', () => {
  it('an uploaded file by its name, each row naming both sides', async () => {
    const flow = await open('file-upload')
    flow.handleFileSelect({
      target: { files: [new File([CSV], 'household-feb.csv', { type: 'text/csv' })] },
    } as unknown as Event)
    await vi.waitFor(() => {
      expect(flow.activeStep()).toBe('mapping')
      expect(flow.loading()).toBe(false)
    })
    await flow.goToPreview()
    await flow.handleImport('all')
    await vi.waitFor(() => {
      expect(flow.loading()).toBe(false)
    })

    expect(flow.error()).toBeNull()
    expect(await sources()).toEqual([
      { description: 'Bakery', kind: 'csv', ref: 'household-feb.csv', side: 'both' },
      { description: 'Refund', kind: 'csv', ref: 'household-feb.csv', side: 'both' },
    ])
  })

  it('a bank statement by its name, each line one side of a move', async () => {
    const flow = await open('bank-imports')
    flow.init()
    await vi.waitFor(() => {
      expect(flow.bankAccounts().map((a) => a.name)).toContain('Test Giro')
    })
    // What the file input on the Bank Imports tab hands the flow.
    flow.handleBankFileSelect({ target: { files: [statement()], value: '' } } as unknown as Event)
    await vi.waitFor(() => {
      expect(flow.bankFiles().map((f) => f.bankId)).toEqual(['revolut'])
      expect(flow.loading()).toBe(false)
    })
    flow.updateBankFile(0, { targetAccount: 'Test Giro' })
    await flow.processBankFiles()
    expect(flow.error()).toBeNull()
    await flow.goToPreview()
    await flow.handleImport('all')
    await vi.waitFor(() => {
      expect(flow.loading()).toBe(false)
    })

    expect(flow.error()).toBeNull()
    expect(await sources()).toEqual([
      {
        description: 'KONZUM TEST STORE 0000',
        kind: 'csv',
        ref: 'statement-2026-02.csv',
        side: 'from',
      },
      {
        description: 'TEST SHOP REFUND 0000',
        kind: 'csv',
        ref: 'statement-2026-02.csv',
        side: 'to',
      },
    ])
    // Each keeps the line the bank wrote, not the canonical row the adapter made of it.
    const kept = (await (await getDB()).getAll(SOURCES_STORE)) as Record<string, unknown>[]
    expect(kept.map((s) => JSON.parse(String(s.raw_row)))).toEqual([
      'CARD_PAYMENT,Current,2026-02-03 09:00:00,2026-02-03 09:00:05,KONZUM TEST STORE 0000,-12.00,0.00,EUR,COMPLETED,0.00'.split(
        ','
      ),
      'CARD_REFUND,Current,2026-02-04 09:00:00,2026-02-04 09:00:05,TEST SHOP REFUND 0000,7.50,0.00,EUR,COMPLETED,0.00'.split(
        ','
      ),
    ])
  })

  it('a row picked on its own keeps its place among the identical lines of its file', async () => {
    const flow = await open('file-upload')
    const file = [
      'Date,Description,Amount',
      '2026-02-05,Parking,-1.50',
      '2026-02-05,Parking,-1.50',
      '2026-02-06,Bakery,-3.80',
    ].join('\n')
    flow.handleFileSelect({
      target: { files: [new File([file], 'parking.csv', { type: 'text/csv' })] },
    } as unknown as Event)
    await vi.waitFor(() => {
      expect(flow.activeStep()).toBe('mapping')
      expect(flow.loading()).toBe(false)
    })
    await flow.goToPreview()
    flow.toggleAll(false)
    flow.toggleRow(1)
    await flow.handleImport('selected')
    await vi.waitFor(() => {
      expect(flow.loading()).toBe(false)
    })

    expect(flow.error()).toBeNull()
    const kept = (await (await getDB()).getAll(SOURCES_STORE)) as Record<string, unknown>[]
    expect(kept.map((s) => [s.raw_description, s.occurrence])).toEqual([['Parking', 2]])
  })
})
