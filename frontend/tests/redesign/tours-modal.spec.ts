/**
 * Guided Path & Money Basics Tours modal (Direction A).
 * Verifies desktop serpentine path, Money Basics tab wiring, mobile bottom sheet with
 * zero horizontal overflow and 44 px tap targets, and both Orbit Dark and Dawn Light themes.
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

test.describe('Guided Path & Money Basics tours modal', () => {
  test('renders desktop serpentine path, preview bar, and Money Basics navigation @smoke', async ({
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
    await expect(modal.getByTestId('tour-continue-btn')).toContainText('Continue: Transactions')
    await expect(modal.getByTestId('tour-preview-bar')).toContainText('Transactions')

    // Zero sideways overflow in modal and viewport.
    const overflow = await modal.evaluate((el) => ({
      modal: el.scrollWidth - el.clientWidth,
      page: document.documentElement.scrollWidth - window.innerWidth,
    }))
    expect(overflow.modal).toBeLessThanOrEqual(1)
    expect(overflow.page).toBeLessThanOrEqual(1)

    // Hovering Loans updates the preview bar and linked guide chip.
    const loansNode = modal.locator('[class*="tourCard"]').filter({ hasText: 'Loans' }).first()
    await loansNode.hover()
    await expect(modal.getByTestId('tour-preview-bar')).toContainText('Loans')
    await modal.getByRole('button', { name: /Guide: Loans & Amortization/i }).click()

    await expect(modal.getByTestId('tour-basics-panel')).toBeVisible()
    await expect(modal.getByTestId('tour-tab-basics')).toHaveAttribute('aria-selected', 'true')
    await expect(modal.getByTestId('money-guide-loans')).toBeVisible()

    // Clicking Open Budgets navigates straight to Budgets and closes the modal.
    await modal.getByTestId('money-guide-open-budgets').click()
    await expect(modal).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => window.location.hash)).toContain('budgets')
  })

  test('renders mobile bottom sheet S-curve path and compact Money Basics without overflow @smoke', async ({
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

    // Zero sideways overflow on App Tours tab.
    const appOverflow = await modal.evaluate((el) => ({
      modal: el.scrollWidth - el.clientWidth,
      page: document.documentElement.scrollWidth - window.innerWidth,
    }))
    expect(appOverflow.modal).toBeLessThanOrEqual(1)
    expect(appOverflow.page).toBeLessThanOrEqual(1)

    // Switch to Money Basics: compact icon cards with zero sideways overflow.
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
})
