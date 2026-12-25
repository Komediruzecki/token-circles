import { expect, test } from '@playwright/test'
import { login, navigateToRoute } from './test-helpers'

// Structural assertions target stable `data-test-id` hooks, never user-visible copy: a card
// renamed from "Recent Transactions" to "Transactions" must not break a smoke test. See
// tests/README.md for the test-id convention.
test.describe('Dashboard @smoke', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'dashboard')
    // The metrics grid renders once the dashboard data resolves; use it as the ready signal so
    // the per-test assertions below don't race the initial fetch (slow under parallel CI load).
    await expect(page.getByTestId('dashboard-metrics')).toBeVisible({ timeout: 15000 })
  })

  test('renders the page header and focus selector', async ({ page }) => {
    await expect(page.getByTestId('dashboard-header')).toBeVisible()
    await expect(page.getByTestId('dashboard-focus-list')).toBeVisible()
    // The scripts that ran before the app (theme-init.js) left the browser's own globals alone:
    // window.screen is still the Screen object, which accessibility checkers read.
    expect(await page.evaluate(() => typeof window.screen.width)).toBe('number')
  })

  test('shows the net worth, income and expense metric cards', async ({ page }) => {
    await expect(page.getByTestId('dashboard-metric-networth')).toBeVisible()
    await expect(page.getByTestId('dashboard-metric-income')).toBeVisible()
    await expect(page.getByTestId('dashboard-metric-expenses')).toBeVisible()
  })

  test('shows a rendered net worth value', async ({ page }) => {
    const value = page.getByTestId('dashboard-metric-networth-value')
    await expect(value).toBeVisible()
    await expect(value).toHaveText(/\d/) // a formatted money amount, currency-agnostic
  })

  test('shows the charts region', async ({ page }) => {
    await expect(page.getByTestId('dashboard-charts')).toBeVisible()
  })

  test('shows the transactions strip with recent activity', async ({ page }) => {
    // The overview deck's Transactions panel (renamed from "Recent Transactions"). It renders when
    // the profile has recent activity, which the demo data provides — this is the assertion whose
    // raw-string predecessor silently broke when the card title changed.
    await expect(page.getByTestId('dashboard-transactions')).toBeVisible()
    await expect(page.getByTestId('dashboard-transaction-item').first()).toBeVisible()
  })

  test('exposes the header actions and Views panel controls', async ({ page }) => {
    await expect(page.getByTestId('dashboard-views')).toBeVisible()
    await page.getByTestId('dashboard-views').click()
    await expect(page.getByTestId('dashboard-views-row-metrics')).toBeVisible()
    await page.getByTestId('dashboard-views-more').click()
    await expect(page.getByTestId('dashboard-refresh')).toBeVisible()
    // Escape shuts the menu, then the panel.
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('dashboard-refresh')).toHaveCount(0)
    await expect(page.getByTestId('dashboard-panel-views')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('dashboard-panel-views')).toHaveCount(0)
  })

  test('toggles Overview cards from the Views panel', async ({ page }) => {
    await page.getByTestId('dashboard-views').click()
    const metricsRow = page.getByTestId('dashboard-views-row-metrics')
    await expect(metricsRow).toBeVisible()
    await metricsRow.click()
    await expect(page.getByTestId('dashboard-metrics')).toHaveCount(0)
    await metricsRow.click()
    await expect(page.getByTestId('dashboard-metrics')).toBeVisible()
    await page.keyboard.press('Escape')
  })

  test('has navigation links to the key pages', async ({ page }) => {
    // Attached rather than visible: the links always exist in the nav, but the sidebar may be
    // collapsed depending on viewport/state, which is orthogonal to "the routes are wired up".
    await expect(page.getByTestId('nav-link-accounts')).toBeAttached()
    await expect(page.getByTestId('nav-link-transactions')).toBeAttached()
    await expect(page.getByTestId('nav-link-budgets')).toBeAttached()
  })
})
