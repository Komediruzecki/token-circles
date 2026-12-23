/**
 * apiFetch interception contract.
 *
 * Regression guard: deployed builds set VITE_API_URL, so ApiClient builds ABSOLUTE request
 * URLs. Serverless (demo) mode must intercept those too — matching only relative `/api/*`
 * once let every call on the deployed dev domain bypass IndexedDB and hit the real API
 * unauthenticated (401s, demo DB never initialized).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const API = 'https://api.example.com'

async function loadApiFetch(mode: 'serverless' | 'self-hosted', apiUrl?: string, status = 200) {
  vi.resetModules()
  if (apiUrl === undefined) vi.stubEnv('VITE_API_URL', '')
  else vi.stubEnv('VITE_API_URL', apiUrl)

  const routed: string[] = []
  vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => mode }))
  vi.doMock('../storage/localApiRouter', () => ({
    routeApiRequest: (url: string) => {
      routed.push(url)
      return Promise.resolve(new Response('{}', { status }))
    },
  }))

  const fetchSpy = vi.fn(() => Promise.resolve(new Response('{}', { status })))
  vi.stubGlobal('fetch', fetchSpy)

  const { apiFetch } = await import('../apiFetch')
  // Imported from inside the same freshly-reset module graph, so this is the very instance
  // apiFetch bumps — a top-level import would be a different copy after vi.resetModules().
  const dataVersions = await import('../dataVersions')
  return { apiFetch, routed, fetchSpy, dataVersions }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.doUnmock('../storage/storageFactory')
  vi.doUnmock('../storage/localApiRouter')
})

describe('apiFetch in serverless (demo) mode', () => {
  it('intercepts relative /api/* calls', async () => {
    const { apiFetch, routed, fetchSpy } = await loadApiFetch('serverless', API)
    await apiFetch('/api/profiles')
    expect(routed).toEqual(['/api/profiles'])
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('intercepts ABSOLUTE ${VITE_API_URL}/api/* calls (deployed-build shape)', async () => {
    const { apiFetch, routed, fetchSpy } = await loadApiFetch('serverless', API)
    await apiFetch(`${API}/api/dashboard?month=5&year=2026`)
    expect(routed).toEqual(['/api/dashboard?month=5&year=2026'])
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('lets non-API URLs (CDN/external) pass through to the network', async () => {
    const { apiFetch, routed, fetchSpy } = await loadApiFetch('serverless', API)
    await apiFetch('https://fonts.googleapis.com/css2?family=Inter')
    expect(routed).toEqual([])
    expect(fetchSpy).toHaveBeenCalledOnce()
  })

  it('intercepts relative /api/* even when VITE_API_URL is unset (local dev)', async () => {
    const { apiFetch, routed } = await loadApiFetch('serverless')
    await apiFetch('/api/categories')
    expect(routed).toEqual(['/api/categories'])
  })
})

describe('apiFetch in self-hosted (server) mode', () => {
  it('resolves relative /api/* against VITE_API_URL and pins credentials', async () => {
    const { apiFetch, fetchSpy } = await loadApiFetch('self-hosted', API)
    await apiFetch('/api/profiles', { credentials: 'omit' })
    expect(fetchSpy).toHaveBeenCalledWith(
      `${API}/api/profiles`,
      expect.objectContaining({ credentials: 'include' })
    )
  })

  it('keeps absolute API URLs on the API origin and pins credentials', async () => {
    const { apiFetch, fetchSpy } = await loadApiFetch('self-hosted', API)
    await apiFetch(`${API}/api/receipts/upload`)
    expect(fetchSpy).toHaveBeenCalledWith(
      `${API}/api/receipts/upload`,
      expect.objectContaining({ credentials: 'include' })
    )
  })
})

/**
 * Write invalidation.
 *
 * apiFetch is the one function every API call in the app passes through, in either storage mode,
 * which is why the "this entity changed" signal is raised here rather than at each of the ~56
 * write call sites. These guards fail if that call is removed from either branch — and a silently
 * removed branch is precisely how a category created on one page stopped reaching the
 * add-transaction form on another.
 */
