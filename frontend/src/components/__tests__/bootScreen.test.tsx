/**
 * The boot screen never waits without a word.
 *
 * After 8 s it says it is still loading and what it waits for. When the load fails it says why, in
 * words for that reason, with Try again (the failed step again, no page reload) and Reload. Too many
 * requests shows the wait the answer asked for and tries again by itself when it ends; the data on
 * this device that would not open carries on by itself once it opens.
 */
import { createSignal, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../core/apiError'
import * as spinner from '../OrbitSpinner'
import styles from '../OrbitSpinner.module.css'
import type { JSX } from 'solid-js'

const reloadToLatest = vi.hoisted(() => vi.fn(async () => 'reloading' as const))
vi.mock('@pwa-kit', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  reloadToLatest,
}))

/** BootFailure, as the module exports it (undefined before it existed). */
const BootFailure = (spinner as Record<string, unknown>).BootFailure as
  ((props: { error: unknown; onRetry: () => void }) => JSX.Element) | undefined

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers()
  reloadToLatest.mockClear()
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
})

const text = () => host.textContent ?? ''
const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

function showFailure(error: unknown, onRetry = vi.fn()) {
  expect(BootFailure, 'OrbitSpinner exports BootFailure').toBeTypeOf('function')
  const Failure = BootFailure!
  dispose = render(() => <Failure error={error} onRetry={onRetry} />, host)
  return onRetry
}

describe('while it loads', () => {
  it('has a name for who cannot see it turn', () => {
    const heard = () => host.querySelector('[role="status"]')?.getAttribute('aria-label')
    dispose = render(() => <spinner.OrbitSpinner />, host)
    expect(heard()).toBe('Loading')
    dispose()
    dispose = render(() => <spinner.OrbitBootScreen />, host)
    expect(heard()).toBe('Preparing your orbit…')
  })

  it('says nothing more for the first 8 s, then that it is still loading and what it waits for', async () => {
    dispose = render(
      () => (
        <spinner.OrbitBootScreen
          {...({ waiting: 'Loading your profiles from Token Circles.' } as Record<string, string>)}
        />
      ),
      host
    )
    await vi.advanceTimersByTimeAsync(7_999)
    expect(byTestId('boot-still-loading')).toBeNull()

    await vi.advanceTimersByTimeAsync(1)
    expect(byTestId('boot-still-loading')?.textContent).toBe(
      'Still loading. Loading your profiles from Token Circles.'
    )
  })

  it('says it is taking longer than usual when nobody said what it waits for', async () => {
    dispose = render(() => <spinner.OrbitBootScreen label="Loading…" />, host)
    await vi.advanceTimersByTimeAsync(8_000)
    expect(byTestId('boot-still-loading')?.textContent).toBe(
      'Still loading. This is taking longer than usual.'
    )
  })
})

