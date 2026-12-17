/**
 * The Retirement projection at a phone, a tablet in landscape and two desktop sizes: no label on
 * the chart covers another label or a marker, whatever the display toggles say, and the chart
 * fills the height its card gives it instead of floating in an empty band.
 *
 * Local-first, on the example mid profile the app seeds there: its line ends below zero, which is
 * where "+3%", "-3%" and the end value used to print on top of each other. Extra lifestyles typed
 * in (never saved) add close targets. Invented values only.
 */
import { expect, test } from '@playwright/test'
import { measureChart } from '../chart-label-boxes'
import { gotoServerless } from '../test-helpers'
import type { Page } from '@playwright/test'

const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]

async function leaveOnboarding(page: Page) {
  await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
    await page.getByTestId('onboarding-skip').click()
    const confirm = page.getByTestId('confirm-accept')
    const shown = await confirm
      .waitFor({ state: 'visible', timeout: 2_000 })
      .then(() => true)
      .catch(() => false)
    if (shown) await confirm.click()
  })
}

async function setToggle(page: Page, id: string, on: boolean) {
  const button = page.getByTestId(id)
  if ((await button.getAttribute('aria-pressed')) !== String(on)) await button.click()
  await expect(button).toHaveAttribute('aria-pressed', String(on))
}

async function expectNoClashes(page: Page, what: string) {
  const chart = page.getByTestId('retirement-chart')
  // One frame for the layout to follow the toggle.
  await page.evaluate(
    () =>
      new Promise((r) =>
        requestAnimationFrame(() => {
          r(null)
        })
      )
  )
  const m = await measureChart(chart)
  expect(m.clashes, `${what}: labels clash`).toEqual([])
  expect(m.minFontPx, `${what}: text under 12 px`).toBeGreaterThanOrEqual(11.95)
  expect(m.boxes).toBeGreaterThan(4)
  return m
}

for (const viewport of VIEWPORTS) {
  test.describe(`Retirement chart labels at ${viewport.width}x${viewport.height}`, () => {
    // Local-first needs no session: start from an empty browser rather than the signed-in one.
    test.use({ viewport, storageState: { cookies: [], origins: [] } })

    test('no label covers another, with every toggle on and off', async ({ page }) => {
      await leaveOnboarding(page)
      await gotoServerless(page, 'retirement', 'retirement-results')
      await page.getByTestId('retirement-mode-advanced').click()
      await expect(page.getByTestId('retirement-chart')).toBeVisible()

      for (const band of [true, false]) {
        for (const markers of [true, false]) {
          for (const todays of [true, false]) {
            await setToggle(page, 'retirement-toggle-band', band)
            await setToggle(page, 'retirement-toggle-markers', markers)
            await setToggle(page, 'retirement-toggle-nominal', todays)
            await expectNoClashes(
              page,
              `band ${band}, milestones ${markers}, today's money ${todays}`
            )
          }
        }
      }

      // Several lifestyles with close targets, typed in and never saved.
      await setToggle(page, 'retirement-toggle-markers', true)
      await setToggle(page, 'retirement-toggle-band', true)
      const spend = page.getByLabel("Monthly spending in today's money")
      const base = await spend.first().inputValue()
      for (let i = 0; i < 3; i++) {
        await page.getByTestId('retirement-add-lifestyle').click()
        const field = spend.nth(i + 1)
        await field.fill(String(Math.round(Number(base) * (1.02 + i * 0.02))))
        await field.blur()
      }
      await expect(page.locator('[data-test-id="retirement-target-line"]')).not.toHaveCount(0)
      await expectNoClashes(page, 'four close lifestyles')

      // And reachable ones: cheap lifestyles cross inside the horizon, so their tags show too.
      for (let i = 0; i < 4; i++) {
        const field = spend.nth(i)
        await field.fill(String(150 + i * 10))
        await field.blur()
      }
      await expect(page.locator('[data-test-id="retirement-milestone-tag"]').first()).toBeVisible()
      await expectNoClashes(page, 'four close reachable lifestyles')
    })

    test('the chart fills its card, and a phone keeps a readable height', async ({ page }) => {
      await leaveOnboarding(page)
      await gotoServerless(page, 'retirement', 'retirement-results')
      await page.getByTestId('retirement-mode-advanced').click()
      const m = await expectNoClashes(page, 'default')
      if (viewport.width <= 400) {
        expect(m.svgHeight).toBeGreaterThanOrEqual(220)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          viewport.width
        )
      } else {
        // The drawing takes the box's height (or the ceiling): no empty band over 24 px.
        expect(m.boxHeight - m.svgHeight).toBeLessThanOrEqual(24)
      }
    })
  })
}
