import { createMemo, createRoot } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import type * as AppStoreModule from '../appStore'

const calls: Record<string, unknown[]> = {}
/** The settings the page reads back: one object, merged by every write, like the real store. */
let settingsStore: Record<string, unknown> = {}
const env = { mode: 'serverless' as 'serverless' | 'self-hosted' }
vi.mock('../api', () => ({
  api: {
    getSettings: vi.fn(async () => ({ ...settingsStore })),
    updateSettings: vi.fn(async (data: Record<string, unknown>) => {
      calls.updated = [...(calls.updated ?? []), data]
      // The profile the write lands on in cloud mode: X-Profile-Id is read when the request is made.
      calls.writtenAs = [
        ...(calls.writtenAs ?? []),
        localStorage.getItem('currentProfileId') ?? '1',
      ]
      settingsStore = { ...settingsStore, ...data }
    }),
    getTransactions: vi.fn(async () => calls.transactions ?? []),
    getTransactionEssentials: vi.fn(async () => calls.transactions ?? []),
    getBudgets: vi.fn(async () => calls.budgets ?? []),
    getGoals: vi.fn(async () => calls.goals ?? []),
    getImportLogs: vi.fn(async () => calls.importLogs ?? []),
    getCategories: vi.fn(async () => calls.categories ?? [{ id: 1, name: 'Food' }]),
    getBills: vi.fn(async () => calls.bills ?? []),
    getLoans: vi.fn(async () => calls.loans ?? []),
    getAccounts: vi.fn(async () => calls.accounts ?? []),
    getLoan: vi.fn(async (id: number) =>
      (calls.loans as Array<{ id: number }>)?.find((l) => l.id === id)
    ),
  },
  // The setup wizard's store keeps its decision through these (onboardingStore.ts).
  apiGet: vi.fn(async () => ({})),
  apiPut: vi.fn(async () => ({})),
  errorStatus: (e: unknown) => (e as { status?: number }).status,
}))
const toasts: string[] = []
/** The channelled toasts on screen: a toast on a channel replaces the one before it there. */
const onScreen: { message: string; channel?: string }[] = []
/** Whether a sheet is open, behind which a message that can wait waits. */
let sheetIsOpen = false
vi.mock('../toastStore', () => ({
  addToast: vi.fn((m: string, _type?: string, opts?: { channel?: string }) => {
    toasts.push(m)
    if (!opts?.channel) return
    for (let i = onScreen.length - 1; i >= 0; i--) {
      if (onScreen[i].channel === opts.channel) onScreen.splice(i, 1)
    }
    onScreen.push({ message: m, channel: opts.channel })
  }),
  hasToastOnChannel: (channel: string) =>
    !sheetIsOpen && onScreen.some((t) => t.channel === channel),
  waitsForSheet: (channel: string) => sheetIsOpen && onScreen.some((t) => t.channel === channel),
  removeToastsByChannel: (channel: string) => {
    for (let i = onScreen.length - 1; i >= 0; i--) {
      if (onScreen[i].channel === channel) onScreen.splice(i, 1)
    }
  },
}))
vi.mock('../storage/storageFactory', () => ({ getStorageMode: () => env.mode }))
vi.mock('../appStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AppStoreModule>()
  return { ...actual, setPage: vi.fn() }
})

import { sayBadges } from '../achievements/badgeNews'
import { parseRecords } from '../achievements/records'
import {
  badgesRead,
  dismissAdvice,
  dismissedAdvice,
  evaluationFailure,
  followReads,
  forgetSoon,
  refreshAchievements,
  restoreAdvice,
  snapshot,
  streak,
  unlocks,
} from '../achievementsStore'
import { api } from '../api'
import { ApiError } from '../apiError'
import { bumpProfileVersion, setCurrentProfile, setProfiles } from '../appStore'
import { invalidateAllEntities, invalidateEntity } from '../dataVersions'
import { DEMO_PROFILE_NAME } from '../demoMode'
import { openLanguage } from '../language'
import {
  completeOnboarding,
  onboardingOpen,
  skipOnboarding,
  startOnboarding,
} from '../onboardingStore'
import { addToast } from '../toastStore'

/** The mocked client's members as plain mocks, to hold, count and re-stub. */
const apiMock = api as unknown as Record<
  'getSettings' | 'updateSettings' | 'getLoans' | 'getLoan' | 'getAccounts' | 'getBudgets',
  Mock
>

const month = (m: string) =>
  [3, 4, 5].map((d) => ({ date: `${m}-0${d}`, type: 'expense', amount: 10, category_id: 1 }))
const thisMonth = new Date().toISOString().slice(0, 7)
const monthsAgo = (n: number): string => {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - n)
  return d.toISOString().slice(0, 7)
}

/** The key the active profile's record lives under, in the mode under test. */
const key = () =>
  env.mode === 'serverless'
    ? `achievements:${localStorage.getItem('currentProfileId') ?? '1'}`
    : 'achievements'
/** Seed the active profile's stored record. */
const seed = (record: string) => {
  settingsStore[key()] = record
}
/** The active profile's record as the nth write saved it. */
const saved = (n: number) =>
  JSON.parse((calls.updated![n] as Record<string, string>)[key()]) as {
    unlocks: unknown[]
    dismissedAdvice: string[]
  }

beforeEach(() => {
  vi.clearAllMocks()
  for (const k of Object.keys(calls)) delete calls[k]
  toasts.length = 0
  onScreen.length = 0
  settingsStore = {}
  env.mode = 'serverless'
  setCurrentProfile(null)
  localStorage.clear()
})

