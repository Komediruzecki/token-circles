/**
 * Two writes that each contradict a remembered word at once, as two tabs would: the word keeps
 * the first contradiction, whichever finishes writing second (handlers/remembered.ts recordStops).
 * The Worker's twin is worker/test/remembered-stops.test.ts. Invented names only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { chosenRow } from '../../../../../shared/filing/remembered'
import { recordStops, stopWordsSoftly, stopWriter } from '../handlers/remembered'
import { getDB } from '../idb'

const PROFILE = 1
const tx = (description: string) => ({
  type: 'expense',
  date: '2026-11-05',
  description,
  beneficiary: '',
  payor: '',
  amount: 12,
})

beforeEach(async () => {
  const db = await getDB()
  for (const store of ['profiles', 'categories', 'categoryMappings'] as const) await db.clear(store)
  await db.add('profiles', { id: PROFILE, name: 'Me', created_at: '2026-01-01T00:00:00Z' })
  await db.add('categoryMappings', {
    id: 70,
    profile_id: PROFILE,
    match: 'word',
    pattern: 'konoba',
    direction: 'expense',
    action: 'file',
    category_id: 3,
    confidence: 1,
    use_count: 1,
    stopped_at: null,
  })
})

describe('a word two writes contradict at once', () => {
  it('keeps the first contradiction', async () => {
    const fun = { id: 5, name: 'Fun' }
    await Promise.all([
      recordStops(PROFILE, [chosenRow(tx('KONOBA VINO'), fun)]),
      recordStops(PROFILE, [chosenRow(tx('KONOBA MORE'), fun)]),
    ])
    const db = await getDB()
    expect(await db.get('categoryMappings', 70)).toMatchObject({ stopped_by: 'Konoba Vino' })
  })
})

describe('a save on a profile that remembers no live word', () => {
  it('reads the profile’s entries and nothing more', async () => {
    const db = await getDB()
    await db.put('categoryMappings', {
      ...(await db.get('categoryMappings', 70)),
      stopped_at: '2026-11-01T00:00:00.000Z',
    })
    const reads = vi.spyOn(db, 'getAllFromIndex')
    const writes = vi.spyOn(stopWriter, 'recordStops')
    await stopWordsSoftly(PROFILE, [
      { before: null, row: { ...tx('KONOBA VINO'), category_id: 5 } },
    ])
    expect(reads.mock.calls.map(([store]) => store)).toEqual(['categoryMappings'])
    expect(writes).not.toHaveBeenCalled()
    reads.mockRestore()
    writes.mockRestore()
  })
})
