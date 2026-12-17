/**
 * The other charts this change touched, at a phone, a tablet in landscape and two desktop sizes:
 * no label covers another label or a marker, and no text draws under 12 px once the drawing is
 * scaled to its frame. Local-first, on the example profile the app seeds there.
 */
import { expect, test } from '@playwright/test'
import { measureChart } from '../chart-label-boxes'
import { gotoServerless } from '../test-helpers'

const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]

/** Route, the chart frame to measure, and what to wait for before measuring. */
const CHARTS = [
  { name: 'Compound growth', route: 'compound', chart: 'compound-chart-frame' },
  { name: 'Rent vs buy', route: 'rentBuy', chart: 'rent-buy-chart' },
  { name: 'Emergency fund gauge', route: 'emergency', chart: 'emergency-gauge-frame' },
  { name: 'Emergency fund path', route: 'emergency', chart: 'emergency-trajectory-frame' },
  {
    name: 'Analytics income and expenses',
    route: 'analytics',
    chart: 'analytics-income-expense-chart',
  },
  { name: 'Account circles', route: 'accounts', chart: 'account-circles-chart' },
  { name: 'Budgets orbit', route: 'budgets', chart: 'budgets-orbit-chart' },
  { name: 'Dashboard overview', route: 'dashboard', chart: 'dashboard-charts' },
]

for (const viewport of VIEWPORTS) {
  test.describe(`chart labels at ${viewport.width}x${viewport.height}`, () => {
    // Local-first needs no session: start from an empty browser rather than the signed-in one.
    test.use({ viewport, storageState: { cookies: [], origins: [] } })

    for (const c of CHARTS) {
      test(`${c.name}: labels clear of each other, 12 px or more`, async ({ page }) => {
        await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
          await page.getByTestId('onboarding-skip').click()
          const confirm = page.getByTestId('confirm-accept')
          const shown = await confirm
            .waitFor({ state: 'visible', timeout: 2_000 })
            .then(() => true)
            .catch(() => false)
          if (shown) await confirm.click()
        })
        await gotoServerless(page, c.route, c.chart)
        const chart = page.getByTestId(c.chart).first()
        await chart.scrollIntoViewIfNeeded()
        await expect(chart.locator('svg[role="img"]').first()).toBeVisible()
        const m = await measureChart(chart)
        expect(m.boxes, 'the chart drew its labels').toBeGreaterThan(0)
        expect(m.clashes, 'labels clash').toEqual([])
        expect(m.minFontPx, 'text under 12 px').toBeGreaterThanOrEqual(11.95)
        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        )
        expect(sideways).toBeLessThanOrEqual(0)
      })
    }
  })
}