describe('apiFetch write invalidation', () => {
  it('bumps the entity a write names, in SELF-HOSTED mode', async () => {
    const { apiFetch, dataVersions } = await loadApiFetch('self-hosted', API)
    expect(dataVersions.entityVersion('categories')).toBe(0)
    await apiFetch('/api/categories', { method: 'POST', body: '{}' })
    expect(dataVersions.entityVersion('categories')).toBe(1)
  })

  it('bumps the entity a write names, in SERVERLESS mode — the local router is behind the same seam', async () => {
    const { apiFetch, dataVersions } = await loadApiFetch('serverless', API)
    expect(dataVersions.entityVersion('categories')).toBe(0)
    await apiFetch('/api/categories', { method: 'POST', body: '{}' })
    expect(dataVersions.entityVersion('categories')).toBe(1)
  })

  it('bumps on an ABSOLUTE write URL too (deployed-build shape)', async () => {
    const { apiFetch, dataVersions } = await loadApiFetch('self-hosted', API)
    await apiFetch(`${API}/api/accounts/7`, { method: 'PUT', body: '{}' })
    expect(dataVersions.entityVersion('accounts')).toBe(1)
  })

  it('does not bump on a read', async () => {
    const { apiFetch, dataVersions } = await loadApiFetch('self-hosted', API)
    await apiFetch('/api/categories')
    expect(dataVersions.entityVersion('categories')).toBe(0)
  })

  it('does not bump when the write is rejected', async () => {
    const { apiFetch, dataVersions } = await loadApiFetch('self-hosted', API, 400)
    await apiFetch('/api/categories', { method: 'POST', body: '{}' })
    expect(dataVersions.entityVersion('categories')).toBe(0)
  })

  it('does not bump for a non-API URL', async () => {
    const { apiFetch, dataVersions } = await loadApiFetch('self-hosted', API)
    await apiFetch('https://fonts.googleapis.com/css2?family=Inter', { method: 'POST' })
    expect(dataVersions.entityVersion('categories')).toBe(0)
  })

  it('carries a transaction write into the derived views', async () => {
    const { apiFetch, dataVersions } = await loadApiFetch('serverless', API)
    await apiFetch('/api/transactions', { method: 'POST', body: '{}' })
    expect(dataVersions.entityVersion('transactions')).toBe(1)
    expect(dataVersions.entityVersion('dashboard')).toBe(1)
    expect(dataVersions.entityVersion('accounts')).toBe(1)
  })

  // Saving the badge record is a settings write, and the badge store is its only reader: the
  // pages that follow the settings read other keys, and read them again for nothing after a badge.
  it.each(['self-hosted', 'serverless'] as const)(
    'bumps no counter for a settings write that saves only the badge record, in %s mode',
    async (mode) => {
      const { apiFetch, dataVersions } = await loadApiFetch(mode, API)
      const key = mode === 'serverless' ? 'achievements:3' : 'achievements'
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ [key]: '{"v":1,"unlocks":[]}' }),
      })
      expect(dataVersions.entityVersion('settings')).toBe(0)

      await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify({ currency: 'USD' }) })
      expect(dataVersions.entityVersion('settings')).toBe(1)
    }
  )

  // A wizard step, a finished tour or a hidden card is written to the account's own state. It
  // says where the person is in the app, not what their data is: no page reloads for it, and no
  // badge check runs.
  it("bumps nothing and announces nothing for a write to the account's own state", async () => {
    const { apiFetch, dataVersions } = await loadApiFetch('self-hosted', API)
    const { DATA_CHANGED_EVENT } = await import('../dataChangedEvent')
    const announced: string[] = []
    const listen = (event: Event) => {
      announced.push((event as CustomEvent<{ endpoint: string }>).detail.endpoint)
    }
    window.addEventListener(DATA_CHANGED_EVENT, listen)
    try {
      for (const key of ['onboarding', 'tours', 'getting_started']) {
        await apiFetch(`/api/account/state/${key}`, { method: 'PUT', body: '{}' })
        await apiFetch(`${API}/api/account/state/${key}`, { method: 'PUT', body: '{}' })
      }
      expect(dataVersions.trackedEntities()).toEqual([])
      expect(announced).toEqual([])

      // The rest of the account's routes are writes like any other.
      await apiFetch('/api/account/password', { method: 'PUT', body: '{}' })
      expect(dataVersions.trackedEntities()).toEqual(['account'])
      expect(announced).toEqual(['/api/account/password'])
    } finally {
      window.removeEventListener(DATA_CHANGED_EVENT, listen)
    }
  })
})

