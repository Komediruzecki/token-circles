import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'

const mockUnlocks = vi.fn(() => [
  { id: 'first-entry' as const, earnedOn: '2026-06-10', unlockedAt: '2026-06-10T10:00:00Z' },
  { id: 'first-budget' as const, earnedOn: '2026-09-12', unlockedAt: '2026-09-12T10:00:00Z' },
  { id: 'five-years' as const, earnedOn: '2026-12-01', unlockedAt: '2026-12-01T10:00:00Z' },
])
const mockStreak = vi.fn(() => 79)

vi.mock('../../../core/achievementsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AchievementsStoreModule>()
  return {
    ...actual,
    unlocks: () => mockUnlocks(),
    streak: () => mockStreak(),
  }
})

import OverviewBadgeStrip from '../OverviewBadgeStrip'

let dispose: (() => void) | undefined

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('Dashboard redesign polish (PR 7)', () => {
  it('renders circular streak token, bigger interactive medallions, and See all opening Progress', () => {
    const onOpenProgress = vi.fn()
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <OverviewBadgeStrip onOpenProgress={onOpenProgress} />, host)

    const streakCircle = host.querySelector(
      '[data-test-id="badge-streak-circle"]'
    ) as HTMLButtonElement
    expect(streakCircle).not.toBeNull()
    expect(streakCircle.textContent).toContain('79')
    expect(streakCircle.getAttribute('aria-label')).toContain('79 months in a row')

    // Interactive medallions at 46 px so hover tilt/orbit/glow works.
    const medals = host.querySelectorAll('[data-interactive="true"]')
    expect(medals.length).toBe(3)
    expect((medals[0] as HTMLElement).style.getPropertyValue('--size')).toBe('46px')

    // Clicking the streak circle, a badge, or See all routes to Progress.
    streakCircle.click()
    ;(host.querySelector('[data-test-id="overview-badge-five-years"]') as HTMLButtonElement).click()
    ;(host.querySelector('[data-test-id="badges-see-all"]') as HTMLButtonElement).click()
    expect(onOpenProgress).toHaveBeenCalledTimes(3)
  })

  it('keeps header background transparent at rest and stretches paired cards to equal heights', () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const featureDir = join(dir, '..')

    const headerCss = readFileSync(join(featureDir, 'DashboardHeader.module.css'), 'utf8')
    expect(headerCss).toMatch(/\.header\s*\{[^}]*background:\s*transparent;/s)
    expect(headerCss).toMatch(/\.headerStuck\s*\{[^}]*linear-gradient\(/s)

    const cardCss = readFileSync(join(featureDir, 'DashboardCard.module.css'), 'utf8')
    expect(cardCss).toMatch(/\.card\s*\{[^}]*height:\s*100%;/s)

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
    expect(wealthCss).toMatch(/\.savingsCol\s*>\s*section\s*\{[^}]*margin-bottom:\s*0;/s)

    const progressCss = readFileSync(join(featureDir, 'ProgressView.module.css'), 'utf8')
    expect(progressCss).toMatch(/\.stepsCol\s*>\s*section\s*\{[^}]*margin-bottom:\s*0;/s)
  })
})
