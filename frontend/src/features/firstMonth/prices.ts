/**
 * What Basic costs and holds, as the Plans page has it: from GET /api/plans, which also decides who
 * is shown the price of a named day. Until it answers, and when it can't be reached, the figures
 * below stand in, which prices.test.ts holds to worker/src/plans.ts. The dated price is among them:
 * in doubt about the country the server shows it too (worker/src/priceList.ts).
 */
import { createSignal } from 'solid-js'
import { language } from '../../../../shared/i18n/languages'
import { withinTime } from '../../core/loadFailure'

export interface BasicPlan {
  monthly: number
  annual: number
  /** The prices of a named day, YYYY-MM-DD; null for a visitor who isn't shown them. */
  reference: { date: string; monthly: number; annual: number } | null
  reminders: number
  receipts: number
  connections: number
}

export const BASIC: BasicPlan = {
  monthly: 3,
  annual: 30,
  reference: { date: '2026-09-10', monthly: 3, annual: 30 },
  reminders: 500,
  receipts: 500,
  connections: 2,
}

interface Answer {
  plans?: {
    id: string
    monthlyPriceUsd: number
    annualPriceUsd: number
    reference?: BasicPlan['reference']
    limits: {
      receiptsPerProfile: number | null
      remindersPerMonth: number | null
      apiTokens: number | null
    }
  }[]
}

/** Basic in the server's answer, or null when it isn't in there. */
export function basicOf(answer: Answer): BasicPlan | null {
  const plan = answer.plans?.find(({ id }) => id === 'basic')
  if (!plan) return null
  const { limits } = plan
  return {
    monthly: plan.monthlyPriceUsd,
    annual: plan.annualPriceUsd,
    reference: plan.reference ?? null,
    reminders: limits.remindersPerMonth ?? BASIC.reminders,
    receipts: limits.receiptsPerProfile ?? BASIC.receipts,
    connections: limits.apiTokens ?? BASIC.connections,
  }
}

/** Basic now, asked for once. */
export function createBasicPlan(): () => BasicPlan {
  const [plan, setPlan] = createSignal(BASIC)
  const api = (import.meta.env.VITE_API_URL ?? '') as string
  void withinTime(fetch(`${api}/api/plans`, { headers: { 'X-Language': language() } }))
    .then(async (res) => (res.ok ? basicOf((await res.json()) as Answer) : null))
    .then((answer) => {
      if (answer) setPlan(answer)
    })
    .catch(() => {
      // The figures above stand.
    })
  return plan
}
