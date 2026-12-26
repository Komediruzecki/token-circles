/**
 * What a window over the page does to the page, and what shuts it.
 *
 * It is hidden with its page: every page stays mounted (App.tsx), and what is open in it is there again as one
 * comes back. It held the whole app meanwhile: after the browser's Back with a form open, the page one came to
 * couldn't be scrolled (core/pageShown.ts).
 *
 * A press beside it shuts it. A text selected in it with the mouse and let go beside it did, too: the browser
 * clicks what both ends of a press are in, and that is the ground (utils/pressBeside.ts).
 *
 * Local-first, on the example household.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless, openPageAdd } from './test-helpers'
import type { Page } from '@playwright/test'

const goTo = async (page: Page, hash: string, ready: string) => {
  await page.evaluate((to) => {
    window.location.hash = to
  }, hash)
  await expect(page.getByTestId(ready)).toBeVisible({ timeout: 30_000 })
}

/** How far the page can be scrolled by a wheel or a finger, px: nothing while something holds it. */
const scrolled = async (page: Page) => {
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })
  await page.mouse.move(200, 300)
  await page.mouse.wheel(0, 400)
  await page.waitForTimeout(400)
  return page.evaluate(() => window.scrollY)
}

for (const { name, use } of [
  { name: 'phone', use: { viewport: { width: 390, height: 844 } } },
  { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
]) {
  test.describe(name, () => {
    test.use(use)

    test('Back with a form open leads to a page that scrolls, and the form waits on its own', async ({
      page,
    }) => {
      await gotoServerless(page, 'bills', 'page-bills')
      await goTo(page, '#accounts', 'page-accounts')
      await openPageAdd(page, 'add-account-btn')
      const form = page.getByTestId('account-dialog')
      await expect(form).toBeVisible()
      await page.getByTestId('account-form-name').fill('Everyday')
      expect(await scrolled(page)).toBe(0)

      await page.goBack()
      await expect(page.getByTestId('page-bills')).toBeVisible()
      await expect(form).toBeHidden()
      expect(await scrolled(page)).toBeGreaterThan(100)

      await page.goForward()
      await expect(form).toBeVisible()
      await expect(page.getByTestId('account-form-name')).toHaveValue('Everyday')
      expect(await scrolled(page)).toBe(0)
    })
  })
}

/** Presses the left button at one place and lets it go at another. */
const drag = async (page: Page, from: [number, number], to: [number, number]) => {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps: 6 })
  await page.mouse.up()
}

test.describe('a text selected in a sheet of the card makers', () => {
  test.use({ viewport: { width: 900, height: 900 } })

  test('and let go above the sheet leaves it open', async ({ page }) => {
    await gotoServerless(page, 'in-the-jar', 'in-the-jar-page')
    await page.locator('[data-test-id^="jar-goods-row-"]:visible').first().click()
    const sheet = page.getByTestId('jar-goods-sheet')
    await expect(sheet).toBeVisible()
    await sheet.locator('[data-test-id$="-custom"]').first().click()
    const name = sheet.getByTestId('jar-custom-name')
    await name.fill('Cinema')
    const typed = (await name.boundingBox())!
    const above = (await sheet.boundingBox())!.y - 60
    await drag(page, [typed.x + 40, typed.y + typed.height / 2], [typed.x + 5, above])
    await expect(sheet).toBeVisible()
    await expect(name).toHaveValue('Cinema')
    await page.mouse.click(typed.x + 5, above)
    await expect(sheet).toHaveCount(0)
  })
})

test.describe('a text selected with the mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  /** Beside every window: they all stand in the middle. */
  const BESIDE: [number, number] = [40, 760]

  test('and let go beside its window leaves it open', async ({ page }) => {
    await gotoServerless(page, 'bills', 'page-bills')

    await page.keyboard.press('Control+k')
    const search = page.getByLabel('Quick entry', { exact: true })
    // It stays on the page while it is shut, and is a modal only while it is open.
    const bar = page.locator('[aria-modal="true"]', { has: search })
    await search.fill('groceries')
    const typed = (await search.boundingBox())!
    await drag(page, [typed.x + 60, typed.y + typed.height / 2], BESIDE)
    await expect(bar).toHaveCount(1)
    await expect(search).toHaveValue('groceries')
    await page.mouse.click(...BESIDE)
    await expect(bar).toHaveCount(0)

    await page.keyboard.press('?')
    const keys = page.getByTestId('shortcuts-modal')
    const words = (await keys.getByTestId('shortcuts-title').boundingBox())!
    await drag(page, [words.x + 4, words.y + words.height / 2], BESIDE)
    await expect(keys).toBeVisible()
    await page.mouse.click(...BESIDE)
    await expect(keys).toHaveCount(0)
  })
})
