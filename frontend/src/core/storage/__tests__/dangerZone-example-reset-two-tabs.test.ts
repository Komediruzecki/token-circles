/**
 * Two tabs reset the example profiles at the same time (found in review of #893)
 * (say the Danger Zone in one and the Example data strip's Refresh in the other). Each is a
 * separate module instance with its own connection, sharing one database, as two tabs do.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../connectionNotices', () => ({
  announceConnectionReleased: () => {},
  announceUpgradeBlocked: () => {},
  clearUpgradeBlocked: () => {},
}))

type Row = Record<string, any>

describe('P4: two tabs reset the examples at once', () => {
  it('at least one of them finishes', async () => {
    localStorage.clear()
    localStorage.setItem('finance_storage_mode', 'serverless')
    const tabA = await import('../idb')
    const dbA = await tabA.getDB()
    for (const store of Array.from(dbA.objectStoreNames)) await dbA.clear(store as never)
    await tabA.seedDemoProfiles()

    vi.resetModules()
    const tabB = await import('../idb')
    expect(tabB).not.toBe(tabA)
    await tabB.getDB()

    const outcome = (p: Promise<unknown>) =>
      p.then(
        () => 'done',
        (e: unknown) => `failed: ${(e as Error)?.name}`
      )
    const wait = (ms: number) =>
      new Promise<string>((r) =>
        setTimeout(() => {
          r('still waiting')
        }, ms)
      )
    const a = outcome(tabA.resetExampleProfiles('all'))
    const b = outcome(tabB.resetExampleProfiles('all'))
    const results = await Promise.all([
      Promise.race([a, wait(15_000)]),
      Promise.race([b, wait(15_000)]),
    ])

    // What the database holds now, read on a fresh connection (a reloaded tab).
    vi.resetModules()
    const reloaded = await import('../idb')
    const db = await reloaded.getDB()
    const profiles = (await db.getAll('profiles')) as Row[]
    const counts: string[] = []
    for (const p of profiles) {
      counts.push(`${p.name}: ${await db.countFromIndex('transactions', 'by_profile', p.id)}`)
    }
    // Both finish, one after the other, and every example is whole.
    expect(results).toEqual(['done', 'done'])
    expect(counts).toHaveLength(3)
    for (const line of counts) expect(Number(line.split(': ')[1])).toBeGreaterThan(500)
  }, 60_000)
})
