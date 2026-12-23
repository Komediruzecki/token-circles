/**
 * Activity lists the open profile's bills, budget alerts and imports, and nobody else's.
 *
 * It is a layer over any page, with one store behind it and the bell. After a switch of profile the
 * last one's bills stayed listed under the new name until the refresh was in, and a refresh that
 * failed emptied them into "All clear here.". Household invites are the account's: they stay.
 * Invented names and amounts.
 */
import { batch } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openProfile } from '../../../core/apiProfileScope'
import { bumpProfileVersion, setCurrentProfile } from '../../../core/appStore'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'
import type * as ApiModule from '../../../core/api'
import type * as Models from '../../../types/models'

const badges = vi.hoisted(() => ({ read: 'ready' as 'waiting' | 'failed' | 'ready', asked: 0 }))

vi.mock('../../../core/achievementsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AchievementsStoreModule>()
  return {
    ...actual,
    unlocks: () => [],
    snapshot: () => null,
    badgesRead: () => badges.read,
    refreshAchievements: () => {
      badges.asked++
      return Promise.resolve([])
    },
  }
})
const alerts = vi.hoisted(() => ({ read: () => Promise.resolve({ alerts: [] as unknown[] }) }))
vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiModule>()),
  apiHouseholdGet: () => alerts.read(),
}))

import { api } from '../../../core/api'
import ActivityPanel from '../ActivityPanel'
import {
  getActivityItems,
  missedBills,
  primeActivityBills,
  refreshActivityFeeds,
  resetActivityStore,
} from '../activityStore'

const TODAY = '2027-01-18'

function bill(id: number, name: string, profile: number): Models.Bill {
  return {
    id,
    name,
    amount: 40,
    due_date: '2027-01-20',
    next_due_date: '2027-01-20',
    category_id: null,
    recurring: true,
    last_paid_date: '2026-12-20',
    profile_id: profile,
    frequency: 'monthly',
    is_active: 1,
    type: 'bill',
  } as Models.Bill
}
const HOME = bill(1, 'Example internet', 1)
const CABIN = bill(2, 'Example cabin power', 2)

/** The bills listed, by name. */
const titles = () => getActivityItems(TODAY).map((item) => item.iconName)
const open = (id: number) => {
  batch(() => {
    openProfile(id, [id])
    setCurrentProfile({ id, name: `Profile ${id}`, created_at: '2026-01-01T00:00:00Z' } as never)
    bumpProfileVersion()
  })
}

/** A read that waits for `answer`, or fails. */
function held<T>() {
  let answer!: (value: T) => void
  let fail!: (why: Error) => void
  const promise = new Promise<T>((resolve, reject) => {
    answer = resolve
    fail = reject
  })
  return { promise, answer, fail }
}

let host: HTMLDivElement
let dispose: (() => void) | undefined
const at = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const show = () => {
  host = document.createElement('div')
  document.body.append(host)
  dispose = render(
    () => <ActivityPanel onClose={() => {}} onSelectFocus={() => {}} today={TODAY} />,
    host
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T10:00:00`) })
  localStorage.clear()
  localStorage.setItem('localCurrency', 'EUR')
  badges.read = 'ready'
  badges.asked = 0
  alerts.read = () => Promise.resolve({ alerts: [] })
  resetActivityStore()
  open(1)
  vi.spyOn(api, 'getBills').mockResolvedValue([HOME])
  vi.spyOn(api, 'getImportLogs').mockResolvedValue([])
})
afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  setCurrentProfile(null)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('after a switch of profile', () => {
  it("the last one's bills are not listed while the new one's are read", async () => {
    await refreshActivityFeeds()
    expect(titles()).toEqual(['Example internet'])

    const read = held<Models.Bill[]>()
    vi.spyOn(api, 'getBills').mockReturnValue(read.promise)
    open(2)
    expect(titles()).toEqual([])
    const refreshing = refreshActivityFeeds()
    show()
    expect(at('activity-loading')).not.toBeNull()
    expect(at('activity-empty')).toBeNull()

    read.answer([CABIN])
    await refreshing
    await vi.waitFor(() => {
      expect(at('activity-item-bill:2:2027-01-20')).not.toBeNull()
    })
    expect(titles()).toEqual(['Example cabin power'])
  })

  it('a refresh that fails says so, with Try again, and never "All clear here."', async () => {
    await refreshActivityFeeds()
    vi.spyOn(api, 'getBills').mockRejectedValue(new Error('no'))
    open(2)
    show()
    await vi.waitFor(() => {
      expect(at('activity-failed')?.textContent).toContain("Your activity didn't load.")
    })
    expect(at('activity-empty')).toBeNull()
    expect(titles()).toEqual([])

    vi.spyOn(api, 'getBills').mockResolvedValue([CABIN])
    at('activity-retry')!.click()
    await vi.waitFor(() => {
      expect(at('activity-item-bill:2:2027-01-20')).not.toBeNull()
    })
    expect(at('activity-failed')).toBeNull()
  })

  it("missed payments are the new profile's", async () => {
    const missed = {
      ...HOME,
      missed_payment: {
        state: 'missed',
        occurrence: '2027-01-10',
        misses: 1,
        since: '2026-12-10',
        imports: true,
      },
    } as unknown as Models.Bill
    primeActivityBills([missed])
    expect(missedBills().map((row) => row.name)).toEqual(['Example internet'])
    open(2)
    expect(missedBills()).toEqual([])
  })
})

describe('the open profile', () => {
  it('keeps what an earlier refresh read when a later one fails', async () => {
    await refreshActivityFeeds()
    vi.spyOn(api, 'getBills').mockRejectedValue(new Error('no'))
    // An entry saved from the +: the same profile, told again.
    bumpProfileVersion()
    await refreshActivityFeeds()
    expect(titles()).toEqual(['Example internet'])
    show()
    expect(at('activity-failed')).toBeNull()
  })

  it('lists what was read when a part of it could not be, and says that some is missing', async () => {
    alerts.read = () => Promise.reject(new Error('no'))
    show()
    await vi.waitFor(() => {
      expect(at('activity-failed')?.textContent).toContain("Some of your activity didn't load.")
    })
    expect(at('activity-item-bill:1:2027-01-20')).not.toBeNull()
  })

  it('is said to have nothing only once its badges are worked out as well', async () => {
    vi.spyOn(api, 'getBills').mockResolvedValue([])
    badges.read = 'waiting'
    show()
    await refreshActivityFeeds()
    expect(at('activity-loading')).not.toBeNull()
    dispose!()
    host.remove()

    badges.read = 'failed'
    show()
    await vi.waitFor(() => {
      expect(at('activity-failed')).not.toBeNull()
    })
    at('activity-retry')!.click()
    expect(badges.asked).toBe(1)
    dispose!()
    host.remove()

    badges.read = 'ready'
    show()
    expect(at('activity-empty')).not.toBeNull()
  })
})
