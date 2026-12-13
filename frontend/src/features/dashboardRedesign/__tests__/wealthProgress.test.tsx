import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CIRCLE_NAMES } from '../../../../../shared/guidance/circles'
import { ACHIEVEMENTS } from '../../../core/achievements/definitions'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'
import type * as PortfolioHoldingsModule from '../../../core/portfolioHoldings'

vi.mock('../../../components/guidance/DashboardNextStep', () => ({
  default: () => <div data-test-id="next-step" />,
}))

const mockHoldings = vi.fn()
vi.mock('../../../core/portfolioHoldings', async (importOriginal) => {
  const actual = await importOriginal<typeof PortfolioHoldingsModule>()
  return {
    ...actual,
    householdHoldings: (...args: unknown[]) => mockHoldings(...args),
  }
})

const mockUnlocks = vi.fn(() => [
  { id: 'first-entry' as const, earnedOn: '2026-06-10', unlockedAt: '2026-06-10T10:00:00Z' },
  { id: 'first-budget' as const, earnedOn: '2026-12-13', unlockedAt: '2026-12-13T12:00:00Z' },
])
const mockStreak = vi.fn(() => 7)

vi.mock('../../../core/achievementsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AchievementsStoreModule>()
  return {
    ...actual,
    unlocks: () => mockUnlocks(),
    streak: () => mockStreak(),
  }
})

import { api } from '../../../core/api'
import { setPage } from '../../../core/appStore'
import ProgressView, { SEEN_BADGES_STORAGE_KEY } from '../ProgressView'
import WealthView from '../WealthView'

let dispose: (() => void) | undefined

function mount(fn: () => ReturnType<typeof WealthView>) {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(fn, host)
  return host
}

beforeEach(() => {
  localStorage.clear()
  setPage('dashboard')
  mockHoldings.mockReset()
  document.body.innerHTML = ''
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('Wealth preset (PR 6)', () => {
  it('renders Net worth line, ranked Accounts, SavingsGauge hooks, and ranked Holdings bars', async () => {
    vi.spyOn(api, 'getAccounts').mockResolvedValue([
      { id: 1, name: 'Checking', type: 'checking', currency: 'EUR', balance: 4200, profile_id: 1 },
      {
        id: 2,
        name: 'Brokerage',
        type: 'investment',
        currency: 'EUR',
        balance: 27000,
        profile_id: 1,
      },
    ] as never)
    mockHoldings.mockResolvedValue([
      { id: 10, ticker: 'VWCE', shares: 100, purchase_price: 120 },
      { id: 11, ticker: 'SXR8', shares: 25, purchase_price: 600 },
    ])

    const host = mount(() => (
      <WealthView
        periodLabel="December 2026"
        netWorth={171638.17}
        monthlyData={{
          labels: ['Nov', 'Dec'],
          monthlyLabels: ['Nov', 'Dec'],
          income: [5000, 5461],
          expenses: [2000, 254],
          netWorth: [166448.9, 171638.17],
        }}
        loadingCharts={false}
        chartsError={null}
        onRetryCharts={() => undefined}
        onTraceNetWorth={() => undefined}
        guidance={null}
        profile={null}
      />
    ))

    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="wealth-account-row"]').length).toBe(2)
      expect(host.querySelector('[data-test-id="wealth-holdings-bars"]')).not.toBeNull()
    })

    // SavingsGauge hook is preserved in Wealth.
    expect(host.querySelector('[data-test-id="savings-gauge"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="wealth-networth-line"]')).not.toBeNull()

    // Accounts ranked descending by balance (Brokerage before Checking).
    const rows = [...host.querySelectorAll('[data-test-id="wealth-account-row"]')]
    expect(rows[0]?.textContent).toContain('Brokerage')
    expect(rows[1]?.textContent).toContain('Checking')
  })
})

describe('Progress preset (PR 6)', () => {
  it('uses real CIRCLE_NAMES, renders all 34 ACHIEVEMENTS, and contains zero points or level text', () => {
    const host = mount(() => (
      <ProgressView
        guidance={() =>
          ({
            placement: {
              current: 3,
              provisional: false,
              next: null,
              circles: [1, 2, 3, 4, 5, 6, 7].map((n) => ({
                circle: n,
                name: CIRCLE_NAMES[n as keyof typeof CIRCLE_NAMES],
                reached: n < 3,
                checks: [],
              })),
            },
          }) as never
        }
        profile={() => 'Ana'}
      />
    ))

    // Names the household profile.
    expect(host.querySelector('[data-test-id="progress-profile-note"]')?.textContent).toContain(
      'Showing progress for Ana.'
    )

    // All 7 real circle names from CIRCLE_NAMES.
    for (const num of [1, 2, 3, 4, 5, 6, 7] as const) {
      expect(host.querySelector(`[data-test-id="progress-circle-${num}"]`)?.textContent).toContain(
        CIRCLE_NAMES[num]
      )
    }
    expect(host.querySelector('[data-test-id="progress-circles-card"]')?.textContent).toContain(
      `Circle 3 of 7: ${CIRCLE_NAMES[3]}`
    )

    // All 34 real badges rendered.
    const tiles = host.querySelectorAll('[data-test-id^="progress-badge-"]')
    expect(tiles.length).toBe(ACHIEVEMENTS.length)
    expect(ACHIEVEMENTS.length).toBe(34)

    // Real streak shown.
    expect(host.querySelector('[data-test-id="progress-streak-value"]')?.textContent).toBe(
      '7 months in a row'
    )

    // Strict Fable PR 6 rule: zero "points" or "level" words in the view.
    const text = (host.textContent ?? '').toLowerCase()
    expect(text).not.toMatch(/\bpoints?\b/)
    expect(text).not.toMatch(/\blevels?\b/)
  })

  it('wipes a newly earned badge once on first screen appearance and never replays on remount', () => {
    // Previously seen only 'first-entry'; 'first-budget' is newly earned.
    localStorage.setItem(SEEN_BADGES_STORAGE_KEY, JSON.stringify(['first-entry']))

    const host = mount(() => <ProgressView guidance={() => null} profile={() => null} />)

    const oldTile = host.querySelector('[data-test-id="progress-badge-first-entry"]')
    const newTile = host.querySelector('[data-test-id="progress-badge-first-budget"]')
    expect(oldTile?.getAttribute('data-badge-wipe')).toBeNull()
    expect(newTile?.getAttribute('data-badge-wipe')).toBe('true')

    // Remounting after the badge was seen must NOT replay the wipe.
    dispose?.()
    host.innerHTML = ''
    dispose = render(() => <ProgressView guidance={() => null} profile={() => null} />, host)
    const afterRemount = host.querySelector('[data-test-id="progress-badge-first-budget"]')
    expect(afterRemount?.getAttribute('data-badge-wipe')).toBeNull()
  })
})
