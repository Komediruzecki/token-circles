/**
 * The amounts on Bills end on one line, whatever stands beside them.
 *
 * A row to pay has Mark paid beside its amount. A paid row said "Paid" there, though its due words
 * under the amount said so already, so the amounts ended on two lines 36 px apart. Now a paid row says it
 * once and the column keeps its width. On the example data, which has rows of both kinds.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless, navigateToRoute } from './test-helpers'

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 834, height: 1194 },
]) {
  test(`paid and unpaid amounts share a right edge at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    await navigateToRoute(page, 'bills')
    const rows = page.locator('[data-test-id="recurring-row"]:visible')
    await expect(rows.first()).toBeVisible({ timeout: 30_000 })
    const seen = await rows.evaluateAll((all) =>
      all.map((row) => ({
        right: row.querySelector('[data-test-id="recurring-row-amount"]')!.getBoundingClientRect()
          .right,
        toPay: row.querySelector('[data-test-id^="row-mark-paid-"]') !== null,
      }))
    )
    expect(new Set(seen.map((r) => r.toPay)).size).toBe(2)
    const rights = seen.map((r) => r.right)
    expect(Math.max(...rights) - Math.min(...rights)).toBeLessThanOrEqual(1)
  })
}
