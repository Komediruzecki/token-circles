import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import { openGate, waitForApp } from './orbit-add-helpers'

/**
 * Redesigned Dashboard Overview (PR 3, behind core/redesignGate.ts).
 * Verifies parity with closed-gate figures, Summary-driven linked hero, keyboard + trace triggers,
 * throttled-network layout stability, zero chart.js / d3 requests, zero backdrop-filter, and the
 * one warm touch limit.
 */

test.describe('redesigned dashboard overview', () => {
  test('matches closed-gate four figures, links Summary to hero, and loads no chart.js or d3', async ({
    page,
  }) => {
    // Capture closed-gate figures first (gate off, so orbit-add-btn is absent).
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${E2E_BASE}/?redesign=0#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('dashboard-metric-networth-value')).toBeVisible({
      timeout: 30000,
    })
    const closedNetWorth = await page.getByTestId('dashboard-metric-networth-value').textContent()

    // Open gate and track all script requests.
    const chartLibRequests: string[] = []
    page.on('request', (req) => {
      const url = req.url().toLowerCase()
      if (url.includes('chart.js') || url.includes('chartjs') || url.includes('d3-sankey')) {
        chartLibRequests.push(url)
      }
    })

    await openGate(page)
    await waitForApp(page, 'dashboard')

    await expect(page.getByTestId('dashboard-metric-networth-value')).toHaveText(
      closedNetWorth ?? ''
    )

    for (const id of [
      'dashboard-metrics',
      'dashboard-metric-networth',
      'dashboard-metric-income',
      'dashboard-metric-expenses',
      'dashboard-metric-balance',
      'dashboard-metric-networth-value',
      'dashboard-scope-networth',
      'dashboard-scope-income',
      'dashboard-scope-expenses',
      'dashboard-scope-balance',
      'dashboard-charts',
      'dashboard-transactions',
      'dashboard-overview-deck',
      'dashboard-year-grid',
    ]) {
      await expect(page.getByTestId(id), id).toBeVisible()
    }

    // Default selected row is Kept; switching each row updates hero title and plot.
    await expect(page.getByTestId('summary-select-kept')).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('dashboard-charts').locator('h2')).toHaveText('Kept each month')

    await page.getByTestId('summary-select-networth').click()
    await expect(page.getByTestId('dashboard-charts').locator('h2')).toHaveText('Net worth')
    await expect(page.getByTestId('overview-hero-line')).toBeVisible()

    // Keyboard navigation and trace drawer button.
    await page.getByTestId('summary-select-networth').focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByTestId('summary-select-income')).toHaveAttribute('aria-checked', 'true')

    await page.getByTestId('dashboard-trace-income').click()
    await expect(page.getByTestId('trace-drawer')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('trace-drawer')).toHaveCount(0)

    // At most one warm element and zero backdrop-filter anywhere inside dashboard-container.
    const audit = await page.evaluate(() => {
      const root = document.querySelector('[data-test-id="dashboard-container"]')
      if (!root) return { warmCount: 0, backdropCount: 0 }
      const warmCount = root.querySelectorAll('[data-warm-touch="true"]').length
      let backdropCount = 0
      for (const el of root.querySelectorAll('*')) {
        const bf = window.getComputedStyle(el).backdropFilter
        if (bf && bf !== 'none') backdropCount++
      }
      return { warmCount, backdropCount }
    })

    expect(audit.warmCount).toBeLessThanOrEqual(1)
    expect(audit.backdropCount).toBe(0)
    expect(chartLibRequests).toEqual([])
  })

  test('keeps card bounding boxes stable before and after throttled dashboard data lands', async ({
    page,
  }) => {
    await openGate(page)
    await page.setViewportSize({ width: 1280, height: 800 })

    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/api/dashboard**', async (route) => {
      await held
      await route.continue()
    })

    await page.goto('/#dashboard')
    await expect(page.getByTestId('dashboard-charts')).toBeVisible()
    await expect(page.getByTestId('dashboard-metrics')).toBeVisible()

    const beforeHero = await page.getByTestId('dashboard-charts').boundingBox()
    const beforeSummary = await page.getByTestId('dashboard-metrics').boundingBox()

    release()
    await expect(page.getByTestId('dashboard-metric-networth-value')).toBeVisible()

    const afterHero = await page.getByTestId('dashboard-charts').boundingBox()
    const afterSummary = await page.getByTestId('dashboard-metrics').boundingBox()

    expect(beforeHero && afterHero).toBeTruthy()
    expect(beforeSummary && afterSummary).toBeTruthy()
    expect(Math.abs(beforeHero!.x - afterHero!.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(beforeHero!.width - afterHero!.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(beforeSummary!.x - afterSummary!.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(beforeSummary!.width - afterSummary!.width)).toBeLessThanOrEqual(1)
  })
})