describe('achievementsStore.refreshAchievements', () => {
  it('first run on a history persists the backfill and toasts once as a summary', async () => {
    calls.transactions = [...month(monthsAgo(2)), ...month(monthsAgo(1)), ...month(thisMonth)]
    const newly = await refreshAchievements()
    expect(newly.map((n) => n.id)).toEqual([
      'first-entry',
      'named-everything',
      'one-month',
      'a-quarter',
    ])
    expect(unlocks().length).toBe(4)
    expect(streak()).toBe(3)
    expect(saved(0).unlocks).toHaveLength(4)
    expect(toasts).toHaveLength(1)
    expect(toasts[0]).toMatch(/4 badges/)
  })

  it('a later single unlock toasts by name and keeps what is stored', async () => {
    seed(
      JSON.stringify({
        v: 1,
        unlocks: [
          { id: 'first-entry', earnedOn: '2026-07-01', unlockedAt: '2026-08-01T00:00:00.000Z' },
          {
            id: 'named-everything',
            earnedOn: '2026-07-01',
            unlockedAt: '2026-08-01T00:00:00.000Z',
          },
        ],
      })
    )
    calls.transactions = month(thisMonth)
    const newly = await refreshAchievements()
    expect(newly.map((n) => n.id)).toEqual(['one-month'])
    expect(unlocks().map((u) => u.id)).toEqual(['first-entry', 'named-everything', 'one-month'])
    expect(toasts).toEqual(['Badge unlocked: One month.'])
  })

  it('reads what the badges count of each entry, not the whole list', async () => {
    // The whole list is every field of every entry, about 770 bytes each, and the badges read
    // again after every write: 7.7 MB at 10,000 entries.
    const { api } = await import('../api')
    const { refreshAchievements } = await import('../achievementsStore')
    const essentials = vi.spyOn(api, 'getTransactionEssentials')
    const everything = vi.spyOn(api, 'getTransactions')
    const before = { essentials: essentials.mock.calls.length, all: everything.mock.calls.length }
    await refreshAchievements()
    expect(essentials.mock.calls.length).toBeGreaterThan(before.essentials)
    expect(everything.mock.calls.length).toBe(before.all)
  })

  it('keeps the loaded arrays in a snapshot, so the page needs no second fetch', async () => {
    calls.transactions = month(thisMonth)
    await refreshAchievements()
    expect(snapshot()!.transactions).toHaveLength(3)
    expect(snapshot()!.categories).toEqual([{ id: 1, name: 'Food' }])
    expect(snapshot()!.evaluation.streak).toBe(1)
    expect(snapshot()!.today).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  // Getting started reads the scan with the charges that pay a bill (orientation.ts). They load
  // on demand (features/billLinks.ts), out of the entry chunk, and a failed read is none.
  it('keeps the charges that pay a bill in the snapshot, and none when they cannot be read', async () => {
    const { apiGet } = await import('../api')
    const get = vi.mocked(apiGet)
    get.mockImplementation(async (url: string) =>
      url === '/api/bills/linked-transactions'
        ? { links: [{ bill_id: 3, transaction_id: 74 }] }
        : {}
    )
    calls.transactions = month(thisMonth)
    await refreshAchievements()
    expect(snapshot()!.billLinks).toEqual(new Map([[74, 3]]))

    get.mockImplementation(async (url: string) => {
      if (url === '/api/bills/linked-transactions') throw new Error('offline')
      return {}
    })
    await refreshAchievements()
    expect(snapshot()!.billLinks).toEqual(new Map())
    get.mockImplementation(async () => ({}))
  })

  it('hands the categories to the badges, so money lent to a friend is not spending', async () => {
    // Each month keeps 800 of its pay, and lends a friend 1,500 under a loan category.
    const lending = (m: string) => [
      { date: `${m}-01`, type: 'income', amount: 2000, category_id: 9 },
      { date: `${m}-05`, type: 'expense', amount: 1200, category_id: 1 },
      { date: `${m}-20`, type: 'expense', amount: 1500, category_id: 20 },
    ]
    calls.categories = [
      { id: 1, name: 'Food', exclude_from_totals: 0, holds_loans: 0 },
      { id: 9, name: 'Salary', exclude_from_totals: 0, holds_loans: 0 },
      { id: 20, name: 'Lent out', exclude_from_totals: 1, holds_loans: 1 },
    ]
    calls.transactions = [monthsAgo(3), monthsAgo(2), monthsAgo(1)].flatMap(lending)
    await refreshAchievements()
    expect(unlocks().map((u) => u.id)).toContain('saver-x3')
  })

  it('dates the snapshot with the person’s today, not the UTC one', async () => {
    // 00:30 on 8 October in Zagreb; UTC is still on the 7th.
    const hostZone = process.env.TZ
    process.env.TZ = 'Europe/Zagreb'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-07T22:30:00Z'))
    try {
      await refreshAchievements()
      expect(snapshot()!.today).toBe('2026-10-08')
    } finally {
      vi.useRealTimers()
      if (hostZone === undefined) delete process.env.TZ
      else process.env.TZ = hostZone
    }
  })

  it('persists a dismissed advice id beside the unlocks, not in a key of its own', async () => {
    calls.transactions = month(thisMonth)
    await refreshAchievements()
    await dismissAdvice(`uncategorised:${thisMonth}`)
    const last = saved(calls.updated!.length - 1)
    expect(last.dismissedAdvice).toEqual([`uncategorised:${thisMonth}`])
    expect(last.unlocks.length).toBeGreaterThan(0)
    expect(dismissedAdvice()).toEqual([`uncategorised:${thisMonth}`])
  })

  it('nothing new means no write and no toast', async () => {
    seed(
      JSON.stringify({
        v: 1,
        unlocks: [
          { id: 'first-entry', earnedOn: '2026-09-01', unlockedAt: '2026-09-01T00:00:00.000Z' },
        ],
      })
    )
    calls.transactions = [{ date: `${thisMonth}-03`, type: 'expense', amount: 10, category_id: 1 }]
    expect(await refreshAchievements()).toEqual([])
    expect(calls.updated).toBeUndefined()
    expect(toasts).toHaveLength(0)
  })
})

describe('badges are per profile', () => {
  // The view that caused it: profile 2 is active, and profile 3 is ticked into the household in
  // Settings. Every list read below returns both profiles' rows, as the household reads do.
  const householdOfTwoAndThree = () => {
    localStorage.setItem('currentProfileId', '2')
    localStorage.setItem('selectedProfileIds', JSON.stringify([2, 3]))
  }
  const budget = (profile_id: number) => ({
    profile_id,
    category_id: 1,
    amount: 100,
    period: 'monthly',
    start_date: `${thisMonth}-01`,
    end_date: null,
    created_at: `${thisMonth}-02`,
  })
  const goal = (profile_id: number) => ({
    profile_id,
    name: 'Trip',
    target_amount: 1000,
    current_amount: 10,
    deadline: null,
    created_at: `${thisMonth}-02`,
  })
  const transactionsOf = (profile_id: number) => month(thisMonth).map((t) => ({ ...t, profile_id }))

  it("does not earn the active profile another profile's badges", async () => {
    householdOfTwoAndThree()
    calls.transactions = transactionsOf(3)
    calls.budgets = [budget(3)]
    calls.goals = [goal(3)]

    expect(await refreshAchievements()).toEqual([])
    expect(unlocks()).toEqual([])
    expect(toasts).toEqual([])
    expect(calls.updated).toBeUndefined()
  })

  it("still earns from the active profile's own rows in the same view", async () => {
    householdOfTwoAndThree()
    calls.budgets = [budget(3), budget(2)]
    calls.goals = [goal(3)]

    const newly = (await refreshAchievements()).map((n) => n.id)

    expect(newly).toContain('first-budget')
    expect(newly).not.toContain('goal-in-sight')
  })

  it('counts only the active profile in the progress snapshot too', async () => {
    householdOfTwoAndThree()
    calls.transactions = [...transactionsOf(2), ...transactionsOf(3)]

    await refreshAchievements()

    expect(snapshot()!.transactions).toHaveLength(3)
  })

  it('in local-first mode, each profile keeps a record of its own', async () => {
    // The browser settings store has one row per key for the whole device, so a shared key would
    // show profile 2's badges on profile 3.
    householdOfTwoAndThree()
    calls.budgets = [budget(2)]
    await refreshAchievements()
    expect(parseRecords(settingsStore['achievements:2']).map((r) => r.id)).toContain('first-budget')

    localStorage.setItem('currentProfileId', '3')
    await refreshAchievements()

    expect(unlocks()).toEqual([])
    expect(settingsStore['achievements:3']).toBeUndefined()
  })

  it('adopts a record saved before badges were per profile, once', async () => {
    settingsStore.achievements = JSON.stringify({
      v: 1,
      unlocks: [
        { id: 'first-entry', earnedOn: '2026-07-01', unlockedAt: '2026-08-01T00:00:00.000Z' },
      ],
    })
    localStorage.setItem('currentProfileId', '2')

    expect(await refreshAchievements()).toEqual([])
    expect(unlocks().map((u) => u.id)).toEqual(['first-entry'])
    expect(parseRecords(settingsStore['achievements:2']).map((r) => r.id)).toEqual(['first-entry'])
    // Emptied, so the next profile to open does not inherit it as well.
    expect(settingsStore.achievements).toBe('')
    expect(toasts).toEqual([])

    localStorage.setItem('currentProfileId', '3')
    await refreshAchievements()

    expect(unlocks()).toEqual([])
  })

  it('in cloud mode keeps the plain key, because the server stores settings per profile', async () => {
    env.mode = 'self-hosted'
    householdOfTwoAndThree()
    calls.budgets = [budget(2)]

    await refreshAchievements()

    expect(Object.keys(calls.updated![0] as object)).toEqual(['achievements'])
  })

  it("counts the active profile's loan, and does not fetch or count another profile's", async () => {
    householdOfTwoAndThree()
    // Paid off long ago, so it earns "debt free" for whoever it is counted for.
    const paidOff = (id: number, profile_id: number) => ({
      id,
      profile_id,
      principal: 12000,
      interest_rate: 5,
      start_date: '2020-01-01',
      term_months: 24,
      rate_periods: [{ rate: 5, start_month: 1, end_month: null }],
      prepayments: [],
    })
    calls.loans = [paidOff(7, 3)]

    await refreshAchievements()

    expect(apiMock.getLoan).not.toHaveBeenCalled()
    expect(unlocks().map((u) => u.id)).not.toContain('debt-free')

    calls.loans = [paidOff(7, 3), paidOff(8, 2)]
    await refreshAchievements()

    expect(apiMock.getLoan).toHaveBeenCalledTimes(1)
    expect(apiMock.getLoan).toHaveBeenCalledWith(8, { expectedStatuses: [404] })
    expect(unlocks().map((u) => u.id)).toContain('debt-free')
  })

  it("hands each loan's own rate to the badge, for the months no rate period covers", async () => {
    householdOfTwoAndThree()
    // 12,000 at 24 % over 60 months, no rate periods, 6,000 extra in month 6: paid off 24 months
    // after the first payment at its own rate. Charged 0 %, which is what leaving the rate out
    // did, it runs 29. Started 25 months ago, it was paid off last month, or 4 months from now.
    calls.loans = [
      {
        id: 9,
        profile_id: 2,
        principal: 12000,
        interest_rate: 24,
        start_date: `${monthsAgo(25)}-01`,
        term_months: 60,
        rate_periods: [],
        prepayments: [{ month: 6, amount: 6000 }],
      },
    ]

    await refreshAchievements()

    expect(unlocks().find((u) => u.id === 'debt-free')?.earnedOn).toBe(`${monthsAgo(1)}-01`)
  })

  it("does not count another profile's imports", async () => {
    householdOfTwoAndThree()
    calls.importLogs = [{ id: 1, profile_id: 3, created_at: `${thisMonth}-02T10:00:00Z` }]

    await refreshAchievements()

    expect(unlocks().map((u) => u.id)).not.toContain('first-import')
  })

  it('keeps only the active profile in the categories and bills the progress page reads', async () => {
    householdOfTwoAndThree()
    calls.categories = [
      { id: 1, name: 'Food', profile_id: 2 },
      { id: 2, name: 'Rent', profile_id: 3 },
    ]
    calls.bills = [
      { name: 'Power', amount: 40, profile_id: 2 },
      { name: 'Water', amount: 20, profile_id: 3 },
    ]

    await refreshAchievements()

    expect(snapshot()!.categories.map((c) => c.name)).toEqual(['Food'])
    expect(snapshot()!.bills.map((b) => b.name)).toEqual(['Power'])
  })

  it("keeps only the active profile's accounts, for Getting started's cushion", async () => {
    householdOfTwoAndThree()
    calls.accounts = [
      { id: 1, name: 'Savings', type: 'savings', balance: 900, profile_id: 2 },
      { id: 2, name: 'Theirs', type: 'savings', balance: 5000, profile_id: 3 },
    ]

    await refreshAchievements()

    expect(snapshot()!.accounts!.map((a) => a.name)).toEqual(['Savings'])
  })

  it('works the badges out when the accounts cannot be read, and holds them as unknown', async () => {
    apiMock.getAccounts.mockRejectedValueOnce(new Error('offline'))
    calls.transactions = month(thisMonth)

    await refreshAchievements()

    expect(snapshot()!.accounts).toBeNull()
    expect(unlocks().map((u) => u.id)).toContain('first-entry')
  })

  it('restores dismissed advice under the per-profile key', async () => {
    householdOfTwoAndThree()
    calls.budgets = [budget(2)]
    await refreshAchievements()
    await dismissAdvice('some-card')
    await restoreAdvice()

    const last = calls.updated![calls.updated!.length - 1] as Record<string, string>
    expect(Object.keys(last)).toEqual(['achievements:2'])
    expect(JSON.parse(last['achievements:2']).dismissedAdvice).toEqual([])
  })

  it('does not adopt the old record for a profile that already has its own', async () => {
    settingsStore.achievements = JSON.stringify({
      v: 1,
      unlocks: [
        { id: 'first-entry', earnedOn: '2026-07-01', unlockedAt: '2026-08-01T00:00:00.000Z' },
      ],
    })
    settingsStore['achievements:2'] = JSON.stringify({ v: 1, unlocks: [] })
    localStorage.setItem('currentProfileId', '2')

    await refreshAchievements()

    expect(unlocks()).toEqual([])
    expect(calls.updated).toBeUndefined()
  })
})

/**
 * Hold the next settings read until `release` is called: the evaluation's lists are read
 * meanwhile, and a switch or a write can land mid-run.
 */
const holdSettings = () => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  apiMock.getSettings.mockImplementationOnce(async () => {
    await gate
    return { ...settingsStore }
  })
  return release
}

describe('a profile switch while an evaluation is running', () => {
  const ownBudget = {
    profile_id: 2,
    category_id: 1,
    amount: 100,
    period: 'monthly',
    start_date: `${thisMonth}-01`,
    end_date: null,
    created_at: `${thisMonth}-02`,
  }

  it("does not save the old profile's badges on the new one, or announce them there", async () => {
    // Cloud mode: the plain key, and the write goes to whichever profile is active when it is sent.
    env.mode = 'self-hosted'
    localStorage.setItem('currentProfileId', '2')
    calls.budgets = [ownBudget]
    const release = holdSettings()

    const running = refreshAchievements()
    localStorage.setItem('currentProfileId', '3')
    release()
    await running

    expect(calls.writtenAs ?? []).not.toContain('3')
    expect(toasts).toEqual([])
    expect(unlocks().map((u) => u.id)).not.toContain('first-budget')
  })

  it('evaluates the new profile instead of handing it the old run', async () => {
    localStorage.setItem('currentProfileId', '2')
    calls.budgets = [ownBudget]
    const release = holdSettings()

    const old = refreshAchievements()
    localStorage.setItem('currentProfileId', '3')
    const fresh = refreshAchievements()
    release()
    await Promise.all([old, fresh])

    expect(fresh).not.toBe(old)
    expect(apiMock.getSettings).toHaveBeenCalledTimes(2)
    expect(snapshot()!.budgets).toEqual([])
  })

  it("does not file the old profile's badges under the new one when advice is dismissed", async () => {
    env.mode = 'self-hosted'
    localStorage.setItem('currentProfileId', '2')
    calls.budgets = [ownBudget]
    await refreshAchievements()
    expect(unlocks().length).toBeGreaterThan(0)
    const writes = calls.updated!.length

    // Switched, and the new profile's evaluation has not finished yet.
    localStorage.setItem('currentProfileId', '3')
    await dismissAdvice('some-card')
    await restoreAdvice()

    expect(calls.updated!.length).toBe(writes)
  })

  it('keeps what the old profile earned, but does not announce it once the switch has happened', async () => {
    localStorage.setItem('currentProfileId', '2')
    calls.budgets = [ownBudget]
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    apiMock.updateSettings.mockImplementationOnce(async (data) => {
      await gate
      settingsStore = { ...settingsStore, ...data }
    })

    const running = refreshAchievements()
    // The switch lands while the record is being saved.
    await vi.waitFor(() => {
      expect(apiMock.updateSettings).toHaveBeenCalled()
    })
    localStorage.setItem('currentProfileId', '3')
    release()
    await running

    expect(parseRecords(settingsStore['achievements:2']).map((r) => r.id)).toContain('first-budget')
    expect(toasts).toEqual([])
  })
})

/**
 * The badges, the streak and the waved-off advice on screen after a switch stayed the last
 * profile's until the new one's evaluation was in, and for good when that failed.
 */
describe('after a profile switch', () => {
  const open = (id: string) => {
    localStorage.setItem('currentProfileId', id)
    bumpProfileVersion()
  }
  const shown = () => ({
    badges: unlocks().length,
    streak: streak(),
    snapshot: snapshot() !== null,
    advice: dismissedAdvice(),
    read: badgesRead(),
  })

  it("shows nothing until the new profile's evaluation is in, and says so when it fails", async () => {
    localStorage.setItem('currentProfileId', '2')
    calls.transactions = [...month(monthsAgo(2)), ...month(monthsAgo(1)), ...month(thisMonth)]
    await refreshAchievements()
    await dismissAdvice('some-card')
    const first = shown()
    expect(first).toMatchObject({ snapshot: true, advice: ['some-card'], read: 'ready' })
    expect(first.badges).toBeGreaterThan(0)
    expect(first.streak).toBeGreaterThan(0)

    open('3')
    const nothing = { badges: 0, streak: 0, snapshot: false, advice: [] }
    expect(shown()).toEqual({ ...nothing, read: 'waiting' })

    apiMock.getSettings.mockRejectedValueOnce(
      new ApiError(500, 'Something went wrong on our side.')
    )
    await expect(refreshAchievements()).rejects.toThrow()
    expect(shown()).toEqual({ ...nothing, read: 'failed' })

    // Back again: what was worked out for the first profile is still its own.
    open('2')
    expect(shown()).toEqual(first)
  })

  it('follows a switch in a memo', () => {
    localStorage.setItem('currentProfileId', '2')
    return createRoot(async (dispose) => {
      const count = createMemo(() => unlocks().length)
      calls.transactions = month(thisMonth)
      await refreshAchievements()
      expect(count()).toBeGreaterThan(0)
      open('3')
      expect(count()).toBe(0)
      dispose()
    })
  })
})

/**
 * A write that lands while an evaluation runs, after the evaluation has read its lists. The ask
 * it sets off (AchievementsHost, 1.2 s after the write) used to be handed the running evaluation,
 * whose lists predate the write, and nothing evaluated again: a badge the write earned waited for
 * the next write, and Getting started kept the account list from before a second account was
 * added.
 */
describe('a refresh asked for while an evaluation is running', () => {
  const account = (id: number, name: string) => ({
    id,
    name,
    type: 'savings',
    balance: 1000,
    profile_id: 1,
  })

  const firstBudget = {
    profile_id: 1,
    category_id: 1,
    amount: 100,
    period: 'monthly',
    start_date: `${thisMonth}-01`,
    end_date: null,
    created_at: `${thisMonth}-02`,
  }

  it('evaluates once more when the running one ends, so the snapshot holds the new account', async () => {
    localStorage.setItem('currentProfileId', '1')
    calls.accounts = [account(1, 'Rainy day')]
    const release = holdSettings()
    const running = refreshAchievements()
    expect(apiMock.getAccounts).toHaveBeenCalledTimes(1)

    // POST /api/accounts lands after the running evaluation read the accounts.
    calls.accounts = [account(1, 'Rainy day'), account(2, 'Holiday')]
    const asked = refreshAchievements()
    release()
    await Promise.all([running, asked])

    expect(snapshot()!.accounts!.map((a) => a.name)).toEqual(['Rainy day', 'Holiday'])
    expect(apiMock.getAccounts).toHaveBeenCalledTimes(2)
  })

  it('evaluates once more when the running one ends, so the badge the write earned is there', async () => {
    localStorage.setItem('currentProfileId', '1')
    const release = holdSettings()
    const running = refreshAchievements()
    expect(apiMock.getBudgets).toHaveBeenCalledTimes(1)

    // POST /api/budgets lands after the running evaluation read the budgets.
    calls.budgets = [firstBudget]
    const asked = refreshAchievements()
    release()
    await Promise.all([running, asked])

    expect(unlocks().map((u) => u.id)).toContain('first-budget')
    expect(snapshot()!.budgets).toHaveLength(1)
    expect(apiMock.getBudgets).toHaveBeenCalledTimes(2)
  })

  it('folds several asks into one more evaluation, and stops there', async () => {
    localStorage.setItem('currentProfileId', '1')
    const release = holdSettings()
    const running = refreshAchievements()
    const asks = [refreshAchievements(), refreshAchievements(), refreshAchievements()]
    expect(asks[1]).toBe(asks[0])
    expect(asks[2]).toBe(asks[0])
    release()
    await Promise.all([running, ...asks])
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(apiMock.getSettings).toHaveBeenCalledTimes(2)
  })

  it('does not evaluate the old profile again after a switch', async () => {
    localStorage.setItem('currentProfileId', '2')
    const release = holdSettings()
    const running = refreshAchievements()
    const asked = refreshAchievements()
    localStorage.setItem('currentProfileId', '3')
    release()
    await Promise.all([running, asked])
    await new Promise((resolve) => setTimeout(resolve, 20))

    // Profile 2's run only: the switch's own refresh evaluates profile 3.
    expect(apiMock.getSettings).toHaveBeenCalledTimes(1)
    expect(await asked).toEqual([])
  })

  it('starts no further evaluation when nothing asked during the run', async () => {
    localStorage.setItem('currentProfileId', '1')
    await refreshAchievements()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(apiMock.getSettings).toHaveBeenCalledTimes(1)
  })
})

describe('an evaluation that fails', () => {
  const profile = (id: number) => {
    localStorage.setItem('currentProfileId', String(id))
    setCurrentProfile({
      id,
      name: `P${id}`,
      is_default: 0,
      currency: 'EUR',
      role: 'owner',
    } as never)
  }
  const refused = () => new ApiError(500, 'Something went wrong on our side.', {})

  it('says why while nothing is worked out, and clears once one comes through', async () => {
    profile(41)
    apiMock.getSettings.mockRejectedValueOnce(refused())
    await expect(refreshAchievements()).rejects.toThrow()
    expect(evaluationFailure()).toBe('Something went wrong on our side.')
    await refreshAchievements()
    expect(evaluationFailure()).toBeNull()
    expect(snapshot()?.profileId).toBe(41)
  })

  it('keeps what is on screen when a later one fails', async () => {
    profile(42)
    await refreshAchievements()
    apiMock.getSettings.mockRejectedValueOnce(refused())
    await expect(refreshAchievements()).rejects.toThrow()
    expect(evaluationFailure()).toBeNull()
    expect(snapshot()?.profileId).toBe(42)
  })

  it('keeps an error of the code to itself', async () => {
    profile(43)
    apiMock.getSettings.mockRejectedValueOnce(new TypeError('x is undefined'))
    await expect(refreshAchievements()).rejects.toThrow()
    expect(evaluationFailure()).toBe("Couldn't load your numbers.")
    // Said when it is read, so it follows a language picked since.
    await openLanguage('en-XA')
    expect(evaluationFailure()).toMatch(/^⟦.*⟧$/)
    await openLanguage('en')
  })

  it('counts no household free of debt because its loans could not be read', async () => {
    profile(46)
    calls.loans = [{ id: 9, profile_id: 46, name: 'Car' }]
    apiMock.getLoans.mockRejectedValueOnce(refused())
    await expect(refreshAchievements()).rejects.toThrow()
    expect(evaluationFailure()).toBe('Something went wrong on our side.')
    // Listed, and then not read.
    apiMock.getLoan.mockRejectedValueOnce(refused())
    await expect(refreshAchievements()).rejects.toThrow()
    expect(snapshot()?.profileId).not.toBe(46)
    calls.loans = []
  })

  it('is not said of another profile', async () => {
    profile(44)
    apiMock.getSettings.mockRejectedValueOnce(refused())
    await expect(refreshAchievements()).rejects.toThrow()
    profile(45)
    expect(evaluationFailure()).toBeNull()
  })
})

describe('what an evaluation read has changed elsewhere', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => {
    forgetSoon()
    vi.useRealTimers()
  })
  /** How many evaluations ran: each reads the settings once. */
  const runs = () => apiMock.getSettings.mock.calls.length

  it('evaluates again a moment after another tab wrote, and once for several writes', async () => {
    await refreshAchievements()
    followReads()
    await vi.advanceTimersByTimeAsync(5000)
    expect(runs()).toBe(1)
    invalidateEntity('transactions')
    followReads()
    await vi.advanceTimersByTimeAsync(600)
    invalidateEntity('accounts')
    followReads()
    await vi.advanceTimersByTimeAsync(600)
    expect(runs()).toBe(1)
    await vi.advanceTimersByTimeAsync(700)
    expect(runs()).toBe(2)
    followReads()
    await vi.advanceTimersByTimeAsync(5000)
    expect(runs()).toBe(2)
  })

  it('tries again when the connection is back after a failure', async () => {
    apiMock.getSettings.mockRejectedValueOnce(new ApiError(0, "You're offline.", {}))
    await expect(refreshAchievements()).rejects.toThrow()
    invalidateAllEntities()
    followReads()
    await vi.advanceTimersByTimeAsync(1300)
    expect(runs()).toBe(2)
    expect(evaluationFailure()).toBeNull()
  })

  it('leaves a write of something it does not read alone', async () => {
    await refreshAchievements()
    invalidateEntity('receipts')
    followReads()
    await vi.advanceTimersByTimeAsync(5000)
    expect(runs()).toBe(1)
  })
})

