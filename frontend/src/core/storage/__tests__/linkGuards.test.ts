/**
 * The guards on L2's link and unlink paths in local-first (L3), as the Worker has them
 * (worker/test/link-guards.test.ts): each write reads its rows again inside its own transaction
 * and refuses with ROW_GUARD_MESSAGES when another device changed or deleted one since the plan read it
 * (shared/rowGuard.ts). The other device's change is started from inside the plan (a wrapped
 * planReviewLink, planImport or planUnlink), as a write transaction of its own: IndexedDB runs it
 * before the handler's write, which is opened after the plan. Every name and amount is invented.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { processFiles } from '../../../../../shared/bankImport/process'
import { autoDetectMapping } from '../../../../../shared/importMapping'
import { ROW_GUARD_MESSAGES } from '../../../../../shared/rowGuard'
import { undoLinksOfImport } from '../handlers/transferReviews.js'
import { getDB } from '../idb.js'
import { importExecute, transactionUnlink, transferReviewsDecide } from '../localHandlers.js'
import type * as ImportPlan from '../../../../../shared/importPlan'
import type * as TransferReviews from '../../../../../shared/transferReviews'

/** The other device's change, started the next time a wrapped plan runs. */
let otherDevice: (() => void) | null = null
const fire = () => {
  const step = otherDevice
  otherDevice = null
  step?.()
}

vi.mock('../../../../../shared/transferReviews', async (importOriginal) => {
  const actual = await importOriginal<typeof TransferReviews>()
  return {
    ...actual,
    planReviewLink: (...args: Parameters<typeof actual.planReviewLink>) => {
      fire()
      return actual.planReviewLink(...args)
    },
    planUnlink: (...args: Parameters<typeof actual.planUnlink>) => {
      fire()
      return actual.planUnlink(...args)
    },
  }
})
vi.mock('../../../../../shared/importPlan', async (importOriginal) => {
  const actual = await importOriginal<typeof ImportPlan>()
  return {
    ...actual,
    planImport: (...args: Parameters<typeof actual.planImport>) => {
      fire()
      return actual.planImport(...args)
    },
  }
})

type Row = Record<string, any>

/** Date, description, amount, category, means of payment, type, notes. */
const MAPPING = {
  date: 0,
  description: 1,
  amount: 2,
  category: 3,
  means_of_payment: 4,
  type: 5,
  notes: 6,
}
const TYPES = { Everyday: 'account', Savings: 'account', Cafes: 'expense' }

beforeEach(async () => {
  otherDevice = null
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of [
    'profiles',
    'transactions',
    'transaction_sources',
    'transfer_reviews',
    'account_anchors',
    'categories',
    'accounts',
    'settings',
  ]) {
    await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Test', created_at: '2026-01-01' })
})

async function run(rows: string[][], importId: string): Promise<Response> {
  return importExecute({ rows, mapping: MAPPING, categoryTypes: TYPES, importId })
}

async function rows(): Promise<Row[]> {
  const all = (await (await getDB()).getAllFromIndex('transactions', 'by_profile', 1)) as Row[]
  return all.sort((a, b) => a.id - b.id)
}

async function sources(): Promise<Row[]> {
  return (await (await getDB()).getAllFromIndex('transaction_sources', 'by_profile', 1)) as Row[]
}

async function reviews(): Promise<Row[]> {
  return (await (await getDB()).getAllFromIndex('transfer_reviews', 'by_profile', 1)) as Row[]
}

/** No active source names a row that is gone. */
async function expectNoSourceOnAMissingRow() {
  const ids = new Set((await rows()).map((row) => row.id))
  for (const source of await sources()) {
    if (source.status === 'active') expect(ids.has(source.transaction_id)).toBe(true)
  }
}

/**
 * Another device deletes the row, as a local delete does (idb.ts keepSourcesOfDeleted and
 * settleReviewsOfDeleted): its sources stay as deleted ones, and the open items naming it go. One
 * write transaction of its own, started when the step runs; what it writes is read beforehand.
 */
async function deleteRow(id: number): Promise<() => void> {
  const db = await getDB()
  const own = (await db.getAllFromIndex('transaction_sources', 'by_transaction', id)) as Row[]
  const open = (await reviews()).filter(
    (r) => r.status === 'open' && (r.first_transaction_id === id || r.second_transaction_id === id)
  )
  return () => {
    const tx = db.transaction(
      ['transactions', 'transaction_sources', 'transfer_reviews'],
      'readwrite'
    )
    void tx.objectStore('transactions').delete(id)
    for (const source of own) {
      void tx
        .objectStore('transaction_sources')
        .put({ ...source, status: 'deleted', transaction_id: null })
    }
    for (const review of open) void tx.objectStore('transfer_reviews').delete(review.id)
  }
}

