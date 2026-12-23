import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'
import type * as ApiModule from '../../../core/api'
import type * as GuidanceModule from '../../../core/guidance'
import type { Profile } from '../../../types/models'

const mockUnlocks = vi.fn<() => ReturnType<typeof AchievementsStoreModule.unlocks>>(() => [])
const mockStreak = vi.fn(() => 0)

vi.mock('../../../core/achievementsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AchievementsStoreModule>()
  return {
    ...actual,
    // Worked out: the cards show what it earned.
    snapshot: () => ({}),
    badgesRead: () => 'ready' as const,
    unlocks: () => mockUnlocks(),
    streak: () => mockStreak(),
  }
})

vi.mock('../../../components/guidance/DashboardNextStep', () => ({
  default: () => <div data-test-id="next-step" />,
}))
// The circles are not what these tests look at, and working them out reads on after a test has ended.
vi.mock('../../../core/guidance', async (importOriginal) => ({
  ...(await importOriginal<typeof GuidanceModule>()),
  useGuidance: () => () => null,
}))

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiHouseholdGet: vi.fn().mockResolvedValue({ dates: {} }),
  }
})

import { api } from '../../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import DashboardRedesign from '../DashboardRedesign'
import OverviewBadgeStrip from '../OverviewBadgeStrip'
import ProgressView from '../ProgressView'

const VIEW_ONLY = {
  id: 2,
  name: 'Robin Sample',
  created_at: '2026-01-01T00:00:00.000Z',
  visibility: 'household_view',
  is_owner: false,
} as unknown as Profile

const TOTALS_ONLY = {
  id: 3,
  name: 'Kim Sample',
  created_at: '2026-01-01T00:00:00.000Z',
  visibility: 'household_summary',
  is_owner: false,
} as unknown as Profile

let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
  mockUnlocks.mockReturnValue([])
  mockStreak.mockReturnValue(0)
  setPage('dashboard')
  window.history.replaceState(null, '', '#dashboard')
  vi.spyOn(api, 'getDashboard').mockResolvedValue({
    totalIncome: 1000,
    totalExpenses: 400,
    balance: 2000,
    incomeByCategory: [],
    expenseByCategory: [],
    recentTransactions: [],
    upcomingBills: [],
  } as never)
  vi.spyOn(api, 'getDashboardCharts').mockResolvedValue({
    monthly: [{ month: '2026-12', income: 1000, expense: 400 }],
    cashFlow: [],
    currency: 'EUR',
  })
  vi.spyOn(api, 'getNetWorth').mockResolvedValue({
    totalNetWorth: 2000,
    timeline: [{ month: '2026-12', balance: 2000, netChange: 600 }],
  })
  vi.spyOn(api, 'getTags').mockResolvedValue([])
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  setProfiles([])
  setCurrentProfile(null)
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('redesigned Dashboard streak nudges on read-only profiles', () => {
  it('shows quiet non-actionable copy in OverviewBadgeStrip on View only', () => {
    setProfiles([VIEW_ONLY])
    setCurrentProfile(VIEW_ONLY)
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <OverviewBadgeStrip onOpenProgress={() => undefined} />, host)

    const circle = host.querySelector('[data-test-id="badge-streak-circle"]') as HTMLButtonElement
    expect(circle.getAttribute('aria-label')).toBe('No streak yet. Open Progress')
    expect(circle.title).toBe('No streak yet')
    expect(host.textContent).toContain('No badges earned yet.')
    expect(host.textContent).not.toContain('Start a streak')
    expect(host.textContent).not.toContain('Your first badge lands after three entries in a month.')
  })

  it('shows quiet non-actionable copy in ProgressView on View only and hides owner next steps', () => {
    setProfiles([VIEW_ONLY])
    setCurrentProfile(VIEW_ONLY)
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <ProgressView guidance={() => null} profile={() => null} />, host)

    expect(host.querySelector('[data-test-id="progress-next-steps"]')).toBeNull()
    expect(host.querySelector('[data-test-id="progress-streak-value"]')?.textContent).toBe(
      'No streak yet'
    )
    expect(host.textContent).not.toContain('Start a streak')
    expect(host.textContent).not.toContain('Three entries in a month starts your streak.')
    // The streak's rule sits in the info popover beside the title, not under the figure.
    const info = host.querySelector('[data-test-id="progress-streak-info"]')
    expect(info?.getAttribute('aria-label')).toBe('About Streak')
    expect(host.textContent).not.toContain('three or more recorded entries')
  })

  it('hides next step and badge strip on Overview and replaces ProgressView with TotalsOnlyNote on Totals only', async () => {
    setProfiles([TOTALS_ONLY])
    setCurrentProfile(TOTALS_ONLY)
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <DashboardRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="dashboard-metrics"]')).not.toBeNull()
    })

    expect(host.querySelector('[data-test-id="next-step"]')).toBeNull()
    expect(host.querySelector('[data-test-id="badge-rail"]')).toBeNull()
    expect(host.textContent).not.toContain('Start a streak')
    expect(host.textContent).not.toContain('Your first badge lands after three entries in a month.')

    ;(host.querySelector('[data-test-id="dashboard-focus-progress"]') as HTMLButtonElement).click()
    expect(host.querySelector('[data-test-id="dashboard-progress-view"]')).toBeNull()
    expect(host.querySelector('[data-widget-note="totals-only"]')).not.toBeNull()
    expect(host.textContent).not.toContain('Start a streak')
    expect(host.textContent).not.toContain('Three entries in a month starts your streak.')
  })
})
