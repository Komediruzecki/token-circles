/**
 * Asking the browser to keep the local-first data (keptInBrowser.ts): each browser's answer, one ask
 * by itself only, Firefox only on a press, private windows, and no API at all.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ASK_AGAIN_AFTER_MS,
  askAfterOwnEntry,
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
    expect(await askAfterOwnEntry(nav)).toBe(false)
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
    expect(await askAfterOwnEntry(nav)).toBe(false)
    expect(persist).not.toHaveBeenCalled()
    expect(await askToKeep(nav)).toEqual({ kept: true, canAsk: false })
    expect(persist).toHaveBeenCalledTimes(1)
  })
})

describe('asking by itself, after an entry of their own', () => {
  const HOUR = 60 * 60 * 1000
  const monday = Date.parse('2026-12-21T09:00:00.000Z')

  it('a day is 24 hours', () => {
    expect(ASK_AGAIN_AFTER_MS).toBe(24 * HOUR)
  })

  it('no, then a later entry the same day asks nothing, one 25 hours later asks, then granted: never again', async () => {
    const browser = fakeNavigator({ grants: false, permission: 'prompt' })
    expect(await askAfterOwnEntry(browser.nav, { now: monday })).toBe(true)
    expect(browser.persist).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(KEEP_ASKED_KEY)).toBe(new Date(monday).toISOString())

    expect(await askAfterOwnEntry(browser.nav, { now: monday + 3 * HOUR })).toBe(false)
    // Past midnight, but not 24 hours: a day is time, not a calendar date.
    expect(await askAfterOwnEntry(browser.nav, { now: monday + 23 * HOUR })).toBe(false)
    expect(browser.persist).toHaveBeenCalledTimes(1)

    // The browser knows the site better by now, and agrees.
    const granting = fakeNavigator({ grants: true, permission: 'prompt' })
    expect(await askAfterOwnEntry(granting.nav, { now: monday + 25 * HOUR })).toBe(true)
    expect(granting.persist).toHaveBeenCalledTimes(1)
    expect((await readKept(granting.nav)).kept).toBe(true)

    expect(await askAfterOwnEntry(granting.nav, { now: monday + 60 * HOUR })).toBe(false)
    expect(await askAfterOwnEntry(granting.nav, { now: monday + 600 * HOUR })).toBe(false)
    expect(granting.persist).toHaveBeenCalledTimes(1)
  })

  it('a restore asks whatever the time since the last ask', async () => {
    const browser = fakeNavigator({ grants: false, permission: 'prompt' })
    await askAfterOwnEntry(browser.nav, { now: monday })
    expect(await askAfterOwnEntry(browser.nav, { now: monday + HOUR, soon: true })).toBe(true)
    expect(browser.persist).toHaveBeenCalledTimes(2)
  })

  it('a clock set back since the last ask does not stop the asks', async () => {
    const browser = fakeNavigator({ grants: false, permission: 'prompt' })
    await askAfterOwnEntry(browser.nav, { now: monday })
    expect(await askAfterOwnEntry(browser.nav, { now: monday - 2 * HOUR })).toBe(true)
  })

  it('a moment it cannot read counts as no ask yet', async () => {
    localStorage.setItem(KEEP_ASKED_KEY, 'yes')
    const browser = fakeNavigator({ grants: false, permission: 'prompt' })
    expect(await askAfterOwnEntry(browser.nav, { now: monday })).toBe(true)
  })

  it('does not ask a browser that already keeps it, and remembers no ask', async () => {
    const { nav, persist } = fakeNavigator({ grants: true, kept: true })
    expect(await askAfterOwnEntry(nav, { now: monday })).toBe(false)
    expect(persist).not.toHaveBeenCalled()
    expect(localStorage.getItem(KEEP_ASKED_KEY)).toBeNull()
  })

  it('never in Firefox, whatever the time', async () => {
    const { nav, persist } = fakeNavigator({
      grants: true,
      permission: 'prompt',
      userAgent: FIREFOX,
    })
    expect(await askAfterOwnEntry(nav, { now: monday })).toBe(false)
    expect(await askAfterOwnEntry(nav, { now: monday, soon: true })).toBe(false)
    expect(persist).not.toHaveBeenCalled()
  })

  it('in a private window whose persisted() throws, asks nothing and throws nothing', async () => {
    const { nav, persist } = fakeNavigator({ grants: 'throw', persistedThrows: true })
    await expect(askAfterOwnEntry(nav, { now: monday })).resolves.toBe(false)
    expect(persist).not.toHaveBeenCalled()
  })

  it('in a private window whose persist() throws, counts as asked and throws nothing', async () => {
    const { nav } = fakeNavigator({ grants: 'throw', permission: 'prompt' })
    await expect(askAfterOwnEntry(nav, { now: monday })).resolves.toBe(true)
    await expect(askAfterOwnEntry(nav, { now: monday + HOUR })).resolves.toBe(false)
  })

  it('in a private window whose persist() answers false: may clear, asked again the next day', async () => {
    const { nav, persist } = fakeNavigator({ grants: false, permission: 'prompt' })
    await askAfterOwnEntry(nav, { now: monday })
    await askAfterOwnEntry(nav, { now: monday + HOUR })
    expect(persist).toHaveBeenCalledTimes(1)
    expect(await readKept(nav)).toEqual({ kept: false, canAsk: true })
    await askAfterOwnEntry(nav, { now: monday + 25 * HOUR })
    expect(persist).toHaveBeenCalledTimes(2)
  })

  it('where localStorage refuses, asks on each entry and throws nothing', async () => {
    const { nav, persist } = fakeNavigator({ grants: false, permission: 'prompt' })
    const get = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new DOMException('no', 'SecurityError')
    })
    const set = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('no', 'SecurityError')
    })
    try {
      await expect(askAfterOwnEntry(nav, { now: monday })).resolves.toBe(true)
      await expect(askAfterOwnEntry(nav, { now: monday + HOUR })).resolves.toBe(true)
      expect(persist).toHaveBeenCalledTimes(2)
    } finally {
      get.mockRestore()
      set.mockRestore()
    }
  })
})
