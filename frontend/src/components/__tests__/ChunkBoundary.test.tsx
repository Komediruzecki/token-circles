/**
 * ChunkBoundary: a part of the page that arrives in a chunk of its own (the Orbit rail), with
 * what stands in its place while the chunk loads and when it does not arrive.
 *
 * - A chunk that fails to load: `failed`, logged; `held` while an automatic reload is on its way.
 * - A chunk that does not come: `failed` after CHUNK_WAIT_MS, and the part if it comes after all.
 * - Any other error is a bug in the part: it goes on to the app's root boundary.
 * - Once its chunk has failed, the part is not asked for again in this page: drawn again, the
 *   boundary shows `failed` at once.
 * - A chunk that stalled has not failed: drawn again, `failed` stands in at once, for the same
 *   request, and the part takes its place when it comes. That takes the request (`request`);
 *   without it, a stall counts as a failure.
 * - Focus on `failed` does not fall to the page when the part, or another `failed`, takes its
 *   place: it goes where the part starts (`focusOnArrival`), or to the new `failed`'s control.
 *
 * Each case names its own part: the boundary remembers failures by name for the page's life.
 */
import { createSignal, ErrorBoundary, lazy, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '../../core/logger'
import { CHUNK_WAIT_MS, ChunkBoundary } from '../ChunkBoundary'
import type { Component } from 'solid-js'
import type * as BootRecovery from '../../core/bootRecovery'

// bootRecovery's in-flight flag is a signal: the boundary holds its place while it is set.
const recovery = vi.hoisted(() => ({ set: (_value: boolean) => {}, hold: vi.fn() }))
vi.mock('../../core/bootRecovery', async (importOriginal) => {
  const real = await importOriginal<typeof BootRecovery>()
  const { createSignal: signal } = await import('solid-js')
  const [inFlight, setInFlight] = signal(false)
  recovery.set = setInFlight
  return { ...real, isChunkRecoveryInFlight: inFlight, holdChunkReload: recovery.hold }
})

let part = 0
let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  part += 1
  host = document.createElement('div')
  document.body.appendChild(host)
  vi.spyOn(logger, 'errorWithStack').mockImplementation(() => {})
  vi.spyOn(logger, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  recovery.set(false)
  recovery.hold.mockClear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** A promise to settle by hand, as a chunk's request does. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const Part: Component = () => <span data-testid="part">the part</span>

/** A part with two controls, which starts at the second. */
const Controls: Component = () => (
  <div data-testid="part">
    <button type="button" data-testid="pin">
      Pin
    </button>
    <a href="#start" data-testid="start">
      Start
    </a>
  </div>
)

/**
 * The boundary as App draws it, inside a root boundary of its own, under a switch that takes it
 * away and draws it again (a window narrowed past the rail and widened back). With `request`, it
 * is handed the part's request as App hands it the rail's.
 */
function mount(
  load: () => Promise<{ default: Component }>,
  options: { request?: boolean; focusOnArrival?: string } = {}
) {
  const loader = vi.fn(load)
  const Lazy = lazy(loader)
  const [drawn, setDrawn] = createSignal(true)
  const name = `part-${part}`
  dispose = render(
    () => (
      <ErrorBoundary fallback={(err) => <p data-testid="root">{String(err)}</p>}>
        <Show when={drawn()}>
          <ChunkBoundary
            part={name}
            held={<i data-testid="held" />}
            failed={
              <b data-testid="failed">
                The menu did not load. <button type="button">Reload</button>
              </b>
            }
            request={options.request ? Lazy.preload : undefined}
            focusOnArrival={options.focusOnArrival}
          >
            <Lazy />
          </ChunkBoundary>
        </Show>
      </ErrorBoundary>
    ),
    host
  )
  return { loader, setDrawn }
}

const shown = (id: string) => host.querySelector(`[data-testid="${id}"]`) !== null
const reload = () => host.querySelector<HTMLButtonElement>('[data-testid="failed"] button')
const focused = () => (document.activeElement as HTMLElement | null)?.dataset.testid
const showing = () => ['held', 'failed', 'part', 'root'].filter(shown)

/** Let settled promises run their handlers. */
async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

const missing = () =>
  new TypeError('Failed to fetch dynamically imported module: http://localhost/assets/Part-a1.js')

describe('ChunkBoundary', () => {
  it('holds the place while the chunk loads, then draws the part', async () => {
    const chunk = deferred<{ default: Component }>()
    mount(() => chunk.promise)
    expect(showing()).toEqual(['held'])
    chunk.resolve({ default: Part })
    await settle()
    expect(showing()).toEqual(['part'])
  })

  it('shows the failed part when its chunk does not load, and logs it', async () => {
    mount(() => Promise.reject(missing()))
    await settle()
    expect(showing()).toEqual(['failed'])
    expect(logger.errorWithStack).toHaveBeenCalledWith(
      'A part of the page failed to load',
      expect.any(TypeError),
      'ChunkBoundary'
    )
  })

  it('lets any other error go on to the root boundary', async () => {
    const Broken: Component = () => {
      throw new TypeError("Cannot read properties of undefined (reading 'name')")
    }
    mount(() => Promise.resolve({ default: Broken }))
    await settle()
    expect(showing()).toEqual(['root'])
    expect(host.textContent).toContain("reading 'name'")
  })

  it('holds the place while the automatic reload is on its way, then shows the failed part', async () => {
    // A build's first failure: bootRecovery has prevented Vite's error and is reloading, so the
    // import resolves to nothing and reading the part from it throws.
    recovery.set(true)
    mount(() => Promise.resolve(undefined as unknown as { default: Component }))
    await settle()
    expect(showing()).toEqual(['held'])
    recovery.set(false)
    expect(showing()).toEqual(['failed'])
  })

  it(`says the part did not load after ${CHUNK_WAIT_MS} ms without its chunk`, async () => {
    vi.useFakeTimers()
    mount(() => new Promise(() => {}))
    await settle()
    vi.advanceTimersByTime(CHUNK_WAIT_MS - 1)
    expect(showing()).toEqual(['held'])
    vi.advanceTimersByTime(1)
    expect(showing()).toEqual(['failed'])
    expect(logger.warn).toHaveBeenCalled()
  })

  it('hands the stalled request to bootRecovery once the failed part stands in for it', async () => {
    // Failing later, it must not reload the page: the failed part already offers that.
    vi.useFakeTimers()
    const chunk = deferred<{ default: Component }>()
    mount(() => chunk.promise, { request: true })
    vi.advanceTimersByTime(CHUNK_WAIT_MS - 1)
    expect(recovery.hold).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(showing()).toEqual(['failed'])
    expect(recovery.hold).toHaveBeenCalledTimes(1)
    expect(recovery.hold).toHaveBeenCalledWith(chunk.promise)
  })

  it('hands over nothing for a chunk that fails at once: that one gets the reload', async () => {
    mount(() => Promise.reject(missing()), { request: true })
    await settle()
    expect(showing()).toEqual(['failed'])
    expect(recovery.hold).not.toHaveBeenCalled()
  })

  it('draws the part if its chunk comes after the failed part has stood in', async () => {
    vi.useFakeTimers()
    const chunk = deferred<{ default: Component }>()
    const { loader, setDrawn } = mount(() => chunk.promise)
    vi.advanceTimersByTime(CHUNK_WAIT_MS)
    expect(showing()).toEqual(['failed'])
    chunk.resolve({ default: Part })
    await settle()
    expect(showing()).toEqual(['part'])
    // It came: drawn again, the part is drawn, from the chunk already in.
    setDrawn(false)
    setDrawn(true)
    await settle()
    expect(showing()).toEqual(['part'])
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('drawn again after its chunk failed, shows the failed part at once and asks for nothing', async () => {
    const { loader, setDrawn } = mount(() => Promise.reject(missing()))
    await settle()
    expect(showing()).toEqual(['failed'])
    setDrawn(false)
    expect(showing()).toEqual([])
    setDrawn(true)
    expect(showing()).toEqual(['failed'])
    await settle()
    expect(showing()).toEqual(['failed'])
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('drawn again while its stalled request is open, shows the failed part at once, then the part when it comes', async () => {
    vi.useFakeTimers()
    const chunk = deferred<{ default: Component }>()
    const { loader, setDrawn } = mount(() => chunk.promise, { request: true })
    vi.advanceTimersByTime(CHUNK_WAIT_MS)
    expect(showing()).toEqual(['failed'])
    setDrawn(false)
    setDrawn(true)
    expect(showing()).toEqual(['failed'])
    // No second wait for the same request, and no second warning.
    vi.advanceTimersByTime(CHUNK_WAIT_MS)
    expect(showing()).toEqual(['failed'])
    expect(logger.warn).toHaveBeenCalledTimes(1)
    chunk.resolve({ default: Part })
    await settle()
    expect(showing()).toEqual(['part'])
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('drawn again after its stalled request failed while it was away, shows the failed part and asks for nothing', async () => {
    vi.useFakeTimers()
    const chunk = deferred<{ default: Component }>()
    const { loader, setDrawn } = mount(() => chunk.promise, { request: true })
    vi.advanceTimersByTime(CHUNK_WAIT_MS)
    setDrawn(false)
    chunk.reject(missing())
    await settle()
    setDrawn(true)
    expect(showing()).toEqual(['failed'])
    await settle()
    expect(showing()).toEqual(['failed'])
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('drawn again after its stalled request came while it was away, draws the part', async () => {
    vi.useFakeTimers()
    const chunk = deferred<{ default: Component }>()
    const { loader, setDrawn } = mount(() => chunk.promise, { request: true })
    vi.advanceTimersByTime(CHUNK_WAIT_MS)
    setDrawn(false)
    chunk.resolve({ default: Part })
    await settle()
    setDrawn(true)
    await settle()
    expect(showing()).toEqual(['part'])
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('puts focus where the part starts when it takes the place of a failed part that had it', async () => {
    vi.useFakeTimers()
    const chunk = deferred<{ default: Component }>()
    mount(() => chunk.promise, { request: true, focusOnArrival: '[data-testid="start"]' })
    vi.advanceTimersByTime(CHUNK_WAIT_MS)
    reload()?.focus()
    expect(document.activeElement).toBe(reload())
    chunk.resolve({ default: Controls })
    await settle()
    expect(showing()).toEqual(['part'])
    expect(focused()).toBe('start')
  })

  it("or on the part's first control, when it names no place to start", async () => {
    vi.useFakeTimers()
    const chunk = deferred<{ default: Component }>()
    mount(() => chunk.promise, { request: true })
    vi.advanceTimersByTime(CHUNK_WAIT_MS)
    reload()?.focus()
    chunk.resolve({ default: Controls })
    await settle()
    expect(focused()).toBe('pin')
  })

  it('passes over controls nobody could tab to on its way to the first one', async () => {
    const Guarded: Component = () => (
      <form data-testid="part">
        <input type="hidden" name="kept" value="1" />
        <input disabled aria-label="Name" />
        <div hidden>
          <button type="button">Hidden</button>
        </div>
        <div inert>
          <button type="button">Inert</button>
        </div>
        <details>
          <button type="button">Inside closed details</button>
        </details>
        <div style={{ display: 'none' }}>
          <button type="button">Display none</button>
        </div>
        <button type="button" style={{ visibility: 'hidden' }}>
          Visibility hidden
        </button>
        <a href="#skip" tabindex="-1">
          Skip
        </a>
        <button type="button" data-testid="first">
          First
        </button>
      </form>
    )
    vi.useFakeTimers()
    const chunk = deferred<{ default: Component }>()
    mount(() => chunk.promise, { request: true })
    vi.advanceTimersByTime(CHUNK_WAIT_MS)
    reload()?.focus()
    chunk.resolve({ default: Guarded })
    await settle()
    expect(showing()).toEqual(['part'])
    expect(focused()).toBe('first')
  })

  it('leaves focus where it is when the failed part did not have it', async () => {
    vi.useFakeTimers()
    const elsewhere = document.createElement('button')
    elsewhere.dataset.testid = 'elsewhere'
    document.body.appendChild(elsewhere)
    elsewhere.focus()
    const chunk = deferred<{ default: Component }>()
    mount(() => chunk.promise, { request: true, focusOnArrival: '[data-testid="start"]' })
    vi.advanceTimersByTime(CHUNK_WAIT_MS)
    chunk.resolve({ default: Controls })
    await settle()
    expect(showing()).toEqual(['part'])
    expect(focused()).toBe('elsewhere')
    elsewhere.remove()
  })

  it('keeps focus on the failed part when the stalled chunk then fails', async () => {
    vi.useFakeTimers()
    const chunk = deferred<{ default: Component }>()
    mount(() => chunk.promise, { request: true })
    vi.advanceTimersByTime(CHUNK_WAIT_MS)
    reload()?.focus()
    chunk.reject(missing())
    await settle()
    expect(showing()).toEqual(['failed'])
    expect(document.activeElement).toBe(reload())
  })

  it('without its request, drawn again after it stood in for a chunk that never came, shows the failed part at once', async () => {
    // It cannot tell whether the request failed while it was away, and asking again would then
    // make a new one: a stall counts as a failure.
    vi.useFakeTimers()
    const { loader, setDrawn } = mount(() => new Promise(() => {}))
    vi.advanceTimersByTime(CHUNK_WAIT_MS)
    expect(showing()).toEqual(['failed'])
    setDrawn(false)
    setDrawn(true)
    expect(showing()).toEqual(['failed'])
    expect(loader).toHaveBeenCalledTimes(1)
  })
})