/**
 * The person's time zone rides on every API request.
 *
 * The Worker's clock is UTC, so on its own it cannot tell what "today" is for the person asking:
 * east of UTC its date is still yesterday for the first hours of every day, and Monthly Income and
 * Expense left out everything entered since local midnight. The header is how it knows
 * (worker/src/local-date.ts), so it has to be on every request, which is why it is added here,
 * at the one place every request passes through.
 */
describe('apiFetch sends the person’s time zone', () => {
  const sentHeaders = (fetchSpy: { mock: { calls: unknown[][] } }, call = 0): Headers =>
    new Headers((fetchSpy.mock.calls[call]?.[1] as RequestInit | undefined)?.headers)

  afterEach(() => {
    delete process.env.TZ
  })

  it('as X-Time-Zone, the IANA zone the browser keeps its calendar in', async () => {
    process.env.TZ = 'Asia/Tokyo'
    const { apiFetch, fetchSpy } = await loadApiFetch('self-hosted', API)
    await apiFetch('/api/stats/monthly?months=24')
    expect(sentHeaders(fetchSpy).get('X-Time-Zone')).toBe('Asia/Tokyo')
  })

  it('beside the headers the caller set, whichever shape they came in', async () => {
    process.env.TZ = 'America/Los_Angeles'
    const { apiFetch, fetchSpy } = await loadApiFetch('self-hosted', API)
    await apiFetch(`${API}/api/transactions`, {
      method: 'POST',
      headers: { 'X-Profile-Id': '7', 'Content-Type': 'application/json' },
      body: '{}',
    })
    await apiFetch('/api/categories', { headers: new Headers({ 'X-Profile-Ids': '[7,8]' }) })
    await apiFetch('/api/accounts', { headers: [['X-Profile-Id', '8']] })

    const first = sentHeaders(fetchSpy, 0)
    expect(first.get('X-Profile-Id')).toBe('7')
    expect(first.get('Content-Type')).toBe('application/json')
    expect(first.get('X-Time-Zone')).toBe('America/Los_Angeles')
    expect(sentHeaders(fetchSpy, 1).get('X-Profile-Ids')).toBe('[7,8]')
    expect(sentHeaders(fetchSpy, 1).get('X-Time-Zone')).toBe('America/Los_Angeles')
    expect(sentHeaders(fetchSpy, 2).get('X-Profile-Id')).toBe('8')
    expect(sentHeaders(fetchSpy, 2).get('X-Time-Zone')).toBe('America/Los_Angeles')
  })

  it('unless the caller named a zone itself, which is sent as it was given', async () => {
    process.env.TZ = 'Asia/Tokyo'
    const { apiFetch, fetchSpy } = await loadApiFetch('self-hosted', API)
    await apiFetch('/api/reports/monthly-pdf', { headers: { 'x-time-zone': 'Europe/Zagreb' } })
    const sent = sentHeaders(fetchSpy)
    expect(sent.get('X-Time-Zone')).toBe('Europe/Zagreb')
  })

  it('and never to anyone but the app’s API', async () => {
    process.env.TZ = 'Asia/Tokyo'
    const { apiFetch, fetchSpy } = await loadApiFetch('self-hosted', API)
    await apiFetch('https://fonts.googleapis.com/css2?family=Inter')
    expect(sentHeaders(fetchSpy).has('X-Time-Zone')).toBe(false)
  })
})

/**
 * The Worker answers in the language the page is in, its refusals too (worker/src/request-language.ts),
 * and only the page knows which that is.
 */
