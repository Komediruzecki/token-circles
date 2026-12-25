/**
 * The Summary's figures while they are read again. After an entry is added the same month's figures stay
 * up until the new ones are in; they used to go blank for as long as the answer took. Another month's figures do wait: the old month's under the new month's name would be wrong.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiModule from '../../../core/api'
import type * as GuidanceModule from '../../../core/guidance'

vi.mock('../../../components/guidance/DashboardNextStep', () => ({
  default: () => <div data-test-id="next-step" />,
}))
// The circles are not what these tests look at, and working them out reads on after a test has ended.
vi.mock('../../../core/guidance', async (importOriginal) => ({
  ...(await importOriginal<typeof GuidanceModule>()),
  useGuidance: () => () => null,
}))
vi.mock('../../../components/Dashboard/SavingsGauge', () => ({
  default: () => <div data-test-id="savings-gauge" />,
}))

const mockApiHouseholdGet = vi.fn()
vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiHouseholdGet: (...args: unknown[]) => mockApiHouseholdGet(...args),
  }
})

import { api } from '../../../core/api'
import { setPage } from '../../../core/appStore'
import { invalidateEntity } from '../../../core/dataVersions'
import { setPeriod } from '../../../core/periodStore'
import { monthPeriod } from '../../../utils/period'
import { FIGURE_WAIT_HOLD_MS } from '../AnimatedFigure'
import DashboardRedesign from '../DashboardRedesign'

let dispose: (() => void) | undefined
/** Each read of the figures waits here until the test answers it. */
let answers: ((expenses: number) => void)[] = []

const figures = (expenses: number) => ({
  totalIncome: 2000,
  totalExpenses: expenses,
  balance: 1000,
  momBalanceDelta: null,
  momIncomeDelta: null,
  momExpenseDelta: null,
  comparedWith: null,
  incomeByCategory: [],
  expenseByCategory: [],
  recentTransactions: [],
  upcomingBills: [],
})

beforeEach(() => {
  localStorage.clear()
  answers = []
  setPage('dashboard')
  window.history.replaceState(null, '', '#dashboard?period=2021-03')
  setPeriod(monthPeriod(2021, 2))
  mockApiHouseholdGet.mockReset().mockResolvedValue({})
  vi.spyOn(api, 'getDashboard').mockImplementation(
    () =>
      new Promise((resolve) => {
        answers.push((expenses) => {
          resolve(figures(expenses) as never)
        })
      })
  )
  vi.spyOn(api, 'getDashboardCharts').mockResolvedValue({
    monthly: [{ month: '2021-03', income: 2000, expense: 120 }],
    cashFlow: [],
    currency: 'EUR',
  })
  vi.spyOn(api, 'getNetWorth').mockResolvedValue({ totalNetWorth: 1000, timeline: [] })
  vi.spyOn(api, 'getTags').mockResolvedValue([])
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(() => <DashboardRedesign />, host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

const spent = () => document.querySelector('[data-test-id="dashboard-metric-expenses"]')

async function firstFigures(): Promise<void> {
  await vi.waitFor(() => {
    expect(answers).toHaveLength(1)
  })
  answers[0](120)
  await vi.waitFor(() => {
    expect(spent()?.textContent).toContain('120')
  })
}

describe('the Summary, read again', () => {
  it('keeps the month’s figures up after an entry is added', async () => {
    await firstFigures()
    invalidateEntity('dashboard')
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2)
    })
    // Longer than a figure holds before it gives way to a bar.
    await new Promise((resolve) => setTimeout(resolve, FIGURE_WAIT_HOLD_MS + 50))
    expect(spent()?.textContent).toContain('120')
    answers[1](145)
    await vi.waitFor(() => {
      expect(spent()?.textContent).toContain('145')
    })
  })

  it('waits for the figures of another month', async () => {
    await firstFigures()
    setPeriod(monthPeriod(2021, 1))
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2)
    })
    await vi.waitFor(() => {
      expect(spent()?.textContent ?? '').not.toContain('120')
    })
  })
})
