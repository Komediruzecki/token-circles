/**
 * Every request to the Worker ends with its answer, a failure, or a notice that says why, and no
 * deadline ever cuts a write or a transfer still moving.
 *
 * fetch has no timeout of its own. On a phone a request can neither answer nor fail: the connection
 * stalls, a captive portal holds it, iOS gives up only after minutes. A read now gets 20 s to its
 * first byte, then fails only when its body stops coming for 30 s. A write is never cut off (a
 * client that hangs up can stop the Worker's work halfway): past 30 s it is still saving, past its
 * cap (2 minutes, 10 for imports, restores, bulk changes and the big deletes) its caller hears it
 * may still go through, and an upload waits as long as the browser does. An abort the caller asked
 * for stays a plain abort.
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

describe('a write that gets no answer', () => {
  /** A fetch that never answers and never stops, and the signals it was handed. */
  function silentWorker() {
    const signals: Array<AbortSignal | null | undefined> = []
    const fetchImpl = (_url: string, init?: RequestInit) => {
      signals.push(init?.signal)
      return new Promise<Response>(() => {})
    }
    return { fetchImpl, signals }
  }

  it('is never cut off: still saving at 30 s, unconfirmed at 2 minutes, and still on its way', async () => {
    const worker = silentWorker()
    const { apiFetch, describeFailure } = await load(worker.fetchImpl)
    const { writesStillSaving, writesInFlight } = await import('../writesInFlight')
    const standing = follow(
      apiFetch('/api/budgets', { method: 'POST', body: JSON.stringify({ amount: 400 }) })
    )

    await vi.advanceTimersByTimeAsync(29_999)
    expect(writesStillSaving()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(writesStillSaving()).toBe(true)
    expect(standing().state).toBe('waiting')

    await vi.advanceTimersByTimeAsync(90_000)
    const now = standing()
    expect(now.state).toBe('failed')
    const error = (now as { error: unknown }).error
    expect(describeFailure(error).kind).toBe('unconfirmed')
    expect(describeFailure(error).retry).toBe(false)
    expect((error as Error).message).toBe(
      "Token Circles hasn't confirmed this change. It may still go through, so check before you try it again."
    )
    // Nothing aborted it: it may be halfway through the Worker's work.
    expect(worker.signals.every((signal) => !signal?.aborted)).toBe(true)
    expect(writesInFlight()).toBe(1)
  })

  it.each([
    ['an import', '/api/import/execute', { method: 'POST', body: '{"rows":[]}' }],
    ['a restore', '/api/import', { method: 'POST', body: '{"version":3}' }],
    ['a bulk change', '/api/transactions/bulk', { method: 'POST', body: '{"ids":[1,2]}' }],
    ['deleting a profile', '/api/profiles/4', { method: 'DELETE' }],
    ['deleting the account', '/api/account', { method: 'DELETE' }],
    ['deleting every transaction', '/api/transactions', { method: 'DELETE' }],
  ] as const)('waits 10 minutes before %s is unconfirmed', async (_name, path, init) => {
    const { apiFetch } = await load(silentWorker().fetchImpl)
    const standing = follow(apiFetch(path, init as RequestInit))

    await vi.advanceTimersByTimeAsync(599_999)
    expect(standing().state).toBe('waiting')
    await vi.advanceTimersByTimeAsync(1)
    expect(standing().state).toBe('failed')
  })

  it('waits for an upload as long as the browser does: it may still be sending', async () => {
    const { apiFetch } = await load(silentWorker().fetchImpl)
    const standing = follow(
      apiFetch('/api/receipts/upload', { method: 'POST', body: new FormData() })
    )

    await vi.advanceTimersByTimeAsync(30 * 60_000)
    expect(standing().state).toBe('waiting')
  })

  it('that lands after its caller stopped waiting is announced, and the person told', async () => {
    let answer: (response: Response) => void = () => {}
    const { apiFetch } = await load(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve
        })
    )
    const { toasts } = await import('../toastStore')
    const failed = apiFetch('/api/budgets', { method: 'POST', body: '{"amount":400}' }).catch(
      (error: unknown) => error
    )
    await vi.advanceTimersByTimeAsync(120_000)
    expect(((await failed) as Error).name).toBe('WriteUnconfirmedError')

    answer(
      new Response('{"id":3}', { status: 201, headers: { 'content-type': 'application/json' } })
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(toasts().map((toast) => toast.message)).toContain(
      "A change Token Circles hadn't confirmed went through. If you made it again, check for a copy."
    )
  })

  it('that is refused after its caller stopped waiting is announced as not saved', async () => {
    let answer: (response: Response) => void = () => {}
    const { apiFetch } = await load(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve
        })
    )
    const { toasts } = await import('../toastStore')
    void apiFetch('/api/budgets', { method: 'POST', body: '{"amount":400}' }).catch(() => {})
    await vi.advanceTimersByTimeAsync(120_000)

    answer(
      new Response('{"error":"Enter an amount."}', {
        status: 400,
        headers: { 'content-type': 'application/json' },
      })
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(toasts().map((toast) => toast.message)).toEqual([
      "A change Token Circles hadn't confirmed didn't save. Make it again if you still want it.",
    ])
  })
})

describe('a write that fails on the network', () => {
  it('sent online may have landed: unconfirmed, not a Try again', async () => {
    const { apiFetch, describeFailure } = await load(() =>
      Promise.reject(new TypeError('Failed to fetch'))
    )
    const error = await apiFetch('/api/savings-goals/2/contribute', {
      method: 'POST',
      body: '{"amount":50}',
    }).catch((caught: unknown) => caught)
    expect(describeFailure(error).kind).toBe('unconfirmed')
  })

  it('sent offline never left the device: offline, and safe to send again', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
    const { apiFetch, describeFailure } = await load(() =>
      Promise.reject(new TypeError('Failed to fetch'))
    )
    const error = await apiFetch('/api/budgets', { method: 'POST', body: '{}' }).catch(
      (caught: unknown) => caught
    )
    expect(describeFailure(error).kind).toBe('offline')
  })
})

describe('a read whose body stops coming', () => {
  /** An answer that sends one chunk and then nothing, until the request is stopped. */
  const stalling = (_url: string, init?: RequestInit) => {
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
  }

  it('fails as a timeout once nothing has come for 30 s', async () => {
    const { apiFetch, describeFailure } = await load(stalling)
    const response = await apiFetch('/api/transactions?limit=50')
    let read: { state: string; error?: unknown } = { state: 'reading' }
    response.text().then(
      () => {
        read = { state: 'done' }
      },
      (error: unknown) => {
        read = { state: 'failed', error }
      }
    )
    await vi.advanceTimersByTimeAsync(29_999)
    expect(read.state).toBe('reading')
    await vi.advanceTimersByTimeAsync(1)
    expect(read.state).toBe('failed')
    expect(describeFailure(read.error).kind).toBe('timeout')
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
