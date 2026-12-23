/**
 * The circles' parts at phone width: at 390 px every target is 44 px both ways on Progress (48 on
 * Dashboard) and every piece of text 12 px or more as drawn, and at 320 px nothing scrolls
 * sideways. Local-first;
 * the statement is generated here, relative to today, as circles.spec.ts's: the last twelve full
 * months, each with a salary of 3,000, a rent of 1,000 and two grocery runs of 200, and 2,800 in a
 * savings account. Round invented values; nothing here is anyone's.
 */
import { expect, test } from '@playwright/test'
import { aSpaceOnly, aYear, go, monthsAgo } from './circles-fixture'
import { phoneFloors, sideways } from './phone-floors'
import type { Page } from '@playwright/test'

const PHONE = { width: 390, height: 844 }
const NARROWEST = { width: 320, height: 640 }
const NOTHING_BELOW = { targets: [], text: [] }

/** Words under `root` drawn past either side of the screen, which the page would cut off. */
const pastTheScreen = (page: Page, root: string): Promise<string[]> =>
  page.locator(root).evaluate((el) => {
    const out: string[] = []
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement!
      if (!node.textContent?.trim() || parent.closest('[inert]')) continue
      if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const box of range.getClientRects()) {
        if (box.width > 2 && (box.left < -0.5 || box.right > window.innerWidth + 0.5))
          out.push(`${node.textContent.trim().slice(0, 40)} ${box.left} to ${box.right}`)
      }
    }
    return out
  })

/** Every badge drawn, and those of them that aren't round. */
const badges = (page: Page): Promise<{ drawn: number; oval: string[] }> =>
  page.locator('div[data-on][aria-hidden="true"]').evaluateAll((all) => {
    const boxes = all.map((el) => el.getBoundingClientRect()).filter((box) => box.width > 0)
    const oval = boxes.filter((box) => Math.abs(box.width - box.height) > 0.5)
    return { drawn: boxes.length, oval: oval.map((box) => `${box.width}x${box.height}`) }
  })

test.describe('The circles at phone width', () => {
  test.beforeEach(() => {
    test.setTimeout(150_000)
  })

  test('Progress and each sheet: 44 px targets, 12 px text, nothing past the screen at 320', async ({
    page,
  }) => {
    await aSpaceOnly(page)
    await aYear(page)
    await page.setViewportSize(PHONE)
    await go(page, 'progress')
    await expect(page.getByTestId('circle-row')).toHaveCount(7, { timeout: 30_000 })
    await expect(page.getByTestId('prints-seal')).toBeVisible()
    await page.getByTestId('circles-reached').locator('summary').click()
    expect(await phoneFloors(page, ['[data-test-id="progress-page"]'], 44)).toEqual(NOTHING_BELOW)
    await page.setViewportSize(NARROWEST)
    expect(await sideways(page)).toBe(0)
    expect(await pastTheScreen(page, '[data-test-id="progress-page"]')).toEqual([])

    for (const hash of [
      'progress/4',
      `progress/prints/${monthsAgo(12)}`,
      'progress/badges',
      'progress/badges/a-year',
    ]) {
      await page.setViewportSize(PHONE)
      await go(page, hash)
      const sheet = page.getByTestId('progress-sheet')
      await expect(sheet).toBeVisible()
      // Everything it can unfold, unfolded.
      for (const fold of await sheet.locator('details:not([open]) > summary').all()) {
        if (await fold.isVisible()) await fold.click()
      }
      expect(await phoneFloors(page, ['[data-test-id="progress-sheet"]'], 44), hash).toEqual(
        NOTHING_BELOW
      )
      await page.setViewportSize(NARROWEST)
      expect(
        await sheet.evaluate((el) => el.scrollWidth - el.clientWidth),
        `${hash}, scrolled sideways`
      ).toBe(0)
      expect(await pastTheScreen(page, '[data-test-id="progress-sheet"]'), hash).toEqual([])
      if (hash.startsWith('progress/badges')) {
        // Four to a row leave a badge 70 px at 320, less than the 76 it asks for.
        const { drawn, oval } = await badges(page)
        expect(drawn, hash).toBeGreaterThan(0)
        expect(oval, hash).toEqual([])
      }
    }
  })

  test("Dashboard's next step and savings gauge: 48 px targets, 12 px text", async ({ page }) => {
    await aSpaceOnly(page)
    await aYear(page)
    await page.setViewportSize(PHONE)
    await go(page, 'dashboard')
    const home = page.getByTestId('dashboard-container')
    await expect(home.getByTestId('next-step-card')).toBeVisible({ timeout: 30_000 })
    expect(
      await phoneFloors(page, [
        '[data-test-id="dashboard-container"] [data-test-id="next-step-card"]',
      ])
    ).toEqual(NOTHING_BELOW)
    // Savings gauge lives on the Wealth focus view; the benchmarks gate is open in development.
    await page.getByTestId('dashboard-focus-wealth').click()
    await expect(home.getByTestId('savings-gauge-region')).toBeVisible({ timeout: 30_000 })
    expect(await phoneFloors(page, ['[data-test-id="savings-gauge"]'])).toEqual(NOTHING_BELOW)

    await page.setViewportSize(NARROWEST)
    expect(await sideways(page)).toBe(0)
  })
})