describe('badges of the example data', () => {
  const open = (id: number, name: string) => {
    setProfiles([{ id, name, created_at: '2026-01-01T00:00:00.000Z' }])
    localStorage.setItem('currentProfileId', String(id))
  }
  beforeEach(() => {
    calls.transactions = [...month(thisMonth)]
  })
  afterEach(() => {
    setProfiles([])
  })

  it('are kept with the example profile, and no message calls it "your history"', async () => {
    open(2, DEMO_PROFILE_NAME.mid)
    const newly = await refreshAchievements()
    expect(newly.length).toBeGreaterThan(0)
    expect(saved(0).unlocks).toHaveLength(newly.length)
    expect(toasts).toEqual([])
  })

  it('count for nothing on an own profile, which hears about its own', async () => {
    open(2, DEMO_PROFILE_NAME.mid)
    await refreshAchievements()
    open(4, 'Our flat')
    const newly = await refreshAchievements()
    expect(newly.length).toBeGreaterThan(0)
    expect(toasts).toEqual([`${newly.length} badges earned from your history so far.`])
  })

  it('are announced on an account, whatever its profile is called', async () => {
    env.mode = 'self-hosted'
    open(2, DEMO_PROFILE_NAME.mid)
    await refreshAchievements()
    expect(toasts).toHaveLength(1)
  })
})

