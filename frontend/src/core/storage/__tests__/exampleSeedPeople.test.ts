/**
 * The example profiles show People and the household (example profiles proposal, items 3 and 4).
 * Before this every People page read "No people tracked yet", and no example profile had a
 * transfer to another.
 *
 * - Low owes Marta 50 and is square with Dino; Mid is owed 400 by Ivo and forgave Petra the last
 *   30; High is owed 1,000 by Nika and 800 by Tomas.
 * - Low and Mid are one household: Mid lent Low 600 for a laptop, and Low has paid 450 back. Mid's
 *   People lists a person linked to Example Low Income with those rows; Low's lists Example Mid
 *   Income as a household member. With both profiles in view the halves cancel.
 *
 * The real seed on fake-indexeddb, read through the local router.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { excludeInternalTransferPairs } from '../../../../../shared/crossProfileTransfer'
import { apiSchemas } from '../../apiSchemas'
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

function useProfile(name: string, alsoInView: string[] = []): number {
  const id = ids.get(name)!
  localStorage.setItem('currentProfileId', String(id))
  if (alsoInView.length > 0) {
    localStorage.setItem(
      'selectedProfileIds',
      JSON.stringify([id, ...alsoInView.map((n) => ids.get(n)!)])
    )
  } else {
    localStorage.removeItem('selectedProfileIds')
  }
  return id
}

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  return routeApiRequest(`/api${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

async function get(path: string): Promise<any> {
  const res = await call('GET', path)
  expect(res.status, `GET ${path}`).toBe(200)
  return res.json()
}

/** Each person's open balance in EUR, by name: positive when they owe the profile. */
async function openByPerson(name: string): Promise<Record<string, number>> {
  useProfile(name)
  const summary = await get('/people')
  const out: Record<string, number> = {}
  for (const person of summary.people as Row[]) {
    out[person.name] = (person.balances as Row[]).find((b) => b.currency === 'EUR')?.open ?? 0
  }
  return out
}

describe('People on the example profiles', () => {
  it('Low owes Marta 50 and is square with Dino', async () => {
    expect(await openByPerson('Example Low Income')).toEqual({ Marta: -50, Dino: 0 })
  })

  it('Mid is owed 400 by Ivo and 150 by its sibling, and forgave Petra the rest', async () => {
    expect(await openByPerson('Example Mid Income')).toEqual({
      Ivo: 400,
      Petra: 0,
      'Example Low Income': 150,
    })
    const petra = ((await get('/people')).people as Row[]).find((p) => p.name === 'Petra')!
    const rows = (await get(`/people/${petra.id}/rows`)).rows as Row[]
    expect(rows.some((r) => r.source === 'forgiven' && r.amount === 30)).toBe(true)
  })

  it('High is owed 1,000 by Nika and 800 by Tomas', async () => {
    expect(await openByPerson('Example High Income')).toEqual({ Nika: 1000, Tomas: 800 })
  })

  it("files every person's row in a loan category, out of income and spending", async () => {
    const db = await getDB()
    const categories = new Map(((await db.getAll('categories')) as Row[]).map((c) => [c.id, c]))
    const rows = (await db.getAll('transactions')) as Row[]
    const personRows = rows.filter((r) => typeof r.person_id === 'number')
    expect(personRows.length).toBeGreaterThan(20)
    for (const row of personRows) {
      const category = categories.get(row.category_id)
      expect(category?.holds_loans, row.description).toBe(true)
      expect(category?.exclude_from_totals).toBe(true)
      expect(category?.profile_id).toBe(row.profile_id)
    }
    // The forgive row is spending, in an ordinary category, on no account.
    const forgive = rows.find((r) => typeof r.forgives_person_id === 'number')!
    expect(forgive).toMatchObject({ account_id: null, type: 'expense', amount: 30 })
    expect(categories.get(forgive.category_id)?.name).toBe('Entertainment')
  })

  it("leaves no row of a person's ledger flagged as disagreeing", async () => {
    for (const name of ids.keys()) {
      useProfile(name)
      for (const person of (await get('/people')).people as Row[]) {
        expect(person.flag_count, `${name}: ${person.name}`).toBe(0)
      }
    }
  })
})

