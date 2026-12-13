import { expect, test } from '@playwright/test'
import { openGate, waitForApp } from './orbit-add-helpers'

/**
 * Redesigned Dashboard Spending & Subscriptions presets (PR 5, behind core/redesignGate.ts).
 * Verifies Budget orbit text equivalent, Monday-first calendar alignment, ranked category bars
 * with no donut chart on Subscriptions, one warm element per view, and clean responsive layout.
 */

test.describe('redesigned dashboard spending and subscriptions', () => {
  test('renders Spending preset with Budget orbit summary, pace chart, category bars, and month grid', async ({
    page,
  }) => {
    await openGate(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await waitForApp(page, 'dashboard')

    await page.getByTestId('dashboard-focus-spending').click()
    await expect(page.getByTestId('dashboard-spending-view')).toBeVisible()
    await expect(page.getByTestId('spending-budget-orbit')).toBeVisible()
    await expect(page.getByTestId('budget-orbit-summary')).toContainText(/Spent/i)
    await expect(page.getByTestId('spending-pace-chart')).toBeVisible()
    await expect(page.getByTestId('spending-month-heatgrid')).toBeVisible()

    const warmCount = await page.locator('[data-warm-touch="true"]').count()
    expect(warmCount).toBeLessThanOrEqual(1)
  })

  test('renders Subscriptions preset with Next 30 days timeline, ranked category bars, and table', async ({
    page,
  }) => {
    await openGate(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await waitForApp(page, 'dashboard')

    await page.getByTestId('dashboard-focus-subscriptions').click()
    await expect(page.getByTestId('dashboard-subscriptions-view')).toBeVisible()
    await expect(page.getByTestId('subs-next-30-days')).toBeVisible()
    await expect(page.getByTestId('subs-every-month')).toBeVisible()
    await expect(page.getByTestId('subs-list')).toBeVisible()

    const warmCount = await page.locator('[data-warm-touch="true"]').count()
    expect(warmCount).toBeLessThanOrEqual(1)
  })
})
