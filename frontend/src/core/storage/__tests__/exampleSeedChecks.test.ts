/**
 * Balance checks, goal pace and retirement plans on the example profiles (example profiles
 * proposal, item 6). Before this no account had a check, every goal read "No monthly pace set",
 * and the Retirement page asked for a birth month.
 *
 * - Low checked Checking at the end of last month and it matched: the period counts.
 * - Mid did the same, then checked three days ago 23.60 short: that check waits, flagged.
 * - High's check at the end of last month was 6.10 short and accepted: "Card fee nobody entered".
 * - Every goal has a monthly pace and a start; High's Vacation is due on 30 June next year.
 * - Each profile has a retirement plan with a birth month and its lifestyles.
 *
 * The real seed on fake-indexeddb, read through the local router as the pages read it.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { getDB, seedDemoProfiles } from '../idb'
import { routeApiRequest } from '../localApiRouter'

type Row = Record<string, any>

let ids: Map<string, number>

beforeAll(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await seedDemoProfiles()
  ids = new Map(((await db.getAll('profiles')) as Row[]).map((p) => [p.name, p.id]))
}, 120_000)

async function get(name: string, path: string): Promise<any> {
  localStorage.setItem('currentProfileId', String(ids.get(name)))
  const res = await routeApiRequest(`/api${path}`, { method: 'GET' })
  expect(res.status, `GET ${path}`).toBe(200)
  return res.json()
}

/** The checks on a profile's Checking (the opening left out), as Balance checks reads them. */
async function checksOf(name: string): Promise<{ report: Row; checks: Row[]; account: Row }> {
  const accounts = (await get(name, '/accounts')) as Row[]
  const account = accounts.find((a) => a.name === 'Checking Account')!
  const report = await get(name, `/accounts/${account.id}/anchors`)
  const checks = (report.anchors as Row[]).filter((a) => a.source !== 'migrated')
  return { report, checks, account }
}

function lastMonthEnd(): string {
  const now = new Date()
  const back = now.getDate() <= 3 ? 1 : 0
  const d = new Date(now.getFullYear(), now.getMonth() - back, 0)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

describe('balance checks', () => {
  it('Low: one check at the end of last month that matched, so the period counts', async () => {
    const { checks } = await checksOf('Example Low Income')
    expect(checks.map((c) => [c.as_of_date, c.drift, c.flagged, c.accepted])).toEqual([
      [lastMonthEnd(), 0, false, false],
    ])
    expect(checks[0].period.rows).toBeGreaterThan(20)
  })

  it('Mid: a matching check, then one 23.60 short that waits under Balance checks', async () => {
    const { checks, report, account } = await checksOf('Example Mid Income')
    expect(checks).toHaveLength(2)
    expect(checks[0]).toMatchObject({ as_of_date: lastMonthEnd(), drift: 0, flagged: false })
    expect(checks[1].drift).toBeCloseTo(-23.6, 2)
    expect(checks[1].drift_at_save).toBeCloseTo(-23.6, 2)
    expect(checks[1].flagged).toBe(true)
    expect(checks[1].accepted).toBe(false)
    // Every check's period, as saved, is what the rows say now.
    for (const check of checks) expect(check.drift).toBeCloseTo(check.drift_at_save, 2)
    expect(account.balance).toBeCloseTo(report.balance, 2)
  })

  it('High: a check 6.10 short, accepted, with its note', async () => {
    const { checks, report, account } = await checksOf('Example High Income')
    expect(checks).toHaveLength(1)
    expect(checks[0]).toMatchObject({
      as_of_date: lastMonthEnd(),
      note: 'Card fee nobody entered',
      accepted: true,
      flagged: false,
    })
    expect(checks[0].drift).toBeCloseTo(-6.1, 2)
    expect(account.balance).toBeCloseTo(report.balance, 2)
  })

  it('counts the rows each check saved with, so an import holds at it', async () => {
    const db = await getDB()
    // A home's later value is a check of its own too (exampleSeed.ts planProperties): two of
    // them, on High's home and flat, and the four checks on Checking.
    const properties = new Set(
      ((await db.getAll('accounts')) as Row[]).filter((a) => a.type === 'property').map((a) => a.id)
    )
    const all = ((await db.getAll('account_anchors')) as Row[]).filter(
      (a) => a.source !== 'migrated'
    )
    expect(all.filter((a) => properties.has(a.account_id))).toHaveLength(2)
    const stored = all.filter((a) => !properties.has(a.account_id))
    expect(stored).toHaveLength(4)
    for (const anchor of stored) {
      const name = [...ids].find(([, id]) => id === anchor.profile_id)![0]
      const { checks } = await checksOf(name)
      const view = checks.find((c) => c.id === anchor.id)!
      expect(view.period.rows, `${name} ${anchor.as_of_date}`).toBe(anchor.rows_at_save)
      expect(view.period.from).toBe(anchor.rows_from)
    }
  })
})

describe('goals', () => {
  it.each(['Example Low Income', 'Example Mid Income', 'Example High Income'])(
    '%s: every goal has a monthly pace and a day it started',
    async (name) => {
      const goals = (await get(name, '/savings-goals')) as Row[]
      expect(goals.length).toBeGreaterThan(0)
      for (const goal of goals) {
        expect(goal.monthly_contribution, goal.name).toBeGreaterThan(0)
        expect(goal.tracking_start_date, goal.name).toMatch(/^\d{4}-\d{2}-01$/)
      }
    }
  )

  it("High's Vacation is a summer trip due on 30 June next year", async () => {
    const goals = (await get('Example High Income', '/savings-goals')) as Row[]
    const vacation = goals.find((g) => g.name === 'Vacation')!
    expect(vacation.deadline).toBe(`${new Date().getFullYear() + 1}-06-30`)
    expect(vacation.notes).toBe('Summer trip')
  })
})

describe('retirement', () => {
  it.each([
    ['Example Low Income', '1998-04', ['Stay in the city']],
    ['Example Mid Income', '1989-09', ['Stay in the city']],
    ['Example High Income', '1981-02', ['Stay in the city', 'Retire by the sea']],
  ])('%s: a plan with a birth month and its lifestyles', async (name, birthMonth, lifestyles) => {
    const body = await get(name, '/retirement/settings')
    expect(body.settings.birthMonth).toBe(birthMonth)
    expect(body.settings.lifestyles.map((l: Row) => l.label)).toEqual(lifestyles)
    expect(body.missing).not.toContain('birthMonth')
  })
})
