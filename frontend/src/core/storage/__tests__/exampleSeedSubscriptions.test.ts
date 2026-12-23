/**
 * The subscription scan has something to read on every example profile (example profiles
 * proposal, item 5). Before this the only subscription spending was one "Streaming services" row
 * a month, the scan found nothing, and no subscription had a charge list.
 *
 * - Each brand subscription bill is charged by card for the last 24 months, in a statement's words
 *   ("NETFLIX.COM AMSTERDAM"), so the scan lists it as tracked with its charges.
 * - Mid's Netflix went from 13.99 to 15.99 six months ago, and the scan reads 15.99.
 * - Each tier pays for plans it has no bill for, and the scan finds them: Low a gym and Nintendo
 *   Online; Mid Audible, Microsoft 365 (yearly) and a swim school; High Adobe Creative Cloud,
 *   ChatGPT and a tennis club. The loans they repay are read as tracked, with or without a bill.
 *
 * The real seed on fake-indexeddb, scanned as the Subscriptions view scans it.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { linksOf } from '../../../features/billLinks'
import { detectSubscriptions, recentForScan } from '../../../features/subscriptionDetection'
import { localToday } from '../../../utils/period'
import { getDB, seedDemoProfiles } from '../idb'
import { routeApiRequest } from '../localApiRouter'
import type { DetectedSubscription } from '../../../features/subscriptionDetection'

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

async function answer(path: string): Promise<any> {
  const res = await routeApiRequest(`/api${path}`, { method: 'GET' })
  expect(res.status, `GET ${path}`).toBe(200)
  return res.json()
}

async function get(path: string): Promise<any> {
  const body = await answer(path)
  return Array.isArray(body) ? body : body.rows
}

async function scan(name: string) {
  localStorage.setItem('currentProfileId', String(ids.get(name)))
  const [transactions, bills, categories, linked] = await Promise.all([
    get('/transactions'),
    get('/bills'),
    get('/categories'),
    answer('/bills/linked-transactions'),
  ])
  const found = detectSubscriptions(recentForScan(transactions, localToday()), bills, {
    categories,
    linkedTransactionIds: linksOf(linked),
  })
  return { found, bills: bills as Row[], transactions: transactions as Row[] }
}

const FINDS: Record<string, string[]> = {
  'Example Low Income': ['Gym membership', 'Nintendo Online'],
  'Example Mid Income': ['Audible', 'Little Otters Swim School', 'Microsoft 365'],
  'Example High Income': ['Adobe Creative Cloud', 'ChatGPT', 'Pinewood Tennis Club'],
}

/** Who each loan is paid to, and what tracks it: the bill's name, or the loan's. */
const LENDERS: Record<string, string[][]> = {
  'Example Low Income': [],
  'Example Mid Income': [['Fernway Car Finance', 'Car Loan']],
  'Example High Income': [
    ['Harbourline Bank', 'Harbourline Bank'],
    ['Orvanta Leasing', 'Luxury Car Lease'],
    ['Westmarsh Savings Bank', 'Investment Property Loan'],
  ],
}

describe.each(Object.keys(FINDS))('%s', (name) => {
  it('finds the plans it pays for with no bill yet', async () => {
    const { found } = await scan(name)
    const untracked = found
      .filter((f: DetectedSubscription) => !f.alreadyTracked && f.confidence !== 'low')
      .map((f) => f.name)
      .sort()
    expect(untracked).toEqual(FINDS[name])
  })

  it("reads a loan's payments as tracked: by its bill, or by the loan when it has none", async () => {
    const { found } = await scan(name)
    const by = found
      .filter((f: DetectedSubscription) => LENDERS[name].some(([lender]) => lender === f.name))
      .map((f: DetectedSubscription) => [f.name, f.trackedBy?.name ?? f.paysLoan])
      .sort()
    expect(by).toEqual(LENDERS[name])
  })

  it('lists every brand subscription bill as tracked, with two years of charges at its price', async () => {
    const { found, bills } = await scan(name)
    // The phone and internet plans are paid to a provider, not a brand, and only this month.
    const brands = bills.filter(
      (b) => b.type === 'subscription' && !['Mobile plan', 'Internet Service'].includes(b.name)
    )
    expect(brands.length).toBeGreaterThan(1)
    const tracked = found.filter((f) => f.alreadyTracked && f.matchedVia !== 'recurring')
    for (const bill of brands) {
      const find = tracked.find((f) => f.name === bill.name)
      expect(find, `${bill.name} in the scan`).toBeDefined()
      expect(find!.amount, `${bill.name}'s price`).toBe(bill.amount)
      // Mid's Netflix has cost what it does for six months, this one's charge still to come.
      expect(find!.evidence?.charges.length ?? find!.occurrences).toBeGreaterThanOrEqual(5)
    }
  })

  it('pays no "Streaming services" lump in the last 24 months', async () => {
    const { transactions } = await scan(name)
    const now = new Date()
    const from = new Date(now.getFullYear(), now.getMonth() - 23, 1)
    const since = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-01`
    const lumps = transactions.filter((t) => t.description === 'Streaming services')
    expect(lumps.filter((t) => t.date >= since)).toEqual([])
    expect(lumps.length).toBeGreaterThan(0)
  })
})

it("reads Mid's Netflix at 15.99, the price since it went up from 13.99", async () => {
  const { found, transactions } = await scan('Example Mid Income')
  const netflix = transactions.filter((t) => t.description === 'NETFLIX.COM AMSTERDAM')
  expect(new Set(netflix.map((t) => t.amount))).toEqual(new Set([13.99, 15.99]))
  expect(found.find((f) => f.name === 'Netflix')?.amount).toBeCloseTo(15.99, 2)
})

it("reads Mid's Microsoft 365 as a yearly plan", async () => {
  const { found } = await scan('Example Mid Income')
  const plan = found.find((f) => f.name === 'Microsoft 365')
  expect(plan?.frequency).toBe('yearly')
  expect(plan?.amount).toBeCloseTo(99.99, 2)
})
