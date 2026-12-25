/**
 * The example profiles read right on the day they are seeded (example profiles proposal,
 * 17 Dec 2026). Before this, on the real seed:
 *
 * - Budgets showed "No limits set" every month but January: the seed dated each budget 1 January
 *   and the budget pages read a budget in the month of its start date.
 * - The salary grew 3% a year from 2000 using the named income as the 2000 figure, so Example Mid
 *   Income earned 11,861 a month in December 2026.
 * - No account had an anchor and the stored balances were fixed, so Checking stayed 1,650 after a
 *   3,086 rent row.
 * - Rows were dated up to the 28th of this month, after today.
 * - Every bill was dated this month and unpaid, so each one before today read overdue.
 * - Mid had the same 18,000 car loan twice, High a "Retirement 401k" in a EUR profile and a
 *   "Monthly rent" row beside its mortgage, Low "Auto insurance" and no car.
 *
 * The real seed on fake-indexeddb, read through the local router as the pages read it.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { ownColour } from '../../categoryColour'
import { localComputedBalance } from '../anchorStore'
import { ANCHORS_STORE } from '../anchorStore'
import { localDay } from '../exampleSeed'
import { getDB, seedDemoProfiles } from '../idb'
import { routeApiRequest } from '../localApiRouter'
import type { AnchorLike } from '../../../../../shared/balanceAnchors'

type Row = Record<string, any>

const NAMED_INCOME: Record<string, number> = {
  'Example Low Income': 2500,
  'Example Mid Income': 5500,
  'Example High Income': 12000,
}
const PROFILES = Object.keys(NAMED_INCOME)

let profileIds: Map<string, number>
const today = localDay(new Date())
const thisMonth = today.slice(0, 7)

beforeAll(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await seedDemoProfiles()
  profileIds = new Map(((await db.getAll('profiles')) as Row[]).map((p) => [p.name, p.id]))
}, 120_000)

function useProfile(name: string): number {
  const id = profileIds.get(name)!
  localStorage.setItem('currentProfileId', String(id))
  localStorage.removeItem('selectedProfileIds')
  return id
}

async function get(path: string): Promise<any> {
  const res = await routeApiRequest(`/api${path}`, { method: 'GET' })
  expect(res.status, `GET ${path}`).toBe(200)
  return res.json()
}

async function rowsOf(store: string, profileId: number): Promise<Row[]> {
  return (await (await getDB()).getAllFromIndex(store, 'by_profile', profileId)) as Row[]
}

describe.each(PROFILES)('%s, seeded today', (name) => {
  it('has budgets this month, and a category at or over its limit', async () => {
    useProfile(name)
    const [year, month] = thisMonth.split('-').map(Number)
    const summary = (await get(`/budgets/summary?year=${year}&month=${month}`)) as Row[]
    expect(summary.length).toBeGreaterThanOrEqual(6)
    expect(summary.reduce((sum, b) => sum + b.amount, 0)).toBeGreaterThan(0)
    expect(summary.some((b) => b.spent >= b.amount * 0.9)).toBe(true)
  })

  it('has a colour picked for two categories, and none for the others', async () => {
    const categories = await rowsOf('categories', profileIds.get(name)!)
    const picked = categories.filter((c) => ownColour(c.color) !== null)
    expect(picked.map((c) => c.name).sort()).toEqual(['Subscriptions', 'Transportation'])
    expect(categories.length).toBeGreaterThan(10)
  })

  it('has no row dated after today', async () => {
    const rows = await rowsOf('transactions', useProfile(name))
    const ahead = rows.filter((r) => r.date > today)
    expect(ahead.map((r) => `${r.date} ${r.description}`)).toEqual([])
  })

  it('has no overdue bill, and its bills paid this month have a payment row', async () => {
    const pid = useProfile(name)
    const upcoming = (await get('/bills/upcoming')) as Row[]
    expect(upcoming.filter((b) => b.is_overdue).map((b) => b.name)).toEqual([])
    const bills = (await get('/bills')) as Row[]
    for (const bill of bills) expect(bill.next_due_date >= today, bill.name).toBe(true)
    const rows = await rowsOf('transactions', pid)
    const paidThisMonth = (await rowsOf('bills', pid)).filter(
      (b) => b.frequency === 'monthly' && String(b.last_paid_date).startsWith(thisMonth)
    )
    expect(paidThisMonth.length).toBeGreaterThan(0)
    for (const bill of paidThisMonth) {
      const paid = rows.filter(
        (r) => r.date === bill.last_paid_date && r.category_id === bill.category_id
      )
      expect(paid.length, `a payment row for ${bill.name}`).toBeGreaterThan(0)
    }
    // Each is paid to someone: the brand, the landlord or the company, not its category.
    const categoryNames = new Set((await rowsOf('categories', pid)).map((c) => c.name))
    for (const bill of paidThisMonth) {
      const paid = rows.filter(
        (r) => r.date === bill.last_paid_date && r.category_id === bill.category_id
      )
      const payees = paid.map((r) => r.beneficiary).filter((b) => !categoryNames.has(b))
      expect(payees.length, `${bill.name} names its payee`).toBeGreaterThan(0)
    }
  })

  it('has a yearly bill falling due in the next 30 days', async () => {
    useProfile(name)
    const bills = (await get('/bills')) as Row[]
    const yearly = bills.filter((b) => b.frequency === 'yearly')
    expect(yearly).toHaveLength(1)
    const days = (Date.parse(yearly[0].next_due_date) - Date.parse(today)) / 86_400_000
    expect(days).toBeGreaterThan(0)
    expect(days).toBeLessThanOrEqual(30)
  })

  it('earns its named income this month', async () => {
    useProfile(name)
    const [year, month] = thisMonth.split('-').map(Number)
    const dashboard = await get(`/dashboard?month=${month}&year=${year}`)
    const named = NAMED_INCOME[name]
    expect(Math.abs(dashboard.totalIncome - named) / named).toBeLessThan(0.05)
  })

  it('pays its rent or mortgage at the bill amount on the bill day', async () => {
    const pid = useProfile(name)
    const housing = (await rowsOf('categories', pid)).find((c) => c.name === 'Housing')!
    const bill = (await rowsOf('bills', pid)).find((b) => b.category_id === housing.id)!
    // The bill is named for the landlord or the bank it is paid to.
    const rows = (await rowsOf('transactions', pid)).filter(
      (r) => r.category_id === housing.id && r.date.startsWith(thisMonth)
    )
    const paid = rows.filter((r) => r.beneficiary === bill.name)
    expect(paid.map((r) => [r.amount, r.date.slice(8)])).toEqual([[bill.amount, '01']])
  })

  it('keeps each balance at its opening plus every row after it, Checking above zero', async () => {
    const pid = useProfile(name)
    const db = await getDB()
    const rows = await rowsOf('transactions', pid)
    const accounts = await rowsOf('accounts', pid)
    for (const account of accounts) {
      const anchors = (await db.getAllFromIndex(ANCHORS_STORE, 'by_account', account.id)) as
        AnchorLike[] | never[]
      // One opening anchor; Checking's balance checks come after it (exampleSeedChecks.test.ts).
      const openings = anchors.filter((a) => a.source === 'migrated')
      expect(openings.length, `${account.name} opens with an anchor`).toBe(1)
      expect(localComputedBalance(account as never, anchors, rows as never)).toBeCloseTo(
        account.balance,
        2
      )
    }
    // The accounts as the page lists them: the stored balance.
    const listed = (await get('/accounts')) as Row[]
    const checking = listed.find((a) => a.name === 'Checking Account')!
    expect(checking.balance).toBeGreaterThan(0)
    // The running balance never went below zero after the opening.
    const opening = (
      (await db.getAllFromIndex(ANCHORS_STORE, 'by_account', checking.id)) as AnchorLike[]
    )[0]
    let running = opening.balance
    for (const row of rows
      .filter((r) => r.date > opening.as_of_date)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
      if (row.account_id === checking.id) {
        running += row.type === 'income' ? row.amount : -row.amount
      }
      expect(running, `Checking on ${row.date}`).toBeGreaterThan(0)
    }
  })

  it('moves most of what each month keeps to Savings', async () => {
    const pid = useProfile(name)
    const rows = await rowsOf('transactions', pid)
    const savings = rows.filter((r) => r.type === 'transfer' && r.description === 'Monthly savings')
    // A month that keeps nothing moves nothing, and how many do depends on the day of the seed.
    expect(savings.length).toBeGreaterThanOrEqual(7)
    for (const row of savings) expect(row.transfer_account_id).toEqual(expect.any(Number))
  })
})

describe('the believability slips', () => {
  it('Mid has one car loan', async () => {
    const loans = await rowsOf('loans', profileIds.get('Example Mid Income')!)
    expect(loans.map((l) => l.name)).toEqual(['Car Loan'])
  })

  it('High keeps its pension in a "Pension fund", and pays a mortgage since it bought its home', async () => {
    const pid = profileIds.get('Example High Income')!
    const names = (await rowsOf('accounts', pid)).map((a) => a.name)
    expect(names).toContain('Pension fund')
    expect(names).not.toContain('Retirement 401k')
    const rows = await rowsOf('transactions', pid)
    const days = (text: string) =>
      rows.filter((r) => r.description === text).map((r) => r.date as string)
    expect(days('Monthly rent').sort().at(-1)).toBe('2021-02-01')
    expect(days('Mortgage payment').sort()[0]).toBe('2021-03-01')
    expect(days('Mortgage payment').sort().at(-1)).toBe(`${thisMonth}-01`)
  })

  it('Low has no car insurance', async () => {
    const rows = await rowsOf('transactions', profileIds.get('Example Low Income')!)
    expect(rows.some((r) => /auto|car/i.test(r.description))).toBe(false)
  })

  it('counts every example loan in net worth, so the Dashboard has nothing to ask', async () => {
    for (const name of ['Example Mid Income', 'Example High Income']) {
      const loans = await rowsOf('loans', profileIds.get(name)!)
      expect(loans.length).toBeGreaterThan(0)
      expect(loans.map((loan) => loan.in_net_worth)).toEqual(loans.map(() => 1))
    }
  })

  it("ties High's home and flat to the loans that paid for them", async () => {
    const high = profileIds.get('Example High Income')!
    const accounts = await rowsOf('accounts', high)
    const loans = await rowsOf('loans', high)
    const idOf = (name: string) => accounts.find((a) => a.name === name)?.id
    expect(accounts.filter((a) => a.type === 'property').map((a) => [a.name, a.balance])).toEqual([
      ['Home', 290000],
      ['Rental flat', 220000],
    ])
    const tied = (name: string) => loans.find((l) => l.name === name)?.property_account_id
    expect(tied('Home Mortgage')).toBe(idOf('Home'))
    expect(tied('Investment Property Loan')).toBe(idOf('Rental flat'))
    expect(tied('Luxury Car Lease')).toBeNull()
  })

  it('net worth reads right for each tier', async () => {
    const total = async (name: string) =>
      (await rowsOf('accounts', profileIds.get(name)!)).reduce((s, a) => s + a.balance, 0)
    const low = await total('Example Low Income')
    const mid = await total('Example Mid Income')
    const high = await total('Example High Income')
    expect(low).toBeGreaterThan(3000)
    expect(low).toBeLessThan(4000)
    expect(mid).toBeGreaterThan(40000)
    expect(mid).toBeLessThan(50000)
    expect(high).toBeGreaterThan(300000)
  })
})
