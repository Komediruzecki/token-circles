/**
 * Analytics, Retirement, Goals, the Tours modal and Search at 360 px, the narrowest common phone:
 * nothing scrolls sideways, every target is 44 px both ways and every piece of text is 12 px or
 * more as drawn (phone-floors.ts, with compact-ui's 44 px touch floor). A goal with the longest
 * name the Worker accepts must wrap inside its card. Invented values only.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../e2e-constants'
import { phoneFloors, sideways } from '../phone-floors'
import { firstProfileId, gotoServerless, login, navigateToRoute } from '../test-helpers'
import type { Page } from '@playwright/test'

const PHONE = { width: 360, height: 800 }
const TARGET = 44
const NOTHING_BELOW = { targets: [], text: [] }

async function expectFloors(page: Page, root: string, exempt: string[] = []) {
  await expect
    .poll(() => sideways(page), { message: 'page scrolls sideways' })
    .toBeLessThanOrEqual(0)
  expect(await phoneFloors(page, [root], TARGET, exempt)).toEqual(NOTHING_BELOW)
}

/**
 * The year heatmap's day cells: 365 days in a 310 px card cannot be 44 px each. The grid is an
 * overview; each day is also reachable through Transactions' date filter.
 */
const HEATMAP_DAYS = 'button[data-date]'

test.describe('Redesigned pages at 360 px', () => {
  test.use({ viewport: PHONE })

  test('Analytics: no sideways scroll, 44 px targets, 12 px text', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'analytics')
    await expect(page.getByTestId('analytics-header')).toBeVisible({ timeout: 30_000 })
    await expectFloors(page, '[data-test-id="analytics-page"]', [HEATMAP_DAYS])
  })

  test('Retirement: no sideways scroll, 44 px targets, 12 px text', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'retirement')
    await expect(page.getByTestId('retirement-planner')).toBeVisible({ timeout: 30_000 })
    await expectFloors(page, '[data-test-id="retirement-page"]')
  })

  test('Goals: a 100-character name wraps in its card; 44 px targets, 12 px text', async ({
    page,
  }) => {
    await login(page)
    const profileId = await firstProfileId(page)
    const name = 'Sailboat'.repeat(13).slice(0, 100)
    const created = await page.request.post(`${E2E_BASE}/api/savings-goals`, {
      headers: { 'X-Profile-Id': String(profileId) },
      data: { name, target_amount: 12000, current_amount: 1500, monthly_contribution: 250 },
    })
    expect(created.ok(), `could not create the goal: ${created.status()}`).toBeTruthy()
    const { id } = (await created.json()) as { id: number }
    try {
      await navigateToRoute(page, 'goals')
      await expect(page.getByTestId('goals-header')).toBeVisible({ timeout: 30_000 })
      const card = page.getByTestId('goal-card').filter({ hasText: 'SailboatSailboat' })
      await expect(card).toBeVisible()
      const fits = await card.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const title = el.querySelector('h2, h3')!.getBoundingClientRect()
        return { title: title.right <= box.right + 0.5, card: box.right <= window.innerWidth + 0.5 }
      })
      expect(fits).toEqual({ title: true, card: true })
      await expectFloors(page, '[data-test-id="page-goals"]')
    } finally {
      await page.request.delete(`${E2E_BASE}/api/savings-goals/${id}`, {
        headers: { 'X-Profile-Id': String(profileId) },
      })
    }
  })

  test('Search: the clear button is a 44 px target', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'accounts')
    await expect(page.getByTestId('accounts-header')).toBeVisible({ timeout: 30_000 })
    await page.keyboard.press('/')
    await page.getByTestId('dashboard-search-input').fill('rent')
    const clear = page.getByTestId('dashboard-search-clear')
    await expect(clear).toBeVisible()
    const box = (await clear.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(TARGET)
    expect(await phoneFloors(page, ['[data-test-id="dashboard-panel-search"]'], TARGET)).toEqual(
      NOTHING_BELOW
    )
  })
})

test.describe('Tours modal at 360 px', () => {
  test.use({ viewport: PHONE })

  test('bottom sheet: no sideways scroll, 44 px targets, 12 px text', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('finance-theme', 'dark')
      localStorage.setItem(
        'finance_spotlight_tours',
        JSON.stringify({ dashboard: true, accounts: true })
      )
    })
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    const btn = page.getByTestId('whats-new-btn')
    const box = await btn.boundingBox().catch(() => null)
    if (!box || box.x < 0 || box.x >= PHONE.width) {
      await page.getByRole('button', { name: 'Toggle sidebar' }).first().click()
      await expect(btn).toBeInViewport({ timeout: 10_000 })
    }
    await btn.click()
    const modal = page.getByTestId('tour-selection-modal')
    await expect(modal).toBeVisible({ timeout: 10_000 })
    const overflow = await modal.evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
    await expectFloors(page, '[data-test-id="tour-selection-modal"]')

    await modal.getByTestId('tour-tab-basics').click()
    await expect(modal.getByTestId('tour-basics-panel')).toBeVisible()
    await expectFloors(page, '[data-test-id="tour-selection-modal"]')
  })
})
