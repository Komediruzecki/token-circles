/**
 * An edit waiting for an earlier change to its row (apiFetch's lanes), as its form says it:
 * "Waiting for your earlier change…" on the button of the form whose own write waits, and on no
 * other (follow-up to #894, finding 7); and at its cap, still waiting, never "it may still go
 * through", as it was never sent: it goes once the earlier change settles (finding 8).
 *
 * Every value here is invented.
 */
import { render } from 'solid-js/web'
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
  document.body.replaceChildren()
})

/** apiFetch against a connection whose first PUT never answers; the rest answer at once. */
async function load() {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', API)
  vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => 'self-hosted' }))
  vi.doMock('../connectivity', () => ({ noteAnswer: vi.fn(), noteNoAnswer: vi.fn() }))
  let puts = 0
  const sent: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      sent.push(`${init?.method} ${url}`)
      if (init?.method === 'PUT' && (puts += 1) === 1) return new Promise<Response>(() => {})
      return Promise.resolve(
        new Response('{"ok":true}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
    })
  )
  const { apiFetch } = await import('../apiFetch')
  const { default: SubmitButton } = await import('../../components/form/SubmitButton')
  return { apiFetch, SubmitButton, sent }
}

function label(SubmitButton: Awaited<ReturnType<typeof load>>['SubmitButton']) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  render(() => <SubmitButton busy>Save</SubmitButton>, host)
  return () => host.querySelector('button')?.textContent
}

describe('an edit that waits for an earlier change to its row', () => {
  it('is said on the button of the form whose edit it is, and on no other', async () => {
    const { apiFetch, SubmitButton } = await load()
    void apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":10}' }).catch(() => {})
    await vi.advanceTimersByTimeAsync(1_000)

    // The person presses Save on the same row again: that form's write waits.
    const own = label(SubmitButton)
    await vi.advanceTimersByTimeAsync(10)
    void apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":12}' }).catch(() => {})
    await vi.advanceTimersByTimeAsync(10)
    expect(own()).toBe('Waiting for your earlier change…')

    // Another save, begun after that edit started waiting, waits for nothing.
    await vi.advanceTimersByTimeAsync(10)
    const other = label(SubmitButton)
    expect(other()).toBe('Saving…')
  })

  it('never labels a save begun after an edit was held, an hour on', async () => {
    const { apiFetch, SubmitButton } = await load()
    // An edit of a transaction, then a second edit of it: the second waits for the first, which
    // a connection that never answers holds for as long as the tab is open.
    void apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":10}' }).catch(() => {})
    void apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":12}' }).catch(() => {})
    await vi.advanceTimersByTimeAsync(60 * 60_000)

    // A new budget: a create, which waits for nothing.
    void apiFetch('/api/budgets', { method: 'POST', body: '{"amount":300}' }).catch(() => {})
    expect(label(SubmitButton)()).toBe('Saving…')
  })

  it('says at its cap that it is waiting, and goes once the earlier change does', async () => {
    const { apiFetch, sent } = await load()
    const first = apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":10}' }).catch(
      (error: unknown) => error
    )
    await vi.advanceTimersByTimeAsync(60_000)
    const second = apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":12}' }).catch(
      (error: unknown) => error
    )
    await vi.advanceTimersByTimeAsync(60_000)
    expect(((await first) as Error).name).toBe('WriteUnconfirmedError')
    await vi.advanceTimersByTimeAsync(60_000)
    const waited = (await second) as Error
    expect(waited.name).toBe('WriteQueuedError')
    expect(waited.message).toBe(
      "Your earlier change to this hasn't finished, so this one is waiting. It goes as soon as that one does."
    )
    // Never sent: only the first edit has reached the Worker.
    expect(sent.filter((s) => s.startsWith('PUT'))).toHaveLength(1)
  })
})
