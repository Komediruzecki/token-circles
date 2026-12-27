/**
 * Turnstile — what the user sees when the captcha never gets a chance to run.
 *
 * The failure this covers is not "the challenge was refused". It is the widget script never
 * arriving: an ad blocker, a privacy extension, a DNS filter, a corporate proxy. Before this,
 * that produced an empty box, the line "Complete the verification above to continue" pointing at
 * nothing, and a permanently disabled Sign in button — a login screen that is simply broken, with
 * no clue anywhere on it about what to do. These tests pin the three parts of the fix: the state
 * is distinguishable, the message names the domain to unblock, and Retry is a real second attempt.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SITE_KEY = 'test-site-key'
const CHALLENGE_HOST = 'challenges.cloudflare.com'

let host: HTMLDivElement
let dispose: (() => void) | undefined
let scripts: HTMLScriptElement[]
let appendSpy: ReturnType<typeof vi.spyOn>

/** Every <script> the component asked the document for, in order. */
function turnstileScripts() {
  return scripts.filter((s) => s.src.includes(CHALLENGE_HOST))
}

async function loadModule(siteKey = SITE_KEY) {
  vi.resetModules()
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', siteKey)
  return import('../Turnstile')
}

/** Stand-in for the real `window.turnstile`, installed only when the script "loads". */
function installTurnstileApi() {
  const rendered: Record<string, unknown>[] = []
  window.turnstile = {
    render: (_el: HTMLElement, opts: Record<string, unknown>) => {
      rendered.push(opts)
      return `widget-${rendered.length}`
    },
    remove: () => {},
    reset: () => {},
  }
  return rendered
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  scripts = []
  // Intercept the injected <script> instead of letting jsdom try to fetch it: jsdom does not
  // run remote scripts, so onload/onerror would never fire on their own and every test would
  // sit in 'loading'.
  appendSpy = vi.spyOn(document.head, 'appendChild').mockImplementation(((node: Node) => {
    if (node instanceof HTMLScriptElement) scripts.push(node)
    return node
  }) as typeof document.head.appendChild)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  appendSpy.mockRestore()
  delete window.turnstile
  vi.unstubAllEnvs()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('captchaStatusMessage', () => {
  it('names both the connection and the domain without guessing which one is at fault', async () => {
    const { captchaStatusMessage } = await loadModule()
    const msg = captchaStatusMessage('unreachable')
    expect(msg).toContain(CHALLENGE_HOST)
    expect(msg.toLowerCase()).toContain('connection')
    expect(msg.toLowerCase()).toContain('blocker')
    expect(msg.toLowerCase()).not.toContain('almost always')
  })

  it('says nothing while the check is on its way: the held button says it instead', async () => {
    const { captchaStatusMessage } = await loadModule()
    for (const s of ['disabled', 'loading', 'ready', 'solved', 'expired'] as const) {
      expect(captchaStatusMessage(s), s).toBe('')
    }
  })

  it('says to tick the box only while Cloudflare waits for one', async () => {
    const { captchaStatusMessage } = await loadModule()
    expect(captchaStatusMessage('interactive')).toBe('Tick the box above first.')
    expect(captchaStatusMessage('interactive')).not.toContain(CHALLENGE_HOST)
  })

  it('says what to do about a browser Cloudflare cannot run in', async () => {
    const { captchaStatusMessage } = await loadModule()
    expect(captchaStatusMessage('unsupported')).toBe(
      "This browser can't run Cloudflare's verification. Update it, or try another browser."
    )
  })
})

describe('captchaIsStuck', () => {
  it('is true only for the states the user cannot clear by waiting or clicking', async () => {
    const { captchaIsStuck } = await loadModule()
    expect(captchaIsStuck('unreachable')).toBe(true)
    expect(captchaIsStuck('failed')).toBe(true)
    expect(captchaIsStuck('unsupported')).toBe(true)
    // 'expired' is NOT stuck: the widget re-arms itself and issues a fresh token.
    for (const s of ['disabled', 'loading', 'ready', 'interactive', 'solved', 'expired'] as const) {
      expect(captchaIsStuck(s)).toBe(false)
    }
  })
})

describe('Turnstile widget', () => {
  it('renders nothing at all without a site key', async () => {
    const mod = await loadModule('')
    const seen: string[] = []
    dispose = render(
      () => <mod.default action="sign-in" onToken={() => {}} onStatus={(s) => seen.push(s)} />,
      host
    )
    expect(mod.turnstileEnabled).toBe(false)
    expect(host.textContent).toBe('')
    expect(turnstileScripts()).toHaveLength(0)
    expect(seen).toHaveLength(0)
  })

  /** Fail the initial load and both automatic retries with growing gaps (2s, 4s). */
  async function failAllInitialTries() {
    expect(turnstileScripts()).toHaveLength(1)
    turnstileScripts()[0]!.onerror?.(new Event('error'))
    await vi.advanceTimersByTimeAsync(2000)
    expect(turnstileScripts()).toHaveLength(2)
    turnstileScripts()[1]!.onerror?.(new Event('error'))
    await vi.advanceTimersByTimeAsync(4000)
    expect(turnstileScripts()).toHaveLength(3)
    turnstileScripts()[2]!.onerror?.(new Event('error'))
    await vi.advanceTimersByTimeAsync(0)
  }

  it('retries twice with growing gaps before showing the panel, then stops', async () => {
    vi.useFakeTimers()
    const mod = await loadModule()
    const seen: string[] = []
    const tokens: string[] = []
    dispose = render(
      () => (
        <mod.default
          action="sign-in"
          onToken={(t) => tokens.push(t)}
          onStatus={(s) => seen.push(s)}
        />
      ),
      host
    )
    expect(turnstileScripts()).toHaveLength(1)
    turnstileScripts()[0]!.onerror?.(new Event('error'))
    await vi.advanceTimersByTimeAsync(1900)
    expect(turnstileScripts()).toHaveLength(1)
    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeNull()

    // First gap (2 s) triggers the second try.
    await vi.advanceTimersByTimeAsync(100)
    expect(turnstileScripts()).toHaveLength(2)
    turnstileScripts()[1]!.onerror?.(new Event('error'))
    // Second gap is longer than the first: still 2 scripts after another 2 s.
    await vi.advanceTimersByTimeAsync(2000)
    expect(turnstileScripts()).toHaveLength(2)
    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeNull()

    await vi.advanceTimersByTimeAsync(2000)
    expect(turnstileScripts()).toHaveLength(3)
    turnstileScripts()[2]!.onerror?.(new Event('error'))
    await vi.advanceTimersByTimeAsync(0)

    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeTruthy()
    expect(seen.at(-1)).toBe('unreachable')
    expect(tokens.at(-1)).toBe('')
    expect(host.querySelector('[data-test-id="captcha-blocked"]')?.textContent).toContain(
      CHALLENGE_HOST
    )
    expect(host.querySelector('[data-test-id="captcha-retry"]')).toBeTruthy()

    // No endless loop after the retries are spent.
    await vi.advanceTimersByTimeAsync(60_000)
    expect(turnstileScripts()).toHaveLength(3)
  })

  it('recovers without showing the panel when an automatic retry loads', async () => {
    vi.useFakeTimers()
    const mod = await loadModule()
    const seen: string[] = []
    dispose = render(
      () => <mod.default action="sign-in" onToken={() => {}} onStatus={(s) => seen.push(s)} />,
      host
    )
    turnstileScripts()[0]!.onerror?.(new Event('error'))
    await vi.advanceTimersByTimeAsync(2000)
    expect(turnstileScripts()).toHaveLength(2)
    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeNull()

    const rendered = installTurnstileApi()
    turnstileScripts()[1]!.onload?.(new Event('load'))
    await vi.advanceTimersByTimeAsync(0)

    expect(rendered).toHaveLength(1)
    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeNull()
    expect(seen).not.toContain('unreachable')
    expect(seen.at(-1)).toBe('ready')
  })

  it('gives up on a host that never answers after its retries instead of loading forever', async () => {
    vi.useFakeTimers()
    const mod = await loadModule()
    const seen: string[] = []
    dispose = render(
      () => <mod.default action="sign-in" onToken={() => {}} onStatus={(s) => seen.push(s)} />,
      host
    )
    expect(turnstileScripts()).toHaveLength(1)
    // No onload, no onerror — the shape a null-routed or silently-dropped host takes.
    // Still trying after the first 12 s timeout, then gives up after 2 more timed-out tries.
    await vi.advanceTimersByTimeAsync(12_000)
    expect(seen.at(-1)).toBe('loading')
    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeNull()

    await vi.advanceTimersByTimeAsync(2_000 + 12_000 + 4_000 + 12_000)
    expect(turnstileScripts()).toHaveLength(3)
    expect(seen.at(-1)).toBe('unreachable')
    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeTruthy()
  })

  it('Retry is a real new attempt, not a replay of the earlier failure', async () => {
    vi.useFakeTimers()
    const mod = await loadModule()
    dispose = render(() => <mod.default action="sign-in" onToken={() => {}} />, host)
    await failAllInitialTries()
    expect(host.querySelector('[data-test-id="captcha-retry"]')).toBeTruthy()

    // The user turns their blocker off for this site; from here the load succeeds.
    const rendered = installTurnstileApi()
    ;(host.querySelector('[data-test-id="captcha-retry"]') as HTMLButtonElement).click()
    await vi.advanceTimersByTimeAsync(0)

    expect(turnstileScripts()).toHaveLength(4)
    turnstileScripts()[3]!.onload?.(new Event('load'))
    await vi.advanceTimersByTimeAsync(0)
    expect(rendered).toHaveLength(1)
    expect(rendered[0].sitekey).toBe(SITE_KEY)
    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeNull()
  })

  it('a freshly mounted widget tries again after an earlier one was blocked', async () => {
    // LoginScreen unmounts the form's widget and mounts a new one for the register -> sign-in
    // handoff. A cached rejection would make that second instance fail instantly without ever
    // asking for the script, so a user whose first load was blocked could never recover
    // without a full page reload.
    vi.useFakeTimers()
    const mod = await loadModule()
    const first = render(() => <mod.default action="sign-in" onToken={() => {}} />, host)
    await failAllInitialTries()
    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeTruthy()
    first()

    dispose = render(() => <mod.default action="sign-in" onToken={() => {}} />, host)
    await vi.advanceTimersByTimeAsync(0)
    expect(turnstileScripts()).toHaveLength(4)
  })

  it('tries again on online (while already online), navigator.connection change, and page shown', async () => {
    vi.useFakeTimers()
    const conn = new EventTarget()
    Object.defineProperty(window.navigator, 'connection', {
      configurable: true,
      value: conn,
    })
    let visibility: DocumentVisibilityState = 'visible'
    const visSpy = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    try {
      const mod = await loadModule()
      dispose = render(() => <mod.default action="sign-in" onToken={() => {}} />, host)
      await failAllInitialTries()
      expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeTruthy()

      // Online event while the browser was already online (e.g. VPN switch).
      window.dispatchEvent(new Event('online'))
      await vi.advanceTimersByTimeAsync(0)
      expect(turnstileScripts()).toHaveLength(4)
      turnstileScripts()[3]!.onerror?.(new Event('error'))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(turnstileScripts()).toHaveLength(4)

      // navigator.connection change event.
      conn.dispatchEvent(new Event('change'))
      await vi.advanceTimersByTimeAsync(0)
      expect(turnstileScripts()).toHaveLength(5)
      turnstileScripts()[4]!.onerror?.(new Event('error'))
      await vi.advanceTimersByTimeAsync(0)

      // Hidden does nothing; visible tries again and clears the panel on load.
      visibility = 'hidden'
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(0)
      expect(turnstileScripts()).toHaveLength(5)

      visibility = 'visible'
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(0)
      expect(turnstileScripts()).toHaveLength(6)

      const rendered = installTurnstileApi()
      turnstileScripts()[5]!.onload?.(new Event('load'))
      await vi.advanceTimersByTimeAsync(0)
      expect(rendered).toHaveLength(1)
      expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeNull()
    } finally {
      visSpy.mockRestore()
      Reflect.deleteProperty(window.navigator, 'connection')
    }
  })

  it('never runs two script requests at once, and stops after unmount', async () => {
    vi.useFakeTimers()
    const conn = new EventTarget()
    Object.defineProperty(window.navigator, 'connection', {
      configurable: true,
      value: conn,
    })
    try {
      const mod = await loadModule()
      dispose = render(() => <mod.default action="sign-in" onToken={() => {}} />, host)
      await failAllInitialTries()

      // Burst of network events while one request is in flight: never two concurrent scripts.
      window.dispatchEvent(new Event('online'))
      conn.dispatchEvent(new Event('change'))
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(0)
      expect(turnstileScripts()).toHaveLength(4)

      // Unmount while the retry is in flight, then fail it and fire network events: nothing more.
      const unmount = dispose
      dispose = undefined
      unmount()
      turnstileScripts()[3]!.onerror?.(new Event('error'))
      await vi.advanceTimersByTimeAsync(60_000)
      window.dispatchEvent(new Event('online'))
      conn.dispatchEvent(new Event('change'))
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(turnstileScripts()).toHaveLength(4)
    } finally {
      Reflect.deleteProperty(window.navigator, 'connection')
    }
  })

  it('reports ready then solved on the happy path, and shows no panel', async () => {
    const mod = await loadModule()
    const seen: string[] = []
    const tokens: string[] = []
    dispose = render(
      () => (
        <mod.default
          action="sign-in"
          onToken={(t) => tokens.push(t)}
          onStatus={(s) => seen.push(s)}
        />
      ),
      host
    )
    const rendered = installTurnstileApi()
    turnstileScripts()[0].onload?.(new Event('load'))

    await vi.waitFor(() => {
      expect(seen).toContain('ready')
    })
    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeNull()
    ;(rendered[0].callback as (t: string) => void)('token-abc')
    expect(tokens.at(-1)).toBe('token-abc')
    expect(seen.at(-1)).toBe('solved')
  })

  it('shows the panel when the widget itself errors after loading', async () => {
    const mod = await loadModule()
    const seen: string[] = []
    dispose = render(
      () => <mod.default action="sign-in" onToken={() => {}} onStatus={(s) => seen.push(s)} />,
      host
    )
    const rendered = installTurnstileApi()
    turnstileScripts()[0].onload?.(new Event('load'))
    await vi.waitFor(() => {
      expect(rendered).toHaveLength(1)
    })
    ;(rendered[0]['error-callback'] as (c?: string) => void)('110200')

    await vi.waitFor(() => {
      expect(seen.at(-1)).toBe('failed')
    })
    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeTruthy()
  })

  it('an expired token is not treated as blocked', async () => {
    const mod = await loadModule()
    const seen: string[] = []
    dispose = render(
      () => <mod.default action="sign-in" onToken={() => {}} onStatus={(s) => seen.push(s)} />,
      host
    )
    const rendered = installTurnstileApi()
    turnstileScripts()[0].onload?.(new Event('load'))
    await vi.waitFor(() => {
      expect(rendered).toHaveLength(1)
    })
    ;(rendered[0]['expired-callback'] as () => void)()

    await vi.waitFor(() => {
      expect(seen.at(-1)).toBe('expired')
    })
    expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeNull()
  })

  it('keeps a token that came before the word that the tick is done', async () => {
    const mod = await loadModule()
    const seen: string[] = []
    dispose = render(
      () => <mod.default action="sign-in" onToken={() => {}} onStatus={(s) => seen.push(s)} />,
      host
    )
    const rendered = installTurnstileApi()
    turnstileScripts()[0].onload?.(new Event('load'))
    await vi.waitFor(() => {
      expect(rendered).toHaveLength(1)
    })
    ;(rendered[0]['before-interactive-callback'] as () => void)()
    ;(rendered[0].callback as (t: string) => void)('token-abc')
    ;(rendered[0]['after-interactive-callback'] as () => void)()

    expect(seen.at(-1)).toBe('solved')
  })

  it('lets go of the form when it unmounts, even if Cloudflare cannot remove its widget', async () => {
    const mod = await loadModule()
    const widgets: ((() => void) | undefined)[] = []
    const tokens: string[] = []
    dispose = render(
      () => (
        <mod.default
          action="sign-in"
          onToken={(t) => tokens.push(t)}
          onWidget={(reset) => widgets.push(reset)}
        />
      ),
      host
    )
    installTurnstileApi()
    turnstileScripts()[0].onload?.(new Event('load'))
    await vi.waitFor(() => {
      expect(widgets).toHaveLength(1)
    })
    window.turnstile!.remove = () => {
      throw new Error('Cloudflare has no widget by that id')
    }

    const unmount = dispose
    dispose = undefined
    expect(() => {
      unmount()
    }).not.toThrow()
    expect(widgets).toHaveLength(2)
    expect(widgets.at(-1)).toBeUndefined()
    expect(tokens.at(-1)).toBe('')
  })

  it('says nothing when the script fails after the widget is gone', async () => {
    const mod = await loadModule()
    const seen: string[] = []
    const tokens: string[] = []
    const first = render(
      () => (
        <mod.default
          action="sign-in"
          onToken={(t) => tokens.push(t)}
          onStatus={(s) => seen.push(s)}
        />
      ),
      host
    )
    first()
    const said = [...seen]
    const handed = [...tokens]

    turnstileScripts()[0].onerror?.(new Event('error'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    // The form it belonged to may still be on screen with a newer widget: no word from this one.
    expect(seen).toEqual(said)
    expect(tokens).toEqual(handed)
    expect(console.warn).not.toHaveBeenCalled()
  })
})

/**
 * Offline, the script cannot load either, and the panel blamed an ad blocker or a network filter
 * under a connection notice that already said "You're offline. Connect to the internet to sign
 * in." It says offline, and loads by itself once the connection is back.
 */
describe('Turnstile widget, offline', () => {
  it('says offline rather than an ad blocker, and loads again once back online', async () => {
    const mod = await loadModule()
    const connectivity = await import('../../core/connectivity')
    let online = false
    connectivity.__setConnectivityForTest({ online: () => online, probe: async () => online })
    connectivity.installConnectivity()
    window.dispatchEvent(new Event('offline'))
    try {
      dispose = render(() => <mod.default action="sign-in" onToken={() => {}} />, host)
      turnstileScripts()[0].onerror?.(new Event('error'))
      await vi.waitFor(() => {
        expect(host.querySelector('[data-test-id="captcha-blocked"]')).toBeTruthy()
      })
      const panel = host.querySelector('[data-test-id="captcha-blocked"]')!.textContent ?? ''
      expect(panel).toContain("You're offline")
      expect(panel.toLowerCase()).not.toContain('blocker')

      online = true
      window.dispatchEvent(new Event('online'))
      await vi.waitFor(() => {
        expect(turnstileScripts()).toHaveLength(2)
      })
    } finally {
      connectivity.__resetConnectivityForTest()
    }
  })

  it('keeps the blocker words when the browser is online', async () => {
    const { captchaStatusMessage } = await loadModule()
    expect(captchaStatusMessage('unreachable', false).toLowerCase()).toContain('blocker')
    expect(captchaStatusMessage('unreachable', true)).toContain("You're offline")
  })
})