describe('badges earned while the setup wizard is open', () => {
  afterEach(() => {
    if (onboardingOpen()) skipOnboarding()
  })

  it('are saved at once and announced when setup closes, not over it', async () => {
    startOnboarding('import')
    calls.transactions = [...month(thisMonth)]

    const newly = await refreshAchievements()

    expect(newly.length).toBeGreaterThan(1)
    expect(saved(0).unlocks).toHaveLength(newly.length)
    expect(toasts).toEqual([])

    completeOnboarding()

    expect(toasts).toEqual([`${newly.length} badges earned from your history so far.`])
  })

  it('from two evaluations are announced together when setup closes, none over another', async () => {
    seed(
      JSON.stringify({
        v: 1,
        unlocks: [
          { id: 'first-entry', earnedOn: '2026-07-01', unlockedAt: '2026-08-01T00:00:00.000Z' },
        ],
      })
    )
    startOnboarding('account')
    calls.transactions = [...month(thisMonth)]
    const first = await refreshAchievements()
    calls.transactions = [...month(monthsAgo(2)), ...month(monthsAgo(1)), ...month(thisMonth)]
    const second = await refreshAchievements()
    expect(first.length).toBeGreaterThan(0)
    expect(second.length).toBeGreaterThan(0)
    expect(toasts).toEqual([])

    skipOnboarding()

    expect(toasts).toEqual([`${first.length + second.length} badges earned.`])
  })

  it('one still on screen when setup opens goes, and comes back when setup closes', async () => {
    calls.transactions = [...month(thisMonth)]
    const newly = await refreshAchievements()
    const said = `${newly.length} badges earned from your history so far.`
    expect(toasts).toEqual([said])

    startOnboarding('space')
    expect(onScreen).toEqual([])

    skipOnboarding()
    expect(toasts).toEqual([said, said])
    expect(onScreen.map((t) => t.message)).toEqual([said])
  })

  it('one already gone when setup opens is not said again', async () => {
    calls.transactions = [...month(thisMonth)]
    await refreshAchievements()
    // Its nine seconds are up, or it was closed.
    onScreen.length = 0

    startOnboarding('space')
    skipOnboarding()
    expect(toasts).toHaveLength(1)
  })

  it('one taken back is not said on another profile, when setup closes after a switch', async () => {
    localStorage.setItem('currentProfileId', '1')
    calls.transactions = [...month(thisMonth)]
    await refreshAchievements()
    startOnboarding('space')

    localStorage.setItem('currentProfileId', '2')
    completeOnboarding()
    expect(toasts).toHaveLength(1)
    expect(onScreen).toEqual([])
  })

  it('are not announced on another profile, when setup closes after a switch', async () => {
    localStorage.setItem('currentProfileId', '1')
    startOnboarding('import')
    calls.transactions = [...month(thisMonth)]
    await refreshAchievements()

    localStorage.setItem('currentProfileId', '2')
    completeOnboarding()

    expect(toasts).toEqual([])
  })
})

