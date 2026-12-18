import { lazy } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const held: Promise<unknown>[] = []
vi.mock('../bootRecovery', () => ({
  holdChunkReload: vi.fn((request: Promise<unknown>) => {
    held.push(request)
  }),
}))

const { afterFirstPaintWhenIdle, IDLE_WAIT_MS, NO_IDLE_DELAY_MS, prefetchParts } =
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

describe('prefetchParts', () => {
  afterEach(() => {
    held.length = 0
  })

  it("starts each part's load and holds each request back from the automatic reload", () => {
    const requests = [Promise.resolve('a'), Promise.resolve('b')]
    const parts = requests.map((request) => ({ preload: vi.fn(() => request) }))
    prefetchParts(parts)
    for (const part of parts) expect(part.preload).toHaveBeenCalledTimes(1)
    expect(held).toEqual(requests)
  })

  it('draws a fetched dialog at once, and a dialog whose fetch failed loads on the click', async () => {
    const Dialog = () => <p data-test-id="dialog">Open</p>
    const arrived = { default: Dialog }

    // Fetched: the click draws it in the same pass, with nothing left to wait for.
    const Fetched = lazy(() => Promise.resolve(arrived))
    prefetchParts([Fetched])
    await held[0]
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
    prefetchParts([Failed])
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
