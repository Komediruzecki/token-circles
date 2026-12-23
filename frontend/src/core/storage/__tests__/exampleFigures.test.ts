/**
 * The figures the 21 December 2026 audit found wrong on Example Mid Income, read on the real seed
 * through the local router as the pages read them.
 *
 * - Emergency Fund averaged 13 months, 11 days of last December and 21 of this one each counted
 *   as a whole month: 4,403 a month. Over its twelve full months, without the 1,890 lent to
 *   friends that no other total counts, it is 4,606 (shared/emergencyFund.ts).
 * - Budgets forecast Subscriptions 38 over its 140 (spent 120.91 carried forward over the month);
 *   the 11.98 its bills still ask makes it 137.63, under (shared/budgetForecast.ts).
 * - Progress said Housing was running hot for rent paid once, at exactly its budget.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { billsByCategory } from '../../../../../shared/billsDue'
import { allocationList, forecastRows } from '../../../features/budgetsRedesign/budgetsMath'
import { buildAdvice } from '../../achievements/advice'
import { getDB, seedDemoProfiles } from '../idb'
import { routeApiRequest } from '../localApiRouter'
import type { AdviceInput } from '../../achievements/advice'

type Row = Record<string, any>
const TODAY = '2026-12-21'

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 21, 12))
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await seedDemoProfiles()
  const mid = ((await db.getAll('profiles')) as Row[]).find((p) => p.name === 'Example Mid Income')!
  localStorage.setItem('currentProfileId', String(mid.id))
  localStorage.removeItem('selectedProfileIds')
}, 120_000)

async function get(path: string): Promise<any> {
  const res = await routeApiRequest(`/api${path}`, { method: 'GET' })
  expect(res.status, `GET ${path}`).toBe(200)
  return res.json()
}

describe('Example Mid Income on 21 December 2026', () => {
  it('Emergency Fund averages its twelve full months, without money lent', async () => {
    const fund = await get('/calculator/emergency-fund')
    expect(fund).toMatchObject({
      avgMonthlyExpenses: 4606,
      totalEmergencyFund: 19400,
      monthsWithData: 12,
      monthsOfCoverage: 4.2,
    })
    // Six months of cover is 27,638: 8,238 to go.
    expect(fund.coverage[1].required - fund.totalEmergencyFund).toBe(8238)
  })

  it('Budgets forecasts Subscriptions under its limit, and Housing at it', async () => {
    const allocations = allocationList(await get('/budgets/zero-based?month=2026-12'))
    const bills = billsByCategory(await get('/bills'), TODAY)
    const rows = forecastRows(allocations, (r) => r.allocated, 21, 31, bills)
    const byName = new Map(rows.map((r) => [r.category_name, r]))
    expect(byName.get('Subscriptions')).toMatchObject({
      spent: 120.91,
      projected: 137.63,
      diff: 2.37,
    })
    expect(byName.get('Housing')).toMatchObject({ spent: 1650, projected: 1650, diff: 0 })
  })

  it('Progress raises no budget warning for rent paid at its budget', async () => {
    const db = await getDB()
    const pid = Number(localStorage.getItem('currentProfileId'))
    const own = async (store: string) =>
      (await db.getAllFromIndex(store as never, 'by_profile' as never, pid as never)) as Row[]
    const input = {
      transactions: await own('transactions'),
      budgets: await own('budgets'),
      goals: [],
      importLogs: [],
      loans: [],
      categories: await own('categories'),
      bills: await get('/bills'),
      selfHosted: false,
      today: TODAY,
      dismissed: [],
    } as unknown as AdviceInput
    const drift = buildAdvice(input).filter((c) => c.kind === 'budget-drift')
    expect(drift.map((c) => c.title)).not.toContain('Housing is running hot')
    expect(drift.map((c) => c.title)).not.toContain('Subscriptions is running hot')
  })
})
