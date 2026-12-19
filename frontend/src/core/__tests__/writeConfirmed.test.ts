/**
 * Writes and their deadline: a confirmed save is never reported as failed, and a write whose
 * answer never came is never invited to land twice (review of #894, A1 and A3).
 *
 * 1. A write whose answer arrived (201 Created: the Worker saved it) but whose body is still on its
 *    way is a save: it is handed back with its status and announced at once (the data it changed is
 *    read again), however slow the body.
 * 2. A create whose answer was lost says it may have gone through, not "Try again", and sent again
 *    with its key (the Transactions form keeps one across its retries:
 *    features/__tests__/transactionFormSavesOnce.test.tsx) it lands once, as the Worker keeps one
 *    row per key (migration 0059; worker/test/transaction-client-key.test.ts).
 *
 * Every value here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const API = 'https://api.example.com'

const noteNoAnswer = vi.fn()
const noteAnswer = vi.fn()
const invalidateForRequest = vi.fn()
const announceDataChanged = vi.fn()

async function load(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', API)
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  vi.doMock('../connectivity', () => ({ noteAnswer, noteNoAnswer }))
  vi.doMock('../dataVersions', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    invalidateForRequest,
  }))
  vi.doMock('../dataChangedEvent', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    announceDataChanged,
  }))
  vi.stubGlobal('fetch', vi.fn(fetchImpl))
  const { apiFetch } = await import('../apiFetch')
  const { describeFailure } = await import('../loadFailure')
  const { plainMessage } = await import('../apiError')
  return { apiFetch, describeFailure, plainMessage }
}

beforeEach(() => {
  vi.useFakeTimers()
  noteNoAnswer.mockClear()
  noteAnswer.mockClear()
  invalidateForRequest.mockClear()
  announceDataChanged.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.doUnmock('../connectivity')
  vi.doUnmock('../dataVersions')
  vi.doUnmock('../dataChangedEvent')
  vi.resetModules()
  localStorage.clear()
})

describe('a write the Worker answered 201, whose body stalls', () => {
  it('is handed back as saved (it was), not as a timeout that says Try again', async () => {
    const { apiFetch, describeFailure, plainMessage } = await load((_url, init) => {
      // The status line and headers are in: the row is saved. The body's last bytes are late.
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"id": 4711, "description": "Sample'))
          init?.signal?.addEventListener('abort', () => {
            controller.error(init.signal?.reason)
          })
        },
      })
      return Promise.resolve(
        new Response(body, { status: 201, headers: { 'content-type': 'application/json' } })
      )
    })

    let outcome: { status?: number; error?: unknown } = {}
    void apiFetch('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'Sample corner shop', amount: 12.5 }),
    }).then(
      (response) => {
        outcome = { status: response.status }
      },
      (error: unknown) => {
        outcome = { error }
      }
    )
    await vi.advanceTimersByTimeAsync(30_000)

    // What the person is told about a save the Worker confirmed with 201.
    if (outcome.error !== undefined) {
      // eslint-disable-next-line no-console
      console.log(
        'PROBE write-201-body-stall:',
        describeFailure(outcome.error).kind,
        '|',
        plainMessage(outcome.error, '(none)'),
        '| invalidateForRequest calls:',
        invalidateForRequest.mock.calls.length,
        '| announceDataChanged calls:',
        announceDataChanged.mock.calls.length
      )
    }
    expect(outcome.error).toBeUndefined()
    expect(outcome.status).toBe(201)
    expect(invalidateForRequest).toHaveBeenCalled()
  })
})

describe('a keyed create whose answer was lost', () => {
  it('says it may have gone through, and sent again with its key lands once', async () => {
    /** Rows the invented Worker saved: one per key, as migration 0059 keeps them. */
    const saved: Array<Record<string, unknown>> = []
    let firstAnswerLost = true
    await load(async (_url, init) => {
      const row = JSON.parse(init?.body as string) as Record<string, unknown>
      const held = saved.find((kept) => kept.client_key === row.client_key)
      // The Worker saves the row as soon as the request reaches it.
      if (!held) saved.push(row)
      if (firstAnswerLost) {
        firstAnswerLost = false
        // ...and its answer is lost on a stalled phone connection.
        return new Promise<Response>(() => {})
      }
      const answer = {
        beneficiary: '',
        payor: '',
        amount_local: null,
        exchange_rate: 1,
        notes: '',
        created_at: '2026-12-18T10:00:00Z',
        updated_at: '2026-12-18T10:00:00Z',
        profile_id: 1,
        ...(held ?? row),
        id: 101,
      }
      return new Response(JSON.stringify(answer), {
        status: held ? 200 : 201,
        headers: { 'content-type': 'application/json' },
      })
    })
    const { api } = await import('../api')
    const { plainMessage } = await import('../apiError')

    // What the Transactions form sends: its fields and the key it keeps until it closes.
    const entry = {
      description: 'Sample corner shop',
      amount: 12.5,
      date: '2026-12-18',
      type: 'expense' as const,
      category_id: 7,
      currency: 'EUR',
      client_key: '3f6c1a2b-7d4e-4b19-8c2a-5e9d0f1a2b3c',
    }
    let firstError: unknown
    void api.createTransaction(entry as never).catch((error: unknown) => {
      firstError = error
    })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(firstError).toBeDefined()
    expect(plainMessage(firstError, '(none)')).toBe(
      "Token Circles hasn't confirmed this change. It may still go through, so check before you try it again."
    )

    // The person checks, and saves again: the same key goes with it.
    await api.createTransaction(entry as never)

    expect(saved).toHaveLength(1)
  })
})
