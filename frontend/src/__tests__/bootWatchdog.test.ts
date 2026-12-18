/**
 * index.html's boot watchdog: the recovery that runs before any of the app's code, for a build
 * whose entry never loads.
 *
 * It used to read every asset that failed before boot as a stale deploy, so offline it cleared
 * the service worker and Cache Storage and reloaded: the one copy of the app the device had went,
 * and the reload landed on the browser's offline page. Now it asks the origin first, and with no
 * answer says the device is offline and reloads once the connection is back.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const html = readFileSync(resolve(import.meta.dirname, '../../index.html'), 'utf8')
const scriptStart = html.indexOf('<script>', html.indexOf('Boot watchdog'))
const WATCHDOG = html.slice(scriptStart + '<script>'.length, html.indexOf('</script>', scriptStart))

interface Env {
  online: boolean
  /** What the origin does with the HEAD: answer, never answer, or fail. */
  origin: 'answers' | 'silent' | 'fails'
  registrations: 'answer' | 'hang'
}

function watchdog(env: Env) {
  const listeners = new Map<string, Array<(event: unknown) => void>>()
  const unregister = vi.fn(async () => Promise.resolve(true))
  const deleted: string[] = []
  const navigated: string[] = []
  const fakeWindow = {
    __APP_BOOTED__: false,
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
    removeEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((held) => held !== listener)
      )
    },
    caches: {
      keys: async () => Promise.resolve(['tokencircles-assets-1']),
      delete: async (key: string) => {
        deleted.push(key)
        return Promise.resolve(true)
      },
    },
    fetch: vi.fn(async () => {
      if (env.origin === 'answers') return Promise.resolve(new Response(null, { status: 200 }))
      if (env.origin === 'fails') return Promise.reject(new TypeError('Failed to fetch'))
      return new Promise<Response>(() => undefined)
    }),
  }
  const fakeNavigator = {
    get onLine() {
      return env.online
    },
    serviceWorker: {
      getRegistrations: async () =>
        env.registrations === 'hang'
          ? new Promise(() => undefined)
          : Promise.resolve([{ unregister }]),
    },
  }
  const fakeLocation = {
    href: 'https://dev.example.test/?demo=mid#dashboard',
    replace: (url: string) => navigated.push(url),
    reload: () => navigated.push('reload'),
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, sonarjs/code-eval -- index.html's own inline script, run as the browser runs it
  const run = new Function(
    'window',
    'navigator',
    'location',
    'caches',
    'fetch',
    'sessionStorage',
    'document',
    WATCHDOG
  )
  // eslint-disable-next-line sonarjs/code-eval -- the same script, given the stand-ins it reads
  run(
    fakeWindow,
    fakeNavigator,
    fakeLocation,
    fakeWindow.caches,
    fakeWindow.fetch,
    window.sessionStorage,
    document
  )
  const fire = (type: string, event: unknown = {}) => {
    for (const listener of listeners.get(type) ?? []) listener(event)
  }
  const script = document.createElement('script')
  script.src = 'https://dev.example.test/assets/index-OLDHASH1.js'
  return {
    window: fakeWindow,
    assetFailed: () => {
      fire('error', { target: script })
    },
    fire,
    unregister,
    deleted,
    navigated,
    panel: () => document.getElementById('tc-recovery'),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  document.body.innerHTML = '<div id="root"></div>'
})

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('the boot watchdog, offline', () => {
  it('keeps the worker and its caches, says offline, and reloads once the connection is back', async () => {
    const env: Env = { online: false, origin: 'fails', registrations: 'answer' }
    const w = watchdog(env)

    w.assetFailed()
    await vi.advanceTimersByTimeAsync(0)

    expect(w.unregister).not.toHaveBeenCalled()
    expect(w.deleted).toEqual([])
    expect(w.navigated).toEqual([])
    expect(w.panel()?.textContent).toContain("You're offline")
    expect(w.panel()?.textContent).not.toContain('new version')
    expect(w.panel()?.textContent).not.toContain('Reset app cache')

    env.online = true
    env.origin = 'answers'
    w.fire('online')
    await vi.advanceTimersByTimeAsync(0)

    expect(w.navigated).toHaveLength(1)
    expect(w.navigated[0]).toMatch(
      /^https:\/\/dev\.example\.test\/\?demo=mid&pwa-fresh=\w+#dashboard$/
    )
  })

  it('treats a browser that says online but gets no answer the same way', async () => {
    const w = watchdog({ online: true, origin: 'silent', registrations: 'answer' })

    w.assetFailed()
    await vi.advanceTimersByTimeAsync(3_100)

    expect(w.unregister).not.toHaveBeenCalled()
    expect(w.panel()?.getAttribute('data-offline')).toBe('true')
  })

  it('waits for the connection when Reload is tapped offline, and says so', async () => {
    const w = watchdog({ online: false, origin: 'fails', registrations: 'answer' })
    w.assetFailed()
    await vi.advanceTimersByTimeAsync(0)

    const reload = [...w.panel()!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Reload'
    )!
    reload.click()
    expect(reload.textContent).toBe('Reloading…')
    await vi.advanceTimersByTimeAsync(0)

    expect(reload.textContent).toBe('Waiting for a connection…')
    expect(w.navigated).toEqual([])
  })
})

