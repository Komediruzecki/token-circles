/**
 * A reset of the example profiles tells the other open tabs once it has committed, and a tab that
 * hears it asks for a reload and keeps its connection, so none of its own writes is cut in half.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'

const notices = vi.hoisted(() => ({ released: [] as string[] }))
vi.mock('../connectionNotices', () => ({
  announceConnectionReleased: (reason: string) => {
    notices.released.push(reason)
  },
  announceUpgradeBlocked: () => {},
  clearUpgradeBlocked: () => {},
}))

import { EXAMPLES_RESET_CHANNEL, getDB, resetExampleProfiles, seedDemoProfiles } from '../idb'

/** Resolves with what `promise` gives within `ms`, or 'waiting'. */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | 'waiting'> {
  return Promise.race([
    promise,
    new Promise<'waiting'>((r) =>
      setTimeout(() => {
        r('waiting')
      }, ms)
    ),
  ])
}

beforeAll(async () => {
  localStorage.clear()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store as never)
  await seedDemoProfiles()
}, 120_000)

describe('other tabs during a reset of the example profiles', () => {
  it('tells them once it is done', async () => {
    const otherTab = new BroadcastChannel(EXAMPLES_RESET_CHANNEL)
    const heard: unknown[] = []
    otherTab.onmessage = (event) => {
      heard.push(event.data)
    }

    await resetExampleProfiles('all')
    await new Promise((r) => setTimeout(r, 50))
    otherTab.close()

    expect(heard).toHaveLength(1)
    expect(heard[0]).toMatchObject({ kind: 'tc-examples-reset' })
    // The tab that resets keeps working.
    expect(notices.released).toEqual([])
    expect(await within(getDB(), 500)).not.toBe('waiting')
  }, 120_000)

  it('a tab that hears it asks for a reload and keeps working', async () => {
    await getDB()
    const resetting = new BroadcastChannel(EXAMPLES_RESET_CHANNEL)
    resetting.postMessage({ kind: 'tc-examples-reset', tab: 'another-tab' })
    await new Promise((r) => setTimeout(r, 50))
    resetting.close()

    expect(notices.released).toEqual(['examples'])
    const db = await within(getDB(), 300)
    expect(db).not.toBe('waiting')
    expect(await (db as Awaited<ReturnType<typeof getDB>>).count('profiles')).toBe(3)
  })
})
