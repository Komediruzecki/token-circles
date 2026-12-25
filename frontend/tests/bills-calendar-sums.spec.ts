/**
 * On a phone, a day's sum on the Bill Calendar keeps inside its day, and is whole while it fits.
 *
 * The cell is a seventh of the screen, less the card's edges. Beside the day's number the sums ran into
 * the next day ("€1,989" by 21 px at 390), so they stand under it, and one that is too long leaves out
 * its currency before it is rounded (features/billsRedesign/dayMoney.ts). On the example data, whose
 * rent day has four digits.
 */
import { expect, test } from '@playwright/test'
import { atRest, gotoServerless, navigateToRoute } from './test-helpers'

for (const width of [390, 360, 320]) {
  test(`every sum stays inside its day at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    await navigateToRoute(page, 'bills')
    await page.getByTestId('bills-tab-calendar').click()
    const grid = page.getByTestId('bill-calendar-grid')
    await expect(grid).toBeVisible()
    await atRest(page)
    const sums = await grid.locator('[data-test-id^="cal-day-"]').evaluateAll((days) =>
      days.flatMap((day) => {
        const sum = day.querySelector('[data-day-sum]')
        if (!sum || !sum.checkVisibility()) return []
        const text = document.createRange()
        text.selectNodeContents(sum)
        const cell = day.getBoundingClientRect()
        const drawn = text.getBoundingClientRect()
        return [
          {
            sum: sum.textContent,
            inside: drawn.left >= cell.left - 0.1 && drawn.right <= cell.right + 0.1,
          },
        ]
      })
    )
    expect(sums.length).toBeGreaterThan(3)
    expect(
      sums.some(({ sum }) => /^€?\d,\d{3}$/.test(sum ?? '')),
      'a day in the thousands, whole'
    ).toBe(true)
    expect(sums.filter(({ inside }) => !inside)).toEqual([])
  })
}
