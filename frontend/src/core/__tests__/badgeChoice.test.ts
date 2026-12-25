/**
 * How badges are drawn, Special or Classic, follows the account as the theme does (`badges` in
 * `/api/account/state`): chosen on one device, in use on the next from its next start. Local-first
 * keeps it in this browser.
 *
 * Against a stand-in for the Worker that reads and stores the rows with the Worker's own rules
 * (shared/accountState.ts), because that is the network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  answerUserStateValue,
  applyUserStateWrite,
  sqliteDateTime,
} from '../../../../shared/accountState'
import { __resetAccountStateForTest, setAccountStateOwner } from '../accountState'
import { badgesSent, chooseBadges, followAccountBadges } from '../badgeChoice'
import { badgeView } from '../badgeView'
import { setEntryQueueOwner } from '../entryQueue'
import { chooseTheme, followAccountTheme, themeSent } from '../themeChoice'
import type { UserStateKey } from '../../../../shared/accountStateKeys'

const KEY = 'finance-badges'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** The Worker: the text each of the signed-in account's rows holds, and every write it was sent. */
const worker = {
  rows: { look: null, badges: null } as Record<'look' | 'badges', string | null>,
  failWrites: false,
  failReads: false,
  holdRead: null as Promise<void> | null,
  writes: [] as string[],
  requests: 0,
}

function workerStandIn() {
  return async (url: string, init: RequestInit = {}) => {
    const path = new URL(url, 'http://localhost').pathname
    const method = (init.method ?? 'GET').toUpperCase()
    worker.requests++
    if (path === '/api/account/state' && method === 'GET') {
      if (worker.failReads) return json({ error: 'Something went wrong on our side.' }, 500)
      const look = answerUserStateValue('look', worker.rows.look)
      const badges = answerUserStateValue('badges', worker.rows.badges)
      await worker.holdRead
      return json({ onboarding: null, tours: null, getting_started: null, look, badges })
    }
    const key = /^\/api\/account\/state\/(look|badges)$/.exec(path)?.[1] as
      Extract<UserStateKey, 'look' | 'badges'> | undefined
    if (key && method === 'PUT') {
      const body = init.body as string
      worker.writes.push(`${key} ${body}`)
      if (worker.failWrites) return json({ error: 'Something went wrong on our side.' }, 500)
      const write = applyUserStateWrite(
        key,
        JSON.parse(body) as unknown,
        worker.rows[key],
        sqliteDateTime(new Date())
      )
      if (!write.ok && 'unreadable' in write) return json({ error: 'Left as it is.' }, 409)
      if (!write.ok) return json({ error: 'Check the fields.', fields: write.fields }, 400)
      worker.rows[key] = JSON.stringify(write.value)
      return json({ [key]: write.value })
    }
    return json([])
  }
}

/** A page load signed in as an account, nothing read yet, the device's own storage as it was. */
async function start(owner: string): Promise<void> {
  __resetAccountStateForTest()
  setAccountStateOwner(owner)
  setEntryQueueOwner(owner)
  await followAccountBadges()
}

/** The app opened on trust: nothing answered who is signed in (App.tsx, offlineSignedIn). */
function startOffline(lastAccount: string): void {
  __resetAccountStateForTest()
  setAccountStateOwner(null)
  setEntryQueueOwner(lastAccount)
}

/** Another browser of the same person: nothing stored there. */
function anotherBrowser(): void {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
}

beforeEach(() => {
  anotherBrowser()
  worker.rows = { look: null, badges: null }
  worker.failWrites = false
  worker.failReads = false
  worker.holdRead = null
  worker.writes.length = 0
  worker.requests = 0
  vi.stubGlobal('fetch', workerStandIn())
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
})

afterEach(async () => {
  await badgesSent()
  await themeSent()
  vi.unstubAllGlobals()
  __resetAccountStateForTest()
  setEntryQueueOwner(null)
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.removeAttribute('data-scheme')
})

describe('the badges, with nothing chosen', () => {
  it('are special', async () => {
    await start('account-5')
    expect(badgeView()).toBe('special')
    expect(worker.writes).toEqual([])
  })
})