describe('when the load fails', () => {
  it.each([
    [
      'timeout',
      Object.assign(new ApiError(0, 'Token Circles took too long to answer. Try again.'), {
        name: 'RequestTimeoutError',
      }),
      'Token Circles is taking too long',
      "No answer in time. That's usually a slow or patchy connection. Try again.",
    ],
    [
      'unreachable',
      new ApiError(0, "Couldn't reach Token Circles. Check your connection and try again."),
      "Can't reach Token Circles",
      "This device says it's online, but Token Circles isn't answering. Try again, or try another network.",
    ],
    [
      'server',
      new ApiError(522, 'Something went wrong. Please try again.'),
      'Token Circles hit a problem',
      'Something failed on the server, not on this device. Try again in a minute.',
    ],
    [
      'storage',
      Object.assign(new ApiError(0, 'Close Token Circles in your other tabs.'), {
        name: 'StorageBlockedError',
      }),
      "Can't open your data on this device",
      'Close Token Circles in your other tabs.',
    ],
    [
      'broken',
      new Error('Something nobody has words for'),
      "Token Circles didn't load",
      'Something went wrong showing this. Try again.',
    ],
  ])('says why for %s, and offers Try again and Reload', async (kind, error, title, body) => {
    const onRetry = showFailure(error)

    const failure = byTestId('boot-failure')
    expect(failure?.dataset.kind).toBe(kind)
    expect(failure?.getAttribute('role')).toBe('alert')
    expect(failure?.querySelector('h1')?.textContent).toBe(title)
    expect(failure?.querySelector('p')?.textContent).toBe(body)

    byTestId('boot-failure-retry')!.click()
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(reloadToLatest).not.toHaveBeenCalled()

    byTestId('boot-failure-reload')!.click()
    expect(reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('offers Reload alone when a newer build moved the data on: the old one cannot open it again', () => {
    showFailure(
      Object.assign(new ApiError(0, 'A newer Token Circles updated the data on this device.'), {
        name: 'StorageBlockedError',
        reason: 'released',
      })
    )
    expect(byTestId('boot-failure-retry')).toBeNull()
    const reload = byTestId('boot-failure-reload')!
    expect(reload.className).toBe(styles.bootPrimary)
    reload.click()
    expect(reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('shows none of the raw answer', () => {
    showFailure(new ApiError(503, 'D1_ERROR: database is locked'))
    expect(text()).not.toContain('D1_ERROR')
    expect(text()).not.toContain('503')
  })
})

describe('too many requests', () => {
  it('shows the wait, counts it down and tries again by itself once it ends', async () => {
    const error = new ApiError(429, 'Too many attempts.')
    error.retryAfter = 3
    const onRetry = showFailure(error)

    const line = () => byTestId('boot-failure')?.querySelector('p')?.textContent
    expect(byTestId('boot-failure')?.dataset.kind).toBe('rate-limited')
    expect(line()).toBe('Token Circles asked to wait. Trying again in 3 seconds.')
    // The alert would read out whole on every tick: the count is hidden from a screen reader, which
    // hears the wait once instead.
    const [shown, heard] = [...byTestId('boot-failure')!.querySelectorAll('p')]
    expect(shown.getAttribute('aria-hidden')).toBe('true')
    expect(heard.textContent).toBe(
      'Token Circles asked to wait. It tries again by itself in 3 seconds.'
    )

    await vi.advanceTimersByTimeAsync(1_000)
    expect(line()).toBe('Token Circles asked to wait. Trying again in 2 seconds.')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(line()).toBe('Token Circles asked to wait. Trying again in 1 second.')
    expect(onRetry).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1_000)
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(line()).toBe('Trying again…')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

describe('the data on this device held by another tab', () => {
  it('carries on by itself once the database opens', async () => {
    const onRetry = showFailure(
      Object.assign(new ApiError(0, 'Close Token Circles in your other tabs.'), {
        name: 'StorageBlockedError',
      })
    )
    window.dispatchEvent(new Event('tc:storage-opened'))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

describe('a device that had no data', () => {
  it('reads after two seconds that the app is being set up, not after eight', async () => {
    dispose = render(
      () => (
        <spinner.OrbitBootScreen waiting="Setting up Token Circles on this device." settingUp />
      ),
      host
    )
    await vi.advanceTimersByTimeAsync(1_900)
    expect(byTestId('boot-still-loading')).toBeNull()
    await vi.advanceTimersByTimeAsync(200)
    expect(byTestId('boot-still-loading')?.textContent).toBe(
      'Still loading. Setting up Token Circles on this device.'
    )
  })
})

describe('this tab upgrading its local data', () => {
  it('says so at once, with nothing to press: a reload would start the upgrade over', () => {
    dispose = render(
      () => (
        <spinner.OrbitBootScreen
          waiting="Updating the data on this device for the new version. Keep Token Circles open: it finishes by itself."
          now
        />
      ),
      host
    )
    expect(byTestId('boot-still-loading')?.textContent).toBe(
      'Updating the data on this device for the new version. Keep Token Circles open: it finishes by itself.'
    )
    expect(host.querySelector('button')).toBeNull()
  })
})

describe('a tab whose local data another tab took over', () => {
  const ReleasedNotice = (spinner as Record<string, unknown>).ReleasedNotice as
    (() => JSX.Element) | undefined

  it('covers the app with the reason and a Reload, instead of pages showing empty lists', () => {
    expect(ReleasedNotice, 'OrbitSpinner exports ReleasedNotice').toBeTypeOf('function')
    const Notice = ReleasedNotice!
    dispose = render(() => <Notice />, host)
    expect(byTestId('storage-released')).toBeNull()

    // Refusing the event is how it says that it covers the app, so no notice repeats it.
    const released = new CustomEvent('tc:storage-released', { detail: 'upgrade', cancelable: true })
    expect(window.dispatchEvent(released), 'left for the notice').toBe(false)
    expect(byTestId('storage-released')?.querySelector('h1')?.textContent).toBe(
      'A newer Token Circles is open in another tab'
    )
    expect(byTestId('storage-released')?.querySelector('p')?.textContent).toBe(
      'Reload this tab to keep working with your data.'
    )
    expect(byTestId('storage-released-reload')?.textContent).toBe('Reload')
    byTestId('storage-released-reload')!.click()
    expect(reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('names a reset as a reset', () => {
    const Notice = ReleasedNotice!
    dispose = render(() => <Notice />, host)
    window.dispatchEvent(new CustomEvent('tc:storage-released', { detail: 'reset' }))
    expect(byTestId('storage-released')?.querySelector('h1')?.textContent).toBe(
      'Your data was reset in another tab'
    )
  })
})

// GitHub, 25 Dec: the failure's buttons stood on the page twice. A boot screen that goes leaves a copy
// of itself to fade out, and the copy kept their marks, also where another boot screen took its place.
describe('a boot screen that goes', () => {
  const animate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate')
  let fading: Array<() => void>

  beforeEach(() => {
    fading = []
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      value: () => ({ finished: new Promise<void>((done) => fading.push(done)) }),
    })
  })

  afterEach(() => {
    if (animate) Object.defineProperty(HTMLElement.prototype, 'animate', animate)
    else Reflect.deleteProperty(HTMLElement.prototype, 'animate')
  })

  const everywhere = (id: string) => document.querySelectorAll(`[data-test-id="${id}"]`)
  const fades = () => document.querySelectorAll('body > [aria-hidden="true"]')

  it('fades out over the page as a picture: nothing in it can be found or pressed', async () => {
    showFailure(new ApiError(503, 'Service unavailable'))
    expect(everywhere('boot-failure-retry')).toHaveLength(1)

    dispose!()
    dispose = undefined
    await vi.advanceTimersByTimeAsync(0)
    expect(fades()).toHaveLength(1)
    expect((fades()[0] as HTMLElement).inert).toBe(true)
    expect(everywhere('boot-failure')).toHaveLength(0)
    expect(everywhere('boot-failure-retry')).toHaveLength(0)

    fading[0]!()
    await vi.advanceTimersByTimeAsync(0)
    expect(fades()).toHaveLength(0)
  })

  it('leaves nothing behind where another boot screen takes its place', async () => {
    const [failed, setFailed] = createSignal(true)
    const Failure = BootFailure!
    dispose = render(
      () => (
        <Show when={failed()} fallback={<spinner.OrbitBootScreen label="Loading…" />}>
          <Failure
            error={new ApiError(503, 'Service unavailable')}
            onRetry={() => setFailed(false)}
          />
        </Show>
      ),
      host
    )
    byTestId('boot-failure-retry')!.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(everywhere('boot-loader')).toHaveLength(1)
    expect(fades()).toHaveLength(0)
  })
})