describe('apiFetch sends the page’s language', () => {
  const sentLanguage = (fetchSpy: { mock: { calls: unknown[][] } }, call = 0): string | null =>
    new Headers((fetchSpy.mock.calls[call]?.[1] as RequestInit | undefined)?.headers).get(
      'X-Language'
    )

  it('as X-Language, whatever it is at that moment', async () => {
    const { apiFetch, fetchSpy } = await loadApiFetch('self-hosted', API)
    const { readLanguageFrom } = await import('../../../../shared/i18n/languages')
    await apiFetch('/api/bills')
    readLanguageFrom(() => 'hr')
    await apiFetch('/api/bills')
    readLanguageFrom(() => 'en')
    await apiFetch('/api/bills')
    expect([0, 1, 2].map((call) => sentLanguage(fetchSpy, call))).toEqual(['en', 'hr', 'en'])
  })

  it('unless the caller named one, and never to anyone but the app’s API', async () => {
    const { apiFetch, fetchSpy } = await loadApiFetch('self-hosted', API)
    await apiFetch('/api/bills', { headers: { 'x-language': 'hr' } })
    await apiFetch('https://fonts.googleapis.com/css2?family=Inter')
    expect([0, 1].map((call) => sentLanguage(fetchSpy, call))).toEqual(['hr', null])
  })
})

describe('a refusal because the address is not confirmed yet', () => {
  const unlisten: Array<() => void> = []
  afterEach(() => {
    for (const stop of unlisten.splice(0)) stop()
  })

  /** apiFetch in `mode`, where every request is answered by `answer`, and what window heard. */
  async function load(mode: 'serverless' | 'self-hosted', answer: () => Response) {
    vi.resetModules()
    vi.stubEnv('VITE_API_URL', '')
    vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => mode }))
    vi.doMock('../storage/localApiRouter', () => ({
      routeApiRequest: () => Promise.resolve(answer()),
    }))
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(answer()))
    )
    const { apiFetch, EMAIL_UNCONFIRMED_EVENT } = await import('../apiFetch')
    let heard = 0
    const listener = () => {
      heard += 1
    }
    window.addEventListener(EMAIL_UNCONFIRMED_EVENT, listener)
    unlisten.push(() => {
      window.removeEventListener(EMAIL_UNCONFIRMED_EVENT, listener)
    })
    return { apiFetch, heard: () => heard }
  }

  const answering =
    (status: number, body: string, type = 'application/json') =>
    () =>
      new Response(body, { status, headers: { 'Content-Type': type } })
  const unconfirmed = answering(
    403,
    JSON.stringify({ error: 'Confirm your email address.', code: 'EMAIL_UNCONFIRMED' })
  )

  it('is said on window once, and the caller still reads the answer', async () => {
    const { apiFetch, heard } = await load('self-hosted', unconfirmed)

    const res = await apiFetch('/api/profiles')

    expect(heard()).toBe(1)
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'EMAIL_UNCONFIRMED' })
  })

  it('is not said for a 403 with another code, or one that is not JSON', async () => {
    const other = await load('self-hosted', answering(403, JSON.stringify({ error: 'Forbidden' })))
    await other.apiFetch('/api/profiles')
    expect(other.heard()).toBe(0)

    const page = await load('self-hosted', answering(403, '<html>Forbidden</html>', 'text/html'))
    await page.apiFetch('/api/profiles')
    expect(page.heard()).toBe(0)
  })

  it('is not said in local-first mode, which has no account to confirm', async () => {
    const { apiFetch, heard } = await load('serverless', unconfirmed)

    await apiFetch('/api/profiles')

    expect(heard()).toBe(0)
  })
})

/**
 * A quick entry's add, and its resend, wait 15 s for an answer (core/requestTimeout.ts). A request
 * that ran out of time got no answer, like one that failed outright: ApiError 0, so the entry waits
 * on the device with its key. An abort the caller made itself is not that, and stays an AbortError.
 */
