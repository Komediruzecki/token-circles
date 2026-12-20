import { expect, test } from '@playwright/test'
import { login, navigateToRoute } from './test-helpers'

test.describe('Loan Amortization Table', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'loans')
  })

  test('should display the amortization schedule on the Month by month tab', async ({ page }) => {
    // The schedule is on the loan's own page: See every payment in the card's menu opens the
    // Month by month tab, still wrapped in the `loans-amortization` container.
    const more = page.getByTestId('loans-item-menu').first()
    await expect(more).toBeVisible({ timeout: 10000 })
    await more.click()
    await page.getByTestId('loans-item-schedule').click()
    await expect(page.getByTestId('loans-tab-schedule')).toHaveAttribute('aria-selected', 'true')

    const amortization = page.getByTestId('loans-amortization')
    await expect(amortization).toBeVisible({ timeout: 10000 })
    // What the schedule comes to, as labelled figures.
    const summary = amortization.getByTestId('loans-schedule-summary')
    await expect(summary).toContainText(/Payments\s*60/)
    await expect(summary).toContainText('Last payment')
    await expect(summary).toContainText('Interest in all')
    await expect(amortization.getByTestId('loans-schedule-export')).toBeVisible()

    // The schedule itself: one row per payment of the seeded 60-month loan.
    await expect(amortization.getByTestId('loans-schedule-table')).toBeVisible()
    await expect(amortization.getByTestId('loans-schedule-row')).toHaveCount(60)
  })
})