describe('badges earned while a sheet is open', () => {
  afterEach(() => {
    sheetIsOpen = false
  })
  const seedFirstEntry = (...more: string[]) => {
    seed(
      JSON.stringify({
        v: 1,
        unlocks: ['first-entry', 'named-everything', ...more].map((id) => ({
          id,
          earnedOn: '2026-07-01',
          unlockedAt: '2026-08-01T00:00:00.000Z',
        })),
      })
    )
  }
  /** What the last badge message was given. */
  const lastOptions = () => vi.mocked(addToast).mock.calls.at(-1)![2]!

  it('can wait until it is shut, unless another profile is in use by then', async () => {
    localStorage.setItem('currentProfileId', '1')
    calls.transactions = [...month(thisMonth)]
    await refreshAchievements()
    const waits = lastOptions().waits as () => boolean
    expect(waits()).toBe(true)
    localStorage.setItem('currentProfileId', '2')
    expect(waits()).toBe(false)
  })

  it('at two moments are said together, with their print', async () => {
    seedFirstEntry('one-month', 'a-quarter')
    sheetIsOpen = true
    calls.transactions = Array.from({ length: 11 }, (_, i) => month(monthsAgo(10 - i))).flat()
    const first = await refreshAchievements()
    calls.transactions = Array.from({ length: 12 }, (_, i) => month(monthsAgo(11 - i))).flat()
    const second = await refreshAchievements()
    expect(second.map((u) => u.id)).toContain('a-year')
    expect(first.map((u) => u.id)).toEqual(['half-a-year'])
    expect(toasts.at(-1)).toBe(
      `${1 + second.length} badges earned. Your first print is on Progress.`
    )
    expect(lastOptions().action?.label).toBe('See my print')
  })
})