describe('the Low and Mid household', () => {
  it("Low's People lists Example Mid Income as a household member it owes 150", async () => {
    useProfile('Example Low Income')
    const members = (await get('/people')).household_members as Row[]
    expect(members.map((m) => [m.name, m.balances[0]?.open])).toEqual([
      ['Example Mid Income', -150],
    ])
  })

  it("Settings' household balances say Low owes Mid 150", async () => {
    const { balances } = await get('/transfers/balances')
    expect(
      (balances as Row[]).map((b) => [b.debtorProfileName, b.creditorProfileName, b.amount])
    ).toEqual([['Example Low Income', 'Example Mid Income', 150]])
  })

  it('cancels its halves with both profiles in view, and keeps them with one', async () => {
    const db = await getDB()
    const low = ids.get('Example Low Income')!
    const mid = ids.get('Example Mid Income')!
    const rows = ((await db.getAll('transactions')) as Row[]).filter(
      (r) => r.profile_id === low || r.profile_id === mid
    ) as Array<Row & { profile_id: number }>
    const legs = rows.filter((r) => r.transfer_group_id)
    expect(legs).toHaveLength(8)
    expect(excludeInternalTransferPairs(rows, [low, mid]).some((r) => r.transfer_group_id)).toBe(
      false
    )
    const midOnly = rows.filter((r) => r.profile_id === mid)
    expect(
      excludeInternalTransferPairs(midOnly, [mid]).filter((r) => r.transfer_group_id)
    ).toHaveLength(4)
    // Net worth in the joined view: the halves move money between the two, not into or out of it.
    useProfile('Example Mid Income', ['Example Low Income'])
    const joined = await get('/dashboard/net-worth')
    useProfile('Example Low Income')
    const lowAlone = await get('/dashboard/net-worth')
    useProfile('Example Mid Income')
    const midAlone = await get('/dashboard/net-worth')
    expect(joined.totalNetWorth).toBeCloseTo(lowAlone.totalNetWorth + midAlone.totalNetWorth, 2)
  })

  it('writes each half as the local router writes a cross-profile transfer', async () => {
    const db = await getDB()
    const low = ids.get('Example Low Income')!
    const mid = ids.get('Example Mid Income')!
    const checking = async (pid: number) =>
      ((await db.getAllFromIndex('accounts', 'by_profile', pid)) as Row[]).find(
        (a) => a.name === 'Checking Account'
      )!.id
    const seeded = ((await db.getAll('transactions')) as Row[]).filter((r) => r.transfer_group_id)
    useProfile('Example Mid Income')
    const res = await call('POST', '/transfers/cross-profile', {
      from_profile_id: mid,
      to_profile_id: low,
      from_account_id: await checking(mid),
      to_account_id: await checking(low),
      amount: 20,
      role: 'borrowed',
      description: 'Bus fare',
    })
    expect(res.status).toBeLessThan(300)
    const { transfer_group_id: group } = await res.json()
    const written = ((await db.getAll('transactions')) as Row[]).filter(
      (r) => r.transfer_group_id === group
    )
    expect(written).toHaveLength(2)
    const keys = (r: Row) => Object.keys(r).sort()
    for (const half of written) {
      const twin = seeded.find((s) => s.profile_id === half.profile_id && s.type === half.type)!
      expect(keys(twin)).toEqual(keys(half))
      // The router files it in the loan category the seed made, not a new one.
      expect(twin.category_id).toBe(half.category_id)
    }
    await call('DELETE', `/transfers/cross-profile/${group}`)
  })
})

describe('the API contract', () => {
  it.each(['Example Low Income', 'Example Mid Income', 'Example High Income'])(
    '%s: every transaction and account parses as ApiClient reads it',
    async (name) => {
      useProfile(name)
      const rows = await get('/transactions?limit=100000')
      const parsed = apiSchemas.transactionList.safeParse(rows)
      expect(parsed.success ? [] : parsed.error.issues.slice(0, 3)).toEqual([])
      const list = Array.isArray(rows) ? rows : rows.rows
      expect(list.some((r: Row) => typeof r.person_id === 'number')).toBe(true)
      const accounts = apiSchemas.accounts.safeParse(await get('/accounts'))
      expect(accounts.success ? [] : accounts.error.issues.slice(0, 3)).toEqual([])
    }
  )
})
