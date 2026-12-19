/**
 * An edit waiting for an earlier change to its row (apiFetch's lanes), as its form says it:
 * "Waiting for your earlier change…" on the button of the form whose own write waits, and on no
 * other (follow-up to #894, finding 7). Its cap starts when it is sent, not while it waits (review
 * of #895): it is never told it may have gone through while it was never sent, and its caller
 * hears its own answer once the earlier change settles.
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

const answer = () =>
  new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } })

/** apiFetch against a connection that holds its first PUT until `releaseFirst`; the rest answer. */
async function load() {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', API)
  vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => 'self-hosted' }))
  vi.doMock('../connectivity', () => ({ noteAnswer: vi.fn(), noteNoAnswer: vi.fn() }))
  let puts = 0
  let releaseFirst: () => void = () => {}
  const sent: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      sent.push(`${init?.method} ${url}`)
      if (init?.method === 'PUT') puts += 1
      if (init?.method === 'PUT' && puts === 1) {
        return new Promise<Response>((resolve) => {
          releaseFirst = () => {
            resolve(answer())
          }
        })
      }
      return Promise.resolve(answer())
    })
  )
  const { apiFetch } = await import('../apiFetch')
  const { default: SubmitButton } = await import('../../components/form/SubmitButton')
  return {
    apiFetch,
    SubmitButton,
    sent,
    releaseFirst: () => {
      releaseFirst()
    },
  }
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

  it('has no cap while it waits, and is answered once the earlier change settles', async () => {
    const { apiFetch, sent, releaseFirst } = await load()
    const first = apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":10}' }).catch(
      (error: unknown) => error
    )
    await vi.advanceTimersByTimeAsync(60_000)
    let second: unknown = 'waiting'
    void apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":12}' }).then(
      (response) => {
        second = response.status
      },
      (error: unknown) => {
        second = (error as Error).name
      }
    )
    // Ten minutes on: the first was told it may still go through at its cap; the second, never
    // sent, still waits for it, with no answer of its own yet.
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(((await first) as Error).name).toBe('WriteUnconfirmedError')
    expect(second).toBe('waiting')
    expect(sent.filter((s) => s.startsWith('PUT'))).toHaveLength(1)

    // The first is answered at last: the second goes, and its caller hears its answer.
    releaseFirst()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent.filter((s) => s.startsWith('PUT'))).toHaveLength(2)
    expect(second).toBe(200)
  })

  it('stops while it waits when its caller aborts, and the next edit still waits for the first', async () => {
    const { apiFetch, sent, releaseFirst } = await load()
    void apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":10}' }).catch(() => {})
    const stop = new AbortController()
    const second = apiFetch('/api/transactions/7', {
      method: 'PUT',
      body: '{"amount":12}',
      signal: stop.signal,
    }).catch((error: unknown) => (error as Error).name)
    let third: unknown = 'waiting'
    void apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":14}' }).then(
      (response) => {
        third = response.status
      },
      () => {
        third = 'failed'
      }
    )
    stop.abort()
    expect(await second).toBe('AbortError')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(third, 'the third still waits for the first').toBe('waiting')

    releaseFirst()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent.filter((s) => s.startsWith('PUT'))).toEqual([
      `PUT ${API}/api/transactions/7`,
      `PUT ${API}/api/transactions/7`,
    ])
    expect(third).toBe(200)
  })
})
