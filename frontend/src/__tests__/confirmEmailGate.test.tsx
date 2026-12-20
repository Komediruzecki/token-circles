/**
 * A password account whose address is not confirmed sees Confirm your email instead of the app.
 *
 * The Worker refuses that account's session almost everything (403 EMAIL_UNCONFIRMED), so the app
 * has nothing to show it but the way to its confirm link. The app finds out at boot, from GET
 * /api/auth/me, and from any request the Worker refuses that way. A confirmed account and a Google
 * account get the app as before, and local-first has no account to confirm.
 *
 * Against the real App, with a stand-in for the Worker, because that is the network.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import {
  getCurrentProfile,
  getIsAuthenticated,
  getProfiles,
  setCurrentProfile,
  setIsAuthenticated,
  setIsLoginModalOpen,
  setLoading,
  setProfiles,
  setShowDropdown,
} from '../core/appStore'
import type { StorageMode } from '../core/storage/storageFactory'
import type { Profile } from '../types/models'

// The pages are not under test, and the real Dashboard would cost more to load than all of this.
vi.mock('../router', () => ({ pages: { dashboard: () => null } }))

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const UNCONFIRMED = { error: 'Confirm your email address.', code: 'EMAIL_UNCONFIRMED' }
const WAITING = {
  id: 1,
  email: 'waiting@example.com',
  email_verified: 0,
  auth_provider: 'password',
}
const CONFIRMED = { ...WAITING, email: 'confirmed@example.com', email_verified: 1 }
const GOOGLE = { ...WAITING, email: 'google@example.com', auth_provider: 'google' }

/** The Worker: who /me says is signed in, and what it does with everything else. */
const worker = vi.hoisted(() => ({
  me: null as Record<string, unknown> | null,
  sent: [] as string[],
  /** A path held here answers only once its promise settles: a slow network. */
  held: new Map<string, Promise<void>>(),
  /** What a path answers an account the Worker lets in, in place of its usual answer. */
  answers: new Map<string, unknown>(),
}))

function workerStandIn() {
  return async (url: string, init: RequestInit = {}) => {
    const path = new URL(url, 'http://localhost').pathname
    const method = init.method ?? 'GET'
    if (path.startsWith('/api/')) worker.sent.push(`${method} ${path}`)
    const held = worker.held.get(path)
    if (held) await held
    const me = worker.me
    if (path === '/api/auth/me') return me ? json(me) : json({ error: 'Unauthorized' }, 401)
    if (path === '/api/auth/logout') {
      worker.me = null
      return json({ ok: true })
    }
    if (me && me.auth_provider === 'password' && !me.email_verified) return json(UNCONFIRMED, 403)
    if (worker.answers.has(path)) return json(worker.answers.get(path))
    if (path === '/api/profiles') return json([{ id: 1, name: 'Personal', created_at: '' }])
    return json([])
  }
}

/** Hold `path` until the returned function is called, which lets it answer. */
function hold(path: string): () => void {
  let answer!: () => void
  worker.held.set(path, new Promise<void>((resolve) => (answer = resolve)))
  return answer
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const waitLong = { timeout: 10_000 }
// A test here waits on the App up to three times, each for as long as waitLong allows, so it gets
// the time those waits add up to. At vitest's default of 5 s, a loaded runner ended a test while
// its wait still had time left.
vi.setConfig({ testTimeout: 30_000 })
const apiSent = () => worker.sent.filter((r) => !r.startsWith('GET /api/auth/me'))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  // Pay for the App import once, outside any one test's time budget.
  await import('../App')
}, 120_000)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  worker.me = null
  worker.sent.length = 0
  worker.held.clear()
  worker.answers.clear()
  setIsAuthenticated(false)
  setIsLoginModalOpen(false)
  setShowDropdown(false)
  setProfiles([])
  setCurrentProfile(null)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function mountApp(mode: StorageMode = 'self-hosted') {
  // Every App boots from the loading screen, as on a page load. The flag is the store's, and the
  // first boot in this file left it off: every later App then showed its shell before its boot had
  // run, so a test could end with that boot still going. The local-first one was then still waiting
  // on its first local request (which pays for the storage layer's import) when the next test signed
  // out; landing then, it signed that test back in, and the sign-in screen never came.
  setLoading(true)
  localStorage.setItem('finance_storage_mode', mode)
  // The stand-in Worker's account is id 1; local-first has its one local account.
  for (const [key, value] of onboardingDecided(['local', 1])) localStorage.setItem(key, value)
  if (mode === 'self-hosted') vi.stubGlobal('fetch', workerStandIn())
  const { App } = await import('../App')
  dispose = render(() => <App />, host)
}

