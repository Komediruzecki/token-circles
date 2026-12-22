/**
 * One place answers REAUTH_REQUIRED for every call (core/apiFetch.ts, core/reauth.ts): the app asks
 * "Is it you?" once, and the request goes on by itself after the proof. Cancelled, it is not sent
 * again, and its caller hears a cancelled request, which says nothing to the person.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { REAUTH_REQUIRED } from '../../../../shared/reauth'

type Answer = () => Response
const json =
  (body: unknown, status = 200): Answer =>
  () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
const REFUSED = json(REAUTH_REQUIRED, 403)
const ME = json({ email: 'maya@example.com', has_password: 1, has_passkey: 0, has_two_factor: 0 })

/** The app's modules on a fetch that answers each path from its own list, the last one for good. */
async function load(
  answers: Record<string, Answer[]>,
  opts: { mode?: 'serverless' | 'self-hosted'; dialog?: 'missing'; passkeys?: boolean } = {}
) {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', '')
  vi.doMock('../passkeyNudge', () => ({ passkeysSupported: () => opts.passkeys === true }))
  vi.doMock('../storage/storageFactory', () => ({
    getStorageMode: () => opts.mode ?? 'self-hosted',
  }))
  vi.doMock('../storage/localApiRouter', () => ({
    routeApiRequest: () => Promise.resolve(REFUSED()),
  }))
  vi.doMock('../../components/ReauthDialog', () => {
    if (opts.dialog === 'missing') throw new Error('Failed to fetch dynamically imported module')
    return { default: () => null }
  })
  const sent: { path: string; method: string; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      sent.push({ path: url, method: init?.method ?? 'GET', body: init?.body })
      const list = answers[url]
      const next = list.length > 1 ? list.shift()! : list[0]
      return Promise.resolve(next())
    })
  )
  const { apiFetch } = await import('../apiFetch')
  const { reauthQuestion } = await import('../reauth')
  const events: string[] = []
  const heard = (e: Event) => {
    events.push(e.type)
  }
  const { DATA_CHANGED_EVENT } = await import('../dataChangedEvent')
  window.addEventListener(DATA_CHANGED_EVENT, heard)
  unlisten.push(() => {
    window.removeEventListener(DATA_CHANGED_EVENT, heard)
  })
  const asked = async () => {
    await vi.waitFor(() => {
      expect(reauthQuestion()).not.toBeNull()
    })
    return reauthQuestion()!
  }
  const to = (path: string) => sent.filter((s) => s.path === path)
  return { apiFetch, reauthQuestion, asked, sent, to, events }
}

const unlisten: (() => void)[] = []
afterEach(() => {
  for (const off of unlisten.splice(0)) off()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.doUnmock('../passkeyNudge')
  vi.doUnmock('../storage/storageFactory')
  vi.doUnmock('../storage/localApiRouter')
  vi.doUnmock('../../components/ReauthDialog')
  vi.resetModules()
})

const PATH = '/api/notifications/settings'
const CHANGE: RequestInit = {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'new@example.com' }),
}

