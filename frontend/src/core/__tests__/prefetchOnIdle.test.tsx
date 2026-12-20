import { lazy } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const held: Promise<unknown>[] = []
vi.mock('../bootRecovery', () => {
  const hold = vi.fn((request: Promise<unknown>) => {
    held.push(request)
  })
  return { holdChunkReload: hold, holdPrefetchReload: hold }
})

const { afterFirstPaintWhenIdle, IDLE_WAIT_MS, NO_IDLE_DELAY_MS, prefetchParts, whenLoaded } =
  await import('../prefetchOnIdle')

/** The document's load state, which jsdom keeps at 'complete'. */
function setReadyState(state: DocumentReadyState) {
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => state })
}

describe('afterFirstPaintWhenIdle', () => {
  let idleCalls: Array<{ run: () => void; timeout: number | undefined }>
  const cancelIdle = vi.fn()

  beforeEach(() => {
    // Frames too: the work waits for one.
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
    })
    idleCalls = []
    cancelIdle.mockClear()
    vi.stubGlobal(
      'requestIdleCallback',
      vi.fn((run: () => void, options?: { timeout?: number }) => {
        idleCalls.push({ run, timeout: options?.timeout })
        return idleCalls.length
      })
    )
    vi.stubGlobal('cancelIdleCallback', cancelIdle)
  })

  afterEach(() => {
    // The frame spy first: it wraps this test's fake, which goes with the fake timers.
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    setReadyState('complete')
  })

  it('waits for the load event, a painted frame and an idle moment, then runs once', () => {
    setReadyState('loading')
    const frames = vi.spyOn(window, 'requestAnimationFrame')
    const work = vi.fn()
    afterFirstPaintWhenIdle(work)

    vi.advanceTimersByTime(1000)
    expect(frames).not.toHaveBeenCalled()
    expect(idleCalls).toHaveLength(0)

    setReadyState('complete')
    window.dispatchEvent(new Event('load'))
    // A frame first; the idle moment is asked for only once it is painted.
    expect(frames).toHaveBeenCalledTimes(1)
    expect(idleCalls).toHaveLength(0)
    vi.advanceTimersByTime(50)
    expect(idleCalls).toEqual([{ run: expect.any(Function), timeout: IDLE_WAIT_MS }])
    expect(work).not.toHaveBeenCalled()

    idleCalls[0]!.run()
    idleCalls[0]!.run()
    expect(work).toHaveBeenCalledTimes(1)
  })

  it('without an idle callback, runs a moment after the first frame', () => {
    vi.stubGlobal('requestIdleCallback', undefined)
    const work = vi.fn()
    afterFirstPaintWhenIdle(work)
    vi.advanceTimersByTime(50)
    expect(work).not.toHaveBeenCalled()
    vi.advanceTimersByTime(NO_IDLE_DELAY_MS)
    expect(work).toHaveBeenCalledTimes(1)
  })

  it('does not run once cancelled, at any stage', () => {
    const work = vi.fn()
    afterFirstPaintWhenIdle(work)()
    vi.advanceTimersByTime(5000)
    expect(work).not.toHaveBeenCalled()

    const cancel = afterFirstPaintWhenIdle(work)
    vi.advanceTimersByTime(50)
    expect(idleCalls).toHaveLength(1)
    cancel()
    expect(cancelIdle).toHaveBeenCalledWith(1)
    idleCalls[0]!.run()
    expect(work).not.toHaveBeenCalled()
  })
})

/** A part whose load is settled by hand. */
function part() {
  let resolve!: () => void
  let reject!: (reason: unknown) => void
  const request = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { preload: vi.fn(() => request), resolve, reject }
}

