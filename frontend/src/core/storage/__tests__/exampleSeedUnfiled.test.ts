/**
 * Three of Mid's card payments this month have no category yet, so that Auto-categorize shows
 * something on the example data: two with a suggestion, one to pick by hand. They come out of the
 * month's Shopping, so the month spends what it did.
 *
 * Every payee is invented.
 */
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { EXAMPLE_SEED_VERSION, localDay, planExampleProfiles } from '../exampleSeed'
import { getDB, seedDemoProfiles } from '../idb'
import { routeApiRequest } from '../localApiRouter'
import type { ExamplePlan } from '../exampleSeed'

const DAYS = [new Date(2026, 11, 22), new Date(2026, 11, 1), new Date(2026, 2, 31)]
const unfiled = (plan: ExamplePlan) =>
  plan.transactions.filter((r) => r.type === 'expense' && r.category === null)
const cents = (amount: number) => Math.round(amount * 100)

describe.each(DAYS.map((day) => [localDay(day), day] as const))('on %s', (today, day) => {
  const [low, mid, high] = planExampleProfiles(day)

  it('has three without a category this month, none after today', () => {
    expect(unfiled(mid).map((r) => r.description)).toEqual([
      'LINDENHOF PHARMACY 12',
      'ARGENTA CINEMA',
      'KIOSK 0381',
    ])
    for (const row of unfiled(mid)) {
      expect(row.date.slice(0, 7)).toBe(today.slice(0, 7))
      expect(row.date <= today).toBe(true)
    }
  })

  it('takes them out of Shopping, which stays a row of its own', () => {
    const shopping = mid.transactions.filter(
      (r) => r.category === 'Shopping' && r.date.startsWith(today.slice(0, 7))
    )
    expect(shopping).toHaveLength(1)
    expect(shopping[0].amount).toBeGreaterThan(0)
    // The draw it stands in for is what subscriptions leave of whole amounts.
    const together = [...shopping, ...unfiled(mid)].reduce((sum, r) => sum + cents(r.amount), 0)
    expect(together - cents(shopping[0].amount)).toBe(2410)
  })

  it('knows a category for two of them, and leaves the other two profiles alone', () => {
    expect(mid.learned).toEqual([
      { pattern: 'LINDENHOF PHARMACY 12', category: 'Healthcare' },
      { pattern: 'ARGENTA CINEMA', category: 'Entertainment' },
    ])
    for (const plan of [low, high]) {
      expect(unfiled(plan)).toEqual([])
      expect(plan.learned).toEqual([])
    }
  })
})

it('has them on every day of a month, also where subscriptions leave Shopping next to nothing', () => {
  const without: string[] = []
  for (let month = 0; month < 36; month++) {
    for (const day of [
      new Date(2027, month, 1),
      new Date(2027, month, 15),
      new Date(2027, month + 1, 0),
    ]) {
      const mid = planExampleProfiles(day)[1]
      const today = localDay(day)
      const spent = mid.transactions.filter(
        (r) => r.type === 'expense' && r.date.startsWith(today.slice(0, 7))
      )
      const right =
        spent.filter((r) => r.category === null && r.date <= today).length === 3 &&
        spent.every((r) => r.amount > 0) &&
        mid.learned.length === 2
      if (!right) without.push(today)
    }
  }
  expect(without).toEqual([])
}, 60_000)

/** What changes the data raises the version: a browser with an earlier one is offered "Refresh". */
it('is version 6', () => {
  const plan = JSON.stringify(planExampleProfiles(new Date(2026, 11, 22)))
  expect({
    version: EXAMPLE_SEED_VERSION,
    data: createHash('sha256').update(plan).digest('hex').slice(0, 16),
  }).toEqual({ version: 6, data: 'acd336733a165ca1' })
})

describe('Example Mid Income in the browser', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 22, 12))
    localStorage.clear()
    localStorage.setItem('finance_storage_mode', 'serverless')
    const db = await getDB()
    for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
    await seedDemoProfiles()
    const profiles = (await db.getAll('profiles')) as Array<{ id: number; name: string }>
    const mid = profiles.find((p) => p.name === 'Example Mid Income')!
    localStorage.setItem('currentProfileId', String(mid.id))
    localStorage.removeItem('selectedProfileIds')
  }, 120_000)
  afterAll(() => {
    vi.useRealTimers()
  })

  const read = async (path: string) =>
    (await routeApiRequest(`/api${path}`, { method: 'GET' })).json()

  it('gives Auto-categorize its three entries, and what it suggests for two', async () => {
    const page = (await read('/transactions?keyset=1&uncategorised=1&limit=50')) as {
      rows: Array<{ description: string }>
    }
    const learned = (await read('/categories/mappings')) as Array<{
      pattern: string
      category_name: string
    }>
    const suggested = new Map(learned.map((one) => [one.pattern, one.category_name]))
    expect(page.rows.map((r) => [r.description, suggested.get(r.description)])).toEqual([
      ['LINDENHOF PHARMACY 12', 'Healthcare'],
      ['ARGENTA CINEMA', 'Entertainment'],
      ['KIOSK 0381', undefined],
    ])
  })
})
