/**
 * "Tour this page" on a 360 px phone, local-first (the tours taken live in this browser). The
 * button starts the page's tour at once; ending the tour early or finishing it removes the button
 * for that page only, a reload keeps it removed, and Settings, About, Show page tours again brings
 * it back. It is a fingertip target (44 px or more both ways) and the page keeps no sideways scroll.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE, gotoServerless } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true })

const tourButton = (page: Page) => page.getByTestId('page-tour-btn')
const card = (page: Page) => page.locator('[data-tour-card]')

async function expectFingertip(target: Locator, what: string) {
  const box = await target.boundingBox()
  expect(box, what).not.toBeNull()
  expect(box!.width, `${what} width`).toBeGreaterThanOrEqual(44)
  expect(box!.height, `${what} height`).toBeGreaterThanOrEqual(44)
}

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

async function goTo(page: Page, route: string, ready: string) {
  await page.goto(`${E2E_BASE}/#${route}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId(ready)).toBeVisible({ timeout: 30000 })
}

test('the page tour button starts the tour, goes once it ends, and comes back from Settings', async ({
  page,
}) => {
  await gotoServerless(page, 'budgets', 'budgets-header')

  // One button: the phone strip's. The header's own copy yields to it on a phone.
  await expect(tourButton(page)).toHaveCount(1)
  await expect(tourButton(page)).toBeVisible()
  await expect(tourButton(page)).toHaveAccessibleName('Tour this page')
  await expectFingertip(tourButton(page), 'Tour this page')
  expect(await sidewaysScroll(page), 'sideways scroll with the button').toBeLessThanOrEqual(0)

  // It starts this page's tour at once, on its first step.
  await tourButton(page).click()
  await expect(card(page)).toBeVisible()
  await expect(card(page)).toContainText(/Step 1 of \d+/)

  // Ended early: gone from this page, and still gone after a reload.
  await page.keyboard.press('Escape')
  await expect(card(page)).toBeHidden()
  await expect(tourButton(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('budgets-header')).toBeVisible()
  await expect(tourButton(page)).toHaveCount(0)

  // Another page still offers its own tour. Finished there, it goes there too.
  await goTo(page, 'goals', 'goals-header')
  await expect(tourButton(page)).toBeVisible()
  await tourButton(page).click()
  await expect(card(page)).toBeVisible()
  const primary = card(page).locator('[class*="btnPrimary"]')
  for (let i = 0; i < 10 && (await card(page).count()) > 0; i++) {
    await primary.click()
    await page.waitForTimeout(250)
  }
  await expect(card(page)).toBeHidden()
  await expect(tourButton(page)).toHaveCount(0)

  // Settings, About: Show page tours again.
  await goTo(page, 'settings?tab=about', 'settings-show-page-tours')
  await expectFingertip(page.getByTestId('settings-show-page-tours'), 'Show page tours again')
  await page.getByTestId('settings-show-page-tours').click()
  await expect(page.getByText('Every page has its tour button again.')).toBeVisible()

  await goTo(page, 'budgets', 'budgets-header')
  await expect(tourButton(page)).toBeVisible()
  await goTo(page, 'goals', 'goals-header')
  await expect(tourButton(page)).toBeVisible()
})
