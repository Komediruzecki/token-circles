/**
 * The theme chosen in Settings follows the account (`look` in `/api/account/state`): chosen on one
 * device, in use on the next from its next start. Local-first keeps it in this browser.
 *
 * Against a stand-in for the Worker that reads and stores the row with the Worker's own rules
 * (shared/accountState.ts), because that is the network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  answerUserStateValue,
  applyUserStateWrite,
  sqliteDateTime,
} from '../../../../shared/accountState'
import { __resetAccountStateForTest, setAccountStateOwner } from '../accountState'
import { setEntryQueueOwner } from '../entryQueue'
import { theme } from '../theme'
import { chooseTheme, followAccountTheme, themeChoice, themeSent } from '../themeChoice'

const KEY = 'finance-theme'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** The Worker: the text the signed-in account's row holds, and every write it was sent. */
const worker = {
  look: null as string | null,
  failWrites: false,
  failReads: false,
  /** Holds back the answer to a read, which carries what the row held when it was asked. */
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
      const look = answerUserStateValue('look', worker.look)
      await worker.holdRead
      return json({ onboarding: null, tours: null, getting_started: null, look })
    }
    if (path === '/api/account/state/look' && method === 'PUT') {
      const body = init.body as string
      worker.writes.push(body)
      if (worker.failWrites) return json({ error: 'Something went wrong on our side.' }, 500)
      const write = applyUserStateWrite(
        'look',
        JSON.parse(body) as unknown,
        worker.look,
        sqliteDateTime(new Date())
      )
      if (!write.ok && 'unreadable' in write) return json({ error: 'Left as it is.' }, 409)
      if (!write.ok) return json({ error: 'Check the fields.', fields: write.fields }, 400)
      worker.look = JSON.stringify(write.value)
      return json({ look: write.value })
    }
    return json([])
  }
}

const onPage = () => document.documentElement.getAttribute('data-theme')

/** A page load signed in as an account, nothing read yet, the device's own storage as it was. */
async function start(owner: string): Promise<void> {
  __resetAccountStateForTest()
  setAccountStateOwner(owner)
  setEntryQueueOwner(owner)
  theme.init()
  await followAccountTheme()
}

/** The app opened on trust: nothing answered who is signed in (App.tsx, offlineSignedIn). */
function startOffline(lastAccount: string): void {
  __resetAccountStateForTest()
  setAccountStateOwner(null)
  setEntryQueueOwner(lastAccount)
  theme.init()
}

/** Another browser of the same person: nothing stored there. */
function anotherBrowser(): void {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
}

beforeEach(() => {
  anotherBrowser()
  worker.look = null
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
  await themeSent()
  vi.unstubAllGlobals()
  __resetAccountStateForTest()
  setEntryQueueOwner(null)
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.removeAttribute('data-scheme')
})

describe('signed in, the theme chosen', () => {
  it('is on this device at once, and on the account', async () => {
    await start('account-5')
    chooseTheme('dusk')
    expect(onPage()).toBe('dusk')
    expect(themeChoice()).toBe('dusk')
    expect(localStorage.getItem(KEY)).toBe('dusk')
    await themeSent()
    expect(worker.look).toBe('{"theme":"dusk"}')
  })

  it('is in use on another browser from its next start', async () => {
    worker.look = '{"theme":"patina"}'
    await start('account-5')
    expect(onPage()).toBe('patina')
    expect(themeChoice()).toBe('patina')
    // The first paint of the start after this one reads it from the device.
    expect(localStorage.getItem(KEY)).toBe('patina')
    expect(worker.writes).toEqual([])
  })

  it('can be the way back to the device, on every browser', async () => {
    await start('account-5')
    chooseTheme('light')
    chooseTheme('device')
    await themeSent()
    expect(worker.look).toBe('{"theme":"device"}')
    expect(localStorage.getItem(KEY)).toBeNull()

    anotherBrowser()
    localStorage.setItem(KEY, 'light')
    await start('account-5')
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(onPage()).toBe('dark')
    expect(themeChoice()).toBe('device')
  })

  it("leaves a device's older choice as it is while the account has none, and sends nothing", async () => {
    localStorage.setItem(KEY, 'light')
    await start('account-5')
    expect(onPage()).toBe('light')
    expect(themeChoice()).toBe('light')
    expect(worker.writes).toEqual([])
    expect(worker.look).toBeNull()
  })

  it('is on the page, and reaches the account, when this device can keep nothing', async () => {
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
      chooseTheme('dusk')
      expect(onPage()).toBe('dusk')
      expect(themeChoice()).toBe('dusk')
      await vi.waitFor(() => {
        expect(worker.writes).toEqual(['{"theme":"dusk"}'])
      })
    } finally {
      vi.stubGlobal('localStorage', real)
    }
  })

  it('can be the way back to the device where the browser blocks storage altogether', async () => {
    await start('account-5')
    chooseTheme('dusk')
    const real = globalThis.localStorage
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    try {
      expect(() => {
        chooseTheme('device')
      }).not.toThrow()
      expect(themeChoice()).toBe('device')
      expect(onPage()).toBe('dark')
    } finally {
      vi.stubGlobal('localStorage', real)
    }
  })

  it('stores the last of several quick choices', async () => {
    await start('account-5')
    chooseTheme('dusk')
    chooseTheme('patina')
    chooseTheme('light')
    await themeSent()
    expect(worker.look).toBe('{"theme":"light"}')
    // One write at a time, so a late first one cannot land over the last.
    expect(worker.writes).toEqual(['{"theme":"dusk"}', '{"theme":"light"}'])
  })
})

