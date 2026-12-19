/**
 * What a write past its cap leaves behind (round 3 of #894, findings 6 and 7).
 *
 * 1. A write unconfirmed at its cap that Token Circles later refuses says it did not save.
 * 2. "Still saving…" belongs to the button whose save it is, on its own clock: an older unconfirmed
 *    write does not label a new save, and a sign-in button keeps saying what it does.
 *
 * Every value here is invented. From the review's probes.
 */
import { render } from 'solid-js/web'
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
  const { apiFetch } = await import('../apiFetch')
  const { toasts } = await import('../toastStore')
  return { apiFetch, toasts }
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
  document.body.replaceChildren()
})

describe('a write that fails after its caller stopped waiting', () => {
  it('tells the person it did not go through', async () => {
    let answer: (response: Response) => void = () => {}
    const { apiFetch, toasts } = await load(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve
        })
    )
    const first = apiFetch('/api/budgets', { method: 'POST', body: '{"amount":400}' }).catch(
      (error: unknown) => error
    )
    await vi.advanceTimersByTimeAsync(120_000)
    expect(((await first) as Error).name).toBe('WriteUnconfirmedError')

    // The Worker answers at last, refusing it: nothing was saved.
    answer(
      new Response('{"error":"Choose a category for this budget."}', {
        status: 422,
        headers: { 'content-type': 'application/json' },
      })
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(toasts().length, 'a late refusal is said').toBeGreaterThan(0)
  })
})

describe('"Still saving…" on a save that just started', () => {
  it('reads Saving… on a new save, whatever an older unconfirmed write is doing', async () => {
    const { apiFetch } = await load(() => new Promise<Response>(() => {}))
    // An earlier save that never answered: past its cap its form said it may still go through.
    const orphan = apiFetch('/api/savings-goals', { method: 'POST', body: '{"name":"Sample"}' })
    orphan.catch(() => undefined)
    await vi.advanceTimersByTimeAsync(120_000)

    // The person presses Save on another form: its request has only just left.
    void apiFetch('/api/budgets', { method: 'POST', body: '{"amount":10}' }).catch(() => undefined)
    const { default: SubmitButton } = await import('../../components/form/SubmitButton')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const dispose = render(() => <SubmitButton busy>Save</SubmitButton>, host)
    const label = host.querySelector('button')?.textContent
    dispose()
    expect(label).toBe('Saving…')
  })

  it('keeps a sign-in button saying what it does, past 30 s of a slow sign-in', async () => {
    const { apiFetch } = await load(() => new Promise<Response>(() => {}))
    void apiFetch('/api/auth/login', {
      method: 'POST',
      body: '{"email":"sample.person@example.invalid","password":"not-a-real-one"}',
    }).catch(() => undefined)
    await vi.advanceTimersByTimeAsync(30_000)
    const { default: SubmitButton } = await import('../../components/form/SubmitButton')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const dispose = render(
      () => (
        <SubmitButton busy busyLabel="Signing in…">
          Sign in
        </SubmitButton>
      ),
      host
    )
    const label = host.querySelector('button')?.textContent
    dispose()
    expect(label).toBe('Signing in…')
  })
})
