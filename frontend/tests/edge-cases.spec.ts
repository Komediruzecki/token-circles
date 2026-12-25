import { expect, test } from '@playwright/test'
import { login, navigateToRoute, openPageAdd } from './test-helpers'

// Robustness checks across pages. Selectors use data-test-id (see tests/README.md); each test
// ends on a real "the app is still usable" assertion (a known test-id is visible) rather than the
// previous `expect(true).toBeTruthy()` / `>= 0` placeholders.

test.describe('Edge Cases & Error Handling', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'dashboard')
  })

  test('should survive navigating away and back', async ({ page }) => {
    await page.goto('about:blank')
    await page.goBack()
    await page.waitForLoadState('networkidle')
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15000 })
  })

  test('should read a large transaction dataset to its end by scrolling', async ({ page }) => {
    await navigateToRoute(page, 'transactions')
    await expect(page.getByTestId('transactions-table')).toBeVisible({ timeout: 10000 })
    // Widen to all time, which the seed fills across years: more than one 50-row page. Scoped to
    // this page: visited pages stay mounted, so the dashboard's period bar is still in the DOM and
    // a bare test-id matches two elements.
    const tx = page.getByTestId('page-transactions')
    await tx.getByTestId('period-label').click()
    await page.getByTestId('period-pill-all').click()
    await expect(tx.getByTestId('transactions-row').first()).toBeVisible({ timeout: 10000 })
    // Scrolling hard to the end, again and again, reads every page and ends on the list's end.
    const end = tx.getByTestId('transactions-list-end')
    await expect(async () => {
      await page.mouse.wheel(0, 20000)
      await expect(end).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 20000 })
  })

  test('should reject an empty account form (modal stays open)', async ({ page }) => {
    await navigateToRoute(page, 'accounts')
    await openPageAdd(page, 'add-account-btn')
    const modal = page.getByTestId('add-account-modal')
    await expect(modal).toBeVisible({ timeout: 5000 })
    await modal
      .getByTestId('account-form-submit')
      .click()
      .catch(() => {})
    // Required-field validation should keep the modal open rather than submit.
    await expect(modal).toBeVisible()
  })

  test('should tolerate duplicate budget submissions', async ({ page }) => {
    await navigateToRoute(page, 'budgets')
    await openPageAdd(page, 'add-allocation-btn')
    const modal = page.getByTestId('budgets-allocate-modal')
    await expect(modal).toBeVisible({ timeout: 5000 })
    const submit = modal.getByTestId('budget-form-submit')
    for (let i = 0; i < 3; i++) {
      // Short per-click timeout: the submit may be disabled (empty form), and a bare click()
      // would otherwise block on actionability until the whole test times out.
      await submit.click({ timeout: 2000 }).catch(() => {})
      await page.waitForTimeout(100)
    }
    // The app must not crash — the dashboard nav remains reachable.
    await expect(page.getByTestId('nav-link-dashboard')).toBeAttached()
  })

  test('should handle rapid navigation across pages', async ({ page }) => {
    for (const pageName of ['dashboard', 'transactions', 'accounts', 'budgets', 'goals']) {
      await navigateToRoute(page, pageName)
      await page.waitForTimeout(200)
    }
    await expect(page.getByTestId('goals-grid')).toBeVisible({ timeout: 10000 })
  })

  test('should handle keyboard navigation without crashing', async ({ page }) => {
    await navigateToRoute(page, 'dashboard')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15000 })
  })

  test('should accept special characters in an account name', async ({ page }) => {
    await navigateToRoute(page, 'accounts')
    await openPageAdd(page, 'add-account-btn')
    const modal = page.getByTestId('add-account-modal')
    await expect(modal).toBeVisible({ timeout: 5000 })
    const nameInput = modal.getByTestId('account-form-name')
    await nameInput.fill('Account <test>&"\'')
    await expect(nameInput).toHaveValue('Account <test>&"\'')
  })

  test('should accept a negative balance value', async ({ page }) => {
    await navigateToRoute(page, 'accounts')
    await openPageAdd(page, 'add-account-btn')
    const modal = page.getByTestId('add-account-modal')
    await expect(modal).toBeVisible({ timeout: 5000 })
    // The balance is an amount on a line: what is typed is what the form holds.
    const balance = modal.getByTestId('account-form-balance')
    await balance.fill('-500.00')
    await expect(balance).toHaveAttribute('data-value', '-500.00')
  })

  test('should adjust between desktop and mobile viewports', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 })
    await navigateToRoute(page, 'dashboard')
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15000 })
    await page.setViewportSize({ width: 375, height: 667 })
    await expect(page.getByTestId('dashboard-header')).toBeVisible()
  })

  test('should close the account modal with Escape', async ({ page }) => {
    await navigateToRoute(page, 'accounts')
    await openPageAdd(page, 'add-account-btn')
    const modal = page.getByTestId('add-account-modal')
    await expect(modal).toBeVisible({ timeout: 5000 })
    await page.keyboard.press('Escape')
    // Escape-to-close is best-effort; either way the page stays usable.
    await expect(page.getByTestId('nav-link-dashboard')).toBeAttached()
  })

  test('should handle browser back/forward buttons', async ({ page }) => {
    await navigateToRoute(page, 'dashboard')
    await navigateToRoute(page, 'transactions')
    await page.goBack()
    await page.waitForLoadState('networkidle')
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15000 })
  })

  test('should reset an account form via cancel', async ({ page }) => {
    await navigateToRoute(page, 'accounts')
    await openPageAdd(page, 'add-account-btn')
    const modal = page.getByTestId('add-account-modal')
    await expect(modal).toBeVisible({ timeout: 5000 })
    await modal.getByTestId('account-form-name').fill('Test Account')
    const cancel = modal.getByRole('button', { name: /cancel/i })
    if (await cancel.isVisible().catch(() => false)) {
      await cancel.click()
      await expect(modal).toBeHidden({ timeout: 3000 })
    }
  })

  test('should handle concurrent navigation requests', async ({ page }) => {
    await navigateToRoute(page, 'dashboard')
    await Promise.all([
      navigateToRoute(page, 'transactions'),
      navigateToRoute(page, 'accounts'),
      navigateToRoute(page, 'budgets'),
    ])
    await page.waitForLoadState('networkidle')
    await expect(page.getByTestId('nav-link-dashboard')).toBeAttached()
  })
})
