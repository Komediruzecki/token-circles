/**
 * createQuickEntryList: the list a quick entry offers belongs to the active profile, follows its
 * inputs while open, waits for the next open while closed, and never shows an answer that is not
 * the newest or not for the profile an entry would be filed under.
 *
 * The App-level behaviour, with the real orb and command bar in both storage modes, is in
 * src/__tests__/quickEntryOffersActiveProfile.test.tsx. These pin the loader's own rules.
 */
import { createEffect, createRoot, createSignal } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../apiError'
import { createQuickEntryList, quickEntrySave } from '../quickEntryLists'
import type { QuickEntryList, QuickEntryListOptions } from '../quickEntryLists'

interface Row {
  id: number
  name: string
  profile_id: number
  balance?: number
  starting_balance?: number
  currency?: string
  type?: string
}

const rows: Row[] = [
  { id: 1, name: 'Groceries', profile_id: 1 },
  { id: 2, name: 'Eating out', profile_id: 2 },
  { id: 3, name: 'Fuel', profile_id: 2 },
]

/** A read the test answers by hand, in any order. */
interface Pending {
  forProfile: number
  answer: (list?: Row[]) => void
  fail: () => void
  /** The read got no answer at all: offline, or the connection dropped on the way. */
  failNoAnswer: () => void
}

const flush = () => new Promise((r) => setTimeout(r, 0))

/** Every kept quick list in storage, sorted. (jsdom's storage lists no keys to Object.keys.) */
function keptLists(): string[] {
  const found: string[] = []
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i)
    if (key?.startsWith('tc-quick-lists:')) found.push(key)
  }
  return found.sort()
}

let pending: Pending[]
let dispose: () => void
let list: QuickEntryList<Row>
let setOpen: (v: boolean) => void
let setEnabled: (v: boolean) => void
let bump: () => void

function mount(keep?: QuickEntryListOptions<Row>['keep']) {
  createRoot((d) => {
    dispose = d
    const [open, so] = createSignal(false)
    const [enabled, se] = createSignal(true)
    const [version, setVersion] = createSignal(0)
    setOpen = so
    setEnabled = se
    bump = () => setVersion((v) => v + 1)
    list = createQuickEntryList<Row>({
      isOpen: open,
      enabled,
      keep,
      track: () => version(),
      read: () =>
        new Promise<Row[]>((resolve, reject) => {
          const forProfile = Number(localStorage.getItem('currentProfileId'))
          pending.push({
            forProfile,
            // The answer covers the household (both profiles), the way a household read does.
            answer: (answerRows = rows) => {
              resolve(answerRows)
            },
            fail: () => {
              reject(new Error('dropped'))
            },
            failNoAnswer: () => {
              reject(new ApiError(0, "You're offline. Reconnect and try again."))
            },
          })
        }),
    })
  })
}

const names = () => list.items().map((r) => r.name)

/** What a profile switch in the sidebar does: move currentProfileId, then bump. */
function switchTo(id: number) {
  localStorage.setItem('currentProfileId', String(id))
  bump()
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  pending = []
  mount()
})

afterEach(() => {
  dispose()
})