describe('a choice that could not be sent', () => {
  it('is kept here, and sent at the next start instead of being undone', async () => {
    worker.look = '{"theme":"patina"}'
    await start('account-5')
    worker.failWrites = true
    chooseTheme('light')
    await themeSent()
    expect(onPage()).toBe('light')
    expect(worker.look).toBe('{"theme":"patina"}')

    worker.failWrites = false
    await start('account-5')
    await themeSent()
    expect(onPage()).toBe('light')
    expect(worker.look).toBe('{"theme":"light"}')

    // Sent once: the start after that takes the account's again.
    worker.look = '{"theme":"dusk"}'
    await start('account-5')
    expect(onPage()).toBe('dusk')
  })

  it('is never sent for another account', async () => {
    await start('account-5')
    worker.failWrites = true
    chooseTheme('light')
    await themeSent()
    worker.failWrites = false
    worker.writes.length = 0
    worker.look = '{"theme":"dusk"}'
    await start('account-6')
    await themeSent()
    expect(worker.writes).toEqual([])
    expect(onPage()).toBe('dusk')

    // Nor is the other person's sent for this one: it waited here as what it was.
    worker.look = '{"theme":"patina"}'
    await start('account-5')
    await themeSent()
    expect(onPage()).toBe('light')
    expect(worker.look).toBe('{"theme":"light"}')
  })

  it('waits for the account when nothing answered who is signed in', async () => {
    worker.look = '{"theme":"patina"}'
    await start('account-5')
    startOffline('account-5')
    chooseTheme('dusk')
    await themeSent()
    expect(onPage()).toBe('dusk')
    expect(worker.writes).toEqual([])

    await start('account-5')
    await themeSent()
    expect(onPage()).toBe('dusk')
    expect(worker.look).toBe('{"theme":"dusk"}')
  })
})

describe("a choice made while the account's state is on its way", () => {
  it('stands, also when it is on the account before the state is here', async () => {
    worker.look = '{"theme":"patina"}'
    localStorage.setItem(KEY, 'patina')
    let answer = () => {}
    worker.holdRead = new Promise((resolve) => {
      answer = resolve
    })
    const started = start('account-5')
    chooseTheme('dusk')
    await themeSent()
    expect(worker.look).toBe('{"theme":"dusk"}')
    answer()
    await started
    expect(onPage()).toBe('dusk')
    expect(themeChoice()).toBe('dusk')
    expect(localStorage.getItem(KEY)).toBe('dusk')
  })
})

describe('an account state that says nothing to go by', () => {
  it("leaves the page alone for a newer build's theme", async () => {
    localStorage.setItem(KEY, 'dusk')
    worker.look = '{"theme":"verdigris"}'
    await start('account-5')
    expect(onPage()).toBe('dusk')
    expect(localStorage.getItem(KEY)).toBe('dusk')
  })

  it('leaves the page alone when the row or the read is no good', async () => {
    localStorage.setItem(KEY, 'dusk')
    worker.look = 'not json'
    await start('account-5')
    expect(onPage()).toBe('dusk')
    worker.failReads = true
    await start('account-5')
    expect(onPage()).toBe('dusk')
  })
})

describe('local-first', () => {
  it('keeps the choice in this browser and asks no server', async () => {
    await start('local')
    chooseTheme('patina')
    await themeSent()
    expect(onPage()).toBe('patina')
    expect(localStorage.getItem(KEY)).toBe('patina')
    expect(worker.requests).toBe(0)
  })
})