const appShown = () => byTestId('profile-dropdown-btn') !== null
const gateShown = () => byTestId('confirm-email-screen') !== null
const signInShown = () => document.getElementById('login-email') !== null

describe('a password account whose address is not confirmed', () => {
  it('sees Confirm your email with its address, not the app or the sign-in screen, and the app asks the Worker for nothing else', async () => {
    worker.me = WAITING
    await mountApp()

    await vi.waitFor(() => {
      expect(gateShown()).toBe(true)
    }, waitLong)
    expect(byTestId('confirm-email-address')?.textContent).toBe('waiting@example.com')
    expect(appShown()).toBe(false)
    expect(signInShown()).toBe(false)
    expect(apiSent()).toEqual([])
  })

  it('is offered Manage or cancel your subscription when it has a billing account, and not otherwise', async () => {
    worker.me = { ...WAITING, billing_account: 1 }
    await mountApp()
    await vi.waitFor(() => {
      expect(gateShown()).toBe(true)
    }, waitLong)
    expect(byTestId('confirm-email-billing')?.textContent).toBe(
      'Manage or cancel your subscription'
    )

    dispose?.()
    dispose = undefined
    worker.me = { ...WAITING, billing_account: 0 }
    await mountApp()
    await vi.waitFor(() => {
      expect(gateShown()).toBe(true)
    }, waitLong)
    expect(byTestId('confirm-email-billing')).toBeNull()
  })

  it('goes to the sign-in screen from Sign out', async () => {
    worker.me = WAITING
    await mountApp()
    await vi.waitFor(() => {
      expect(gateShown()).toBe(true)
    }, waitLong)

    byTestId('confirm-email-sign-out')!.click()

    await vi.waitFor(() => {
      expect(signInShown()).toBe(true)
    }, waitLong)
    expect(gateShown()).toBe(false)
    expect(apiSent()).toEqual(['POST /api/auth/logout'])
  })
})

describe('an account the Worker lets in', () => {
  it.each([
    ['a confirmed password account', CONFIRMED],
    ['a Google account, whatever its address says', GOOGLE],
  ])('%s sees the app', async (_who, me) => {
    worker.me = me
    await mountApp()

    await vi.waitFor(() => {
      expect(appShown()).toBe(true)
    }, waitLong)
    expect(gateShown()).toBe(false)
  })

  it('sees Confirm your email once the Worker refuses a request because the address is not confirmed', async () => {
    worker.me = CONFIRMED
    await mountApp()
    await vi.waitFor(() => {
      expect(appShown()).toBe(true)
    }, waitLong)

    worker.me = { ...CONFIRMED, email_verified: 0 }
    const { apiFetch } = await import('../core/apiFetch')
    await apiFetch('/api/profiles')

    await vi.waitFor(() => {
      expect(gateShown()).toBe(true)
    }, waitLong)
    expect(byTestId('confirm-email-address')?.textContent).toBe('confirmed@example.com')
    expect(appShown()).toBe(false)
  })
})

