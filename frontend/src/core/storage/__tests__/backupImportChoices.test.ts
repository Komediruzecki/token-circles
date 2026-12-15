/**
 * Local-first's backup carries the choices each sheet tab's import made (F4,
 * shared/importChoices.ts), and a restore puts them back under the restored profiles: the twin of
 * worker/test/backup-import-choices.test.ts. A file from the Worker holds them as objects, as
 * GET /api/import-choices answers them; one written by hand may hold them as text, which the
 * restore reads too. Every name and link is invented.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { CHOICES_STORE, getDB, IndexedDBAdapter } from '../idb'
import type { ExportData } from '../../../types/storage'

const adapter = new IndexedDBAdapter()

const CHOICES = {
  mapping: { date: 'Date', amount: 'Amount', notes: '' },
  category_types: { Savings: 'account', Cafes: 'expense' },
  picked_types: ['Savings'],
  account_types: { Savings: 'savings' },
  account_balances: { Savings: '46.25' },
  account_balance_dates: { Savings: '2026-01-31' },
  start_date: '2026-01-01',
  handling: { mirroredMoves: 'keep-both' },
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('profiles', { id: 2, name: 'Partner', created_at: '2026-01-01T00:00:00.000Z' })
  const kept = (id: number, profile: number, sheet: string) =>
    db.add(CHOICES_STORE, {
      id,
      profile_id: profile,
      sheet_id: sheet,
      tab: '0',
      ...CHOICES,
      created_at: '2026-01-02T00:00:00.000Z',
      updated_at: '2026-01-02T00:00:00.000Z',
    } as never)
  await kept(5, 1, 'example-mine')
  await kept(6, 2, 'example-theirs')
})

async function stored(): Promise<Record<string, unknown>[]> {
  return (await (await getDB()).getAll(CHOICES_STORE)) as Record<string, unknown>[]
}

describe("a local-first backup and each sheet tab's import choices", () => {
  it("carries every profile's choices as the API answers them, or only the exported profiles'", async () => {
    expect((await adapter.exportData()).importChoices).toEqual([
      {
        id: 5,
        profile_id: 1,
        sheet_id: 'example-mine',
        tab: '0',
        ...CHOICES,
        check_reason: null,
        created_at: '2026-01-02T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
      expect.objectContaining({ profile_id: 2, sheet_id: 'example-theirs' }),
    ])
    expect((await adapter.exportData([2])).importChoices?.map((c) => c.sheet_id)).toEqual([
      'example-theirs',
    ])
  })

  it('puts them back under the restored profiles, every choice as it was', async () => {
    await adapter.importData(await adapter.exportData())
    const profiles = (await (await getDB()).getAll('profiles')) as { id: number; name: string }[]
    const idOf = (name: string) => profiles.find((p) => p.name === name)!.id
    expect(await stored()).toEqual([
      expect.objectContaining({
        profile_id: idOf('Me'),
        sheet_id: 'example-mine',
        ...CHOICES,
        check_reason: null,
      }),
      expect.objectContaining({
        profile_id: idOf('Partner'),
        sheet_id: 'example-theirs',
        ...CHOICES,
        check_reason: null,
      }),
    ])
  })

  it('carries a check_reason mark out and back in across backup export and restore', async () => {
    await adapter.deleteAllTransactions()
    const exported = await adapter.exportData()
    expect(exported.importChoices).toEqual([
      expect.objectContaining({
        profile_id: 1,
        sheet_id: 'example-mine',
        check_reason: 'deleted',
      }),
      expect.objectContaining({
        profile_id: 2,
        sheet_id: 'example-theirs',
        check_reason: null,
      }),
    ])

    await adapter.importData(exported)
    const profiles = (await (await getDB()).getAll('profiles')) as { id: number; name: string }[]
    const idOf = (name: string) => profiles.find((p) => p.name === name)!.id
    expect(await stored()).toEqual([
      expect.objectContaining({
        profile_id: idOf('Me'),
        sheet_id: 'example-mine',
        ...CHOICES,
        check_reason: 'deleted',
      }),
      expect.objectContaining({
        profile_id: idOf('Partner'),
        sheet_id: 'example-theirs',
        ...CHOICES,
        check_reason: null,
      }),
    ])
  })

  it('reads choices kept as text, keeps the last of a tab named twice, and leaves out one with no sheet', async () => {
    const file: ExportData = {
      ...(await adapter.exportData()),
      importChoices: [
        { profile_id: 1, sheet_id: 'example-mine', tab: '0', picked_types: '["Cafes"]' },
        {
          profile_id: 1,
          sheet_id: 'example-mine',
          tab: '0',
          mapping: JSON.stringify(CHOICES.mapping),
          picked_types: JSON.stringify(['Savings']),
          handling: JSON.stringify({ mirroredMoves: 'link' }),
        },
        { profile_id: 1, sheet_id: '', tab: '0', picked_types: ['Lost'] },
      ],
    }
    await adapter.importData(file)
    const profiles = (await (await getDB()).getAll('profiles')) as { id: number; name: string }[]
    expect(await stored()).toEqual([
      expect.objectContaining({
        profile_id: profiles.find((p) => p.name === 'Me')!.id,
        sheet_id: 'example-mine',
        tab: '0',
        mapping: CHOICES.mapping,
        category_types: {},
        picked_types: ['Savings'],
        start_date: '',
        handling: { mirroredMoves: 'link' },
      }),
    ])
  })

  it('refuses choices of a profile the file does not carry, and keeps what was there', async () => {
    const file: ExportData = {
      ...(await adapter.exportData()),
      importChoices: [{ profile_id: 7, sheet_id: 'example-stray', tab: '0' }],
    }
    await expect(adapter.importData(file)).rejects.toThrow(
      'importChoices[0].profile_id references missing profile 7'
    )
    expect((await stored()).map((c) => c.sheet_id)).toEqual(['example-mine', 'example-theirs'])
  })
})
