/**
 * Asking the browser to keep the local-first data (keptInBrowser.ts): each browser's answer, one ask
 * by itself only, Firefox only on a press, private windows, and no API at all.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  askOnceByItself,
  asksThePerson,
  askToKeep,
  KEEP_ASKED_KEY,
  keepApi,
  readKept,
} from '../keptInBrowser'

const CHROME =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'
const IOS_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'
const IOS_FIREFOX =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15'

interface FakeBrowser {
  /** What persist() grants. 'throw' rejects, as some private windows do. */
  grants: boolean | 'throw'
  /** What permissions.query answers, or 'throw' (Safari has no such permission). */
  permission?: PermissionState | 'throw'
  userAgent?: string
  /** Start already kept. */
  kept?: boolean
  /** persisted() throws. */
  persistedThrows?: boolean
}

function fakeNavigator(spec: FakeBrowser) {
  let kept = spec.kept ?? false
  const persist = vi.fn(async () => {
    if (spec.grants === 'throw') throw new DOMException('no', 'SecurityError')
    kept = spec.grants
    return kept
  })
  const persisted = vi.fn(async () => {
    if (spec.persistedThrows) throw new DOMException('no', 'SecurityError')
    return kept
  })
  const query = vi.fn(async () => {
    if (spec.permission === 'throw' || spec.permission === undefined) throw new TypeError('unknown')
    return { state: spec.permission } as PermissionStatus
  })
  const nav = {
    userAgent: spec.userAgent ?? CHROME,
    storage: { persist, persisted },
    permissions: { query },
  } as unknown as Navigator
  return { nav, persist, persisted, query }
}

beforeEach(() => {
  localStorage.clear()
})

describe('which browsers ask the person', () => {
  it('Firefox on a computer asks; Chromium, Safari and Firefox on iOS (WebKit) do not', () => {
    expect(asksThePerson(FIREFOX)).toBe(true)
    expect(asksThePerson(CHROME)).toBe(false)
    expect(asksThePerson(IOS_SAFARI)).toBe(false)
    expect(asksThePerson(IOS_FIREFOX)).toBe(false)
  })
})

describe('the answer Settings shows', () => {
  it('granted: kept, and no button', async () => {
    const { nav } = fakeNavigator({ grants: true, kept: true })
    expect(await readKept(nav)).toEqual({ kept: true, canAsk: false })
  })

  it('not yet asked or refused by a browser that decides itself: may clear, and a button', async () => {
    const { nav } = fakeNavigator({ grants: false, permission: 'prompt' })
    expect(await readKept(nav)).toEqual({ kept: false, canAsk: true })
  })

  it('Safari, which has no such permission to query: may clear, and a button', async () => {
    const { nav } = fakeNavigator({ grants: false, permission: 'throw', userAgent: IOS_SAFARI })
    expect(await readKept(nav)).toEqual({ kept: false, canAsk: true })
  })

  it("refused in Firefox's prompt: may clear, and no button, since Firefox asks no more", async () => {
    const { nav } = fakeNavigator({ grants: false, permission: 'denied', userAgent: FIREFOX })
    expect(await readKept(nav)).toEqual({ kept: false, canAsk: false })
  })

  it('no Storage API: may clear, no button, nothing thrown', async () => {
    const nav = { userAgent: CHROME } as Navigator
    expect(keepApi(nav)).toBeNull()
    expect(await readKept(nav)).toEqual({ kept: false, canAsk: false })
    expect(await askToKeep(nav)).toEqual({ kept: false, canAsk: false })
    expect(await askOnceByItself(nav)).toBe(false)
    expect(await readKept(undefined)).toEqual({ kept: false, canAsk: false })
  })

  it('an API that throws, as in a private window: may clear, no button, nothing thrown', async () => {
    const { nav } = fakeNavigator({ grants: 'throw', persistedThrows: true, permission: 'prompt' })
    expect(await readKept(nav)).toEqual({ kept: false, canAsk: false })
    expect(await askToKeep(nav)).toEqual({ kept: false, canAsk: false })
  })

  it('the answer comes from persisted(), not from what the app remembers', async () => {
    localStorage.setItem(KEEP_ASKED_KEY, '2026-12-01T10:00:00.000Z')
    const kept = fakeNavigator({ grants: true, kept: true })
    expect((await readKept(kept.nav)).kept).toBe(true)
    // The browser cleared its grant since (the person cleared site settings).
    const cleared = fakeNavigator({ grants: false, kept: false, permission: 'prompt' })
    expect((await readKept(cleared.nav)).kept).toBe(false)
    expect(cleared.persisted).toHaveBeenCalled()
  })
})

