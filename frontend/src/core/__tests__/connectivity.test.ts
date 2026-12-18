/**
 * connectivity: one answer to "can the app reach Token Circles", for the notice, the crash screen
 * and every reload that waits for the connection.
 *
 * The cases that matter are the ways a naive version gets it wrong: trusting `navigator.onLine`
 * when wifi has nothing behind it, raising "can't reach" over one dropped request, and polling
 * once per caller instead of once for all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetConnectivityForTest,
  __setConnectivityForTest,
  connection,
  FIRST_RETRY_MS,
  installConnectivity,
  noteAnswer,
  noteNoAnswer,
  reachableNow,
  whenReachable,
} from '../connectivity'

let online = true
const probe = vi.fn(async () => Promise.resolve(true))

beforeEach(() => {
  __resetConnectivityForTest()
  online = true
  probe.mockReset()
  probe.mockResolvedValue(true)
  __setConnectivityForTest({ online: () => online, probe })
})

afterEach(() => {
  vi.useRealTimers()
  __resetConnectivityForTest()
})

/** Let a probe's promise chain settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve()
}

describe('connectivity', () => {
  it('starts from what the browser says', () => {
    online = false
    installConnectivity()
    expect(connection()).toBe('offline')
  })

  it("follows the browser's offline and online events", async () => {
    installConnectivity()
    online = false
    window.dispatchEvent(new Event('offline'))
    expect(connection()).toBe('offline')

    online = true
    window.dispatchEvent(new Event('online'))
    await settle()
    expect(connection()).toBe('online')
  })

  it('says unreachable when the browser is online but nothing answers', async () => {
    installConnectivity()
    probe.mockResolvedValue(false)
    window.dispatchEvent(new Event('online'))
    await settle()

    // Wifi with no internet behind it.
    expect(connection()).toBe('unreachable')
  })

  it('takes one dropped request for no more than that when the origin answers', async () => {
    noteNoAnswer()
    await settle()

    expect(probe).toHaveBeenCalledTimes(1)
    expect(connection()).toBe('online')
  })

  it('turns unreachable when a request and the probe after it both get no answer', async () => {
    probe.mockResolvedValue(false)
    noteNoAnswer()
    await settle()

    expect(connection()).toBe('unreachable')
  })

  it('probes once for a burst of dropped requests', async () => {
    probe.mockResolvedValue(false)
    noteNoAnswer()
    noteNoAnswer()
    noteNoAnswer()
    await settle()

    // The first probe, and the loop that waits for the connection makes one of its own.
    expect(probe.mock.calls.length).toBeLessThanOrEqual(2)
  })

  it('needs no probe to know a request offline got no answer', async () => {
    online = false
    noteNoAnswer()
    await settle()

    expect(probe).not.toHaveBeenCalled()
    expect(connection()).toBe('offline')
  })

  it('is back online with the first answer of any kind', async () => {
    probe.mockResolvedValue(false)
    noteNoAnswer()
    await settle()
    expect(connection()).toBe('unreachable')

    noteAnswer()
    expect(connection()).toBe('online')
  })

  it('says whether the origin answers right now, without probing offline', async () => {
    expect(await reachableNow()).toBe(true)
    online = false
    expect(await reachableNow()).toBe(false)
    expect(probe).toHaveBeenCalledTimes(1)
  })
})

describe('whenReachable', () => {
  it('resolves at once when the origin answers', async () => {
    await whenReachable()
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('probes again, less often each time, until something answers', async () => {
    vi.useFakeTimers()
    probe.mockResolvedValue(false)
    const reached = vi.fn()
    void whenReachable().then(reached)
    await vi.advanceTimersByTimeAsync(0)
    expect(probe).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS)
    expect(probe).toHaveBeenCalledTimes(2)
    // Then 4 s, not 2 s.
    await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS)
    expect(probe).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS)
    expect(probe).toHaveBeenCalledTimes(3)

    probe.mockResolvedValue(true)
    await vi.advanceTimersByTimeAsync(4 * FIRST_RETRY_MS)
    expect(reached).toHaveBeenCalledTimes(1)
    expect(connection()).toBe('online')
  })

  it("checks as soon as the browser's online event fires", async () => {
    vi.useFakeTimers()
    online = false
    const reached = vi.fn()
    void whenReachable().then(reached)
    await vi.advanceTimersByTimeAsync(0)
    expect(reached).not.toHaveBeenCalled()

    online = true
    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(0)

    expect(reached).toHaveBeenCalledTimes(1)
  })

  it('serves every caller from one loop', async () => {
    vi.useFakeTimers()
    probe.mockResolvedValue(false)
    const first = whenReachable()
    const second = whenReachable()
    await vi.advanceTimersByTimeAsync(0)

    expect(first).toBe(second)
    expect(probe).toHaveBeenCalledTimes(1)
  })
})
