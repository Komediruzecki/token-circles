/**
 * Source records in IndexedDB (the v14 store, shared/transactionSources.ts): the upgrade's backfill
 * of rows imported before it, what the local import writes beside each row, the deletes that keep
 * a deleted row's sources, the undo that removes them, and a backup's sources restored onto their
 * own transactions. The shared contract (shared/contract/scenarios/sourceRecords.ts) runs the same
 * rules through the API in both runtimes; this file reads the store itself.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backfillSourceOf, rawFingerprint } from '../../../../../shared/transactionSources'
import { DB_VERSION } from '../dbVersion'
import { adapter } from '../handlers/helpers'
import { getDB, SOURCES_STORE } from '../idb.js'
import { crossProfileTransferDelete, importExecute, importLogsDelete } from '../localHandlers.js'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

const DB_NAME = 'finance-manager'
const MAPPING = { date: 0, description: 1, amount: 2, means_of_payment: 3 }

type Row = Record<string, any>

async function rowsOf(store: string): Promise<Row[]> {
  return (await (await getDB()).getAll(store)) as Row[]
}

async function run(body: Record<string, unknown>): Promise<Row> {
  const res = await importExecute({ mapping: MAPPING, defaultCurrency: 'EUR', ...body })
  const answer = (await res.json()) as Row
  expect(res.status, JSON.stringify(answer)).toBe(200)
  return answer
}

describe('the v14 upgrade', () => {
  let db: IDBPDatabase | null = null

  afterEach(async () => {
    db?.close()
    db = null
    await deleteDB(DB_NAME)
    vi.resetModules()
  })

  /** A v13 database as the app shipped it: v12's stores and the retirement goals' own. */
  async function v13With(transactions: Row[]): Promise<void> {
    await deleteDB(DB_NAME)
    const v13 = await openDB(DB_NAME, 13, {
      upgrade(upgrading) {
        createV12Schema(upgrading)
        upgrading
          .createObjectStore('retirement_goals', { keyPath: 'id', autoIncrement: true })
          .createIndex('by_profile', 'profile_id')
      },
    })
    for (const row of transactions) await v13.put('transactions', row)
    v13.close()
  }

  async function openWithTodaysCode(): Promise<IDBPDatabase> {
    db?.close()
    vi.resetModules()
    const fresh = await import('../idb.js')
    db = (await fresh.getDB()) as unknown as IDBPDatabase
    return db
  }

  const IMPORTED: Row = {
    id: 1,
    profile_id: 1,
    date: '2026-01-02',
    description: 'Old import',
    amount: 12.5,
    type: 'expense',
    currency: 'EUR',
    means_of_payment: 'Everyday',
    beneficiary: 'Corner shop',
    import_id: 'old-batch',
    created_at: '2026-01-02T10:00:00.000Z',
  }

  it('gives every imported row one source from its stored columns, and typed rows none', async () => {
    await v13With([
      IMPORTED,
      {
        ...IMPORTED,
        id: 2,
        description: 'Old pay',
        amount: 900,
        type: 'income',
        beneficiary: 'Me',
        payor: 'Example employer',
      },
      { ...IMPORTED, id: 3, description: 'Typed by hand', import_id: null },
      { ...IMPORTED, id: 4, description: 'Blank stamp', import_id: '' },
    ])

    const upgraded = await openWithTodaysCode()
    expect(upgraded.version).toBe(DB_VERSION)
    const sources = (await upgraded.getAll(SOURCES_STORE)) as Row[]
    expect(sources.map((s) => [s.transaction_id, s.raw_description, s.raw_counterparty])).toEqual([
      [1, 'Old import', 'Corner shop'],
      [2, 'Old pay', 'Example employer'],
    ])
    expect(sources[0]).toMatchObject({
      profile_id: 1,
      side: 'both',
      kind: 'backfill',
      source_ref: null,
      external_id: null,
      posted_date: '2026-01-02',
      raw_amount: 12.5,
      raw_currency: 'EUR',
      raw_account: 'Everyday',
      raw_row: null,
      // No line was kept before source records: the key is all a backfilled source matches by.
      raw_fingerprint: null,
      occurrence: null,
      state: null,
      status: 'active',
      import_id: 'old-batch',
      row_number: null,
      created_at: '2026-01-02T10:00:00.000Z',
    })
    // The same function the Worker's backfill is checked against (import-source-records.test.ts).
    const { id: _id, updated_at: _updated, ...stored } = sources[0]
    const { updated_at: _expected, ...expected } = backfillSourceOf(IMPORTED, 'now')!
    expect(stored).toEqual(expected)

    // Opened again, nothing is added.
    const reopened = await openWithTodaysCode()
    expect(await reopened.getAll(SOURCES_STORE)).toHaveLength(2)
  })

  it('creates the store, with its indexes, in a new database', async () => {
    await deleteDB(DB_NAME)
    const fresh = await openWithTodaysCode()
    const store = fresh.transaction(SOURCES_STORE).store
    expect([...store.indexNames].sort()).toEqual(['by_profile', 'by_transaction'])
  })
})