describe('createQuickEntryList', () => {
  it('reads nothing until a quick entry opens', () => {
    switchTo(2)
    bump()
    expect(pending).toHaveLength(0)
  })

  it('offers only the active profile’s rows from a household answer', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()

    expect(names()).toEqual(['Groceries'])
    expect(list.profileId()).toBe(1)
    expect(list.isCurrent()).toBe(true)
  })

  it('is loading, with nothing to offer, until the answer is in', async () => {
    setOpen(true)
    expect(list.status()).toBe('loading')
    expect(names()).toEqual([])

    pending[0].answer()
    await flush()
    expect(list.status()).toBe('ready')
  })

  it('after a switch while closed, reads on the next open and never shows the old rows', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()
    setOpen(false)

    switchTo(2)
    expect(pending).toHaveLength(1)
    setOpen(true)

    expect(pending).toHaveLength(2)
    expect(names()).toEqual([])
    expect(list.status()).toBe('loading')
    pending[1].answer()
    await flush()
    expect(names()).toEqual(['Eating out', 'Fuel'])
  })

  it('after a switch while open, reads at once and shows nothing of the old profile meanwhile', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()

    switchTo(2)

    expect(pending).toHaveLength(2)
    expect(names()).toEqual([])
    pending[1].answer()
    await flush()
    expect(names()).toEqual(['Eating out', 'Fuel'])
  })

  it('a write made elsewhere while closed is read on the next open, once', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()
    setOpen(false)

    bump()
    bump()
    expect(pending).toHaveLength(1)
    setOpen(true)
    expect(pending).toHaveLength(2)
  })

  it('opening again with nothing changed reads nothing', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()
    setOpen(false)
    setOpen(true)

    expect(pending).toHaveLength(1)
    expect(names()).toEqual(['Groceries'])
  })

  it('a write made elsewhere while open keeps the rows on screen until the new answer', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()

    bump()

    expect(pending).toHaveLength(2)
    expect(names()).toEqual(['Groceries'])
    expect(list.status()).toBe('ready')
    pending[1].answer([...rows, { id: 4, name: 'Pharmacy', profile_id: 1 }])
    await flush()
    expect(names()).toEqual(['Groceries', 'Pharmacy'])
  })

  it('keeps the newest answer when an older one arrives after it', async () => {
    setOpen(true)
    switchTo(2)
    switchTo(1)
    expect(pending.map((p) => p.forProfile)).toEqual([1, 2, 1])

    pending[2].answer()
    await flush()
    pending[1].answer()
    pending[0].answer([])
    await flush()

    expect(names()).toEqual(['Groceries'])
    expect(list.profileId()).toBe(1)
  })

  it('a failed read says so and offers nothing, rather than another profile’s rows', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()

    switchTo(2)
    pending[1].fail()
    await flush()

    expect(list.status()).toBe('error')
    expect(names()).toEqual([])

    list.reload()
    expect(list.status()).toBe('loading')
    pending[2].answer()
    await flush()
    expect(names()).toEqual(['Eating out', 'Fuel'])
  })

  it('a failed refresh of the open profile’s own rows keeps them, and reads again on the next open', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()

    bump()
    pending[1].fail()
    await flush()
    expect(names()).toEqual(['Groceries'])
    expect(list.status()).toBe('ready')

    setOpen(false)
    setOpen(true)
    expect(pending).toHaveLength(3)
  })

  // An entry made offline waits on the device (core/entryQueue.ts). The next one needs the lists:
  // the first one's save marked them out of date, and their read gets no answer.
  it('offers this profile’s rows from before when the read on opening gets no answer', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()
    setOpen(false)

    bump()
    setOpen(true)
    expect(pending).toHaveLength(2)
    pending[1].failNoAnswer()
    await flush()

    expect(names()).toEqual(['Groceries'])
    expect(list.status()).toBe('ready')
    expect(list.isCurrent()).toBe(true)
  })

  it('offers nothing of another profile when its read gets no answer', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()

    switchTo(2)
    pending[1].failNoAnswer()
    await flush()

    expect(list.status()).toBe('error')
    expect(names()).toEqual([])
  })

  it('is not current once another tab moves the active profile, and reads again on open', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()
    setOpen(false)

    // Another tab: currentProfileId moves, nothing in this tab bumps.
    localStorage.setItem('currentProfileId', '2')

    expect(list.isCurrent()).toBe(false)
    setOpen(true)
    expect(pending).toHaveLength(2)
    expect(pending[1].forProfile).toBe(2)
  })

  it('an answer for a profile that is no longer active is dropped and read again', async () => {
    setOpen(true)
    localStorage.setItem('currentProfileId', '2')
    pending[0].answer()
    await flush()

    expect(names()).toEqual([])
    expect(pending).toHaveLength(2)
    pending[1].answer()
    await flush()
    expect(names()).toEqual(['Eating out', 'Fuel'])
  })

  it('forgets everything, and drops answers on their way, when reads stop being allowed', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()
    bump()

    setEnabled(false)
    pending[1].answer()
    await flush()

    expect(names()).toEqual([])
    expect(list.profileId()).toBeNull()
    list.reload()
    expect(pending).toHaveLength(2)
  })

  it('reads nothing for a save that closes the entry, and once on the next open', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()

    await quickEntrySave(async () => {
      // The write's own bump, App's profile-version bump, then the entry closes.
      bump()
      bump()
      setOpen(false)
    })
    expect(pending).toHaveLength(1)

    setOpen(true)
    expect(pending).toHaveLength(2)
  })

  it('reads once when a save that keeps the entry open is over, keeping its rows meanwhile', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()

    await quickEntrySave(async () => {
      bump()
      bump()
      expect(pending).toHaveLength(1)
    })

    expect(pending).toHaveLength(2)
    expect(names()).toEqual(['Groceries'])
    expect(list.status()).toBe('ready')
  })

  it('reads nothing after a save that changed nothing', async () => {
    setOpen(true)
    pending[0].answer()
    await flush()

    await expect(
      quickEntrySave(async () => {
        throw new Error('Failed to save entry')
      })
    ).rejects.toThrow('Failed to save entry')

    expect(pending).toHaveLength(1)
  })
})

