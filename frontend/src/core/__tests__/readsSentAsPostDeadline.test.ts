/**
 * A lookup sent as POST is a read (round 3 of #894, finding 4): core/readsSentAsPost.ts lists them
 * (a price quote, a loan calculation, the tag rules preview, dry runs). Its first byte gets the read
 * deadline and is then ended, as cutting a read is safe; it never counts as still saving, and never
 * ends as "hasn't confirmed this change".
 *
 * Every value here is invented. From the review's probe.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const API = 'https://api.example.com'

const noteNoAnswer = vi.fn()
const noteAnswer = vi.fn()

async function load(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', API)
  vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => 'self-hosted' }))
  vi.doMock('../connectivity', () => ({ noteAnswer, noteNoAnswer }))
  vi.stubGlobal('fetch', vi.fn(fetchImpl))
  const { apiFetch, requestKind } = await import('../apiFetch')
  const { describeFailure } = await import('../loadFailure')
  const { writesStillSaving, writesInFlight } = await import('../writesInFlight')
  return { apiFetch, requestKind, describeFailure, writesStillSaving, writesInFlight }
}

/** A fetch that never answers, but stops when its signal does, as the browser's does. */
const hanging = (_url: string, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      reject(init.signal!.reason as Error)
    })
  })

beforeEach(() => {
  vi.useFakeTimers()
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

describe('a price quote, a lookup sent as POST', () => {
  it('is a read: ended at the read deadline, never "still saving", never "unconfirmed"', async () => {
    const { apiFetch, requestKind, describeFailure, writesStillSaving, writesInFlight } =
      await load(hanging)
    const init = { method: 'POST', body: '{"tickers":["SMPL"]}' }
    let outcome: unknown = 'waiting'
    apiFetch('/api/portfolio/prices', init).then(
      () => {
        outcome = 'answered'
      },
      (error: unknown) => {
        outcome = error
      }
    )

    await vi.advanceTimersByTimeAsync(31_000)
    const at31s = {
      kind: requestKind('/api/portfolio/prices', init),
      settled: outcome !== 'waiting',
      writesInFlight: writesInFlight(),
      stillSaving: writesStillSaving(),
    }
    await vi.advanceTimersByTimeAsync(120_000)
    const said = outcome === 'waiting' ? '(still waiting)' : describeFailure(outcome)

    expect(at31s.kind).toBe('read')
    expect(at31s.stillSaving, 'the notice says "Still saving your change"').toBe(false)
    expect(at31s.settled, 'a read gets 20 s to its first byte').toBe(true)
    expect((said as { kind?: string }).kind).not.toBe('unconfirmed')
  })
})
