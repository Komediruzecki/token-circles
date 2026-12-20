import { expect, test } from '@playwright/test'
import { login, navigateToRoute, openPageAdd } from './test-helpers'

// Structural assertions target stable `data-test-id` hooks, never user-visible copy. See
// tests/README.md and the Loans ids in src/features/loans/. The fixture account seeds one loan
// (tests/e2e-seed.ts), so loan-card assertions can be meaningful rather than tolerant `>= 0`
// no-ops.
test.describe('Loans', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'loans')
  })

  test('should display loans header', async ({ page }) => {
    await expect(page.getByTestId('loans-header')).toBeVisible()
  })

  test('has no line of instructions under its title', async ({ page }) => {
    // The page explains itself by its labels: the subtitle that said what it was for is gone.
    await expect(page.getByTestId('loans-header')).toBeVisible()
    await expect(page.getByTestId('loans-subtitle')).toHaveCount(0)
  })

  test('should have OrbitAdd action for adding a loan', async ({ page }) => {
    await expect(page.getByTestId('orbit-add-btn')).toHaveAttribute('aria-haspopup', 'menu')
  })

  test('should display loans summary cards', async ({ page }) => {
    // Three figures once there is a loan: owed in total, paid each month, next to finish. With no
    // loans the page shows its empty state instead.
    await expect(page.getByTestId('loans-summary')).toBeVisible({ timeout: 10000 })
    await expect(page.getByTestId('loans-summary-card')).toHaveCount(3)
  })

  test('should display loan cards', async ({ page }) => {
    await expect(page.getByTestId('loans-list')).toBeVisible()
    await expect(page.getByTestId('loans-item').first()).toBeVisible({ timeout: 10000 })
  })

  test('should display loan name', async ({ page }) => {
    await expect(page.getByTestId('loans-item-name').first()).toBeVisible({ timeout: 10000 })
  })

  test('should display loan principal', async ({ page }) => {
    const principal = page.getByTestId('loans-item-principal').first()
    await expect(principal).toBeVisible({ timeout: 10000 })
    await expect(principal).toHaveText(/\d/) // a formatted money amount, currency-agnostic
  })

  test('should display loan remaining balance', async ({ page }) => {
    const remaining = page.getByTestId('loans-item-remaining').first()
    await expect(remaining).toBeVisible({ timeout: 10000 })
    await expect(remaining).toHaveText(/\d/)
  })

  test('should display loan interest rate', async ({ page }) => {
    const rate = page.getByTestId('loans-item-rate').first()
    await expect(rate).toBeVisible({ timeout: 10000 })
    await expect(rate).toHaveText(/%/) // component renders `<rate>%`
  })

  test('should display loan monthly payment', async ({ page }) => {
    const monthly = page.getByTestId('loans-item-monthly').first()
    await expect(monthly).toBeVisible({ timeout: 10000 })
    await expect(monthly).toHaveText(/\d/)
  })

  test('should say when each loan is done', async ({ page }) => {
    // The relayout replaced the Active / Paid Off badge with the payoff month.
    const payoff = page.getByTestId('loans-item-payoff').first()
    await expect(payoff).toBeVisible({ timeout: 10000 })
    await expect(payoff).toHaveText(/^(Done in|Paid off)/)
  })

  test('should display loan progress bar', async ({ page }) => {
    await expect(page.getByTestId('loans-item-progress').first()).toBeVisible({ timeout: 10000 })
  })

  test('should display loan progress percentage', async ({ page }) => {
    const percent = page.getByTestId('loans-item-progress-percent').first()
    await expect(percent).toBeVisible({ timeout: 10000 })
    await expect(percent).toHaveText(/%/)
  })

  test('should display loan total paid', async ({ page }) => {
    await expect(page.getByTestId('loans-item-total-paid').first()).toBeVisible({ timeout: 10000 })
  })

  test('should have Edit and Delete in the card menu', async ({ page }) => {
    // They moved from buttons on the card into its "…" menu, which is portalled to <body>.
    await page.getByTestId('loans-item-menu').first().click()
    await expect(page.getByTestId('loans-item-edit')).toBeVisible({ timeout: 10000 })
    await expect(page.getByTestId('loans-item-delete')).toBeVisible()
  })

  test('should chart a what-if against the loan as planned', async ({ page }) => {
    // The overview's charts section went with the relayout; the balance chart is on Compare,
    // which What if on a card opens.
    await page.getByTestId('loans-item-what-if').first().click()
    await expect(page.getByTestId('loans-compare-chart')).toBeVisible({ timeout: 10000 })
    await expect(page.getByTestId('loans-chart-line-a')).toHaveCount(1)
    await expect(page.getByTestId('loans-chart-line-b')).toHaveCount(1)
  })

  test('should display loan detail rows', async ({ page }) => {
    await expect(page.getByTestId('loans-item-details').first()).toBeVisible({ timeout: 10000 })
  })

  test('should have add loan modal', async ({ page }) => {
    await openPageAdd(page, 'add-loan-btn')
    await expect(page.getByTestId('loans-modal')).toBeVisible()
  })

  test('should display loan start date', async ({ page }) => {
    // The loan card does not surface the start date; the Add/Edit form is where it is exposed.
    await openPageAdd(page, 'add-loan-btn')
    await expect(page.getByTestId('loans-modal')).toBeVisible()
    await expect(page.getByTestId('loans-form-start-date')).toBeVisible()
  })

  test('should display loan term', async ({ page }) => {
    // Term is exposed by the Add/Edit form rather than the loan card.
    await openPageAdd(page, 'add-loan-btn')
    await expect(page.getByTestId('loans-modal')).toBeVisible()
    await expect(page.getByTestId('loans-form-term')).toBeVisible()
  })

  test('should have prepayment option', async ({ page }) => {
    // The card's menu opens the loan's Extra payments tab with the amount box ready.
    await page.getByTestId('loans-item-menu').first().click()
    await page.getByTestId('loans-item-add-extra').click()
    await expect(page.getByTestId('loans-extra-form')).toBeVisible({ timeout: 10000 })
    await expect(page.getByTestId('loans-extra-amount')).toBeFocused()
  })
})