describe('local-first', () => {
  it('never shows Confirm your email: there is no account to confirm', async () => {
    await mountApp('serverless')

    await vi.waitFor(() => {
      expect(appShown()).toBe(true)
    }, waitLong)
    expect(gateShown()).toBe(false)
  })

  it('keeps local-first signed out, never shows Logout or Manage Account, and offers one-click Sign In', async () => {
    await mountApp('serverless')

    await vi.waitFor(() => {
      expect(appShown()).toBe(true)
      expect(getCurrentProfile()).not.toBeNull()
    }, waitLong)

    expect(getIsAuthenticated()).toBe(false)
    byTestId('profile-dropdown-btn')!.click()
    await vi.waitFor(() => {
      expect(byTestId('household-sign-in')).not.toBeNull()
    }, waitLong)
    expect(document.querySelector('button[title="Logout"]')).toBeNull()
    expect(host.textContent).not.toContain('Manage Account')
    expect(byTestId('household-sign-in')?.textContent?.trim()).toBe('Sign In')
    expect(byTestId('household-auth-status')?.textContent?.trim()).toBe('Example data')
    // The banner is a part of its own (App.tsx, #899): drawn once its chunk is in.
    await vi.waitFor(() => {
      expect(byTestId('example-data-banner')).not.toBeNull()
    }, waitLong)
  })
})

describe('whose setup decision the app reads', () => {
  it("reads the signed-in account's from start, and nobody's after signing out", async () => {
    const { getOnboardingStatus } = await import('../core/onboardingStore')
    worker.me = CONFIRMED
    await mountApp()
    await vi.waitFor(() => {
      expect(appShown()).toBe(true)
    }, waitLong)
    // mountApp marked account 1's decision; local-first's is not read in account mode.
    localStorage.setItem('finance_onboarding:local', 'completed')
    expect(getOnboardingStatus()).toBe('skipped')

    byTestId('profile-dropdown-btn')!.click()
    const logout = await vi.waitFor(() => {
      const el = document.querySelector<HTMLButtonElement>('button[title="Logout"]')
      expect(el).not.toBeNull()
      return el!
    }, waitLong)
    logout.click()

    await vi.waitFor(() => {
      expect(signInShown()).toBe(true)
    }, waitLong)
    expect(getOnboardingStatus()).toBeNull()
  })
})