/**
 * An offline start has nothing in memory: the first read of each list gets no answer. The last
 * good read, kept on this device per account and profile, stands in, so a quick entry can still be
 * made, and waits with its key (core/entryQueue.ts). A category or account deleted since comes
 * back refused when the entry is sent, and the entry stays for a fix.
 */
describe('a list kept for an offline start', () => {
  const ACCOUNT = 'account-12'
  let owner: string | null
  const keep = (name: 'categories' | 'accounts' = 'categories') => ({
    list: name,
    owner: () => owner,
  })
  /** As after a reload: nothing in memory, storage as it was. */
  const reload = (name: 'categories' | 'accounts' = 'categories') => {
    dispose()
    pending = []
    mount(keep(name))
  }
  const kept = (name = 'categories', profile = 1, account = ACCOUNT) =>
    localStorage.getItem(`tc-quick-lists:${account}:${profile}:${name}`)

  beforeEach(() => {
    owner = ACCOUNT
    dispose()
    pending = []
    mount(keep())
  })

  it('is kept on every good read, and restored at an offline start, ready but out of date', async () => {
    setOpen(true)
    pending[0].answer()
    await vi.waitFor(() => {
      expect(kept()).not.toBeNull()
    })

    reload()
    setOpen(true)
    pending[0].failNoAnswer()
    await vi.waitFor(() => {
      expect(list.status()).toBe('ready')
    })
    expect(names()).toEqual(['Groceries'])
    expect(list.isCurrent()).toBe(true)

    // Out of date: the next open reads again.
    setOpen(false)
    setOpen(true)
    expect(pending).toHaveLength(2)
  })

  // iOS keeps navigator.onLine true for a while after the wifi drops, and a read then hangs: the
  // orb said "Loading your categories…" until the wifi came back (6.0.0).
  it('stands in at once while a read is on its way, and the answer replaces it', async () => {
    setOpen(true)
    pending[0].answer()
    await vi.waitFor(() => {
      expect(kept()).not.toBeNull()
    })

    reload()
    setOpen(true)
    // The read hangs; the device's copy is offered meanwhile.
    await vi.waitFor(() => {
      expect(list.status()).toBe('ready')
    })
    expect(names()).toEqual(['Groceries'])
    expect(list.isCurrent()).toBe(true)

    pending[0].answer([{ id: 1, name: 'Groceries and home', profile_id: 1 }])
    await flush()
    expect(names()).toEqual(['Groceries and home'])
  })

  it('stays on screen when the read it stood in for gets no answer, and is read again next open', async () => {
    setOpen(true)
    pending[0].answer()
    await vi.waitFor(() => {
      expect(kept()).not.toBeNull()
    })

    reload()
    setOpen(true)
    await vi.waitFor(() => {
      expect(list.status()).toBe('ready')
    })
    pending[0].failNoAnswer()
    await flush()
    await flush()
    expect(list.status()).toBe('ready')
    expect(names()).toEqual(['Groceries'])

    setOpen(false)
    setOpen(true)
    expect(pending).toHaveLength(2)
  })

  it('is not shown over an answer that came first', async () => {
    setOpen(true)
    pending[0].answer()
    await vi.waitFor(() => {
      expect(kept()).not.toBeNull()
    })

    reload()
    setOpen(true)
    // Answered in the same turn, before the chunk that holds the copy has.
    pending[0].answer([{ id: 1, name: 'Fresh', profile_id: 1 }])
    await flush()
    await flush()
    expect(names()).toEqual(['Fresh'])
  })

  it('is per profile: profile 2 at an offline start gets profile 2’s rows', async () => {
    switchTo(2)
    setOpen(true)
    pending[0].answer()
    await vi.waitFor(() => {
      expect(kept('categories', 2)).not.toBeNull()
    })

    reload()
    setOpen(true)
    pending[0].failNoAnswer()
    await vi.waitFor(() => {
      expect(list.status()).toBe('ready')
    })
    expect(names()).toEqual(['Eating out', 'Fuel'])
  })

  it('never shows another account’s copy', async () => {
    setOpen(true)
    pending[0].answer()
    await vi.waitFor(() => {
      expect(kept()).not.toBeNull()
    })

    owner = 'account-13'
    reload()
    setOpen(true)
    pending[0].failNoAnswer()
    await vi.waitFor(() => {
      expect(list.status()).toBe('error')
    })
    expect(names()).toEqual([])
  })

  // A sign-out while the read's copy is on its way to storage: the copy must not land after the
  // sign-out took the account's lists away.
  it('is not kept when the account signs out between the answer and the write', async () => {
    // Signed out in the turn after the answer is shown: after its account was read, before the
    // chunk that keeps it has answered.
    let signedOut = false
    createRoot(() => {
      createEffect(() => {
        if (list.status() !== 'ready' || signedOut) return
        signedOut = true
        queueMicrotask(() => {
          owner = null
          setEnabled(false)
        })
      })
    })
    setOpen(true)
    pending[0].answer()
    await flush()
    await flush()
    await new Promise((done) => setTimeout(done, 50))

    expect(signedOut).toBe(true)
    expect(keptLists()).toEqual([])
  })

  it('is neither kept nor read with no account to keep it for', async () => {
    owner = null
    setOpen(true)
    pending[0].answer()
    await flush()
    await flush()
    expect(keptLists()).toEqual([])
  })

  it('stands in only for no answer: a refused read still says it failed', async () => {
    setOpen(true)
    pending[0].answer()
    await vi.waitFor(() => {
      expect(kept()).not.toBeNull()
    })

    reload()
    setOpen(true)
    pending[0].fail()
    await vi.waitFor(() => {
      expect(list.status()).toBe('error')
    })
  })

  it('keeps no balances or amounts of an account, only what a quick entry offers', async () => {
    reload('accounts')
    setOpen(true)
    pending[0].answer([
      {
        id: 3,
        name: 'Current account',
        profile_id: 1,
        type: 'checking',
        currency: 'EUR',
        balance: 1234.56,
        starting_balance: 1000,
      },
    ])
    await vi.waitFor(() => {
      expect(kept('accounts')).not.toBeNull()
    })

    const stored = JSON.parse(kept('accounts') ?? 'null') as Array<Record<string, unknown>>
    expect(stored).toEqual([
      { id: 3, name: 'Current account', profile_id: 1, type: 'checking', currency: 'EUR' },
    ])
    expect(kept('accounts')).not.toContain('1234')
    expect(kept('accounts')).not.toContain('balance')
  })
})