describe('prefetchParts', () => {
  afterEach(() => {
    held.length = 0
    vi.restoreAllMocks()
  })

  it('holds each request back from the automatic reload until a part asks for it', async () => {
    const requests = [Promise.resolve('a'), Promise.resolve('b')]
    const parts = requests.map((request) => ({ preload: vi.fn(() => request) }))
    await prefetchParts(parts)
    for (const each of parts) expect(each.preload).toHaveBeenCalledTimes(1)
    expect(held).toEqual(requests)
  })

  it('loads one part at a time', async () => {
    const [first, second] = [part(), part()]
    const done = prefetchParts([first, second])
    expect(first.preload).toHaveBeenCalledTimes(1)
    expect(second.preload).not.toHaveBeenCalled()
    first.resolve()
    second.resolve()
    await done
    expect(second.preload).toHaveBeenCalledTimes(1)
  })

  // A browser that keeps a failed module fetch (WebKit before bug 319492) would answer a later
  // click with that failure: after one, the rest wait for their clicks, as before.
  it('loads no more parts after one fails', async () => {
    const [first, second] = [part(), part()]
    const done = prefetchParts([first, second])
    first.reject(new TypeError('Failed to fetch dynamically imported module'))
    await done
    expect(second.preload).not.toHaveBeenCalled()
  })

  it('loads nothing while offline, and stops if the connection drops on the way', async () => {
    const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
    const offline = part()
    await prefetchParts([offline])
    expect(offline.preload).not.toHaveBeenCalled()

    online.mockReturnValue(true)
    const [first, second] = [part(), part()]
    const done = prefetchParts([first, second])
    online.mockReturnValue(false)
    first.resolve()
    await done
    expect(first.preload).toHaveBeenCalledTimes(1)
    expect(second.preload).not.toHaveBeenCalled()
  })

  it('draws a fetched dialog at once, and a dialog whose fetch failed loads on the click', async () => {
    const Dialog = () => <p data-test-id="dialog">Open</p>
    const arrived = { default: Dialog }

    // Fetched: the click draws it in the same pass, with nothing left to wait for.
    const Fetched = lazy(() => Promise.resolve(arrived))
    await prefetchParts([Fetched])
    const host = document.createElement('div')
    const dispose = render(() => <Fetched />, host)
    expect(host.querySelector('[data-test-id="dialog"]')).not.toBeNull()
    dispose()

    // Failed: a later load asks again, as the click did before there was any fetching ahead.
    const load = vi
      .fn<() => Promise<typeof arrived>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
      .mockResolvedValue(arrived)
    const Failed = lazy(load)
    await prefetchParts([Failed])
    await expect(held[1]).rejects.toThrow('Failed to fetch')
    const again = document.createElement('div')
    const disposeAgain = render(() => <Failed />, again)
    await vi.waitFor(() => {
      expect(again.querySelector('[data-test-id="dialog"]')).not.toBeNull()
    })
    expect(load).toHaveBeenCalledTimes(2)
    disposeAgain()
  })
})

describe('whenLoaded', () => {
  afterEach(() => {
    held.length = 0
  })

  // The quick-entry sheets mount from here (App.tsx): before the code is in, mounting one would
  // fetch it outside prefetchParts' rules.
  it('says so once the chunk is in, and not before', async () => {
    const sheet = part()
    const loaded = vi.fn()
    const done = prefetchParts([whenLoaded(sheet, loaded)])
    await Promise.resolve()
    expect(sheet.preload).toHaveBeenCalledTimes(1)
    expect(loaded).not.toHaveBeenCalled()
    sheet.resolve()
    await done
    expect(loaded).toHaveBeenCalledTimes(1)
  })

  it('says nothing when the chunk fails, and the failure still stops the parts after it', async () => {
    const [sheet, next] = [part(), part()]
    const loaded = vi.fn()
    const done = prefetchParts([whenLoaded(sheet, loaded), next])
    sheet.reject(new TypeError('Failed to fetch dynamically imported module'))
    await done
    expect(loaded).not.toHaveBeenCalled()
    expect(next.preload).not.toHaveBeenCalled()
    await expect(held[0]).rejects.toThrow('Failed to fetch')
  })
})
