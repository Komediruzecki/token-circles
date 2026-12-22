/**
 * The Budgets page's flag and month-end forecast wait for the bills, and a month gone by is judged
 * by its limits alone. Invented categories and amounts.
 *
 * - A finished month has no pace: rent paid exactly to its budget was flagged there once the
 *   forecast counted bills, which a finished month has none of.
 * - While /api/bills loaded, rent was forecast at its pace (over budget) and flagged, then
 *   corrected itself. If that read fails, the forecast says so with Retry.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest, invalidateEntity } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { dashboardBills } from '../dashboardRedesign/dashboardBills'

const ROWS = [
  { category_id: 1, category_name: 'Najam', amount: 1650, spent: 1650, budget_id: 11 },
  { category_id: 2, category_name: 'Groceries', amount: 750, spent: 300, budget_id: 12 },
]
const RENT = {
  id: 7,
  name: 'Sample Lettings',
  amount: 1650,
  frequency: 'monthly',
  due_date: '2026-06-01',
  last_paid_date: '2026-12-01',
  category_id: 1,
  is_active: 1,
  profile_id: 1,
}

const getBills = vi.hoisted(() => vi.fn(async (): Promise<unknown> => []))

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    apiGet: vi.fn(async (url: string) => {
      if (url.startsWith('/api/budgets/zero-based?')) return { allocations: ROWS }
      if (url.startsWith('/api/budgets/zero-based/summary')) return { income: 5000 }
      return []
    }),
    apiHouseholdGet: vi.fn(async () => []),
    showToast: vi.fn(),
    api: {
      getCategories: vi.fn(async () => []),
      getAccounts: vi.fn(async () => []),
      getBills,
    },
  }
})

const flush = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  for (let i = 0; i < 5; i++) await flush()
}
const squash = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim()

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 10, 12))
  __resetDataVersionsForTest()
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  host?.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  getBills.mockReset()
  getBills.mockImplementation(async () => [])
})

/** The bills read answers this. */
function billsAnswer(answer: () => Promise<unknown>) {
  getBills.mockImplementation(answer)
}

async function mount(month: number): Promise<void> {
  setPeriod({ mode: 'month', year: 2026, month })
  setPage('budgets')
  const { default: Budgets } = await import('../budgetsRedesign/BudgetsRedesign')
  dispose = render(() => <Budgets />, host)
  await settle()
}

const lead = () =>
  squash(host.querySelector('[data-test-id="budgets-pace-card"] p')?.textContent ?? '')

async function openForecast(): Promise<HTMLElement> {
  host.querySelector<HTMLButtonElement>('[data-test-id="budgets-tab-adherence"]')!.click()
  await settle()
  return host.querySelector<HTMLElement>('[data-test-id="budgets-forecast"]')!
}

describe('the flag and the forecast on Budgets', () => {
  it('judge a finished month by its limits alone: rent paid to its budget is not flagged', async () => {
    billsAnswer(async () => [])
    await mount(10)
    expect(lead()).toBe('No budgeted category is over its monthly limit.')
  })

  it('wait for the bills, then count the rent once', async () => {
    let answer: (rows: unknown) => void = () => {}
    billsAnswer(() => new Promise((resolve) => (answer = resolve)))
    await mount(11)
    expect(lead()).toBe('')
    const forecast = await openForecast()
    expect(forecast.querySelector('[data-test-id="budgets-forecast-loading"]')).not.toBeNull()

    answer([RENT])
    await settle()
    expect(squash(forecast.textContent)).toContain('Najam€1,650€0 left')
    host.querySelector<HTMLButtonElement>('[data-test-id="budgets-tab-allocations"]')?.click()
    await settle()
    expect(lead()).toBe('Every budgeted category is comfortably within its monthly limit.')
  })

  it('say the bills could not be read, with Retry, instead of forecasting without them', async () => {
    let fail = true
    billsAnswer(async () => {
      if (fail) throw new Error('offline')
      return [RENT]
    })
    await mount(11)
    const forecast = await openForecast()
    expect(squash(forecast.textContent)).toContain(
      "Couldn't load your bills, so there is no forecast yet."
    )
    fail = false
    forecast
      .querySelector<HTMLButtonElement>('[data-test-id="budgets-forecast-error"] button')!
      .click()
    await settle()
    expect(squash(forecast.textContent)).toContain('Najam€1,650€0 left')
  })

  it('share one request for the bills with the Activity feeds, and ask again after a write', async () => {
    billsAnswer(async () => [RENT])
    await mount(11)
    await dashboardBills(0)
    expect(getBills).toHaveBeenCalledTimes(1)

    invalidateEntity('bills')
    await settle()
    await dashboardBills(0)
    expect(getBills).toHaveBeenCalledTimes(2)
  })
})
