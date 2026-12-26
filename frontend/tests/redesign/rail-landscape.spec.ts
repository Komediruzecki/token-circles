import { expect, test } from '@playwright/test'
import { groupToken, openGate, railBox, toggle } from './rail-phone-helpers'
import type { Locator } from '@playwright/test'

/**
 * The menu on a phone held sideways. Settings and Tours stood still at its foot there and left the
 * pages a strip of one and a half entries, so on a short screen they scroll with the list. On a
 * taller one they stay at the foot.
 */

test.use({ hasTouch: true, isMobile: true, storageState: { cookies: [], origins: [] } })

/** A press on the middle of `target` lands on it: it's on the screen and nothing lies over it. */
const pressable = (target: Locator) =>
  target.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    return hit !== null && el.contains(hit)
  })

for (const { width, height, drawer, atOnce } of [
  { width: 844, height: 390, drawer: false, atOnce: ['dashboard', 'transactions', 'categories'] },
  {
    width: 667,
    height: 375,
    drawer: true,
    atOnce: ['dashboard', 'transactions', 'categories', 'accounts', 'bills'],
  },
]) {
  test(`the menu's pages have its height at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openGate(page)
    const rail = railBox(page)
    if (drawer) {
      await toggle(page).tap()
      await expect.poll(async () => (await rail.boundingBox())?.x).toBe(0)
    }
    for (const id of atOnce) {
      expect(await pressable(rail.getByTestId(`nav-link-${id}`)), id).toBe(true)
    }

    // A press scrolls to what it presses, and fails when something lies over it there.
    await groupToken(page, 'tools').tap()
    const last = page.locator('#rail-group-tools').getByTestId('nav-link-import')
    await expect(last).toBeVisible()
    await last.tap({ trial: true })
    await groupToken(page, 'tools').tap()
    await rail.getByTestId('whats-new-btn').tap({ trial: true })
    await rail.getByTestId('nav-link-settings').tap()
    await expect(page.locator('main [data-page-active="true"]')).toHaveAttribute(
      'data-page-container',
      'settings'
    )
  })
}

test('Settings and Tours stay at the foot of a taller menu', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 620 })
  await openGate(page)
  expect(await pressable(railBox(page).getByTestId('nav-link-settings'))).toBe(true)
})