describe('the boot watchdog, online', () => {
  it('clears the worker and caches once, then navigates to a fresh address', async () => {
    const w = watchdog({ online: true, origin: 'answers', registrations: 'answer' })

    w.assetFailed()
    await vi.advanceTimersByTimeAsync(0)

    expect(w.unregister).toHaveBeenCalledTimes(1)
    expect(w.deleted).toEqual(['tokencircles-assets-1'])
    expect(w.navigated).toHaveLength(1)
    expect(w.navigated[0]).toContain('pwa-fresh=')
  })

  it('does not wait for a registration lookup that never answers', async () => {
    const w = watchdog({ online: true, origin: 'answers', registrations: 'hang' })

    w.assetFailed()
    await vi.advanceTimersByTimeAsync(1_400)
    expect(w.navigated).toEqual([])
    await vi.advanceTimersByTimeAsync(200)

    expect(w.navigated).toHaveLength(1)
  })

  it('hands a second failure inside the cooldown to the panel, with the reset in it', async () => {
    sessionStorage.setItem('tc-recovered', String(Date.now()))
    const w = watchdog({ online: true, origin: 'answers', registrations: 'answer' })

    w.assetFailed()
    await vi.advanceTimersByTimeAsync(0)

    expect(w.navigated).toEqual([])
    expect(w.panel()?.textContent).toContain('Update needed')
    expect(w.panel()?.textContent).toContain('Reset app cache & reload')
  })
})

/** Review of #878: two ways the watchdog's waiting went wrong. */
describe('the boot watchdog, waiting', () => {
  it("reloads by itself once back, after the Update needed panel's Reload found no connection", async () => {
    sessionStorage.setItem('tc-recovered', String(Date.now()))
    const env: Env = { online: true, origin: 'answers', registrations: 'answer' }
    const w = watchdog(env)
    w.assetFailed()
    await vi.advanceTimersByTimeAsync(0)
    expect(w.panel()?.textContent).toContain('Update needed')

    env.online = false
    env.origin = 'fails'
    const reload = [...w.panel()!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Reload'
    )!
    reload.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(w.panel()?.textContent).toContain('loads by itself once')

    env.online = true
    env.origin = 'answers'
    w.fire('online')
    await vi.advanceTimersByTimeAsync(0)

    expect(w.navigated).toHaveLength(1)
    expect(w.navigated[0]).toContain('pwa-fresh=')
  })

  it('stands down when the app boots under its panel, and reloads nothing', async () => {
    const env: Env = { online: false, origin: 'fails', registrations: 'answer' }
    const w = watchdog(env)
    w.assetFailed()
    await vi.advanceTimersByTimeAsync(0)
    expect(w.panel()).not.toBeNull()

    // A slow connection: the app finished loading after the watchdog gave up on it.
    w.window.__APP_BOOTED__ = true
    env.online = true
    env.origin = 'answers'
    w.fire('online')
    await vi.advanceTimersByTimeAsync(5_000)

    expect(w.navigated).toEqual([])
    expect(w.panel()).toBeNull()
  })
})