describe('sources in local-first', () => {
  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    const db = await getDB()
    for (const store of ['profiles', 'transactions', SOURCES_STORE, 'accounts', 'import_logs']) {
      await db.clear(store)
    }
    await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01' })
    await db.add('profiles', { id: 2, name: 'Partner', created_at: '2026-01-01' })
    await db.add('accounts', {
      name: 'Everyday',
      type: 'giro',
      balance: 0,
      starting_balance: 0,
      currency: 'EUR',
      profile_id: 1,
    })
  })

  it('an import writes one source per row, naming its own transaction', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => [
      `2026-02-${String(i + 1).padStart(2, '0')}`,
      `Row ${i + 1}`,
      i % 2 === 0 ? `-${i + 1}.5` : `${i + 1}`,
      'Everyday',
    ])
    const answer = await run({ rows, importId: 'local-batch' })
    expect(answer).toMatchObject({ imported: 12, duplicates: 0 })

    const transactions = new Map((await rowsOf('transactions')).map((t) => [t.id, t]))
    const sources = await rowsOf(SOURCES_STORE)
    expect(sources).toHaveLength(12)
    sources.forEach((source, i) => {
      expect(transactions.get(source.transaction_id)?.description).toBe(`Row ${i + 1}`)
      expect(source).toMatchObject({
        profile_id: 1,
        side: 'both',
        kind: 'csv',
        source_ref: null,
        raw_description: `Row ${i + 1}`,
        raw_account: 'Everyday',
        raw_currency: 'EUR',
        status: 'active',
        state: null,
        import_id: 'local-batch',
        row_number: i + 1,
      })
      expect(source.raw_amount).toBeCloseTo(Number(rows[i][2]), 2)
      expect(JSON.parse(source.raw_row)).toEqual(rows[i])
    })
  })

  it('takes the kind and reference the Import page names, and a side for a statement row', async () => {
    await run({
      rows: [['2026-02-01', 'From the sheet', '-5', 'Everyday']],
      source: { kind: 'sheet', ref: '7' },
    })
    await run({
      rows: [
        ['2026-02-02', 'Card payment', '-7', 'Everyday'],
        ['2026-02-03', 'Refund', '3', 'Everyday'],
      ],
      source: { kind: 'csv', ref: 'statement-feb.csv', statement: true },
    })
    // The page names a sheet or a file, nothing else: a kind it cannot send reads as a file.
    await run({
      rows: [['2026-02-04', 'Claimed bank row', '-2', 'Everyday']],
      source: { kind: 'bank_api', ref: 'conn-1' },
    })
    const sources = await rowsOf(SOURCES_STORE)
    expect(sources.map((s) => [s.raw_description, s.kind, s.source_ref, s.side])).toEqual([
      ['From the sheet', 'sheet', '7', 'both'],
      ['Card payment', 'csv', 'statement-feb.csv', 'from'],
      ['Refund', 'csv', 'statement-feb.csv', 'to'],
      ['Claimed bank row', 'csv', 'conn-1', 'both'],
    ])
  })

  it('stores the fingerprint of each row as it came, and its place among identical lines', async () => {
    const bakery = ['2026-02-06', 'Bakery', '-3.80', 'Everyday']
    const parking = ['2026-02-06', 'Parking', '-1.50', 'Everyday']
    await run({ rows: [bakery, parking, parking] })
    // The Import page sends only the rows picked, each with its place in the whole file. The third
    // of three identical lines is one more parking, not either of the two stored.
    expect(await run({ rows: [parking], occurrences: [3] })).toMatchObject({
      imported: 1,
      duplicates: 0,
    })
    const sources = await rowsOf(SOURCES_STORE)
    expect(sources.map((s) => [s.raw_fingerprint, s.occurrence])).toEqual([
      [rawFingerprint(bakery), 1],
      [rawFingerprint(parking), 1],
      [rawFingerprint(parking), 2],
      [rawFingerprint(parking), 3],
    ])
  })

  it("keeps a bank statement's own line where the page sends it", async () => {
    const line = ['Card Payment', '2026-02-08 08:00:00', 'Parking', '-1.5', 'COMPLETED', '60.00']
    await run({
      rows: [['2026-02-08', 'Parking', '-1.50', 'Everyday']],
      sourceRows: [line],
      source: { kind: 'csv', ref: 'statement.csv', statement: true },
    })
    const [source] = await rowsOf(SOURCES_STORE)
    expect(JSON.parse(source.raw_row)).toEqual(line)
    expect(source).toMatchObject({ raw_fingerprint: rawFingerprint(line), occurrence: 1 })
  })

  it("a pending row that books takes the booked line's fingerprint", async () => {
    const mapping = { ...MAPPING, state: 4 }
    const pending = ['2026-02-09', 'Hotel deposit', '-80.00', 'Everyday', 'pending']
    const booked = ['2026-02-11', 'Hotel deposit', '-84.50', 'Everyday', 'booked']
    await run({ rows: [pending], mapping })
    expect(await run({ rows: [booked], mapping })).toMatchObject({ imported: 0, booked: 1 })
    const [source] = await rowsOf(SOURCES_STORE)
    expect(source).toMatchObject({
      state: 'booked',
      raw_fingerprint: rawFingerprint(booked),
      occurrence: 1,
    })
    expect(JSON.parse(source.raw_row)).toEqual(booked)
  })

  it('a preview writes no source', async () => {
    await run({ rows: [['2026-02-04', 'Preview only', '-1', 'Everyday']], dry_run: true })
    expect(await rowsOf(SOURCES_STORE)).toEqual([])
  })

  it('a delete of one row or a selection keeps a minimal record; Delete all removes every record', async () => {
    const mapping = { ...MAPPING, beneficiary: 4, type: 5, category: 6 }
    const rows = [
      ['2026-04-11', 'One', '-1', 'Everyday', 'Shop One', 'Expense', 'Food'],
      ['2026-04-12', 'Two', '-2', 'Everyday', 'Shop Two', 'Expense', 'Food'],
      ['2026-04-13', 'Three', '-3', 'Everyday', 'Shop Three', 'Expense', 'Food'],
      ['2026-04-14', 'Four', '-4', 'Everyday', 'Shop Four', 'Expense', 'Food'],
    ]
    await run({ rows, mapping, importId: 'local-deletes' })
    const id = async (description: string) =>
      (await rowsOf('transactions')).find((t) => t.description === description)!.id as number
    const sourceOf = async (description: string) =>
      (await rowsOf(SOURCES_STORE)).find((s) => s.raw_description === description)!

    await adapter.deleteTransaction(await id('One'))
    await adapter.bulkDeleteTransactions([await id('Two')])
    for (const text of ['One', 'Two']) {
      const tombstone = await sourceOf(text)
      expect(tombstone).toMatchObject({
        status: 'deleted',
        transaction_id: null,
        // Cleared: the matcher never reads them for a deleted row.
        raw_row: null,
        raw_type: '',
        raw_category: '',
        raw_counterparty: '',
        // Kept: what the key, raw, external-id and pending passes and the list read.
        kind: 'csv',
        raw_account: 'Everyday',
        raw_currency: 'EUR',
        occurrence: 1,
        import_id: 'local-deletes',
      })
      expect(typeof tombstone.raw_fingerprint).toBe('string')
    }
    expect(await sourceOf('Three')).toMatchObject({
      status: 'active',
      transaction_id: await id('Three'),
      raw_counterparty: 'Shop Three',
      raw_type: 'Expense',
      raw_category: 'Food',
    })
    // The minimal record still keeps the rows out.
    expect(await run({ rows, mapping })).toMatchObject({ imported: 0, duplicates: 4 })

    // Deleting every transaction of the profile forgets them all, tombstones included, so the
    // next import brings every row back.
    await adapter.deleteAllTransactions([1])
    expect(await rowsOf(SOURCES_STORE)).toEqual([])
    expect(await run({ rows, mapping })).toMatchObject({ imported: 4, duplicates: 0 })
  })

  it("deleting a cross-profile transfer keeps its legs' sources, marked deleted", async () => {
    const db = await getDB()
    const legs = [
      { profile_id: 1, type: 'expense', description: 'Lent', amount: 20, date: '2026-03-05' },
      { profile_id: 2, type: 'income', description: 'Borrowed', amount: 20, date: '2026-03-05' },
    ]
    const ids: number[] = []
    for (const leg of legs) {
      ids.push((await db.add('transactions', { ...leg, transfer_group_id: 'group-1' })) as number)
    }
    await db.add(SOURCES_STORE, {
      profile_id: 1,
      transaction_id: ids[0],
      kind: 'csv',
      status: 'active',
      import_id: 'planted',
    })

    const res = await crossProfileTransferDelete({ p1: 'group-1' })
    expect(res.status).toBe(200)
    expect(await rowsOf(SOURCES_STORE)).toEqual([
      expect.objectContaining({ transaction_id: null, status: 'deleted', import_id: 'planted' }),
    ])
  })

  it("undoing an import removes that batch's sources and no others", async () => {
    await run({ rows: [['2026-03-06', 'Undone', '-6', 'Everyday']], importId: 'local-undo' })
    await run({ rows: [['2026-03-07', 'Kept', '-7', 'Everyday']], importId: 'local-keep' })
    const db = await getDB()
    const logId = (await db.add('import_logs', {
      profile_id: 1,
      import_id: 'local-undo',
      source: 'march.csv',
      imported: 1,
    })) as number

    const res = await importLogsDelete({ p1: String(logId) })
    expect(await res.json()).toEqual({ deleted: 1, import_id: 'local-undo' })
    expect((await rowsOf(SOURCES_STORE)).map((s) => s.import_id)).toEqual(['local-keep'])
  })

  it('refuses a backup whose source names a transaction it does not carry, or repeats an id', async () => {
    await run({ rows: [['2026-04-04', 'Kept', '-1', 'Everyday']] })
    const file = await adapter.exportData()
    const [source] = file.transactionSources!
    const missing = { ...file, transactionSources: [{ ...source, transaction_id: 999_999 }] }
    await expect(adapter.importData(missing)).rejects.toThrow(
      'transactionSources[0].transaction_id references missing transaction 999999'
    )
    const twice = {
      ...file,
      transactionSources: [
        { ...source, kind: 'v1', source_ref: 'token:a', external_id: 'TX-1' },
        { ...source, kind: 'v1', source_ref: 'token:a', external_id: 'TX-1', transaction_id: null },
      ],
    }
    await expect(adapter.importData(twice)).rejects.toThrow(
      'transactionSources[1] repeats external id TX-1'
    )
    // Nothing was replaced.
    expect(await rowsOf(SOURCES_STORE)).toHaveLength(1)
  })

  it('a backup restored points each source at its own transaction', async () => {
    await run({
      rows: [
        ['2026-04-01', 'Kept one', '-1', 'Everyday'],
        ['2026-04-02', 'Kept two', '-2', 'Everyday'],
        ['2026-04-03', 'Deleted one', '-3', 'Everyday'],
      ],
    })
    const deleted = (await rowsOf('transactions')).find((t) => t.description === 'Deleted one')!
    await adapter.deleteTransaction(deleted.id)

    const file = await adapter.exportData()
    expect(file.transactionSources).toHaveLength(3)
    await adapter.importData(file)

    const transactions = new Map((await rowsOf('transactions')).map((t) => [t.id, t]))
    const restored = await rowsOf(SOURCES_STORE)
    expect(
      restored.map((s) => [
        s.raw_description,
        s.status,
        transactions.get(s.transaction_id)?.description ?? null,
        s.profile_id === transactions.get(s.transaction_id)?.profile_id,
      ])
    ).toEqual([
      ['Kept one', 'active', 'Kept one', true],
      ['Kept two', 'active', 'Kept two', true],
      ['Deleted one', 'deleted', null, false],
    ])
  })
})
