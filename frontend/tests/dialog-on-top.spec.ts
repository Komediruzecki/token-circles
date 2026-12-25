/**
 * A dialog opened from another one lies over it. Every overlay has a z-index of its own in its page's
 * stylesheet, and the loan dialogs' is under the subscription scan's: "This is a loan payment" in
 * the scan opened the loans behind it, so nothing seemed to happen until the scan was shut
 * (utils/dialogFocus.ts, drawOnTop). The setup, over which the same scan runs, is checked in
 * onboarding.spec.ts.
 *
 * Local-first, on the Mid example household: its scan has finds, and it has loans to pick from. A
 * press goes to whatever is on top, so each press below fails on a dialog that is covered.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './e2e-constants'
import type { Page } from '@playwright/test'

/** The dialog at the middle of the screen, by its test id. */
const inTheMiddle = (page: Page) =>
  page.evaluate(
    () =>
      document
        .elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)
        ?.closest('[role="dialog"]')
        ?.getAttribute('data-test-id') ?? null
  )

for (const { name, use } of [
  { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
]) {
  test.describe(name, () => {
    test.use(use)

    test('the loans open over the subscription scan, and shut back to it', async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem('finance_storage_mode', 'serverless')
        localStorage.setItem('finance_onboarding:local', 'skipped')
      })
      await page.goto(`${E2E_BASE}/?demo=mid#bills?scan=1`, { waitUntil: 'domcontentloaded' })
      const scan = page.getByTestId('page-bills').getByTestId('sub-scan-modal')
      // In the menu in the corner of a find.
      const corner = scan.getByTestId('sub-scan-more').first()
      const loan = scan.getByRole('menuitem', { name: 'This is a loan payment' })
      await expect(corner).toBeVisible({ timeout: 30_000 })
      await corner.click()
      await expect(loan).toBeVisible()
      // The menu is over the scan, not under it.
      await loan.click({ trial: true })

      await loan.click()
      const picker = page.getByTestId('loan-payment-picker')
      await expect(picker).toBeVisible()
      await expect(picker.getByTestId('loan-payment-choice').first()).toBeVisible()
      await expect.poll(() => inTheMiddle(page)).toBe('loan-payment-picker')

      // The form for a new loan takes the picker's place, over the scan as well.
      await picker.getByTestId('loan-payment-new').click()
      const form = page.getByTestId('loans-modal')
      await expect(form).toBeVisible()
      await expect.poll(() => inTheMiddle(page)).toBe('loans-modal')
      await form.getByRole('button', { name: 'Close' }).click()
      await expect(form).toHaveCount(0)

      await expect(scan).toBeVisible()
      await scan.getByRole('button', { name: 'Close' }).click()
      await expect(scan.locator('xpath=..')).toHaveCSS('opacity', '0')
    })
  })
}