describe('a request that needs a fresh proof', () => {
  it('asks who it is, and goes on by itself once that is proved', async () => {
    const app = await load({ [PATH]: [REFUSED, json({ ok: true })], '/api/auth/me': [ME] })
    const answer = app.apiFetch(PATH, CHANGE)
    const question = await app.asked()
    expect(question).toMatchObject({
      email: 'maya@example.com',
      methods: ['password'],
      twoStep: false,
    })
    expect(app.to(PATH)).toHaveLength(1)

    question.settle(true)
    const res = await answer
    expect(await res.json()).toEqual({ ok: true })
    expect(app.reauthQuestion()).toBeNull()
    expect(app.to(PATH)).toHaveLength(2)
    expect(app.to(PATH)[1]).toEqual(app.to(PATH)[0])
  })

  it('cancelled, is not sent again, and its caller hears a cancelled request', async () => {
    const app = await load({ [PATH]: [REFUSED], '/api/auth/me': [ME] })
    const answer = app.apiFetch(PATH, CHANGE)
    ;(await app.asked()).settle(false)
    await expect(answer).rejects.toMatchObject({ name: 'ApiError', cancelled: true })
    expect(app.to(PATH)).toHaveLength(1)
    expect(app.reauthQuestion()).toBeNull()
    // The next one asks again.
    const again = app.apiFetch(PATH, CHANGE)
    ;(await app.asked()).settle(false)
    await expect(again).rejects.toMatchObject({ cancelled: true })
  })

  it('asks once for two requests at the same time, and both go on', async () => {
    const tokens = '/api/account/api-tokens'
    const app = await load({
      [PATH]: [REFUSED, json({ ok: true })],
      [tokens]: [REFUSED, json({ id: 'x' }, 201)],
      '/api/auth/me': [ME],
    })
    const both = Promise.all([
      app.apiFetch(PATH, CHANGE),
      app.apiFetch(tokens, { method: 'POST', body: '{}' }),
    ])
    const question = await app.asked()
    await vi.waitFor(() => {
      expect(app.to(tokens)).toHaveLength(1)
    })
    question.settle(true)
    expect((await both).map((r) => r.status)).toEqual([200, 201])
    expect(app.to('/api/auth/me')).toHaveLength(1)
  })

  it('puts a passkey first, where the browser has them', async () => {
    const me = json({ email: 'maya@example.com', has_password: 1, has_passkey: 1 })
    const app = await load({ [PATH]: [REFUSED], '/api/auth/me': [me] }, { passkeys: true })
    void app.apiFetch(PATH, CHANGE).catch(() => undefined)
    expect((await app.asked()).methods).toEqual(['passkey', 'password'])
    const older = await load({ [PATH]: [REFUSED], '/api/auth/me': [me] })
    void older.apiFetch(PATH, CHANGE).catch(() => undefined)
    expect((await older.asked()).methods).toEqual(['password'])
  })

  it('reads the account again when the first read met a failure of the moment', async () => {
    const app = await load({
      [PATH]: [REFUSED, json({ ok: true })],
      '/api/auth/me': [json({ error: 'x' }, 500), ME],
    })
    const answer = app.apiFetch(PATH, CHANGE)
    ;(await app.asked()).settle(true)
    expect((await answer).status).toBe(200)
    expect(app.to('/api/auth/me')).toHaveLength(2)
  })

  it('still refused after a proof, answers with the refusal instead of asking for ever', async () => {
    const app = await load({ [PATH]: [REFUSED], '/api/auth/me': [ME] })
    const answer = app.apiFetch(PATH, CHANGE)
    ;(await app.asked()).settle(true)
    const res = await answer
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(REAUTH_REQUIRED)
    expect(app.to(PATH)).toHaveLength(2)
    expect(app.reauthQuestion()).toBeNull()
  })

  it.each([
    ['the account has no way to prove it here', { '/api/auth/me': [json({ email: null })] }, {}],
    ['the account cannot be read', { '/api/auth/me': [json({ error: 'x' }, 500)] }, {}],
    ['the dialog cannot load', { '/api/auth/me': [ME] }, { dialog: 'missing' as const }],
  ])('answers with the refusal, whose sentence the screen shows, when %s', async (_, me, opts) => {
    const app = await load({ [PATH]: [REFUSED], ...me }, opts)
    const res = await app.apiFetch(PATH, CHANGE)
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(REAUTH_REQUIRED)
    expect(app.reauthQuestion()).toBeNull()
  })

  it('never asks about the proof itself', async () => {
    const app = await load({ '/api/auth/reauth': [REFUSED], '/api/auth/me': [ME] })
    const res = await app.apiFetch('/api/auth/reauth', { method: 'POST', body: '{}' })
    expect(res.status).toBe(403)
    expect(app.to('/api/auth/me')).toHaveLength(0)
  })

  it('never asks in local-first mode, which has no session', async () => {
    const app = await load({ '/api/auth/me': [ME] }, { mode: 'serverless' })
    expect((await app.apiFetch(PATH, CHANGE)).status).toBe(403)
    expect(app.sent).toEqual([])
  })
})
