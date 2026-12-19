/**
 * A long transfer still moving is never cut off (review of #894, B1 and A2).
 *
 * The full backup (GET /api/export) carries every receipt file as base64, so it can run to tens or
 * hundreds of MB (worker/src/routes/exports.ts says "a hundred megabytes of JSON"). An 80 MB backup
 * at 5 Mbit/s takes 128 s, past any total deadline worth having. A read now has a deadline for its
 * first byte and then fails only when its body stops coming (core/apiFetch.ts). An upload waits as
 * long as it takes: fetch cannot say how much of it has gone.
 *
 * The body is simulated as one small chunk a second, so the test holds no real megabytes; the
 * timing is what matters.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const API = 'https://api.example.com'

async function load(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', API)
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  vi.doMock('../connectivity', () => ({ noteAnswer: vi.fn(), noteNoAnswer: vi.fn() }))
  vi.stubGlobal('fetch', vi.fn(fetchImpl))
  const { apiFetch, deadlineFor } = await import('../apiFetch')
  const { describeFailure } = await import('../loadFailure')
  return { apiFetch, deadlineFor, describeFailure }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.doUnmock('../connectivity')
  vi.resetModules()
  localStorage.clear()
})

describe('an 80 MB backup arriving steadily at 5 Mbit/s (128 s)', () => {
  it('is allowed to finish while it keeps arriving', async () => {
    const SECONDS = 128
    const { apiFetch } = await load((_url, init) => {
      let sent = 0
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const tick = setInterval(() => {
            sent += 1
            controller.enqueue(new TextEncoder().encode(sent === 1 ? '{"profiles":[' : ' '))
            if (sent === SECONDS) {
              clearInterval(tick)
              controller.enqueue(new TextEncoder().encode(']}'))
              controller.close()
            }
          }, 1000)
          init?.signal?.addEventListener('abort', () => {
            clearInterval(tick)
            controller.error(init.signal?.reason)
          })
        },
      })
      return Promise.resolve(
        new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
      )
    })
    let outcome: { status?: number; error?: unknown; text?: string } = {}
    void apiFetch('/api/export?pretty=true', { method: 'GET', credentials: 'include' }).then(
      async (response) => {
        outcome = { status: response.status }
        // Read to the end, as Settings' backup does: the body is what takes 128 s.
        outcome.text = await response.text().catch((error: unknown) => {
          outcome.error = error
          return undefined
        })
      },
      (error: unknown) => {
        outcome = { error }
      }
    )
    await vi.advanceTimersByTimeAsync(SECONDS * 1000 + 1000)
    expect(outcome.error).toBeUndefined()
    expect(outcome.status).toBe(200)
    expect(outcome.text?.startsWith('{"profiles":[')).toBe(true)
    expect(outcome.text?.endsWith(']}')).toBe(true)
  })
})

/**
 * Safari before 15.4 (iOS 15.3 and older) drops an abort's reason: `signal.reason` stays undefined
 * (core/requestTimeout.ts). A caller's own abort must still come back as an AbortError there, not
 * as `undefined`.
 */
class OldSafariSignal extends EventTarget {
  aborted = false
  reason: unknown = undefined
}
class OldSafariController {
  readonly signal = new OldSafariSignal()
  abort(): void {
    if (this.signal.aborted) return
    this.signal.aborted = true
    this.signal.dispatchEvent(new Event('abort'))
  }
}

describe('a caller abort on Safari before 15.4', () => {
  it('comes back as the AbortError the fetch rejected with', async () => {
    const { apiFetch } = await load((_url, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'))
        })
      })
    })
    vi.stubGlobal('AbortController', OldSafariController)
    const caller = new OldSafariController()
    let failure: unknown = 'still waiting'
    void apiFetch('/api/transactions?search=sample', {
      signal: caller.signal as unknown as AbortSignal,
    }).catch((error: unknown) => {
      failure = error
    })
    caller.abort()
    await vi.advanceTimersByTimeAsync(0)
    expect((failure as { name?: string } | undefined)?.name).toBe('AbortError')
  })
})

/**
 * A receipt photo (up to 5 MB, sent as is: TransactionsRedesign.tsx handleReceiptFileSelect) on a
 * weak uplink. At 300 kbit/s, 5 MB takes about 140 s to send; the Worker answers when it has it.
 */
describe('a 5 MB receipt upload over a 300 kbit/s uplink (about 140 s)', () => {
  it('is allowed to finish while it is still being sent', async () => {
    await load((_url, init) => {
      return new Promise<Response>((resolve, reject) => {
        const done = setTimeout(() => {
          resolve(
            new Response(JSON.stringify({ id: 9, transaction_id: 42 }), {
              status: 201,
              headers: { 'content-type': 'application/json' },
            })
          )
        }, 140_000)
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(done)
          reject(init.signal?.reason as Error)
        })
      })
    })
    const { api } = await import('../api')
    const file = new File([new Uint8Array(16)], 'sample-receipt.jpg', { type: 'image/jpeg' })
    let outcome: string = 'still waiting'
    void api.uploadReceipt(42, file).then(
      () => {
        outcome = 'uploaded'
      },
      (error: unknown) => {
        outcome = `failed: ${(error as Error).name}: ${(error as Error).message}`
      }
    )
    await vi.advanceTimersByTimeAsync(141_000)
    expect(outcome).toBe('uploaded')
  })
})
