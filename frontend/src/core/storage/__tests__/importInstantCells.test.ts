/**
 * Local-first dates an import cell that is an instant with an offset on the device's calendar,
 * which is the person's (shared/importDate.ts), as it did before the Worker was taught the same
 * day. So a file imported again finds the rows it brought in the first time. Invented rows only.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { getDB } from '../idb.js'
import { importExecute } from '../localHandlers.js'

const hostZone = process.env.TZ
afterAll(() => {
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of [
    'profiles',
    'transactions',
    'transaction_sources',
    'categories',
    'accounts',
  ]) {
    await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Test', created_at: '2026-01-01' })
})

const ROWS = [
  ['2026-12-19T11:30:00Z', 'Example coffee', '-3.50'],
  ['2026-12-19T23:30:00Z', 'Example bakery', '-6.20'],
]

async function importRows(): Promise<{ imported: number; duplicates: number }> {
  const res = await importExecute({
    rows: ROWS,
    mapping: { date: 0, description: 1, amount: 2 },
    dry_run: false,
  })
  expect(res.status).toBe(200)
  return (await res.json()) as { imported: number; duplicates: number }
}

async function storedDates(): Promise<string[]> {
  const db = await getDB()
  const rows = (await db.getAll('transactions')) as Array<{ date: string; description: string }>
  return rows.map((t) => `${t.date} ${t.description}`).sort()
}

describe('an instant in an imported file, in the app', () => {
  it('is the day it falls on on Kiritimati, and the same file again imports nothing', async () => {
    process.env.TZ = 'Pacific/Kiritimati'
    expect((await importRows()).imported).toBe(2)
    expect(await storedDates()).toEqual(['2026-12-20 Example bakery', '2026-12-20 Example coffee'])

    expect(await importRows()).toMatchObject({ imported: 0, duplicates: 2 })
    expect(await storedDates()).toHaveLength(2)
  })

  it('is the day it falls on in Zagreb, and the same file again imports nothing', async () => {
    process.env.TZ = 'Europe/Zagreb'
    expect((await importRows()).imported).toBe(2)
    expect(await storedDates()).toEqual(['2026-12-19 Example coffee', '2026-12-20 Example bakery'])

    expect(await importRows()).toMatchObject({ imported: 0, duplicates: 2 })
    expect(await storedDates()).toHaveLength(2)
  })
})
