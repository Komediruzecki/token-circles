import { expect, test } from '@playwright/test'
import { groupToken, openGate } from './rail-phone-helpers'
import type { Page } from '@playwright/test'

/**
 * A group's submenu beside the rail shuts once the rail scrolls. It used to be laid out again at
 * every step, against an icon on its way out, and its box stretched and bent. That a slip of a few
 * pixels leaves it open is in OrbitRail.test.tsx.
 */
test.use({ storageState: { cookies: [], origins: [] } })

const railScroll = (page: Page) => page.locator('[data-layout] nav[aria-label="Main"] > div')

test.describe('by finger, on a phone held sideways', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })

  test("a drag that starts on the submenu's own icon shuts it", async ({ page }) => {
    await openGate(page)
    const planning = groupToken(page, 'planning')
    await planning.tap()
    await expect(planning).toHaveAttribute('aria-expanded', 'true')
    const before = await railScroll(page).evaluate((el) => el.scrollTop)

    const box = (await planning.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove', at: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y: at }] })
    await touch('touchStart', y)
    for (let step = 1; step <= 10; step++) await touch('touchMove', y - step * 10)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })

    await expect(planning).toHaveAttribute('aria-expanded', 'false')
    expect(await railScroll(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(before + 30)
  })
})

test.describe('by keyboard, in a low window', () => {
  test.use({ viewport: { width: 1280, height: 450 } })

  test('every submenu stays open as it opens, and gives the focus back without scrolling', async ({
    page,
  }) => {
    await openGate(page)
    for (const id of ['planning', 'calculators', 'reports', 'tools']) {
      const token = groupToken(page, id)
      await token.focus()
      await page.keyboard.press('Enter')
      await expect(page.locator(`#rail-group-${id} a`).first()).toBeFocused()
      await expect(token).toHaveAttribute('aria-expanded', 'true')

      const to = await railScroll(page).evaluate((el) => {
        el.scrollTop += el.scrollTop > 60 ? -60 : 60
        return el.scrollTop
      })
      await expect(token).toHaveAttribute('aria-expanded', 'false')
      await expect(token).toBeFocused()
      expect(await railScroll(page).evaluate((el) => el.scrollTop)).toBe(to)
    }
  })
})
