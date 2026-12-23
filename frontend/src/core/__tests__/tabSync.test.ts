/**
 * A write in one tab reaches the app's other tabs (core/tabSync.ts). The channel here is a fake:
 * what this tab posts is recorded, and another tab's message is handed to `onmessage`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openProfile } from '../apiProfileScope'
import {
  __resetDataVersionsForTest,
  asOneWrite,
  entityVersion,
  invalidateEntity,
  invalidateForRequest,
} from '../dataVersions'
import { startTabSync, stopTabSync, tabSyncOwner } from '../tabSync'
import type { TabChannel, TabChannelFactory, TabWriteMessage } from '../tabSync'

interface FakeChannel extends TabChannel {
  name: string
  posted: TabWriteMessage[]
  closed: boolean
  /** Another tab posts `data`. */
  hear: (data: unknown) => void
}

let opened: FakeChannel[] = []

const fakeChannels: TabChannelFactory = (name) => {
  const channel: FakeChannel = {
    name,
    posted: [],
    closed: false,
    onmessage: null,
    postMessage(message) {
      if (this.closed) throw new Error('closed')
      this.posted.push(message)
    },
    close() {
      this.closed = true
    },
    hear(data) {
      this.onmessage?.({ data } as MessageEvent)
    },
  }
  opened.push(channel)
  return channel
}

const message = (fields: Partial<TabWriteMessage> = {}): TabWriteMessage => ({
  kind: 'tc-write',
  owner: 'account-12',
  profileId: 1,
  tags: ['bills', 'transactions'],
  ...fields,
})

beforeEach(() => {
  __resetDataVersionsForTest()
  opened = []
  localStorage.setItem('currentProfileId', '1')
  localStorage.removeItem('selectedProfileIds')
})

afterEach(() => {
  stopTabSync()
  localStorage.removeItem('currentProfileId')
  localStorage.removeItem('selectedProfileIds')
})

describe('this tab announces its writes', () => {
  it('posts the entity names a write invalidates, with its owner and profile', () => {
    startTabSync('account-12', fakeChannels)
    expect(opened[0]?.name).toBe('tc-writes:account-12')
    invalidateForRequest('/api/bills/7', 'PUT', true)
    expect(opened[0]?.posted).toEqual([
      {
        kind: 'tc-write',
        owner: 'account-12',
        profileId: 1,
        profileIds: [1],
        tags: [
          'bills',
          'transactions',
          'dashboard',
          'analytics',
          'budgets',
          'reports',
          'accounts',
          'transfer-reviews',
          'people',
        ],
      },
    ])
  })

  it('posts nothing for a read, a refused write or a settings key nobody else reads', () => {
    startTabSync('account-12', fakeChannels)
    invalidateForRequest('/api/bills', 'GET', true)
    invalidateForRequest('/api/bills/7', 'PUT', false)
    invalidateForRequest('/api/settings', 'PUT', true, JSON.stringify({ achievements: '[]' }))
    expect(opened[0]?.posted).toEqual([])
  })

  it('posts one message for an action of several requests, when it ends', async () => {
    startTabSync('account-12', fakeChannels)
    await asOneWrite(async () => {
      invalidateForRequest('/api/tags', 'POST', true)
      invalidateForRequest('/api/categories/3', 'PUT', true)
      expect(opened[0]?.posted).toEqual([])
    })
    expect(opened[0]?.posted).toHaveLength(1)
    expect(opened[0]?.posted[0]?.tags).toEqual(
      expect.arrayContaining(['tags', 'categories', 'budgets'])
    )
  })

  it('names the profile the write landed on', () => {
    localStorage.setItem('currentProfileId', '4')
    startTabSync('local', fakeChannels)
    invalidateForRequest('/api/savings-goals/2', 'PUT', true)
    expect(opened[0]?.posted[0]).toMatchObject({ owner: 'local', profileId: 4 })
  })

  // A household view lists every selected profile's bills, and a change to one goes to the profile
  // that owns it (X-Profile-Id names it), not the active one. The other tabs hear that profile: a
  // tab that reads only the owner's profile must refresh, and one that reads only the active
  // profile has nothing to refresh.
  it("names the profile a change to another profile's row went to, not the active one", () => {
    localStorage.setItem('currentProfileId', '1')
    localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))
    startTabSync('account-12', fakeChannels)
    invalidateForRequest('/api/bills/7', 'PUT', true, '{"amount":44.5}', 2)
    expect(opened[0]?.posted[0]).toMatchObject({ profileId: 2, profileIds: [2] })
  })

  it('names every profile an action of several requests went to', async () => {
    startTabSync('account-12', fakeChannels)
    await asOneWrite(async () => {
      invalidateForRequest('/api/bills/7', 'PUT', true, undefined, 2)
      invalidateForRequest('/api/bills/9', 'PUT', true, undefined, 3)
    })
    expect(opened[0]?.posted).toHaveLength(1)
    expect(opened[0]?.posted[0]?.profileIds).toEqual([2, 3])
  })
})

