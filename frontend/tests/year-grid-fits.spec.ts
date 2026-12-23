/**
 * Daily spending across a year, on a tablet and on a phone.
 *
 * At 10 px a week the grid needs 717 px. On a tablet held upright the Dashboard has about 650 beside
 * the rail, so until 23 December 2026 November and December lay behind a sideways scroll nothing
 * pointed to. The weeks narrow there and the year is whole. A phone's card can't hold a year:
 * Analytics keeps weeks a finger can tell apart there, and scrolls.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless, navigateToRoute } from './test-helpers'
import type { Page } from '@playwright/test'

/** How wide the year is drawn, how much of it shows, and how wide a day is, in px. */
const measure = (page: Page) =>
  page
    .locator('[data-page-active="true"] [data-date$="-12-31"]')
    .first()
    .evaluate((lastDay) => {
      let box = lastDay.parentElement!
      while (window.getComputedStyle(box).overflowX !== 'auto') box = box.parentElement!
      return {
        hidden: box.scrollWidth - box.clientWidth,
        day: lastDay.getBoundingClientRect().width,
      }
    })

for (const viewport of [
  { width: 834, height: 1194 },
  { width: 1194, height: 834 },
]) {
  test(`a tablet shows the whole year on the Dashboard at ${viewport.width} px`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    await expect(page.getByTestId('dashboard-year-heatgrid')).toBeVisible({ timeout: 30_000 })
    const { hidden, day } = await measure(page)
    expect(hidden).toBeLessThanOrEqual(0)
    expect(day).toBeGreaterThanOrEqual(7)
    await context.close()
  })
}

test('a phone keeps its weeks 10 px wide on Analytics, and scrolls', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  const page = await context.newPage()
  await gotoServerless(page, 'dashboard', 'dashboard-header')
  await navigateToRoute(page, 'analytics')
  await page
    .getByRole('tab', { name: /heatmap|flow/i })
    .first()
    .click()
  await expect(
    page.locator('[data-page-active="true"] [data-date$="-12-31"]').first()
  ).toBeAttached({
    timeout: 30_000,
  })
  const { hidden, day } = await measure(page)
  expect(hidden).toBeGreaterThan(300)
  expect(day).toBeGreaterThanOrEqual(10)
  await context.close()
})