describe('the badges a print comes with', () => {
  /** The months from `n` months ago up to this one, each tracked. */
  const run = (n: number) => Array.from({ length: n }, (_, i) => month(monthsAgo(n - 1 - i))).flat()
  /** The action the toast with this text was given. */
  const actionOf = (text: string) => {
    const call = vi.mocked(addToast).mock.calls.find(([m]) => m === text)
    expect(call, text).toBeDefined()
    return (call![2] as { action: { label: string; onClick: () => void } }).action
  }
  const stored = (...ids: string[]) => {
    seed(
      JSON.stringify({
        v: 1,
        unlocks: ids.map((id) => ({
          id,
          earnedOn: '2026-01-01',
          unlockedAt: '2026-01-02T00:00:00.000Z',
        })),
      })
    )
  }
  afterEach(() => {
    window.location.hash = ''
  })

  it('A year names the first print, and its action opens #progress/prints', async () => {
    stored('first-entry', 'named-everything')
    calls.transactions = run(12)
    await refreshAchievements()
    const text = 'Badge unlocked: A year. Your first print is on Progress.'
    expect(toasts).toContain(text)
    const action = actionOf(text)
    expect(action.label).toBe('See my print')
    action.onClick()
    expect(window.location.hash).toBe('#progress/prints')
    // A badge that brings no print still points at the badges.
    expect(actionOf('Badge unlocked: One month.').label).toBe('See badges')
  })

  it('A year is announced last, so another badge earned with it does not hide the print', async () => {
    stored('first-entry', 'named-everything', 'one-month', 'a-quarter')
    // Money kept every month: A perfect year comes the same month as A year.
    calls.transactions = Array.from({ length: 12 }, (_, i) => monthsAgo(11 - i)).flatMap((m) => [
      { date: `${m}-01`, type: 'income', amount: 100, category_id: 1 },
      ...month(m),
    ])
    const newly = await refreshAchievements()
    expect(newly.map((u) => u.id)).toEqual(expect.arrayContaining(['a-year', 'perfect-year']))
    expect(toasts.at(-1)).toBe('Badge unlocked: A year. Your first print is on Progress.')
  })

  it('Two years says a new print is on Progress', async () => {
    stored('first-entry', 'named-everything', 'one-month', 'a-quarter', 'a-year')
    calls.transactions = run(24)
    await refreshAchievements()
    const text = 'Badge unlocked: Two years. A new print is on Progress.'
    expect(toasts).toContain(text)
    expect(actionOf(text).label).toBe('See my print')
  })

  it('the first run counts the prints with the badges', async () => {
    calls.transactions = run(12)
    const newly = await refreshAchievements()
    const one = `${newly.length} badges and your first print from your history so far.`
    expect(toasts).toEqual([one])
    expect(actionOf(one).label).toBe('See my print')
  })

  it('the first run over two years counts two prints', async () => {
    calls.transactions = run(24)
    const newly = await refreshAchievements()
    const two = `${newly.length} badges and 2 prints from your history so far.`
    expect(toasts).toEqual([two])
    expect(actionOf(two).label).toBe('See my prints')
  })
})

