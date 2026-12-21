/**
 * The Import page says where its rows came from, so each row it imports keeps a source record
 * (shared/transactionSources.ts) that the next import recognises it by: an uploaded file by its
 * name, and a bank statement by its name too, each line recording one side of a move, as a row
 * of one account's statement does. Through the page's own flow (createImportFlow) and the
 * local-first router on fake-indexeddb. Every line of the statement is made up.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultBankImportRulesSpec } from '../../../../../shared/bankImport/rulesSpec'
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

/** A keyword the person added to the profile's bank rules. */
async function saveWord(keyword: string, category: string) {
  const { importRulesPut } = await import('../../../core/storage/handlers/importRules')
  const saved = await importRulesPut({
    ...defaultBankImportRulesSpec(),
    categoryRules: [{ category, keywords: [keyword] }],
  })
  expect(saved.status).toBe(200)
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

  it('a bank row a word of the person’s files is recorded as the app’s, whichever rows are ticked', async () => {
    await saveWord('test parking', 'Snacks')
    const flow = await open('bank-imports')
    flow.init()
    await vi.waitFor(() => {
      expect(flow.bankAccounts().map((a) => a.name)).toContain('Test Giro')
    })
    const lines = ['TEST KIOSK 0001', 'TEST PARKING 0002', 'TEST KIOSK 0003', 'TEST PARKING 0004']
    const file = new File(
      [
        [
          REVOLUT_HEADER,
          ...lines.map(
            (name, i) =>
              `CARD_PAYMENT,Current,2026-02-0${i + 3} 09:00:00,2026-02-0${i + 3} 09:00:05,${name},-${i + 1}.00,0.00,EUR,COMPLETED,0.00`
          ),
        ].join('\n'),
      ],
      'statement-2026-02.csv',
      { type: 'text/csv' }
    )
    flow.handleBankFileSelect({ target: { files: [file], value: '' } } as unknown as Event)
    await vi.waitFor(() => {
      expect(flow.bankFiles().map((f) => f.bankId)).toEqual(['revolut'])
      expect(flow.loading()).toBe(false)
    })
    flow.updateBankFile(0, { targetAccount: 'Test Giro' })
    await flow.processBankFiles()
    await flow.goToPreview()
    // The first row is left out, so each row sent sits one place before its place in the file.
    flow.toggleRow(0)
    await flow.handleImport('selected')
    await vi.waitFor(() => {
      expect(flow.loading()).toBe(false)
    })
    expect(flow.error()).toBeNull()

    const db = await getDB()
    const names = new Map(
      ((await db.getAll('categories')) as { id: number; name: string }[]).map((c) => [c.id, c.name])
    )
    const stored = (await db.getAll('transactions')) as Record<string, unknown>[]
    expect(
      stored.map((t) => [t.description, names.get(t.category_id as number), t.filed_by])
    ).toEqual([
      ['TEST PARKING 0002', 'Snacks', 'word'],
      ['TEST KIOSK 0003', undefined, null],
      ['TEST PARKING 0004', 'Snacks', 'word'],
    ])
    expect(stored.map((t) => t.filed_category_id ?? null)).toEqual(
      stored.map((t) => (t.filed_by ? t.category_id : null))
    )
  })

  it('two statements at once, each line the side of its own account, so a move between them links', async () => {
    await (
      await getDB()
    ).add('accounts', {
      id: 6,
      profile_id: 1,
      name: 'Test Jar',
      type: 'savings',
      currency: 'EUR',
      balance: 0,
    })
    const flow = await open('bank-imports')
    flow.init()
    await vi.waitFor(() => {
      expect(flow.bankAccounts().map((a) => a.name)).toEqual(
        expect.arrayContaining(['Test Giro', 'Test Jar'])
      )
    })
    const file = (name: string, rows: string[]) =>
      new File([[REVOLUT_HEADER, ...rows].join('\n')], name, { type: 'text/csv' })
    // The move out of the giro on its statement, and into the jar on the jar's.
    const giro = file('giro-2026-02.csv', [
      'TRANSFER,Current,2026-02-05 09:00:00,2026-02-05 09:00:05,To Test Jar,-50.00,0.00,EUR,COMPLETED,0.00',
      'CARD_PAYMENT,Current,2026-02-06 09:00:00,2026-02-06 09:00:05,KONZUM TEST STORE 0000,-12.00,0.00,EUR,COMPLETED,0.00',
    ])
    const jar = file('jar-2026-02.csv', [
      'TRANSFER,Savings,2026-02-05 09:00:00,2026-02-05 09:00:07,From Test Giro,50.00,0.00,EUR,COMPLETED,0.00',
    ])
    flow.handleBankFileSelect({ target: { files: [giro, jar], value: '' } } as unknown as Event)
    await vi.waitFor(() => {
      expect(flow.bankFiles().map((f) => f.bankId)).toEqual(['revolut', 'revolut'])
      expect(flow.loading()).toBe(false)
    })
    flow.updateBankFile(0, { targetAccount: 'Test Giro' })
    flow.updateBankFile(1, { targetAccount: 'Test Jar' })
    await flow.processBankFiles()
    expect(flow.error()).toBeNull()
    await flow.goToPreview()
    await flow.handleImport('all')
    await vi.waitFor(() => {
      expect(flow.loading()).toBe(false)
    })

    expect(flow.error()).toBeNull()
    // The giro's line records the money leaving it and the jar's the money arriving, so the two
    // lines are one move: one transfer that keeps both.
    const kept = (await (await getDB()).getAll(SOURCES_STORE)) as Record<string, unknown>[]
    expect(kept.map((s) => [s.raw_description, s.side])).toEqual([
      ['To Test Jar', 'from'],
      ['KONZUM TEST STORE 0000', 'from'],
      ['From Test Giro', 'to'],
    ])
    expect(kept[0].transaction_id).toBe(kept[2].transaction_id)
    const transactions = (await (await getDB()).getAll('transactions')) as Record<string, unknown>[]
    expect(transactions.map((t) => [t.type, t.account_id, t.transfer_account_id ?? null])).toEqual(
      expect.arrayContaining([
        ['transfer', 5, 6],
        ['expense', 5, null],
      ])
    )
    expect(transactions).toHaveLength(2)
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