/** Another device edits the row's amount: its own write transaction, started now. */
function editAmount(row: Row, amount: number): () => void {
  return () => {
    void opened!
      .transaction('transactions', 'readwrite')
      .store.put({ ...row, amount, updated_at: '2026-10-20T09:00:00.000Z' })
  }
}

let opened: Awaited<ReturnType<typeof getDB>> | null = null
beforeEach(async () => {
  opened = await getDB()
})

const PAIR = [
  ['2026-10-01', 'To savings', '70.00', 'Savings', 'Everyday', 'Transfer', ''],
  ['2026-10-04', 'From everyday', '70.00', 'Savings', 'Everyday', 'Transfer', ''],
]
const OUT = [['2026-10-14', 'To savings', '250.00', 'Savings', 'Everyday', 'Transfer', '']]
const IN = [['2026-10-15', 'From everyday', '250.00', 'Savings', 'Everyday', 'Transfer', '']]
const COFFEE = ['2026-10-15', 'Coffee', '-3.20', 'Cafes', 'Everyday', 'Expense', '']

describe('deciding a transfer to check', () => {
  async function openPair() {
    expect((await run(PAIR, 'guards-pair')).status).toBe(200)
    const [item] = await reviews()
    expect(item.status).toBe('open')
    const [first, second] = await rows()
    return { item, first, second }
  }

  it('refuses when the kept row was deleted after the plan read it', async () => {
    const { item, first, second } = await openPair()
    const secondSources = (await sources()).filter((s) => s.transaction_id === second.id)
    otherDevice = await deleteRow(first.id)
    const res = await transferReviewsDecide({ p1: String(item.id) }, { action: 'link' })
    expect(otherDevice).toBeNull()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: ROW_GUARD_MESSAGES.changed })
    expect(await rows()).toEqual([second])
    expect((await sources()).filter((s) => s.transaction_id === second.id)).toEqual(secondSources)
    await expectNoSourceOnAMissingRow()
  })

  it('refuses when the other row was edited after the plan read it', async () => {
    const { item, first, second } = await openPair()
    otherDevice = editAmount(second, 75)
    const res = await transferReviewsDecide({ p1: String(item.id) }, { action: 'link' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: ROW_GUARD_MESSAGES.changed })
    expect((await rows()).map((row) => [row.id, row.type, row.amount])).toEqual([
      [first.id, first.type, first.amount],
      [second.id, second.type, 75],
    ])
    expect((await reviews()).map((review) => review.status)).toEqual(['open'])
  })
})

describe('an import linking a row into a stored one', () => {
  it('refuses when the stored row was deleted after the plan read it', async () => {
    expect((await run(OUT, 'guards-out')).status).toBe(200)
    const [stored] = await rows()
    otherDevice = await deleteRow(stored.id)
    const res = await run([...IN, COFFEE], 'guards-in')
    expect(otherDevice).toBeNull()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: ROW_GUARD_MESSAGES.changed })
    expect(await rows()).toEqual([])
    expect((await sources()).filter((s) => s.import_id === 'guards-in')).toEqual([])
    await expectNoSourceOnAMissingRow()
  })

  it('refuses when the stored row was edited after the plan read it', async () => {
    expect((await run(OUT, 'guards-out')).status).toBe(200)
    const [stored] = await rows()
    otherDevice = editAmount(stored, 260)
    const res = await run([...IN, COFFEE], 'guards-in')
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: ROW_GUARD_MESSAGES.changed })
    expect((await rows()).map((row) => [row.id, row.type, row.amount])).toEqual([
      [stored.id, stored.type, 260],
    ])
    expect(await reviews()).toEqual([])
  })
})

describe('unlinking a transfer', () => {
  async function linked() {
    expect((await run(OUT, 'guards-out')).status).toBe(200)
    expect(await (await run(IN, 'guards-in')).json()).toMatchObject({ linked: 1 })
    const [transfer] = await rows()
    expect(transfer.type).toBe('transfer')
    return transfer
  }

  it('refuses when the linked row was deleted after the plan read it', async () => {
    const transfer = await linked()
    otherDevice = await deleteRow(transfer.id)
    const res = await transactionUnlink({ p1: String(transfer.id) }, {})
    expect(otherDevice).toBeNull()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: ROW_GUARD_MESSAGES.changed })
    expect(await rows()).toEqual([])
    expect((await reviews()).map((review) => review.status)).toEqual(['linked'])
  })

  it('refuses when the linked row was edited after the plan read it', async () => {
    const transfer = await linked()
    otherDevice = editAmount(transfer, 255)
    const res = await transactionUnlink({ p1: String(transfer.id) }, {})
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: ROW_GUARD_MESSAGES.changed })
    expect((await rows()).map((row) => [row.id, row.type, row.amount])).toEqual([
      [transfer.id, 'transfer', 255],
    ])
    expect((await sources()).every((s) => s.transaction_id === transfer.id)).toBe(true)
    expect((await reviews()).map((review) => review.status)).toEqual(['linked'])
  })
})

