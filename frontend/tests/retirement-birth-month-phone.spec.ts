/**
 * The Retirement page's birth month and the goal dialog's target date on a phone: each ends where
 * its row ends, and the page does not scroll sideways, at 320, 360 and 390 px.
 *
 * The birth month is two menus (MonthMenus). It was one month field, which ran past the card's
 * right edge on an iPhone and is a bare text box in Firefox and in Safari on a Mac.
 *
 * The target date is a date field, and no engine Playwright runs on Linux draws it as an iPhone
 * does: iOS WebKit treats a date input whose appearance is auto as a menu button, and its theme
 * (RenderThemeIOS.mm, adjustInputElementButtonStyle) then sets box-sizing: content-box and padding
 * 0 0.5em on it. So its test checks two things: the field opts out of that theme (appearance: none,
 * which is what stops it), and with what iOS does applied by hand to any date field that has not
 * opted out, the field still fits its row.
 *
 * Local-first, on the demo the app seeds; the birth month is a made-up one.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless, openPageAdd } from './test-helpers'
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

/** What iOS WebKit's theme does to a date-like input still drawn with appearance: auto. */
async function applyIosDateTheme(page: Page): Promise<void> {
  await page.evaluate(() => {
    const dates = document.querySelectorAll<HTMLInputElement>(
      'input:is([type="date"], [type="month"], [type="time"], [type="datetime-local"])'
    )
    for (const input of dates) {
      if (getComputedStyle(input).appearance === 'none') continue
      input.style.setProperty('box-sizing', 'content-box', 'important')
      input.style.setProperty('padding-inline', '0.5em', 'important')
    }
  })
}

interface Fit {
  /** How far the field's right edge is past its row's, in px: 0 or less when it fits. */
  past: number
  appearance: string
}

function fitOf(field: Locator): Promise<Fit> {
  return field.evaluate((input) => {
    const own = input.getBoundingClientRect()
    const row = input.parentElement!.getBoundingClientRect()
    return { past: own.right - row.right, appearance: getComputedStyle(input).appearance }
  })
}

const sideways = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

for (const phone of PHONES) {
  test.describe(`Retirement date fields at ${phone.width}x${phone.height}`, () => {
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

      expect((await fitOf(born)).past).toBeLessThanOrEqual(0.5)
      expect((await fitOf(year)).past).toBeLessThanOrEqual(0.5)
      expect(await sideways(page)).toBe(0)
      const [first, second] = [(await month.boundingBox())!, (await year.boundingBox())!]
      expect(first.y).toBe(second.y)
      expect(second.x).toBeGreaterThan(first.x + first.width)
      for (const box of [first, second]) expect(box.height).toBeGreaterThanOrEqual(44)
    })

    test("the goal dialog's target date stays inside its row, as iOS draws it", async ({
      page,
    }) => {
      await leaveOnboarding(page)
      await gotoServerless(page, 'retirement', 'retirement-header')
      await openPageAdd(page, 'add-retirement-goal-btn')
      const date = page.getByTestId('retirement-form-target-date')
      await expect(date).toBeVisible({ timeout: 15_000 })

      await applyIosDateTheme(page)
      const asIos = await fitOf(date)
      expect(asIos.past).toBeLessThanOrEqual(0.5)
      expect(await sideways(page)).toBe(0)
      expect(asIos.appearance).toBe('none')
    })
  })
}
