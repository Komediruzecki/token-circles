/**
 * Every request to the Worker ends: with its answer, with a failure, or, past its deadline, with a
 * timeout that says so.
 *
 * fetch has no timeout of its own. On a phone a request can neither answer nor fail: the connection
 * stalls, a captive portal holds it, iOS gives up only after minutes. Whatever waited on it (the
 * boot screen, a page, a card) waited as long. apiFetch now gives each request a deadline by kind:
 * a read 20 s, a write 30 s, and imports, exports, uploads, PDF reports and bulk changes 2 min. Its
 * answer's body is read inside the same deadline, so an answer that stalls halfway fails the same
 * way. An abort the caller asked for stays a plain abort.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const API = 'https://api.example.com'

/** A fetch that never answers, but stops when its signal does, as the browser's does. */
function hangingFetch() {
  return vi.fn(
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal
        signal?.addEventListener('abort', () => {
          reject(signal.reason as Error)
        })
      })
  )
}

const noteNoAnswer = vi.fn()
const noteAnswer = vi.fn()

async function load(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', API)
  vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => 'self-hosted' }))
  vi.doMock('../connectivity', () => ({ noteAnswer, noteNoAnswer }))
  vi.stubGlobal('fetch', vi.fn(fetchImpl))
  const { apiFetch } = await import('../apiFetch')
  const { describeFailure } = await import('../loadFailure')
  const { ApiError } = await import('../apiError')
  return { apiFetch, describeFailure, ApiError }
}

type Standing =
  | { state: 'waiting' }
  | { state: 'answered'; value: Response }
  | { state: 'failed'; error: unknown }

/** Follows `promise`, so a test can ask where it stands after moving the clock. */
function follow(promise: Promise<Response>): () => Standing {
  let now: Standing = { state: 'waiting' }
  promise.then(
    (value) => {
      now = { state: 'answered', value }
    },
    (error: unknown) => {
      now = { state: 'failed', error }
    }
  )
  return () => now
}

beforeEach(() => {
  vi.useFakeTimers()
  noteNoAnswer.mockClear()
  noteAnswer.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.doUnmock('../storage/storageFactory')
  vi.doUnmock('../connectivity')
  vi.resetModules()
})

describe('a read that never answers', () => {
  it('fails at 20 s as a timeout, and tells the connection notice it got no answer', async () => {
    const { apiFetch, describeFailure, ApiError } = await load(hangingFetch())
    const standing = follow(apiFetch('/api/dashboard?month=9&year=2026'))

    await vi.advanceTimersByTimeAsync(19_999)
    expect(standing().state).toBe('waiting')

    await vi.advanceTimersByTimeAsync(1)
    const now = standing()
    expect(now.state).toBe('failed')
    const error = (now as { error: unknown }).error
    expect(error).toBeInstanceOf(ApiError)
    expect((error as InstanceType<typeof ApiError>).status).toBe(0)
    expect(describeFailure(error).kind).toBe('timeout')
    expect(noteNoAnswer).toHaveBeenCalledTimes(1)
  })

  it('fails as a timeout even when the fetch ignores its signal', async () => {
    const { apiFetch, describeFailure } = await load(() => new Promise<Response>(() => {}))
    const standing = follow(apiFetch('/api/tags'))

    await vi.advanceTimersByTimeAsync(20_000)
    const now = standing()
    expect(now.state).toBe('failed')
    expect(describeFailure((now as { error: unknown }).error).kind).toBe('timeout')
  })

  it('says offline when the device went offline while it waited', async () => {
    const { apiFetch, describeFailure } = await load(hangingFetch())
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
    const standing = follow(apiFetch('/api/profiles'))

    await vi.advanceTimersByTimeAsync(20_000)
    const now = standing()
    expect(now.state).toBe('failed')
    expect(describeFailure((now as { error: unknown }).error).kind).toBe('offline')
  })
})

describe('the deadline by kind of request', () => {
  it('gives a write 30 s', async () => {
    const { apiFetch } = await load(hangingFetch())
    const standing = follow(
      apiFetch('/api/categories', { method: 'POST', body: JSON.stringify({ name: 'Sample' }) })
    )

    await vi.advanceTimersByTimeAsync(29_999)
    expect(standing().state).toBe('waiting')
    await vi.advanceTimersByTimeAsync(1)
    expect(standing().state).toBe('failed')
  })

  it.each([
    ['an import', '/api/import/execute', { method: 'POST', body: '{"rows":[]}' }],
    ['a restore', '/api/import', { method: 'POST', body: '{"version":3}' }],
    ['an export', '/api/export', { method: 'GET' }],
    ['a PDF report', '/api/reports/monthly-pdf?month=9&year=2026', { method: 'GET' }],
    ['a bulk change', '/api/transactions/bulk', { method: 'POST', body: '{"ids":[1,2]}' }],
    ['an upload', '/api/receipts/upload', { method: 'POST', body: new FormData() }],
  ] as const)('gives %s two minutes', async (_name, path, init) => {
    const { apiFetch } = await load(hangingFetch())
    const standing = follow(apiFetch(path, init as RequestInit))

    await vi.advanceTimersByTimeAsync(119_999)
    expect(standing().state).toBe('waiting')
    await vi.advanceTimersByTimeAsync(1)
    expect(standing().state).toBe('failed')
  })
})

describe('an answer whose body stalls', () => {
  it('fails at the deadline like an answer that never came', async () => {
    const { apiFetch, describeFailure } = await load((_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"rows": ['))
          init?.signal?.addEventListener('abort', () => {
            controller.error(init.signal?.reason)
          })
        },
      })
      return Promise.resolve(
        new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
      )
    })
    const standing = follow(apiFetch('/api/transactions?limit=50'))

    await vi.advanceTimersByTimeAsync(20_000)
    const now = standing()
    expect(now.state).toBe('failed')
    expect(describeFailure((now as { error: unknown }).error).kind).toBe('timeout')
  })
})

describe('an answer in time', () => {
  it('reaches the caller as it came: status, headers and body', async () => {
    const { apiFetch } = await load(() =>
      Promise.resolve(
        new Response('{"id":7}', {
          status: 201,
          headers: { 'content-type': 'application/json', 'x-sample': 'kept' },
        })
      )
    )
    const response = await apiFetch('/api/categories', { method: 'POST', body: '{}' })
    expect(response.status).toBe(201)
    expect(response.headers.get('x-sample')).toBe('kept')
    expect(await response.json()).toEqual({ id: 7 })
    expect(noteAnswer).toHaveBeenCalledTimes(1)
  })

  it('keeps an answer with no body', async () => {
    const { apiFetch } = await load(() => Promise.resolve(new Response(null, { status: 204 })))
    const response = await apiFetch('/api/tags/4', { method: 'DELETE' })
    expect(response.status).toBe(204)
  })
})

describe("the caller's own abort", () => {
  it('stays a plain abort: not a timeout, and not news for the connection notice', async () => {
    const { apiFetch, ApiError } = await load(hangingFetch())
    const controller = new AbortController()
    const standing = follow(apiFetch('/api/dashboard', { signal: controller.signal }))

    controller.abort()
    await vi.advanceTimersByTimeAsync(0)
    const now = standing()
    expect(now.state).toBe('failed')
    const error = (now as { error: unknown }).error
    expect(error).not.toBeInstanceOf(ApiError)
    expect((error as { name?: string }).name).toBe('AbortError')
    expect(noteNoAnswer).not.toHaveBeenCalled()
  })
})