describe("undoing an import's links", () => {
  it('refuses, and writes nothing, when the linked row was deleted after the plan read it', async () => {
    expect((await run(OUT, 'guards-out')).status).toBe(200)
    expect((await run(IN, 'guards-in')).status).toBe(200)
    const [transfer] = await rows()
    const before = await sources()
    otherDevice = await deleteRow(transfer.id)
    expect(await undoLinksOfImport(1, 'guards-out')).toEqual({
      changed: false,
      changedElsewhere: true,
    })
    expect(otherDevice).toBeNull()
    // No row came back from the source of a transfer someone deleted, and both sources stay.
    expect(await rows()).toEqual([])
    expect((await sources()).map((s) => [s.id, s.transaction_id])).toEqual(
      before.map((s) => [s.id, null])
    )
  })

  it('refuses, and writes nothing, when the linked row was edited after the plan read it', async () => {
    expect((await run(OUT, 'guards-out')).status).toBe(200)
    expect((await run(IN, 'guards-in')).status).toBe(200)
    const [transfer] = await rows()
    otherDevice = editAmount(transfer, 265)
    expect(await undoLinksOfImport(1, 'guards-in')).toEqual({
      changed: false,
      changedElsewhere: true,
    })
    expect((await rows()).map((row) => [row.id, row.type, row.amount])).toEqual([
      [transfer.id, 'transfer', 265],
    ])
    expect((await reviews()).map((review) => review.status)).toEqual(['linked'])
  })
})

/**
 * A pocket move linked into the other account's row reads back, when the link comes apart, as a
 * held sub-account row under Sub-account moves, a category the profile does not have yet. As in
 * the Worker, a refused unlink or undo makes none: here the category is written in the same
 * transaction as the rows, after the guard.
 */
describe('a held row coming back from a refused unlink makes no category (L4a)', () => {
  const REVOLUT_HEADER =
    'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance'

  async function categoryNames(): Promise<string[]> {
    const all = (await (await getDB()).getAllFromIndex('categories', 'by_profile', 1)) as Row[]
    return all.map((c) => c.name as string)
  }

  /** Everyday's income row first, then a Revolut pocket move that links into it. */
  async function pocketLinkedIntoEveryday() {
    const first = await importExecute({
      rows: [['2026-10-15', 'From Revolut Holiday', '150.00', '', 'Everyday', 'Income', '']],
      mapping: MAPPING,
      categoryTypes: { Everyday: 'account' },
      importId: 'guards-everyday',
    })
    expect(first.status).toBe(200)
    const lines = [
      'Transfer,Current,2026-10-14 09:12:00,2026-10-14 09:12:01,To EUR Holiday,-150.00,0.00,EUR,COMPLETED,850.00',
    ]
    const read = await processFiles([
      {
        filename: 'account-statement.csv',
        bytes: new TextEncoder().encode([REVOLUT_HEADER, ...lines].join('\n')),
        targetAccount: 'Revolut',
      },
    ])
    const res = await importExecute({
      rows: read.rows,
      mapping: autoDetectMapping(read.headers),
      sourceRows: read.sourceRows,
      occurrences: read.occurrences,
      statementAccounts: read.statementAccounts,
      statementBanks: read.statementBanks,
      categoryTypes: { Revolut: 'account', Everyday: 'account' },
      defaultCurrency: 'EUR',
      source: { kind: 'csv', ref: 'account-statement.csv', statement: true },
      importId: 'guards-revolut',
    })
    expect(await res.json()).toMatchObject({ imported: 0, linked: 1 })
    const [transfer] = await rows()
    expect(transfer.type).toBe('transfer')
    expect(await categoryNames()).not.toContain('Sub-account moves')
    return transfer
  }

  it('an unlink refused because the linked row changed leaves no Sub-account moves category', async () => {
    const transfer = await pocketLinkedIntoEveryday()
    otherDevice = editAmount(transfer, 155)
    const res = await transactionUnlink({ p1: String(transfer.id) }, {})
    expect(otherDevice).toBeNull()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: ROW_GUARD_MESSAGES.changed })
    expect(await categoryNames()).not.toContain('Sub-account moves')
  })

  it('an undo refused because the linked row changed leaves no Sub-account moves category', async () => {
    const transfer = await pocketLinkedIntoEveryday()
    otherDevice = editAmount(transfer, 155)
    expect(await undoLinksOfImport(1, 'guards-everyday')).toEqual({
      changed: false,
      changedElsewhere: true,
    })
    expect(await categoryNames()).not.toContain('Sub-account moves')
  })
})
