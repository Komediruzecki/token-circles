/**
 * A pending sign-out ended by its session's end key (core/pendingSignOut.ts), against a mock Worker
 * that names its sessions as the Worker does since the follow-up to #894: `session_id` and
 * `end_key` in /api/auth/me and in a sign-in's answer, and POST /api/auth/end-session, which ends
 * the session the key belongs to and sends no Set-Cookie (an id alone ends nothing). The browser's
 * one session cookie is `jar`: a request carries what the jar holds when it is sent, a response's
 * Set-Cookie changes it when the response arrives, and a request aborted before its answer gets
 * none (the review's probes C and E did not model either).
 *
 * Every value here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const API = 'https://api.example.com'

interface WorkerState {
  jar: string | null
  sessions: Set<string>
  /** How POST /api/auth/logout answers. */
  logout: 'refuse' | 'answer' | 'deferred' | 'hang'
  /** A password sign-in stops at its code step: no session yet. */
  loginAsksForCode: boolean
  logouts: number
  deliverLogout: () => void
  endSessions: string[]
  nextSession: number
  /** /api/auth/me names no session: a token from before the sessions table. */
  meNamesNoSession: boolean
  /** The Worker names a session's id and no end key. */
  meNamesNoKey: boolean
  /** POST /api/auth/end-session fails, as when the Worker is not answering. */
  endSessionFails: boolean
  /** /api/auth/me reads the session at once, and answers once end-session has landed. */
  meAnswersAfterEndSession: boolean
  endSessionLanded: Promise<void>
  landEndSession: () => void
  meRequested: Promise<void>
  markMeRequested: () => void
}

let w: WorkerState

/** A session as the Worker names it to itself: its id, and the key that ends it. */
const named = (id: string) => ({
  session_id: id,
  ...(w.meNamesNoKey ? {} : { end_key: `key-of-${id}` }),
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function worker() {
  return (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    ).pathname
    const carried = w.jar
    const valid = carried !== null && w.sessions.has(carried)
    const newSession = () => {
      w.nextSession += 1
      const id = `session-${w.nextSession}`
      w.sessions.add(id)
      w.jar = id
      return id
    }
    if (path === '/api/auth/logout') {
      w.logouts += 1
      const land = () => {
        if (carried !== null) w.sessions.delete(carried)
        w.jar = null
        return valid ? json({ ok: true }) : json({ error: 'Unauthorized' }, 401)
      }
      if (w.logout === 'refuse') return Promise.resolve(json({ error: 'Busy' }, 503))
      if (w.logout === 'hang') {
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          })
        })
      }
      if (w.logout === 'deferred') {
        return new Promise<Response>((resolve, reject) => {
          // Aborted before its answer came: the browser takes no answer, and no Set-Cookie.
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          })
          w.deliverLogout = () => {
            if (!init?.signal?.aborted) resolve(land())
          }
        })
      }
      return Promise.resolve(land())
    }
    if (path === '/api/auth/end-session') {
      if (w.endSessionFails) return Promise.resolve(json({ error: 'Busy' }, 503))
      const key =
        (JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { end_key?: string })
          .end_key ?? ''
      // The session the key belongs to: an id alone, or no key, ends nothing.
      const id = key.startsWith('key-of-') ? key.slice('key-of-'.length) : ''
      if (id === '') return Promise.resolve(json({ error: 'Send the end_key.' }, 400))
      const end = () => {
        w.endSessions.push(id)
        w.sessions.delete(id)
        return json({ ok: true })
      }
      if (!w.meAnswersAfterEndSession) return Promise.resolve(end())
      return w.meRequested.then(() => {
        const answer = end()
        w.landEndSession()
        return answer
      })
    }
    if (path === '/api/auth/register') return Promise.resolve(json({ ok: true }))
    if (path === '/api/auth/login' && w.loginAsksForCode) {
      return Promise.resolve(json({ twofaRequired: true }))
    }
    if (path === '/api/auth/login') {
      return Promise.resolve(
        json({ id: 2, email: 'sample.other@example.invalid', ...named(newSession()) })
      )
    }
    if (path === '/api/auth/passkeys/login/options') {
      return Promise.resolve(json({ challenge: 'AAAA', allowCredentials: [] }))
    }
    if (path === '/api/auth/passkeys/login/verify') {
      return Promise.resolve(json({ ok: true, ...named(newSession()) }))
    }
    if (path === '/api/auth/me') {
      if (!valid) return Promise.resolve(json({ error: 'Unauthorized' }, 401))
      const answer = () =>
        json({
          id: carried === 'session-A' ? 1 : 2,
          email:
            carried === 'session-A'
              ? 'sample.person@example.invalid'
              : 'sample.other@example.invalid',
          email_verified: 1,
          auth_provider: 'password',
          ...(w.meNamesNoSession ? {} : named(carried)),
        })
      if (!w.meAnswersAfterEndSession) return Promise.resolve(answer())
      w.markMeRequested()
      return w.endSessionLanded
        .then(() => new Promise((resolve) => setTimeout(resolve, 0)))
        .then(answer)
    }
    return Promise.resolve(json({}))
  }
}

