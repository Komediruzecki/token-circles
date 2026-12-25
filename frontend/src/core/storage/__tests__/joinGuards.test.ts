/**
 * The guards on a joined line's paths in local-first, as the Worker has them
 * (worker/test/join-guards.test.ts): an import joining a line to a row the person added, and
 * Separate, each read the row and the line again inside their own write and refuse with
 * ROW_GUARD_MESSAGES when another device changed, deleted or separated it since the plan read it. The
 * other device's change starts from inside the plan (a wrapped planImport), as a write of its own
 * that IndexedDB runs before the handler's write. Every name and amount is invented.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ROW_GUARD_MESSAGES } from '../../../../../shared/rowGuard'
import { getDB } from '../idb.js'
import { importExecute, transactionSeparate } from '../localHandlers.js'
import type * as ImportPlan from '../../../../../shared/importPlan'

let otherDevice: (() => void) | null = null
vi.mock('../../../../../shared/importPlan', async (importOriginal) => {
  const actual = await importOriginal<typeof ImportPlan>()
  return {
    ...actual,
    planImport: (...args: Parameters<typeof actual.planImport>) => {
      const step = otherDevice
      otherDevice = null
      step?.()
      return actual.planImport(...args)
    },
  }
})

type Row = Record<string, any>

const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 }
const LINE = [['2026-10-15', 'CINESTAR 0042', '-12.00', '', 'Everyday', 'Expense']]

let everyday = 0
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
  everyday = (await db.add('accounts', {
    name: 'Everyday',
    type: 'giro',
    currency: 'EUR',
    balance: 1000,
    starting_balance: 1000,
    profile_id: 1,
  })) as number
})

async function typed(): Promise<number> {
  return (await (
    await getDB()
  ).add('transactions', {
    profile_id: 1,
    type: 'expense',
    description: 'Kino s Anom',
    amount: 12,
    date: '2026-10-14',
    currency: 'EUR',
    account_id: everyday,
    updated_at: '2026-10-14T10:00:00.000Z',
  })) as number
}

function importJoining(id: number) {
  return importExecute({
    rows: LINE,
    mapping: MAPPING,
    categoryTypes: { Everyday: 'account' },
    importId: 'joins-oct',
    source: { kind: 'csv', ref: 'october.csv', statement: true },
    statementAccounts: ['Everyday'],
    joins: [{ row: 0, transaction_id: id }],
  })
}

async function all(store: string): Promise<Row[]> {
  return (await (await getDB()).getAllFromIndex(store as never, 'by_profile', 1)) as Row[]
}
const active = async () => (await all('transaction_sources')).filter((s) => s.status === 'active')

let opened: Awaited<ReturnType<typeof getDB>> | null = null
beforeEach(async () => {
  opened = await getDB()
})

/** Another device deletes the row: its own write transaction, started when the step runs. */
function deleteRow(id: number): () => void {
  return () => {
    void opened!.transaction('transactions', 'readwrite').store.delete(id)
  }
}

/** Another device edits the row's amount, as read now. */
async function editRow(id: number): Promise<() => void> {
  const row = (await opened!.get('transactions', id)) as Row
  return () => {
    void opened!
      .transaction('transactions', 'readwrite')
      .store.put({ ...row, amount: 15, updated_at: '2026-10-20T09:00:00.000Z' })
  }
}

describe('an import joining a line to a row the person added', () => {
  it('refuses when the row was edited after the plan read it', async () => {
    const id = await typed()
    otherDevice = await editRow(id)
    const res = await importJoining(id)
    expect(otherDevice).toBeNull()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: ROW_GUARD_MESSAGES.changed })
    expect(await active()).toEqual([])
    expect(await all('transfer_reviews')).toEqual([])
    expect((await all('transactions')).map((row) => row.amount)).toEqual([15])
  })

  it('refuses when the row was deleted after the plan read it', async () => {
    const id = await typed()
    otherDevice = deleteRow(id)
    const res = await importJoining(id)
    expect(res.status).toBe(409)
    expect(await active()).toEqual([])
    expect(await all('transactions')).toEqual([])
  })
})

describe('Separate', () => {
  async function joined(): Promise<{ id: number; sourceId: number }> {
    const id = await typed()
    const res = await importJoining(id)
    expect(await res.json()).toMatchObject({ joined: 1, imported: 0 })
    const [line] = await active()
    return { id, sourceId: line.id }
  }

  it('refuses when another device separated the line after Separate read it', async () => {
    const { id, sourceId } = await joined()
    const source = (await opened!.get('transaction_sources', sourceId)) as Row
    otherDevice = () => {
      void opened!
        .transaction('transaction_sources', 'readwrite')
        .store.put({ ...source, transaction_id: 999 })
    }
    const res = await transactionSeparate({ p1: String(id) }, { source_id: sourceId })
    expect(otherDevice).toBeNull()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: ROW_GUARD_MESSAGES.changed })
    expect(await all('transactions')).toHaveLength(1)
  })

  it('refuses when the row was deleted after Separate read it', async () => {
    const { id, sourceId } = await joined()
    otherDevice = deleteRow(id)
    const res = await transactionSeparate({ p1: String(id) }, { source_id: sourceId })
    expect(res.status).toBe(409)
    expect(await all('transactions')).toEqual([])
  })
})
