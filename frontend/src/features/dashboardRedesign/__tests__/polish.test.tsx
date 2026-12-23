import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'

const mockUnlocks = vi.fn(() => [
  { id: 'first-entry' as const, earnedOn: '2026-06-10', unlockedAt: '2026-12-13T10:00:00Z' },
  { id: 'first-budget' as const, earnedOn: '2026-09-12', unlockedAt: '2026-12-13T10:00:00Z' },
  { id: 'five-years' as const, earnedOn: '2026-12-01', unlockedAt: '2026-12-13T10:00:00Z' },
])
const mockStreak = vi.fn(() => 79)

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

import { LineChart } from '../../../components/charts'
import { monthPeriod } from '../../../utils/period'
import OverviewBadgeStrip from '../OverviewBadgeStrip'
import OverviewHero, { shortMonthTick } from '../OverviewHero'
import ProgressView from '../ProgressView'
import SpendingView from '../SpendingView'

let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('Dashboard redesign polish (PR 7)', () => {
  it('renders balanced circular streak token, newest badges first at 48 px, and See all opening Progress', () => {
    const onOpenProgress = vi.fn()
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <OverviewBadgeStrip onOpenProgress={onOpenProgress} />, host)

    const streakCircle = host.querySelector(
      '[data-test-id="badge-streak-circle"]'
    ) as HTMLButtonElement
    expect(streakCircle).not.toBeNull()
    expect(streakCircle.textContent).toContain('79')
    expect(streakCircle.textContent).toContain('months')
    expect(streakCircle.getAttribute('aria-label')).toContain('79 months in a row')

    // Interactive medallions at 48 px sorted newest earnedOn first (even when unlockedAt ties).
    const buttons = [...host.querySelectorAll('[data-test-id^="overview-badge-"]')]
    expect(buttons.map((b) => b.getAttribute('data-test-id'))).toEqual([
      'overview-badge-five-years',
      'overview-badge-first-budget',
      'overview-badge-first-entry',
    ])
    const medals = host.querySelectorAll('[data-interactive="true"]')
    expect(medals.length).toBe(3)
    expect((medals[0] as HTMLElement).style.getPropertyValue('--size')).toBe('48px')

    // Clicking the streak circle, a badge, or See all routes to Progress.
    streakCircle.click()
    ;(host.querySelector('[data-test-id="overview-badge-five-years"]') as HTMLButtonElement).click()
    ;(host.querySelector('[data-test-id="badges-see-all"]') as HTMLButtonElement).click()
    expect(onOpenProgress).toHaveBeenCalledTimes(3)
  })

  it('abbreviates monthly bar chart ticks without year collision and highlights the selected month', () => {
    expect(shortMonthTick('Jan 2026')).toBe('Jan')
    expect(shortMonthTick('Dec 2026')).toBe('Dec')
    expect(shortMonthTick('Nov')).toBe('Nov')

    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => (
        <OverviewHero
          metric="kept"
          periodLabel="November 2026"
          selectedMonthIso="2026-11"
          income={5000}
          expenses={2000}
          kept={3000}
          netWorth={166000}
          monthlyData={{
            months: [
              { month: '2026-11', income: 5000, expense: 2000 },
              { month: '2026-12', income: 5400, expense: 400 },
            ],
            labels: ['Nov 2026', 'Dec 2026'],
            monthlyLabels: ['Nov 2026', 'Dec 2026'],
            income: [5000, 5400],
            expenses: [2000, 400],
            netWorth: [166000, 171000],
          }}
          loading={false}
          error={null}
          onRetry={() => undefined}
          onMonthTrace={() => undefined}
        />
      ),
      host
    )

    // Axis ticks are compact ("Nov", "Dec") while accessible bar labels keep the full month+year.
    const bar0 = host.querySelector('[data-test-id="svg-bar-0"]')!
    expect(bar0.getAttribute('aria-label')).toContain('Nov 2026')
    const axisLabels = [...host.querySelectorAll('text')].map((n) => n.textContent)
    expect(axisLabels).toContain('Nov')
    expect(axisLabels).toContain('Dec')
    expect(axisLabels).not.toContain('Nov 2026')
    // Highlighted bar follows selectedMonthIso ("2026-11" -> €3,000, not Dec's €5,000).
    expect(host.querySelector('[data-test-id="svg-bar-end-label"]')?.textContent).toBe('€3,000')
  })

  it('filters Progress badges cleanly between All, Earned, and Remaining without points or level copy', () => {
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <ProgressView guidance={() => null} profile={() => null} />, host)

    expect(host.querySelectorAll('[data-test-id^="progress-badge-"]').length).toBe(34)

    ;(
      host.querySelector('[data-test-id="progress-badges-filter-earned"]') as HTMLButtonElement
    ).click()
    expect(host.querySelectorAll('[data-test-id^="progress-badge-"]').length).toBe(3)

    ;(
      host.querySelector('[data-test-id="progress-badges-filter-remaining"]') as HTMLButtonElement
    ).click()
    expect(host.querySelectorAll('[data-test-id^="progress-badge-"]').length).toBe(31)

    ;(
      host.querySelector('[data-test-id="progress-badges-filter-all"]') as HTMLButtonElement
    ).click()
    expect(host.querySelectorAll('[data-test-id^="progress-badge-"]').length).toBe(34)

    const text = (host.textContent ?? '').toLowerCase()
    expect(text).not.toMatch(/\bpoints?\b/)
    expect(text).not.toMatch(/\blevels?\b/)
  })

  it('keeps header transparent, matches pill typography, and resets margins for aligned paired cards', () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const featureDir = join(dir, '..')

    const headerCss = readFileSync(join(featureDir, 'DashboardHeader.module.css'), 'utf8')
    expect(headerCss).toMatch(/\.header\s*\{[^}]*background:\s*transparent;/s)
    expect(headerCss).toMatch(/\.headerStuck\s*\{[^}]*linear-gradient\(/s)
    expect(headerCss).toMatch(/\.focusPill\s*\{[^}]*font-weight:\s*500;/s)
    expect(headerCss).toMatch(/\.focusLitItem\s*\{[^}]*font-weight:\s*500;/s)

    const cardCss = readFileSync(join(featureDir, 'DashboardCard.module.css'), 'utf8')
    expect(cardCss).toMatch(/\.card\s*\{[^}]*height:\s*100%;/s)
    expect(cardCss).toMatch(/\.bodyInner\s*\{[^}]*flex:\s*1\s+1\s+auto;/s)

    for (const sheet of [
      'DashboardRedesign.module.css',
      'SpendingView.module.css',
      'SubscriptionsView.module.css',
      'WealthView.module.css',
      'ProgressView.module.css',
    ]) {
      const css = readFileSync(join(featureDir, sheet), 'utf8')
      expect(css, `${sheet} grid aligns stretch`).toMatch(
        /\.grid\s*\{[^}]*align-items:\s*stretch;/s
      )
    }

    const wealthCss = readFileSync(join(featureDir, 'WealthView.module.css'), 'utf8')
    expect(wealthCss).toMatch(/\.savingsCol\s*>\s*section\s*\{[^}]*margin:\s*0;/s)

    const progressCss = readFileSync(join(featureDir, 'ProgressView.module.css'), 'utf8')
    expect(progressCss).toMatch(/\.stepsCol\s*>\s*section\s*\{[^}]*margin:\s*0;/s)
  })

  it('reads runtime expenseByCategory.total in Spending By category and prevents penultimate LineChart tick collisions', () => {
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => (
        <>
          <SpendingView
            period={monthPeriod(2026, 11)}
            periodLabel="December 2026"
            year={2026}
            month={12}
            includeExcluded={false}
            tagId={null}
            metrics={{
              totalIncome: 5000,
              totalExpenses: 1800,
              balance: 20000,
              incomeByCategory: [],
              expenseByCategory: [
                {
                  category_id: undefined as never,
                  category_name: 'Housing',
                  category_color: '#6e9bff',
                  amount: undefined as never,
                  total: 1200,
                },
                {
                  category_id: undefined as never,
                  category_name: 'Groceries',
                  category_color: '#4ea86a',
                  amount: undefined as never,
                  total: 600,
                },
              ],
              recentTransactions: [],
              upcomingBills: [],
            }}
            yearHeatmapDays={[]}
            loadingMetrics={false}
            onCategoryTrace={() => undefined}
            onDayTrace={() => undefined}
          />
          <LineChart
            sentence="14-day pace"
            seriesLabel="This month"
            points={Array.from({ length: 14 }, (_, i) => ({
              label: `Day ${i + 1}`,
              value: (i + 1) * 100,
            }))}
            includeZero
            testId="pace-collision-check"
          />
        </>
      ),
      host
    )

    const catBars = host.querySelector('[data-test-id="spending-category-bars"]')!
    expect(catBars.textContent).toContain('Housing')
    expect(catBars.textContent).toContain('Groceries')
    expect(catBars.querySelectorAll('svg').length).toBeGreaterThanOrEqual(2)

    const paceChart = host.querySelector('[data-test-id="pace-collision-check"]')!
    const labels = [...paceChart.querySelectorAll('text')].map((n) => n.textContent)
    expect(labels).toContain('Day 14')
    expect(labels).not.toContain('Day 13')
  })
})