describe('read-only shared profiles', () => {
  const VIEW_ONLY = {
    id: 2,
    name: 'Robin Sample',
    created_at: '2026-01-01T00:00:00.000Z',
    visibility: 'household_view',
    is_owner: false,
  }
  const TOTALS_ONLY = {
    id: 3,
    name: 'Kim Sample',
    created_at: '2026-01-01T00:00:00.000Z',
    visibility: 'household_summary',
    is_owner: false,
  }

  it('short-circuits and clears prior streak, unlocks, and snapshot on a totals-only profile', async () => {
    localStorage.setItem('currentProfileId', '1')
    calls.transactions = [...month(monthsAgo(1)), ...month(thisMonth)]
    await refreshAchievements()
    expect(streak()).toBe(2)
    expect(unlocks().length).toBeGreaterThan(0)
    expect(snapshot()).not.toBeNull()

    vi.clearAllMocks()
    localStorage.setItem('currentProfileId', '3')
    setCurrentProfile(TOTALS_ONLY)
    const newly = await refreshAchievements()

    expect(newly).toEqual([])
    expect(streak()).toBe(0)
    expect(unlocks()).toEqual([])
    expect(snapshot()).toBeNull()
    expect(dismissedAdvice()).toEqual([])
    expect(apiMock.getSettings).not.toHaveBeenCalled()
    expect(apiMock.updateSettings).not.toHaveBeenCalled()
  })

  it('reads View-only history without persisting settings, announcing toasts, or writing dismissals', async () => {
    env.mode = 'self-hosted'
    localStorage.setItem('currentProfileId', '2')
    setCurrentProfile(VIEW_ONLY)
    calls.transactions = month(thisMonth).map((t) => ({ ...t, profile_id: 2 }))

    const newly = await refreshAchievements()

    expect(newly).toEqual([])
    expect(streak()).toBe(1)
    expect(unlocks().length).toBeGreaterThan(0)
    expect(snapshot()).not.toBeNull()
    expect(apiMock.updateSettings).not.toHaveBeenCalled()
    expect(toasts).toEqual([])

    await dismissAdvice('some-card')
    await restoreAdvice()
    expect(dismissedAdvice()).toEqual([])
    expect(apiMock.updateSettings).not.toHaveBeenCalled()
  })
})

describe('a badge message, whole', () => {
  const earned = (...ids: string[]) =>
    ids.map((id) => ({ id, earnedOn: '2026-01-01', unlockedAt: '2026-01-02T00:00:00.000Z' }))
  const told = (ids: string[], how: { firstRun?: boolean; together?: boolean }) => {
    const newly = earned(...ids) as never
    sayBadges({ profileId: 1, newly, firstRun: how.firstRun ?? false }, how.together ?? false, [])
    const [text, , options] = vi.mocked(addToast).mock.calls.at(-1)!
    return [text, options?.action?.label]
  }

  it.each([
    [
      'from the history, too short for a print',
      ['first-entry', 'one-month'],
      { firstRun: true },
      ['2 badges earned from your history so far.', 'See badges'],
    ],
    [
      'several at once, a second print among them',
      ['one-month', 'two-years'],
      { together: true },
      ['2 badges earned. A new print is on Progress.', 'See my print'],
    ],
    [
      'several at once, without a print',
      ['one-month', 'a-quarter', 'first-goal'],
      { together: true },
      ['3 badges earned.', 'See badges'],
    ],
  ])('%s', (_name, ids, how, said) => {
    expect(told(ids, how)).toEqual(said)
  })
})