describe('a request that runs out of time', () => {
  async function loadHanging() {
    vi.resetModules()
    vi.stubEnv('VITE_API_URL', API)
    vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => 'self-hosted' }))
    // Neither answers nor fails until its signal says to stop, as lie-fi does.
    const fetchSpy = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason as Error)
          })
        })
    )
    vi.stubGlobal('fetch', fetchSpy)
    const { apiFetch } = await import('../apiFetch')
    const timeout = await import('../requestTimeout')
    const { ApiError } = await import('../apiError')
    const connectivity = await import('../connectivity')
    return { apiFetch, timeout, ApiError, connectivity, fetchSpy }
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it('gives ApiError 0 at 15 s, counts as no answer, and leaves the add on its way', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { apiFetch, timeout, ApiError, connectivity, fetchSpy } = await loadHanging()
    const noAnswer = vi.spyOn(connectivity, 'noteNoAnswer')

    const sent = timeout.withAnswerTimeout(() => apiFetch('/api/transactions', { method: 'POST' }))
    const failed = sent.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(14_999)
    expect(noAnswer).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    const error = await failed
    expect(error).toBeInstanceOf(ApiError)
    expect((error as InstanceType<typeof ApiError>).status).toBe(0)
    expect(noAnswer).toHaveBeenCalled()
    // A write is never cut: the Worker may be halfway through it (core/apiFetch.ts).
    const signal = (fetchSpy.mock.calls[0]?.[1] as RequestInit | undefined)?.signal
    expect(signal?.aborted ?? false).toBe(false)
  })

  it('is still an AbortError when the caller aborted it', async () => {
    const { apiFetch, ApiError, connectivity } = await loadHanging()
    const noAnswer = vi.spyOn(connectivity, 'noteNoAnswer')
    const controller = new AbortController()

    const sent = apiFetch('/api/transactions', { method: 'POST', signal: controller.signal })
    controller.abort()

    const error = await sent.catch((caught: unknown) => caught)
    expect(error).not.toBeInstanceOf(ApiError)
    expect((error as Error).name).toBe('AbortError')
    expect(noAnswer).not.toHaveBeenCalled()
  })
})

/** apiFetch in `mode`, where every request is refused because its profile is gone. */
async function refusingProfileGone(mode: 'serverless' | 'self-hosted') {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', '')
  const { PROFILE_GONE_REFUSAL } = await import('../../../../shared/householdAccess')
  const refused = () =>
    new Response(JSON.stringify({ error: PROFILE_GONE_REFUSAL }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    })
  vi.doMock('../storage/storageFactory', () => ({ getStorageMode: () => mode }))
  vi.doMock('../storage/localApiRouter', () => ({
    routeApiRequest: () => Promise.resolve(refused()),
  }))
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(refused()))
  )
  const { apiFetch } = await import('../apiFetch')
  const dataVersions = await import('../dataVersions')
  return { apiFetch, dataVersions, PROFILE_GONE_REFUSAL }
}

describe('a write refused because its profile is gone', () => {
  it.each(['serverless', 'self-hosted'] as const)(
    'reads the profile list again, in %s mode, so the tab moves off it',
    async (mode) => {
      const { apiFetch, dataVersions, PROFILE_GONE_REFUSAL } = await refusingProfileGone(mode)

      const res = await apiFetch('/api/transactions', { method: 'POST', body: '{}' })
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ error: PROFILE_GONE_REFUSAL })
      expect(dataVersions.entityVersion('profiles')).toBe(1)
    }
  )

  it.each(['serverless', 'self-hosted'] as const)(
    'leaves the list alone for a read answered so, in %s mode: no reader of the list starts again',
    async (mode) => {
      const { apiFetch, dataVersions } = await refusingProfileGone(mode)

      await apiFetch('/api/accounts')
      await apiFetch('/api/import-rules')
      expect(dataVersions.entityVersion('profiles')).toBe(0)
    }
  )

  it('leaves the list alone for any other refusal', async () => {
    const { apiFetch, dataVersions } = await loadApiFetch('self-hosted', undefined, 403)
    await apiFetch('/api/transactions', { method: 'POST', body: '{}' })
    expect(dataVersions.entityVersion('profiles')).toBe(0)
  })
})
