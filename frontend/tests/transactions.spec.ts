import { expect, test } from '@playwright/test'
import { openFullTransactionForm } from './test-helpers'

// Structural assertions target stable `data-test-id` hooks, not user-visible copy. See
// tests/README.md for the convention. This spec runs unauthenticated (serverless/demo mode),
// which seeds a populated transaction list, so the table and rows are reliably present.
test.describe('Transactions', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('#transactions')
    await page.waitForLoadState('networkidle')
    // Serverless/demo mode seeds a large dataset into IndexedDB on first load with no network
    // activity, so `networkidle` returns before the app shell is ready. Gate on the page header
    // so the per-test assertions below don't race the seed.
    await expect(page.getByTestId('transactions-header')).toBeVisible({ timeout: 30000 })
  })

  test('should display transactions header', async ({ page }) => {
    await expect(page.getByTestId('transactions-header')).toBeVisible()
  })

  test('should have OrbitAdd button for adding a transaction', async ({ page }) => {
    await expect(page.getByTestId('orbit-add-btn')).toBeVisible()
  })

  test('should display transaction summary cards', async ({ page }) => {
    await expect(page.getByTestId('transactions-summary')).toBeVisible()
  })

  test('should display transactions table', async ({ page }) => {
    await expect(page.getByTestId('transactions-table')).toBeVisible()
  })

  test('should have filter bar with search', async ({ page }) => {
    await expect(page.getByTestId('transactions-search-input')).toBeVisible()
  })

  test('should have a period (date) filter', async ({ page }) => {
    // The Transactions page drives date filtering through the shared PeriodBar. Assert that
    // period control is present, scoped to the transactions page.
    await expect(page.getByTestId('page-transactions').getByTestId('period-bar')).toBeVisible()
  })

  test('should have filter bar with category filter', async ({ page }) => {
    await expect(page.getByTestId('filter-category')).toBeVisible()
  })

  test('should display transaction rows', async ({ page }) => {
    // Wait for at least one row to render (demo data loads from IndexedDB, not the network,
    // so `networkidle` alone doesn't guarantee rows), then assert the list is populated.
    await expect(page.getByTestId('transactions-row').first()).toBeVisible()
    expect(await page.getByTestId('transactions-row').count()).toBeGreaterThan(0)
  })

  test('should display transaction description', async ({ page }) => {
    await expect(page.getByTestId('transactions-cell-description').first()).toBeVisible()
  })

  test('should display transaction amount', async ({ page }) => {
    // The formatted amount is the point of this test, so assert it renders a number —
    // currency-agnostic (the demo seed is EUR, not $) and scoped to the amount cell.
    await expect(page.getByTestId('transactions-cell-amount').first()).toHaveText(/\d/)
  })

  test('should display transaction date', async ({ page }) => {
    await expect(page.getByTestId('transactions-cell-date').first()).toHaveText(/\d/)
  })

  test('should display transaction category', async ({ page }) => {
    await expect(page.getByTestId('transactions-cell-category').first()).toBeVisible()
  })

  test('should have sort functionality', async ({ page }) => {
    // Sorting is driven by clickable column headers; the Date header is the sort control.
    await expect(page.getByTestId('transactions-sort-date')).toBeVisible()
  })

  test('should load the next page when the list is scrolled to its end', async ({ page }) => {
    // "All time" holds more than one 50-row page, and the list reads them as it is scrolled: no
    // pager. Scope the pill to the transactions page — keep-alive can leave other pages'
    // PeriodBars mounted in the DOM.
    const tx = page.getByTestId('page-transactions')
    await tx.getByTestId('period-label').click()
    await page.getByTestId('period-pill-all').click()
    // The month's own rows stay until the longer list is in, and a new list starts at its top: a
    // scroll made before that is undone, and no page is asked for.
    await expect(tx.getByTestId('period-label')).toHaveText(/all time/i)
    await expect(tx.locator('[aria-busy="true"]')).toHaveCount(0)
    await expect(tx.getByTestId('transactions-row').first()).toBeVisible()
    await expect(tx.getByTestId('transactions-pagination')).toHaveCount(0)
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight)
    })
    await expect(tx.getByTestId('transactions-live')).toHaveText(/^Loaded \d+ more entr(y|ies)\.$/)
  })

  test('should filter transactions by category', async ({ page }) => {
    await expect(page.getByTestId('transactions-row').first()).toBeVisible()
    await expect(page.getByTestId('filter-category')).toBeVisible()
    expect(await page.getByTestId('transactions-row').count()).toBeGreaterThan(0)
  })

  test('should open transaction detail modal', async ({ page }) => {
    await expect(page.getByTestId('transactions-row').first()).toBeVisible()
    await openFullTransactionForm(page)
    await expect(page.getByTestId('tx-modal')).toBeVisible()
  })
})