describe('an App closed before its start-up answers', () => {
  // A rejection nobody handles, such as a late answer that reaches for a page already gone.
  let unhandled: unknown[] = []
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason)
  }
  beforeEach(() => {
    unhandled = []
    process.on('unhandledRejection', onUnhandled)
  })
  afterEach(() => {
    process.off('unhandledRejection', onUnhandled)
    vi.restoreAllMocks()
  })

  // The next task. By then every promise an answer set off has run, and a rejection nobody handled
  // has been reported.
  const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0))

  /** Hold api.getProfiles: `asked()` says an App has asked for the list, `answer()` gives it one. */
  async function holdProfileList() {
    const { api } = await import('../core/api')
    let answer!: (profiles: Profile[]) => void
    const getProfileList = vi
      .spyOn(api, 'getProfiles')
      .mockImplementation(() => new Promise<Profile[]>((resolve) => (answer = resolve)))
    return {
      asked: () => getProfileList.mock.calls.length > 0,
      answer: (profiles: Profile[]) => {
        answer(profiles)
      },
    }
  }

  it('leaves who is signed in to the App that is still open', async () => {
    const answer = hold('/api/auth/me')
    worker.me = CONFIRMED
    await mountApp()
    await vi.waitFor(() => {
      expect(worker.sent).toContain('GET /api/auth/me')
    }, waitLong)
    dispose?.()
    dispose = undefined

    answer()
    // Ask /me again: this answer comes after the closed App's, so its start-up has run on by then.
    const { api } = await import('../core/api')
    await api.signedInAccount()
    await new Promise((r) => setTimeout(r, 0))

    expect(getIsAuthenticated()).toBe(false)
    expect(apiSent()).toEqual([])
  })

  it('leaves the profile list and the chosen profile to the App that is still open', async () => {
    const list = await holdProfileList()
    worker.me = CONFIRMED
    await mountApp()
    await vi.waitFor(() => {
      expect(list.asked()).toBe(true)
    }, waitLong)
    dispose?.()
    dispose = undefined

    // The App that is open has a list of its own, with Household chosen.
    const household: Profile = { id: 2, name: 'Household', created_at: '' }
    setProfiles([household])
    setCurrentProfile(household)
    localStorage.setItem('currentProfileId', '2')
    localStorage.setItem('selectedProfileIds', '[2]')

    list.answer([{ id: 1, name: 'Personal', created_at: '' }])
    await nextTask()

    expect(getProfiles()).toEqual([household])
    expect(getCurrentProfile()).toEqual(household)
    expect(localStorage.getItem('currentProfileId')).toBe('2')
    expect(localStorage.getItem('selectedProfileIds')).toBe('[2]')
  })

  it('throws nothing when the answer comes after its page is gone', async () => {
    const list = await holdProfileList()
    worker.me = CONFIRMED
    await mountApp()
    await vi.waitFor(() => {
      expect(list.asked()).toBe(true)
    }, waitLong)
    dispose?.()
    dispose = undefined

    // A test file's page goes when the file ends, and its localStorage with it: on CI's Node 22 the
    // name is then not defined at all. A late answer that still reads it rejects, and nobody waits
    // for that start-up to catch it: every test passes and the run fails.
    const reached: string[] = []
    const gone = (name: string) => () => {
      reached.push(name)
      throw new ReferenceError('localStorage is not defined')
    }
    vi.stubGlobal('localStorage', {
      getItem: gone('getItem'),
      setItem: gone('setItem'),
      removeItem: gone('removeItem'),
      clear: gone('clear'),
    })

    list.answer([{ id: 1, name: 'Personal', created_at: '' }])
    await nextTask()

    expect(unhandled).toEqual([])
    expect(reached).toEqual([])
  })

  it('leaves the plan to the App that is still open', async () => {
    const { receiptsLocked, setCurrentPlan } = await import('../core/billingStore')
    setCurrentPlan(null)
    worker.answers.set('/api/billing/status', { plan: 'free' })
    const answer = hold('/api/billing/status')
    worker.me = CONFIRMED
    await mountApp()
    await vi.waitFor(() => {
      expect(worker.sent).toContain('GET /api/billing/status')
    }, waitLong)
    dispose?.()
    dispose = undefined

    answer()
    // Ask for the plan again: this answer comes after the closed App's.
    const { apiFetch } = await import('../core/apiFetch')
    await (await apiFetch('/api/billing/status')).json()
    await nextTask()

    // Still unknown, so nothing is locked: the closed App's Free did not land.
    expect(receiptsLocked()).toBe(false)
  })

  it('leaves setup closed for the App that is still open', async () => {
    const { onboardingOpen } = await import('../core/onboardingStore')
    // An account new to this browser (mountApp marks account 1 decided, not 2), whose record holds
    // no setup decision: its start-up check would open the setup wizard.
    worker.answers.set('/api/account/state', {})
    const answer = hold('/api/account/state')
    worker.me = { ...CONFIRMED, id: 2, email: 'new@example.com' }
    await mountApp()
    await vi.waitFor(() => {
      expect(worker.sent).toContain('GET /api/account/state')
    }, waitLong)
    dispose?.()
    dispose = undefined

    answer()
    // The check reads the settings next, and decides once they answer. Ask for them again: that
    // answer comes after the closed App's.
    await vi.waitFor(() => {
      expect(worker.sent).toContain('GET /api/settings')
    }, waitLong)
    const { apiFetch } = await import('../core/apiFetch')
    await (await apiFetch('/api/settings')).json()
    await nextTask()

    expect(onboardingOpen()).toBe(false)
    // Nor does it record a step on the account, which opening the wizard does.
    expect(worker.sent).not.toContain('PUT /api/account/state/onboarding')
  })
})
