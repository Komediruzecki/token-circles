/**
 * The Retirement page's birth month on a phone: the field ends where its row ends, and the page does
 * not scroll sideways, at 360 and 390 px. The goal dialog's target date is held to the same.
 *
 * Found on an iPhone, where the birth month ran past the card's right edge. No engine Playwright
 * runs on Linux draws it that way: iOS WebKit treats a date or month input whose appearance is auto
 * as a menu button, and its theme (RenderThemeIOS.mm, adjustInputElementButtonStyle) then sets
 * box-sizing: content-box and padding 0 0.5em on it. Our width: 100% became the content width, and
 * the padding and border went past the row, 18 px at 390 px. So this spec checks two things: the
 * field opts out of that theme (appearance: none, which is what stops it), and with what iOS does
 * applied by hand to any date field that has not opted out, the field still fits its row.
 *
 * Local-first, on the demo the app seeds; the birth month is a made-up one.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless, openPageAdd } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

const PHONES = [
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

    test('the birth month stays inside its row, as drawn here and as iOS draws it', async ({
      page,
    }) => {
      await leaveOnboarding(page)
      await gotoServerless(page, 'retirement', 'retirement-header')
      const birth = page.getByTestId('retirement-input-birth')
      await expect(birth).toBeVisible({ timeout: 30_000 })
      await birth.fill('1990-09')

      expect((await fitOf(birth)).past).toBeLessThanOrEqual(0.5)
      expect(await sideways(page)).toBe(0)

      await applyIosDateTheme(page)
      const asIos = await fitOf(birth)
      expect(asIos.past).toBeLessThanOrEqual(0.5)
      expect(await sideways(page)).toBe(0)
      expect(asIos.appearance).toBe('none')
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