describe("this tab follows the other tabs' writes", () => {
  it("bumps every entity another tab's write names", () => {
    startTabSync('account-12', fakeChannels)
    opened[0]?.hear(message())
    expect(entityVersion('bills')).toBe(1)
    expect(entityVersion('transactions')).toBe(1)
    expect(entityVersion('accounts')).toBe(0)
  })

  it('does not post back what it heard, so two tabs never echo', () => {
    startTabSync('account-12', fakeChannels)
    opened[0]?.hear(message())
    expect(opened[0]?.posted).toEqual([])
  })

  it("follows a write to the owner's profile it reads, though the writing tab had another active", () => {
    // This tab reads profile 2 alone; the other tab, with 1 active and 1 and 2 selected, changed a
    // bill of profile 2.
    localStorage.setItem('currentProfileId', '2')
    localStorage.setItem('selectedProfileIds', JSON.stringify([2]))
    startTabSync('account-12', fakeChannels)
    opened[0]?.hear(message({ profileId: 2, profileIds: [2], tags: ['bills'] }))
    expect(entityVersion('bills')).toBe(1)
    // A write that landed on profile 1 alone is not this tab's to follow.
    opened[0]?.hear(message({ profileId: 1, profileIds: [1], tags: ['bills'] }))
    expect(entityVersion('bills')).toBe(1)
    // Nor is one whose list is malformed.
    opened[0]?.hear({ ...message({ tags: ['bills'] }), profileIds: ['2'] })
    expect(entityVersion('bills')).toBe(1)
  })

  it('follows a write to any profile it reads, and ignores one it does not', () => {
    localStorage.setItem('selectedProfileIds', JSON.stringify([1, 3]))
    startTabSync('account-12', fakeChannels)
    opened[0]?.hear(message({ profileId: 3, tags: ['bills'] }))
    expect(entityVersion('bills')).toBe(1)
    opened[0]?.hear(message({ profileId: 5, tags: ['bills'] }))
    expect(entityVersion('bills')).toBe(1)
  })

  it('follows by the profiles this tab reads, not the ones the last switch in any tab stored', () => {
    // This tab has profile 2 open; another tab then opened profile 1, which localStorage keeps.
    openProfile(2, [2])
    localStorage.setItem('currentProfileId', '1')
    localStorage.setItem('selectedProfileIds', JSON.stringify([1]))
    startTabSync('account-12', fakeChannels)
    opened[0]?.hear(message({ profileId: 1, profileIds: [1], tags: ['bills'] }))
    expect(entityVersion('bills')).toBe(0)
    opened[0]?.hear(message({ profileId: 2, profileIds: [2], tags: ['bills'] }))
    expect(entityVersion('bills')).toBe(1)
  })

  it("follows a change to the owner's profile list whichever profile it landed on", () => {
    // Profile 2 deleted, restored under a new id or given a new base currency from a tab on
    // profile 5: this tab, on 2, reads its list again and moves off a profile that went.
    openProfile(2, [2])
    startTabSync('account-12', fakeChannels)
    opened[0]?.hear(message({ profileId: 5, profileIds: [5], tags: ['profiles', 'settings'] }))
    expect(entityVersion('profiles')).toBe(1)
    // What else the write changed is profile 5's.
    expect(entityVersion('settings')).toBe(0)
    opened[0]?.hear(message({ profileId: 5, profileIds: [5], tags: ['households'] }))
    expect(entityVersion('households')).toBe(1)
  })

  it("ignores another owner's write and anything that is not a write message", () => {
    startTabSync('account-12', fakeChannels)
    const channel = opened[0]
    channel?.hear(message({ owner: 'account-13' }))
    channel?.hear({ kind: 'something-else', tags: ['bills'] })
    channel?.hear(message({ tags: [1, 2] as unknown as string[] }))
    channel?.hear(null)
    expect(entityVersion('bills')).toBe(0)
  })
})

describe('sign-in, sign-out and browsers without BroadcastChannel', () => {
  it('signing out closes the channel: nothing is posted or followed', () => {
    startTabSync('account-12', fakeChannels)
    const channel = opened[0]
    startTabSync(null, fakeChannels)
    expect(channel?.closed).toBe(true)
    expect(tabSyncOwner()).toBeNull()
    invalidateForRequest('/api/bills/7', 'PUT', true)
    channel?.hear(message({ tags: ['loans'] }))
    expect(channel?.posted).toEqual([])
    expect(entityVersion('loans')).toBe(0)
  })

  it("another account signing in swaps to that account's channel", () => {
    startTabSync('account-12', fakeChannels)
    startTabSync('account-13', fakeChannels)
    expect(opened.map((c) => [c.name, c.closed])).toEqual([
      ['tc-writes:account-12', true],
      ['tc-writes:account-13', false],
    ])
    opened[1]?.hear(message({ owner: 'account-12' }))
    expect(entityVersion('bills')).toBe(0)
    opened[1]?.hear(message({ owner: 'account-13' }))
    expect(entityVersion('bills')).toBe(1)
  })

  it('keeps the open channel when the same owner starts again', () => {
    startTabSync('account-12', fakeChannels)
    startTabSync('account-12', fakeChannels)
    expect(opened).toHaveLength(1)
    expect(opened[0]?.closed).toBe(false)
  })

  it('without BroadcastChannel, writes still refresh this tab and nothing throws', () => {
    startTabSync('account-12', () => null)
    expect(tabSyncOwner()).toBeNull()
    invalidateForRequest('/api/bills/7', 'PUT', true)
    expect(entityVersion('bills')).toBe(1)
  })

  it('uses the browser channel when there is one, and none when there is not', () => {
    const real = globalThis.BroadcastChannel
    try {
      // @ts-expect-error: a browser without BroadcastChannel
      delete globalThis.BroadcastChannel
      startTabSync('account-12')
      expect(tabSyncOwner()).toBeNull()
    } finally {
      globalThis.BroadcastChannel = real
    }
  })

  it('a direct bump in this tab is not announced', () => {
    startTabSync('account-12', fakeChannels)
    invalidateEntity('loans')
    expect(opened[0]?.posted).toEqual([])
  })
})
