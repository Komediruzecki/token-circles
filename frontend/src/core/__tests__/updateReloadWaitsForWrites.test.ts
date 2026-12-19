/**
 * The update's reload at the next navigation waits for the writes on their way (review of #895).
 *
 * Once a new version is out, the app reloads into it at the next navigation (initVersionWatch's
 * hashchange). That checked only whether someone was mid-entry, so a navigation while a change was
 * on its way, or waited behind an earlier change to its row, reloaded and cut it. Now it waits:
 * the update notice offers the reload instead, as start-up's does (core/startAgain.ts), and the
 * next navigation once the writes are done reloads.
 *
 * Every value here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api', () => ({ toast: vi.fn() }))
vi.mock('@pwa-kit', () => ({
  requestUpdateCheck: vi.fn(),
  reloadToLatest: vi.fn(() => new Promise<void>(() => undefined)),
}))

const API = 'https://api.example.invalid'

beforeEach(() => {
  sessionStorage.clear()
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.doUnmock('../updateReload')
  vi.doUnmock('../storage/storageFactory')
  vi.doUnmock('../connectivity')
  vi.resetModules()
})

const answer = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

/** A newer version is out; the connection holds each edit until `release` lets the oldest land. */
async function load() {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', API)
  const startUpdateReload = vi.fn()
  vi.doMock('../updateReload', () => ({ startUpdateReload }))
  vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => 'self-hosted' }))
  vi.doMock('../connectivity', () => ({ noteAnswer: vi.fn(), noteNoAnswer: vi.fn() }))
  const held: Array<() => void> = []
  const sent: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('version.json'))
        return Promise.resolve(answer({ version: '9.9.9', gitSha: 'newsha' }))
      if (init?.method === 'PUT') {
        sent.push(typeof init.body === 'string' ? init.body : '')
        return new Promise<Response>((resolve) => {
          held.push(() => {
            resolve(answer({ ok: true }))
          })
        })
      }
      return Promise.resolve(answer({ ok: true }))
    })
  )
  const version = await import('../appVersion')
  const { apiFetch } = await import('../apiFetch')
  const { toast } = await import('../api')
  await version.checkForUpdate()
  const stop = version.initVersionWatch()
  return {
    apiFetch,
    startUpdateReload,
    toast: vi.mocked(toast),
    stop,
    sent,
    release: () => {
      held.shift()?.()
    },
  }
}

const navigate = () => {
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

describe('the update reload at the next navigation', () => {
  it('waits while an edit is on its way and another waits behind it, and offers the reload', async () => {
    const { apiFetch, startUpdateReload, toast, stop, sent, release } = await load()
    toast.mockClear()
    const first = apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":10}' })
    const second = apiFetch('/api/transactions/7', { method: 'PUT', body: '{"amount":12}' })

    navigate()
    expect(startUpdateReload, 'no reload with a change on its way').not.toHaveBeenCalled()
    expect(toast.mock.calls.map((call) => call[0])).toContain('Token Circles v9.9.9 is ready.')
    expect(sent, 'the second waits behind the first').toEqual(['{"amount":10}'])

    // The first is answered: the second goes, and is on its way. Still no reload.
    release()
    await first
    await vi.waitFor(() => {
      expect(sent).toEqual(['{"amount":10}', '{"amount":12}'])
    })
    navigate()
    expect(startUpdateReload, 'no reload with the queued change on its way').not.toHaveBeenCalled()

    // Both answered: the next navigation reloads into the new version.
    release()
    await second
    navigate()
    expect(startUpdateReload).toHaveBeenCalledTimes(1)
    stop()
  })
})
