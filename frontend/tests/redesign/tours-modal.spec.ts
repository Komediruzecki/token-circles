/**
 * Tours: the path of tours across a desk and down a phone, the money basics beside it, and that nothing
 * in it scrolls sideways or is too small for a finger. A circle on the path is a choice; the button at
 * the foot starts it.
 */
import { expect, test } from '@playwright/test'
import { atRest, gotoServerless } from '../test-helpers'
import type { Page } from '@playwright/test'

async function openToursModal(page: Page) {
  const btn = page.getByTestId('whats-new-btn')
  const box = await btn.boundingBox().catch(() => null)
  const vp = page.viewportSize()!
  if (!box || box.x < 0 || box.x >= vp.width) {
    await page.getByRole('button', { name: 'Toggle sidebar' }).first().click()
    await expect(btn).toBeInViewport({ timeout: 10_000 })
  }
  await btn.scrollIntoViewIfNeeded()
  await btn.click()
  await expect(page.getByTestId('tour-selection-modal')).toBeVisible({ timeout: 10_000 })
  await atRest(page)
}

/** The choice of a tour on the path, by its name. */
const stop = (page: Page, name: string) =>
  page
    .getByTestId('tour-selection-modal')
    .locator('[class*="tourCard"]')
    .filter({ has: page.locator(`[class*="tourLabel"]:text-is("${name}")`) })

test.describe('Tours', () => {
  test('across a desk: the path, the tour chosen, and the way to the money basics @smoke', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.addInitScript(() => {
      localStorage.setItem('finance-theme', 'dark')
      localStorage.setItem(
        'finance_spotlight_tours',
        JSON.stringify({ dashboard: true, accounts: true })
      )
    })
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    await openToursModal(page)

    const modal = page.getByTestId('tour-selection-modal')
    await expect(modal.getByTestId('tour-snake-path')).toBeVisible()
    await expect(modal.locator('[class*="tourCard"]')).toHaveCount(16)
    await expect(modal.getByTestId('tour-master-crest')).toBeVisible()
    await expect(modal).toContainText('2 of 16 done')
    // The next tour is chosen, and the one filled button starts what is chosen.
    await expect(modal.getByRole('radio', { name: /^Transactions/ })).toBeChecked()
    await expect(modal.getByTestId('tour-preview-bar')).toContainText('Transactions')
    await expect(modal.getByTestId('tour-continue-btn')).toHaveText('Start tour')

    // Zero sideways overflow in modal and viewport.
    const overflow = await modal.evaluate((el) => ({
      modal: el.scrollWidth - el.clientWidth,
      page: document.documentElement.scrollWidth - window.innerWidth,
    }))
    expect(overflow.modal).toBeLessThanOrEqual(1)
    expect(overflow.page).toBeLessThanOrEqual(1)

    // Another circle pressed is the one chosen; its guide is a link under it.
    await stop(page, 'Loans').click()
    await expect(modal.getByRole('radio', { name: /^Loans/ })).toBeChecked()
    await expect(modal.getByTestId('tour-preview-bar')).toContainText('Loans')
    await modal.getByRole('button', { name: 'Guide: Loans and amortization' }).click()

    await expect(modal.getByTestId('tour-basics-panel')).toBeVisible()
    await expect(modal.getByTestId('tour-tab-basics')).toHaveAttribute('aria-selected', 'true')
    await expect(modal.getByTestId('money-guide-loans')).toBeFocused()

    // Clicking Open Budgets navigates straight to Budgets and closes the modal.
    await modal.getByTestId('money-guide-open-budgets').click()
    await expect(modal).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => window.location.hash)).toContain('budgets')
  })

  test('down a phone: a sheet from the bottom, with nothing sideways in it @smoke', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      localStorage.setItem('finance-theme', 'dark')
      localStorage.setItem(
        'finance_spotlight_tours',
        JSON.stringify({ dashboard: true, accounts: true })
      )
    })
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    await openToursModal(page)

    const modal = page.getByTestId('tour-selection-modal')
    await expect(modal.getByTestId('tour-mobile-path')).toBeVisible()
    await expect(modal.locator('[class*="tourCard"]')).toHaveCount(16)

    // Close button meets 44 px touch target on mobile.
    const closeBox = await modal.getByTestId('tour-modal-close').boundingBox()
    expect(closeBox!.width).toBeGreaterThanOrEqual(44)
    expect(closeBox!.height).toBeGreaterThanOrEqual(44)

    // The sheet stands on the bottom edge and opens at the next tour.
    const sheet = (await modal.boundingBox())!
    expect(Math.round(sheet.y + sheet.height)).toBe(844)
    await expect(stop(page, 'Transactions')).toBeInViewport()

    // Zero sideways overflow on App tours.
    const appOverflow = await modal.evaluate((el) => ({
      modal: el.scrollWidth - el.clientWidth,
      page: document.documentElement.scrollWidth - window.innerWidth,
    }))
    expect(appOverflow.modal).toBeLessThanOrEqual(1)
    expect(appOverflow.page).toBeLessThanOrEqual(1)

    // Money basics: rows with small pictures, nothing sideways there either.
    await modal.getByTestId('tour-tab-basics').click()
    await expect(modal.getByTestId('tour-basics-panel')).toBeVisible()
    await expect(modal.getByTestId('tour-tab-basics')).toHaveAttribute('aria-selected', 'true')
    const basicsOverflow = await modal.evaluate((el) => ({
      modal: el.scrollWidth - el.clientWidth,
      page: document.documentElement.scrollWidth - window.innerWidth,
    }))
    expect(basicsOverflow.modal).toBeLessThanOrEqual(1)
    expect(basicsOverflow.page).toBeLessThanOrEqual(1)

    // Clicking Open Accounts jumps to Accounts.
    await modal.getByTestId('money-guide-open-net-worth').click()
    await expect(modal).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => window.location.hash)).toContain('accounts')
  })

  test('starting over is in the three dots, asks first and leaves Tours open', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    await page.evaluate(() => {
      localStorage.setItem(
        'finance_spotlight_tours',
        JSON.stringify({ dashboard: true, accounts: true })
      )
    })
    await openToursModal(page)
    const modal = page.getByTestId('tour-selection-modal')
    await expect(modal).toContainText('2 of 16 done')

    await modal.getByTestId('tours-more').click()
    await page.getByTestId('tour-reset-all').click()
    await page.getByTestId('confirm-accept').click()
    await expect(modal).toContainText('0 of 16 done')
    await expect(modal.getByRole('radio', { name: /^Dashboard/ })).toBeChecked()

    await modal.getByTestId('tours-more').click()
    await expect(page.getByTestId('tour-open-onboarding')).toBeVisible()
    await expect(page.getByTestId('tour-reset-all')).toHaveCount(0)
  })
})
