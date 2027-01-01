/**
 * Monthly or yearly, as chosen before there was an account: kept beside the plan asked for
 * (planIntent.ts) until the Plans page opens on it, once.
 */
const KEY = 'plan_intent_interval'

export type PlanInterval = 'monthly' | 'annual'

export function wantPlanInterval(interval: PlanInterval): void {
  try {
    localStorage.setItem(KEY, interval)
  } catch {
    /* private mode: the Plans page opens on Monthly, where it can be changed */
  }
}

/** The one asked for, which is then forgotten; null when none was. */
export function takePlanInterval(): PlanInterval | null {
  try {
    const wanted = localStorage.getItem(KEY)
    localStorage.removeItem(KEY)
    return wanted === 'monthly' || wanted === 'annual' ? wanted : null
  } catch {
    return null
  }
}