async function load() {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', API)
  vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => 'self-hosted' }))
  vi.stubGlobal('fetch', vi.fn(worker()))
  const { api } = await import('../api')
  const pending = await import('../pendingSignOut')
  return { api, ...pending }
}

beforeEach(() => {
  localStorage.clear()
  w = {
    jar: 'session-A',
    sessions: new Set(['session-A']),
    logout: 'refuse',
    deliverLogout: () => {},
    endSessions: [],
    nextSession: 0,
    meNamesNoSession: false,
    meNamesNoKey: false,
    loginAsksForCode: false,
    endSessionFails: false,
    logouts: 0,
    meAnswersAfterEndSession: false,
    endSessionLanded: Promise.resolve(),
    landEndSession: () => {},
    meRequested: Promise.resolve(),
    markMeRequested: () => {},
  }
  w.endSessionLanded = new Promise<void>((resolve) => {
    w.landEndSession = resolve
  })
  w.meRequested = new Promise<void>((resolve) => {
    w.markMeRequested = resolve
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.doUnmock('../storage/storageFactory')
  vi.resetModules()
  localStorage.clear()
})

/** The browser's passkey prompt answers at once with an invented credential. */
function passkeyAnswers(): void {
  const bytes = (n: number) => new Uint8Array([n, n, n]).buffer
  Object.defineProperty(window.navigator, 'credentials', {
    configurable: true,
    value: {
      get: () =>
        Promise.resolve({
          rawId: bytes(1),
          response: {
            clientDataJSON: bytes(2),
            authenticatorData: bytes(3),
            signature: bytes(4),
            userHandle: null,
          },
        }),
    },
  })
}

/** A start that read /api/auth/me while signed in, as every start does: the session's id is kept. */
async function signedInStart(api: Awaited<ReturnType<typeof load>>['api']) {
  expect((await api.sessionCheck()).kind).toBe('signed-in')
}

describe('a sign-out the Worker did not hear', () => {
  it('never shows the session it signed out, and ends it by id', async () => {
    const { api, signOut, signOutPending } = await load()
    await signedInStart(api)
    expect(await signOut()).toBe(false)

    // The next start: the cookie still holds the signed-out session.
    const check = await api.sessionCheck()
    expect(check.kind).toBe('signed-out')
    await vi.waitFor(() => {
      expect(w.endSessions).toEqual(['session-A'])
    })
    expect(w.sessions.has('session-A')).toBe(false)
    expect(signOutPending()).toBe(false)
  })

  it('keeps a passkey sign-in made after it (probe C, with sessions named)', async () => {
    const { api, signOut } = await load()
    const { signInWithPasskey } = await import('../webauthn')
    passkeyAnswers()
    await signedInStart(api)
    expect(await signOut()).toBe(false)
    expect((await signInWithPasskey()).ok).toBe(true)
    const newSession = w.jar

    const check = await api.sessionCheck()
    expect(check.kind, 'the new session is kept').toBe('signed-in')
    await vi.waitFor(() => {
      expect(w.endSessions).toEqual(['session-A'])
    })
    expect(newSession !== null && w.sessions.has(newSession)).toBe(true)
    expect(w.sessions.has('session-A')).toBe(false)
  })

  it('never ends a newer session with a logout still on its way (probe E, the browser aborting)', async () => {
    w.logout = 'deferred'
    const { api, signOut } = await load()
    await signedInStart(api)
    void signOut()
    await api.loginWithPassword('sample.other@example.invalid', 'not-a-real-one')
    const newSession = w.jar
    // The logout's answer would arrive now: it was aborted, so nothing changes the jar.
    w.deliverLogout()
    await Promise.resolve()
    expect(w.jar).toBe(newSession)

    const check = await api.sessionCheck()
    expect(check.kind, 'the newer session is still signed in').toBe('signed-in')
    await vi.waitFor(() => {
      expect(w.endSessions).toEqual(['session-A'])
    })
    expect(w.sessions.has(newSession ?? '')).toBe(true)
  })

  it('never ends a session another tab signed in to with a logout still on its way', async () => {
    w.logout = 'deferred'
    const { api, signOut } = await load()
    await signedInStart(api)
    void signOut()
    // Another tab signs in: the browser's cookie is its session now, and that tab names it.
    w.jar = 'session-7'
    w.sessions.add('session-7')
    const otherTab = JSON.stringify(named('session-7'))
    localStorage.setItem('tc:session', otherTab)
    window.dispatchEvent(new StorageEvent('storage', { key: 'tc:session', newValue: otherTab }))
    w.deliverLogout()
    await Promise.resolve()
    expect(w.jar, 'the other tab keeps its cookie').toBe('session-7')

    expect((await api.sessionCheck()).kind).toBe('signed-in')
    expect(w.sessions.has('session-7')).toBe(true)
  })
})

describe('a sign-out that names its session but no key', () => {
  it('never shows that session, and ends it by its cookie at the check that sees it', async () => {
    w.meNamesNoKey = true
    const { api, signOut, signOutPending } = await load()
    await signedInStart(api)
    expect(await signOut()).toBe(false)
    w.logout = 'answer'

    expect((await api.sessionCheck()).kind).toBe('signed-out')
    await vi.waitFor(() => {
      expect(signOutPending()).toBe(false)
    })
    expect(w.endSessions, 'nothing to end it by key').toEqual([])
    expect(w.sessions.has('session-A')).toBe(false)
  })
})

describe('what does not end a sign-out', () => {
  it('a sign-up, which makes no session: the account that signed out stays signed out', async () => {
    const { api, signOut, signOutPending } = await load()
    await signedInStart(api)
    expect(await signOut()).toBe(false)
    w.endSessionFails = true
    await api.register('sample.new@example.invalid', 'not-a-real-one')

    expect((await api.sessionCheck()).kind).toBe('signed-out')
    expect(signOutPending()).toBe(true)
  })

  it('a sign-in that stops at its code step: the account that signed out stays signed out', async () => {
    w.loginAsksForCode = true
    const { api, signOut, signOutPending } = await load()
    await signedInStart(api)
    expect(await signOut()).toBe(false)
    w.endSessionFails = true
    await api.loginWithPassword('sample.other@example.invalid', 'not-a-real-one')

    expect((await api.sessionCheck()).kind).toBe('signed-out')
    expect(signOutPending()).toBe(true)
  })

  it("an older build's sign-out (a bare date), with the logout hanging: the check answers at once", async () => {
    w.logout = 'hang'
    localStorage.setItem('tc:sign-out-pending', '2026-12-19T09:00:00.000Z')
    const { api } = await load()
    const started = Date.now()
    expect((await api.sessionCheck()).kind).toBe('signed-out')
    expect(Date.now() - started, 'never waits on the logout').toBeLessThan(1_000)
    expect(w.logouts, 'the cookie logout goes, in the background').toBe(1)
  })
})

describe('a sign-out with no session id written down', () => {
  it('counts a session with no id (a token from before the sessions table) as the one signed out, and ends it by its cookie', async () => {
    w.meNamesNoSession = true
    const { api, signOut, signOutPending } = await load()
    expect(await signOut()).toBe(false)
    w.logout = 'answer'

    const check = await api.sessionCheck()
    expect(check.kind).toBe('signed-out')
    await vi.waitFor(() => {
      expect(signOutPending()).toBe(false)
    })
    expect(w.sessions.has('session-A')).toBe(false)
  })

  it('never shows a session with an id this device did not know before the sign-out', async () => {
    // A device that last read /api/auth/me before the Worker named sessions: the sign-out has no
    // id, and the session it signed out has one.
    const { api, signOut, signOutPending } = await load()
    expect(await signOut()).toBe(false)

    const check = await api.sessionCheck()
    expect(check.kind, 'the account that signed out stays signed out').toBe('signed-out')
    expect(signOutPending()).toBe(true)
  })

  it('trusts the session a passkey sign-in named after the sign-out', async () => {
    const { api, signOut, signOutPending } = await load()
    const { signInWithPasskey } = await import('../webauthn')
    passkeyAnswers()
    expect(await signOut()).toBe(false)
    expect((await signInWithPasskey()).ok).toBe(true)

    expect((await api.sessionCheck()).kind).toBe('signed-in')
    expect(signOutPending()).toBe(false)
  })

  it('trusts the session a sign-in named after the sign-out, and lets the sign-out go', async () => {
    const { api, signOut, signOutPending } = await load()
    expect(await signOut()).toBe(false)
    await api.loginWithPassword('sample.other@example.invalid', 'not-a-real-one')
    const newSession = w.jar

    const check = await api.sessionCheck()
    expect(check.kind).toBe('signed-in')
    expect(signOutPending()).toBe(false)
    expect(w.sessions.has(newSession ?? '')).toBe(true)
  })
})

describe('the order answers come back in', () => {
  it('never shows the signed-out session when ending it lands before /api/auth/me answers', async () => {
    const { api, signOut, signOutPending } = await load()
    await signedInStart(api)
    expect(await signOut()).toBe(false)
    // /api/auth/me reads the session while it still holds, and answers after end-session landed.
    w.meAnswersAfterEndSession = true

    const check = await api.sessionCheck()
    expect(w.endSessions).toEqual(['session-A'])
    expect(signOutPending()).toBe(false)
    expect(check.kind, 'the answer was about the session signed out').toBe('signed-out')
  })
})
