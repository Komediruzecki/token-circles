/**
 * A reset of the example profiles never waits without end:
 *
 * - behind another tab's reset (the Web Lock `tc-example-reset`) or one queued in this tab, it
 *   gives up after EXAMPLE_RESET_WAIT_MS and says another tab is still resetting;
 * - in a tab that has let its database go for another tab (a newer build's upgrade, or Clear local
 *   data), it fails at once and says to reload, instead of holding the lock on a database that
 *   never opens again.
 *
 * jsdom has no navigator.locks, so a stand-in plays another tab holding the lock.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { DB_VERSION } from '../dbVersion'
import {
  EXAMPLE_RESET_WAIT_MS,
  ExampleResetBusyError,
  ExampleResetReleasedError,
  getDB,
  resetExampleProfiles,
  seedDemoProfiles,
} from '../idb'
import { routeApiRequest } from '../localApiRouter'

vi.mock('../connectionNotices', () => ({
  announceConnectionReleased: () => {},
  announceUpgradeBlocked: () => {},
  clearUpgradeBlocked: () => {},
}))

type LockCallback = () => Promise<unknown>

/** A lock another tab holds and never lets go of: a request waits until its signal aborts. */
function heldElsewhere() {
  const granted: string[] = []
  return {
    granted,
    request: vi.fn(
      (name: string, options: { signal?: AbortSignal }, _callback: LockCallback) =>
        new Promise((_resolve, reject) => {
          options.signal?.addEventListener('abort', () => {
            reject(new DOMException('The request was aborted.', 'AbortError'))
          })
          granted.push(`waiting for ${name}`)
        })
    ),
  }
}

/** A lock nobody holds: granted at once. */
function free() {
  return {
    request: vi.fn((_name: string, _options: unknown, callback: LockCallback) => callback()),
  }
}

function useLocks(locks: unknown): void {
  Object.defineProperty(globalThis.navigator, 'locks', { value: locks, configurable: true })
}

beforeAll(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store as never)
  await seedDemoProfiles()
}, 120_000)

afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(globalThis.navigator, 'locks')
})

describe('a reset of the example profiles and the Web Lock', () => {
  it('takes the lock and resets when no other tab holds it', async () => {
    const locks = free()
    useLocks(locks)
    const outcome = await resetExampleProfiles('all')
    expect(outcome.reset).toHaveLength(3)
    expect(locks.request).toHaveBeenCalledWith(
      'tc-example-reset',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
      expect.any(Function)
    )
  }, 120_000)

  it('gives up after a minute behind another tab, and so does the one queued behind it', async () => {
    expect(EXAMPLE_RESET_WAIT_MS).toBe(60_000)
    useLocks(heldElsewhere())
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const first = resetExampleProfiles('all')
    const queued = routeApiRequest('/api/profiles/reseed-demo', {
      method: 'POST',
      body: JSON.stringify({ scope: 'all' }),
    })
    const firstFailed = first.catch((error: unknown) => error)

    await vi.advanceTimersByTimeAsync(EXAMPLE_RESET_WAIT_MS - 1_000)
    // Still waiting a second before the deadline.
    expect(await Promise.race([firstFailed, Promise.resolve('waiting')])).toBe('waiting')
    await vi.advanceTimersByTimeAsync(2_000)

    expect(await firstFailed).toBeInstanceOf(ExampleResetBusyError)
    // The one queued in this tab gets its own minute, then the same answer, in the route's words.
    await vi.advanceTimersByTimeAsync(EXAMPLE_RESET_WAIT_MS)
    const reply = await queued
    expect(reply.status).toBe(409)
    expect(((await reply.json()) as { error: string }).error).toBe(
      'Another tab is still resetting the example profiles. Wait for it to finish, or close that tab, then try again.'
    )
  })
})

describe('a reset in a tab that let its database go', () => {
  it('fails at once, while waiting for the lock and after', async () => {
    await getDB()
    useLocks(heldElsewhere())
    const waiting = resetExampleProfiles('all').catch((error: unknown) => error)
    await new Promise((r) => setTimeout(r, 20))

    // A newer build opens the database in another tab: this tab lets its connection go.
    const newer = globalThis.indexedDB.open('finance-manager', DB_VERSION + 1)
    await new Promise<void>((resolve) => {
      newer.onsuccess = () => {
        newer.result.close()
        resolve()
      }
    })

    const failed = await Promise.race([
      waiting,
      new Promise((r) =>
        setTimeout(() => {
          r('still waiting')
        }, 500)
      ),
    ])
    expect(failed).toBeInstanceOf(ExampleResetReleasedError)
    await expect(resetExampleProfiles('all')).rejects.toBeInstanceOf(ExampleResetReleasedError)
  })
})