describe('the press in Settings', () => {
  it('granted: kept after the press', async () => {
    const { nav, persist } = fakeNavigator({ grants: true, permission: 'prompt' })
    expect(await askToKeep(nav)).toEqual({ kept: true, canAsk: false })
    expect(persist).toHaveBeenCalledTimes(1)
  })

  it('refused by a browser that decides itself: still may clear, the button stays', async () => {
    const { nav } = fakeNavigator({ grants: false, permission: 'prompt' })
    expect(await askToKeep(nav)).toEqual({ kept: false, canAsk: true })
  })

  it('in Firefox the press asks the person, and the press is the only way', async () => {
    const { nav, persist } = fakeNavigator({
      grants: true,
      permission: 'prompt',
      userAgent: FIREFOX,
    })
    expect(await askOnceByItself(nav)).toBe(false)
    expect(persist).not.toHaveBeenCalled()
    expect(await askToKeep(nav)).toEqual({ kept: true, canAsk: false })
    expect(persist).toHaveBeenCalledTimes(1)
  })
})

describe('asking by itself', () => {
  it('asks once per browser, and never again after', async () => {
    const { nav, persist } = fakeNavigator({ grants: false, permission: 'prompt' })
    expect(await askOnceByItself(nav)).toBe(true)
    expect(await askOnceByItself(nav)).toBe(false)
    expect(await askOnceByItself(nav)).toBe(false)
    expect(persist).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(KEEP_ASKED_KEY)).not.toBeNull()
  })

  it('granted: the browser keeps it from then on', async () => {
    const { nav } = fakeNavigator({ grants: true, permission: 'prompt' })
    await askOnceByItself(nav)
    expect((await readKept(nav)).kept).toBe(true)
  })

  it('does not ask a browser that already keeps it', async () => {
    const { nav, persist } = fakeNavigator({ grants: true, kept: true })
    await askOnceByItself(nav)
    expect(persist).not.toHaveBeenCalled()
  })

  it('in a private window that refuses, counts as asked and throws nothing', async () => {
    const { nav } = fakeNavigator({ grants: 'throw', permission: 'prompt' })
    await expect(askOnceByItself(nav)).resolves.toBe(true)
    await expect(askOnceByItself(nav)).resolves.toBe(false)
  })

  it('in a private window whose persist() answers false, counts as asked', async () => {
    const { nav, persist } = fakeNavigator({ grants: false, permission: 'prompt' })
    await askOnceByItself(nav)
    await askOnceByItself(nav)
    expect(persist).toHaveBeenCalledTimes(1)
    expect(await readKept(nav)).toEqual({ kept: false, canAsk: true })
  })

  it('where localStorage refuses, still asks and throws nothing', async () => {
    const { nav, persist } = fakeNavigator({ grants: true, permission: 'prompt' })
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('no', 'SecurityError')
    })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('no', 'SecurityError')
    })
    try {
      await expect(askOnceByItself(nav)).resolves.toBe(true)
      expect(persist).toHaveBeenCalledTimes(1)
    } finally {
      get.mockRestore()
      set.mockRestore()
    }
  })
})
