/**
 * What the app knows beside the calculator: the pay that arrived last, and the monthly income in
 * the retirement plan. Always the active profile's own, never the household's.
 */
import { latestMonthPay, salaryCategoryIds, salarySince } from '../../../../shared/salary'
import { apiGet, apiPatch, listRows } from '../../core/api'
import type { RetirementSettings } from '../../../../shared/retirementSettings'
import type { MonthPay, SalaryCategory, SalaryEntry } from '../../../../shared/salary'

/** The calculator counts in euro whatever the app's currency is. */
export const PAY_CURRENCY = 'EUR'
const PLAN = '/api/retirement/settings'

export interface Whose {
  /** The profile's id, which every request names. */
  id: number
  /** The app's currency. */
  base: string
}

/** The pay of this month, or of the last one. Null when there is none, or none known in euro. */
export async function loadSalary(whose: Whose, today: string): Promise<MonthPay | null> {
  const own = <T extends { profile_id?: number | null }>(rows: T[]) =>
    rows.filter((row) => (row.profile_id ?? whose.id) === whose.id)
  const row = { profileId: whose.id }
  const categories = await apiGet('/api/categories', 'active', row)
  const ids = salaryCategoryIds(own(listRows<SalaryCategory & Owned>(categories)))
  // Without a category the list would answer every income.
  if (ids.size === 0) return null
  const query = new URLSearchParams({
    type: 'income',
    startDate: salarySince(today),
    endDate: today,
    category_ids: [...ids].join(),
  })
  const entries = await apiGet(`/api/transactions?${query.toString()}`, 'active', row)
  return latestMonthPay(
    own(listRows<SalaryEntry & Owned>(entries)),
    ids,
    today,
    PAY_CURRENCY,
    whose.base
  )
}

interface Owned {
  profile_id?: number | null
}

export interface PlanIncome {
  /** The plan's monthly income, in cents. */
  cents: number
  /** Whether the plan counts it: its Simple asks for what is put away instead. */
  counts: boolean
}

const incomeOf = (settings: RetirementSettings): PlanIncome => ({
  cents: Math.round(settings.monthlyIncome * 100),
  counts: settings.mode === 'advanced',
})

export async function loadPlanIncome(whose: Whose): Promise<PlanIncome> {
  const answer = await apiGet<{ settings: RetirementSettings }>(PLAN, 'active', {
    profileId: whose.id,
  })
  return incomeOf(answer.settings)
}

export interface IncomeChange {
  settings: RetirementSettings
  before: { monthlyIncome: number | null }
}

/** Put `income` in the plan of `profileId` and nothing else; null is "not set". */
export const changePlanIncome = (profileId: number, income: number | null): Promise<IncomeChange> =>
  apiPatch<IncomeChange>(PLAN, { monthlyIncome: income }, { profileId })
