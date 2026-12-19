/**
 * Edits to one row go one at a time (round 3 of #894, finding 2). An edit unconfirmed at its cap
 * carries on, and the form is free; a second edit of the row then waits until the first settles,
 * instead of racing it, so the first can never land after the second and undo it. Nothing is
 * aborted: Cloudflare may cancel a Worker handler whose client hangs up. A create never waits: its
 * key and the body it is bound to make sends of one entry land once in any order.
 *
 * Every value here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const API = 'https://api.example.invalid'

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

async function load(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', API)
  vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => 'self-hosted' }))
  vi.doMock('../connectivity', () => ({ noteAnswer: vi.fn(), noteNoAnswer: vi.fn() }))
  vi.stubGlobal('fetch', vi.fn(fetchImpl))
  const { apiFetch } = await import('../apiFetch')
  const { writesWaitingSince } = await import('../writesInFlight')
  const writesWaitingForEarlier = () => writesWaitingSince(0)
  const { toasts } = await import('../toastStore')
  return { apiFetch, writesWaitingForEarlier, toasts }
}

const ok = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

describe('two edits of one row, the first one late', () => {
  it('sends the second once the first has landed, so the newer one stays', async () => {
    const row = { amount: 5 }
    let deliverFirst: () => void = () => {}
    const sent: string[] = []
    const { apiFetch, writesWaitingForEarlier, toasts } = await load((url, init) => {
      const body = JSON.parse(init?.body as string) as { amount: number }
      sent.push(`${url} ${body.amount}`)
      const apply = () => {
        row.amount = body.amount
        return ok({ id: 7, amount: body.amount })
      }
      if (sent.length === 1) {
        return new Promise<Response>((resolve) => {
          deliverFirst = () => {
            resolve(apply())
          }
        })
      }
      return Promise.resolve(apply())
    })

    const first = apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":10}' }).catch(
      (error: unknown) => error
    )
    await vi.advanceTimersByTimeAsync(120_000)
    expect(((await first) as Error).name).toBe('WriteUnconfirmedError')

    let second: Response | undefined
    void apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":12}' }).then((r) => {
      second = r
    })
    await vi.advanceTimersByTimeAsync(5_000)
    // Held, and said: the button reads "Waiting for your earlier change…".
    expect(sent).toHaveLength(1)
    expect(writesWaitingForEarlier()).toBe(true)

    deliverFirst()
    await vi.advanceTimersByTimeAsync(0)
    await vi.waitFor(() => {
      expect(second?.status).toBe(200)
    })
    expect(sent.map((s) => s.split(' ')[1])).toEqual(['10', '12'])
    expect(row.amount).toBe(12)
    expect(writesWaitingForEarlier()).toBe(false)
    expect(toasts().map((t) => t.message)).toContain(
      "A change Token Circles hadn't confirmed went through. If you made it again, check for a copy."
    )
  })

  it('holds no edit of another row, and no create', async () => {
    const sent: string[] = []
    const { apiFetch } = await load((url, init) => {
      sent.push(`${init?.method} ${url}`)
      return url.endsWith('/7') ? new Promise<Response>(() => {}) : Promise.resolve(ok({ id: 1 }))
    })
    void apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":10}' }).catch(
      () => undefined
    )
    const other = await apiFetch('/api/transactions/8', { method: 'PUT', body: '{"amount":3}' })
    const create = { method: 'POST', body: '{"amount":4,"client_key":"sample-key-0001"}' }
    const once = await apiFetch('/api/transactions', create)
    const again = await apiFetch('/api/transactions', create)
    expect([other.status, once.status, again.status]).toEqual([200, 200, 200])
    expect(sent).toHaveLength(4)
  })
})
