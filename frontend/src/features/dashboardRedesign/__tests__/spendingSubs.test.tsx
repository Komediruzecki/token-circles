import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiModule from '../../../core/api'

const mockApiHouseholdGet = vi.fn()
vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiHouseholdGet: (...args: unknown[]) => mockApiHouseholdGet(...args),
  }
})

import { api, formatDate } from '../../../core/api'
import { setPage } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { monthPeriod } from '../../../utils/period'
import BudgetOrbit from '../BudgetOrbit'
import SpendingView, { resetOrbitDrawState } from '../SpendingView'
import SubscriptionsView from '../SubscriptionsView'

let dispose: (() => void) | undefined

function mount(node: () => ReturnType<typeof BudgetOrbit>) {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(node, host)
  return host
}

beforeEach(() => {
  // The bill list is shared between readers per write (dashboardBills.ts): start each case clean.
  __resetDataVersionsForTest()
  resetOrbitDrawState()
  setPage('dashboard')
  mockApiHouseholdGet.mockReset()
  document.body.innerHTML = ''
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('Spending preset (PR 5)', () => {
  it('renders BudgetOrbit normal, over-budget, and no-budget states with full text equivalent', () => {
    const host = mount(() => (
      <BudgetOrbit
        spent={1850}
        budget={2500}
        dayOfMonth={13}
        daysInMonth={31}
        monthLabel="December 2026"
        bills={[
          {
            id: 1,
            name: 'Mobile plan',
            amount: 24,
            day: 14,
            dueDate: '2026-12-14',
            warm: true,
          },
          { id: 2, name: 'Rent', amount: 850, day: 28, dueDate: '2026-12-28', warm: false },
        ]}
      />
    ))

    const summary = host.querySelector('[data-test-id="budget-orbit-summary"]')?.textContent ?? ''
    expect(summary).toContain('€1,850.00')
    expect(summary).toContain('€2,500.00')
    expect(summary).toContain('day 13 of 31')
    expect(summary).toContain('Mobile plan')
    expect(host.querySelector('[data-test-id="budget-orbit-arc"]')).not.toBeNull()
    expect(host.querySelectorAll('[data-warm-touch="true"]').length).toBe(1)

    // Over-budget state: centre says "€146 over".
    dispose?.()
    host.innerHTML = ''
    dispose = render(
      () => (
        <BudgetOrbit
          spent={2646}
          budget={2500}
          dayOfMonth={20}
          daysInMonth={31}
          monthLabel="December 2026"
          bills={[]}
        />
      ),
      host
    )
    expect(host.querySelector('[data-test-id="budget-orbit-primary"]')?.textContent).toBe(
      '€146 over'
    )

    // No-budget state: outer ring only, no inner arc.
    dispose?.()
    host.innerHTML = ''
    dispose = render(
      () => (
        <BudgetOrbit
          spent={420}
          budget={0}
          dayOfMonth={13}
          daysInMonth={31}
          monthLabel="December 2026"
          bills={[]}
        />
      ),
      host
    )
    expect(host.querySelector('[data-test-id="budget-orbit-arc"]')).toBeNull()
    expect(host.querySelector('[data-test-id="budget-orbit-summary"]')?.textContent).toContain(
      'no monthly budget set'
    )
  })

  it('places Dec 1, 2026 under Tuesday, shows non-month note, and handles empty budget state', async () => {
    mockApiHouseholdGet.mockResolvedValue([])
    const host = mount(() => (
      <SpendingView
        period={{
          mode: 'range',
          year: 2026,
          month: 11,
          from: '2026-11-14',
          to: '2026-12-13',
          preset: 'last30',
        }}
        periodLabel="Last 30 days"
        year={2026}
        month={12}
        includeExcluded={false}
        tagId={null}
        metrics={{
          totalIncome: 5461.12,
          totalExpenses: 253.95,
          balance: 171638.17,
          incomeByCategory: [],
          expenseByCategory: [],
          recentTransactions: [],
          upcomingBills: [],
        }}
        yearHeatmapDays={[{ date: '2026-12-01', amount: 45 }]}
        loadingMetrics={false}
        onCategoryTrace={() => undefined}
        onDayTrace={() => undefined}
      />
    ))

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="spending-monthly-note"]')).not.toBeNull()
    })

    expect(host.querySelector('[data-test-id="spending-monthly-note"]')?.textContent).toContain(
      'Budgets are monthly. Showing December 2026.'
    )
    expect(host.querySelector('[data-test-id="spending-budget-orbit"]')?.textContent).toContain(
      'Set a budget to see what is left this month.'
    )

    // Verify Dec 1, 2026 sits under Tuesday (weekday index 1 in Monday-first grid).
    const grid = host.querySelector('[data-test-id="spending-month-heatgrid"]')!
    const dec1 = grid.querySelector('[data-date="2026-12-01"]')
    expect(dec1?.getAttribute('data-weekday')).toBe('1')

    // Clean check for normal month mode hides the non-month note.
    dispose?.()
    host.innerHTML = ''
    dispose = render(
      () => (
        <SpendingView
          period={monthPeriod(2026, 11)}
          periodLabel="December 2026"
          year={2026}
          month={12}
          includeExcluded={false}
          tagId={null}
          metrics={null}
          yearHeatmapDays={[]}
          loadingMetrics={false}
          onCategoryTrace={() => undefined}
          onDayTrace={() => undefined}
        />
      ),
      host
    )
    expect(host.querySelector('[data-test-id="spending-monthly-note"]')).toBeNull()
  })
})