describe('signed in, the view chosen', () => {
  it('is on this device at once, and on the account', async () => {
    await start('account-5')
    chooseBadges('classic')
    expect(badgeView()).toBe('classic')
    expect(localStorage.getItem(KEY)).toBe('classic')
    await badgesSent()
    expect(worker.rows.badges).toBe('{"view":"classic"}')
    expect(worker.rows.look).toBeNull()
  })

  it('reaches the account when this device can keep nothing', async () => {
    await start('account-5')
    const real = globalThis.localStorage
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => real.getItem(key),
      removeItem: (key: string) => {
        real.removeItem(key)
      },
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError')
      },
    })
    try {
      chooseBadges('classic')
      expect(badgeView()).toBe('classic')
      await vi.waitFor(() => {
        expect(worker.writes).toEqual(['badges {"view":"classic"}'])
      })
    } finally {
      vi.stubGlobal('localStorage', real)
    }
  })

  it('is not undone by an older one that could not be sent', async () => {
    await start('account-5')
    worker.failWrites = true
    chooseBadges('classic')
    await badgesSent()
    worker.failWrites = false
    const real = globalThis.localStorage
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => real.getItem(key),
      removeItem: (key: string) => {
        real.removeItem(key)
      },
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError')
      },
    })
    try {
      chooseBadges('special')
      await vi.waitFor(() => {
        expect(worker.rows.badges).toBe('{"view":"special"}')
      })
    } finally {
      vi.stubGlobal('localStorage', real)
    }
    await start('account-5')
    await badgesSent()
    expect(worker.rows.badges).toBe('{"view":"special"}')
    expect(badgeView()).toBe('special')
  })

  it('is in use on another browser from its next start', async () => {
    worker.rows.badges = '{"view":"classic"}'
    await start('account-5')
    expect(badgeView()).toBe('classic')
    expect(localStorage.getItem(KEY)).toBe('classic')
    expect(worker.writes).toEqual([])
  })

  it('can be special again, on every browser', async () => {
    await start('account-5')
    chooseBadges('classic')
    chooseBadges('special')
    await badgesSent()
    expect(worker.rows.badges).toBe('{"view":"special"}')
    expect(localStorage.getItem(KEY)).toBeNull()

    anotherBrowser()
    localStorage.setItem(KEY, 'classic')
    await start('account-5')
    expect(badgeView()).toBe('special')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it("leaves a device's older choice as it is while the account has none, and sends nothing", async () => {
    localStorage.setItem(KEY, 'classic')
    await start('account-5')
    expect(badgeView()).toBe('classic')
    expect(worker.writes).toEqual([])
    expect(worker.rows.badges).toBeNull()
  })

  it('stores the last of several quick choices', async () => {
    await start('account-5')
    chooseBadges('classic')
    chooseBadges('special')
    await badgesSent()
    expect(worker.rows.badges).toBe('{"view":"special"}')
    // One write at a time, so a late first one cannot land over the last.
    expect(worker.writes).toEqual(['badges {"view":"classic"}', 'badges {"view":"special"}'])
  })

  it('and the theme are kept apart, each under its own key', async () => {
    await start('account-5')
    await followAccountTheme()
    chooseBadges('classic')
    chooseTheme('dusk')
    await badgesSent()
    await themeSent()
    expect(worker.rows).toEqual({ look: '{"theme":"dusk"}', badges: '{"view":"classic"}' })
  })
})

describe('a view that could not be sent', () => {
  it('is kept here, and sent at the next start instead of being undone', async () => {
    worker.rows.badges = '{"view":"special"}'
    await start('account-5')
    worker.failWrites = true
    chooseBadges('classic')
    await badgesSent()
    expect(badgeView()).toBe('classic')
    expect(worker.rows.badges).toBe('{"view":"special"}')

    worker.failWrites = false
    await start('account-5')
    await badgesSent()
    expect(badgeView()).toBe('classic')
    expect(worker.rows.badges).toBe('{"view":"classic"}')

    // Sent once: the start after that takes the account's again.
    worker.rows.badges = '{"view":"special"}'
    await start('account-5')
    expect(badgeView()).toBe('special')
  })

  it('is never sent for another account', async () => {
    await start('account-5')
    worker.failWrites = true
    chooseBadges('classic')
    await badgesSent()
    worker.failWrites = false
    worker.writes.length = 0
    worker.rows.badges = '{"view":"special"}'
    await start('account-6')
    await badgesSent()
    expect(worker.writes).toEqual([])
    expect(badgeView()).toBe('special')

    worker.rows.badges = '{"view":"special"}'
    await start('account-5')
    await badgesSent()
    expect(badgeView()).toBe('classic')
    expect(worker.rows.badges).toBe('{"view":"classic"}')
  })

  it('waits for the account when nothing answered who is signed in', async () => {
    worker.rows.badges = '{"view":"special"}'
    await start('account-5')
    startOffline('account-5')
    chooseBadges('classic')
    await badgesSent()
    expect(badgeView()).toBe('classic')
    expect(worker.writes).toEqual([])

    await start('account-5')
    await badgesSent()
    expect(badgeView()).toBe('classic')
    expect(worker.rows.badges).toBe('{"view":"classic"}')
  })
})

describe("a view chosen while the account's state is on its way", () => {
  it('stands', async () => {
    worker.rows.badges = '{"view":"special"}'
    let answer = () => {}
    worker.holdRead = new Promise((resolve) => {
      answer = resolve
    })
    const started = start('account-5')
    chooseBadges('classic')
    await badgesSent()
    expect(worker.rows.badges).toBe('{"view":"classic"}')
    answer()
    await started
    expect(badgeView()).toBe('classic')
  })
})

describe('an account state that says nothing to go by', () => {
  it("leaves the badges alone for a newer build's view", async () => {
    localStorage.setItem(KEY, 'classic')
    worker.rows.badges = '{"view":"engraved"}'
    await start('account-5')
    expect(badgeView()).toBe('classic')
    expect(localStorage.getItem(KEY)).toBe('classic')
  })

  it('reads a view it does not know on this device as special', async () => {
    localStorage.setItem(KEY, 'engraved')
    await start('account-5')
    expect(badgeView()).toBe('special')
  })

  it('leaves the badges alone when the row or the read is no good', async () => {
    localStorage.setItem(KEY, 'classic')
    worker.rows.badges = 'not json'
    await start('account-5')
    expect(badgeView()).toBe('classic')
    worker.failReads = true
    await start('account-5')
    expect(badgeView()).toBe('classic')
  })
})

describe('local-first', () => {
  it('keeps the view in this browser and asks no server', async () => {
    await start('local')
    chooseBadges('classic')
    await badgesSent()
    expect(badgeView()).toBe('classic')
    expect(localStorage.getItem(KEY)).toBe('classic')
    expect(worker.requests).toBe(0)
  })
})
