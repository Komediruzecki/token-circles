/**
 * The Retirement page's birth month on a phone: it ends where its row ends, and the page does not scroll
 * sideways, at 320, 360 and 390 px.
 *
 * The birth month is two menus (MonthMenus). It was one month field, which ran past the card's
 * right edge on an iPhone and is a bare text box in Firefox and in Safari on a Mac.
 *
 * Local-first, on the demo the app seeds; the birth month is a made-up one.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

const PHONES = [
  { width: 320, height: 640 },
  { width: 360, height: 800 },
  { width: 390, height: 655 },
  { width: 390, height: 844 },
]

/** The setup wizard can open over local-first's demo: leave it each time it shows up. */
async function leaveOnboarding(page: Page): Promise<void> {
  await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
    await page.getByTestId('onboarding-skip').click()
    const confirm = page.getByTestId('confirm-accept')
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click()
  })
}

/** How far the field's right edge is past its row's, in px: 0 or less when it fits. */
const past = (field: Locator): Promise<number> =>
  field.evaluate(
    (input) =>
      input.getBoundingClientRect().right - input.parentElement!.getBoundingClientRect().right
  )

const sideways = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

for (const phone of PHONES) {
  test.describe(`Retirement at ${phone.width}x${phone.height}`, () => {
    test.use({ viewport: phone, hasTouch: true, isMobile: true })

    test('the birth month is two menus a thumb can press, side by side in their row', async ({
      page,
    }) => {
      await leaveOnboarding(page)
      await gotoServerless(page, 'retirement', 'retirement-header')
      const born = page.getByRole('group', { name: 'Birth month' })
      const month = born.getByRole('combobox', { name: 'Month' })
      const year = born.getByRole('combobox', { name: 'Year' })
      await expect(month).toBeVisible({ timeout: 30_000 })
      // The longest name, so the menu is as full as it gets.
      await month.selectOption({ label: 'September' })
      await year.selectOption('1990')

      expect(await past(born)).toBeLessThanOrEqual(0.5)
      expect(await past(year)).toBeLessThanOrEqual(0.5)
      expect(await sideways(page)).toBe(0)
      const [first, second] = [(await month.boundingBox())!, (await year.boundingBox())!]
      expect(first.y).toBe(second.y)
      expect(second.x).toBeGreaterThan(first.x + first.width)
      for (const box of [first, second]) expect(box.height).toBeGreaterThanOrEqual(44)
    })
  })
}