describe('Subscriptions preset (PR 5)', () => {
  it('clusters four charges on the same day so all four are reachable, uses ranked bars, and limits warm accent to one', async () => {
    vi.spyOn(api, 'getBills').mockResolvedValue([
      {
        id: 1,
        name: 'Mobile plan',
        amount: 24,
        due_date: '2026-12-14',
        next_due_date: '2026-12-14',
        category_id: 1,
        recurring: true,
        frequency: 'monthly',
        type: 'subscription',
        is_active: true,
        last_paid_date: null,
        profile_id: 1,
      },
      {
        id: 2,
        name: 'Internet',
        amount: 39,
        due_date: '2026-12-15',
        next_due_date: '2026-12-15',
        category_id: 1,
        recurring: true,
        frequency: 'monthly',
        type: 'bill',
        is_active: true,
        last_paid_date: null,
        profile_id: 1,
      },
    ] as never)

    vi.spyOn(api, 'getRecurring').mockResolvedValue([
      {
        id: 101,
        description: 'Cloud Storage',
        amount: 9.99,
        type: 'expense',
        frequency: 'monthly',
        next_date: '2027-01-01',
        category_id: 1,
        category_name: 'Subscriptions',
        category_color: null,
        day_of_month: 1,
        notes: null,
        profile_id: 1,
      },
      {
        id: 102,
        description: 'Music Stream',
        amount: 10.99,
        type: 'expense',
        frequency: 'monthly',
        next_date: '2027-01-01',
        category_id: 1,
        category_name: 'Subscriptions',
        category_color: null,
        day_of_month: 1,
        notes: null,
        profile_id: 1,
      },
      {
        id: 103,
        description: 'News Digest',
        amount: 12.0,
        type: 'expense',
        frequency: 'monthly',
        next_date: '2027-01-01',
        category_id: 1,
        category_name: 'Subscriptions',
        category_color: null,
        day_of_month: 1,
        notes: null,
        profile_id: 1,
      },
      {
        id: 104,
        description: 'Domain Hosting',
        amount: 120.0,
        type: 'expense',
        frequency: 'yearly',
        next_date: '2027-01-01',
        category_id: 2,
        category_name: 'Services',
        category_color: null,
        day_of_month: 1,
        notes: null,
        profile_id: 1,
      },
    ] as never)

    const host = mount(() => <SubscriptionsView today="2026-12-13" />)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="subs-cluster-2027-01-01"]')).not.toBeNull()
    })

    // Only one warm accent dot even though two bills are within 3 days (Dec 14 and Dec 15).
    expect(host.querySelectorAll('[data-warm-touch="true"]').length).toBe(1)

    // Uses RankedBars instead of a donut chart.
    expect(host.querySelector('[data-test-id="subs-category-bars"]')).not.toBeNull()

    // Click the 4-charge cluster on Jan 1, 2027 and verify all four items are listed.
    const clusterBtn = host.querySelector(
      '[data-test-id="subs-cluster-2027-01-01"]'
    ) as HTMLButtonElement
    clusterBtn.click()

    const detail = host.querySelector('[data-test-id="subs-cluster-detail"]')!
    expect(detail.textContent).toContain(formatDate('2027-01-01'))
    expect(detail.textContent).toContain('Cloud Storage')
    expect(detail.textContent).toContain('Music Stream')
    expect(detail.textContent).toContain('News Digest')
    expect(detail.textContent).toContain('Domain Hosting')
    expect(detail.querySelectorAll('[data-test-id^="subs-cluster-item-"]').length).toBe(4)
  })

  it('shows empty state when no bills or recurring items exist', async () => {
    vi.spyOn(api, 'getBills').mockResolvedValue([])
    vi.spyOn(api, 'getRecurring').mockResolvedValue([])

    const host = mount(() => <SubscriptionsView today="2026-12-13" />)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="subs-list"]')?.textContent).toContain(
        'No recurring bills or subscriptions yet.'
      )
    })
  })
})
