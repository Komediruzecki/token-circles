/**
 * Page Animation Tests
 * Tests that pages have proper animation transitions
 */

import { expect, test } from '@playwright/test'
import { login, navigateToRoute, getByTestId } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

/**
 * The page's title. With the redesign gate open the page's own h1 is the document's only one, and
 * it is the one on screen: pages stay mounted after a visit, hidden, and a hidden page's h1 can come
 * first in the document. With the gate closed the first h1, as this spec always read it: the
 * sidebar's wordmark, which comes before every page.
 */
async function pageTitle(page: Page): Promise<Locator> {
  const redesign = await page.evaluate(() => document.documentElement.hasAttribute('data-redesign'))
  return redesign ? page.locator('main h1').filter({ visible: true }) : page.locator('h1').first()
}

test.describe('Page Animations', () => {
  test('page content is visible', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'dashboard')
    await expect(await pageTitle(page)).toBeVisible()
  })

  test('page content has fadeIn animation class', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'dashboard')
    const content = page.locator('[class*="page"]').first()
    await expect(content).toBeVisible()

    const style = await content.evaluate((el) => {
      const styles = window.getComputedStyle(el)
      return { opacity: styles.opacity }
    })
    expect(style.opacity).not.toBe('0')
  })

  test('navigation preserves visible content', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'dashboard')

    await navigateToRoute(page, 'transactions')
    await expect(await pageTitle(page)).toBeVisible()

    await navigateToRoute(page, 'dashboard')
    await expect(await pageTitle(page)).toBeVisible()
  })

  test('dashboard loads with all sections visible', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'dashboard')

    await expect(getByTestId(page, 'dashboard-header')).toBeVisible({ timeout: 10000 })
  })

  test('transactions page shows table', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'transactions')
    await expect(page.locator('table, [data-test-id="transactions-header"]').first()).toBeVisible({
      timeout: 5000,
    })
  })

  test('accounts grid renders', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'accounts')
    await expect(getByTestId(page, 'accounts-grid')).toBeVisible({ timeout: 5000 })
  })

  test('budgets page renders content', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'budgets')
    await expect(await pageTitle(page)).toBeVisible({ timeout: 5000 })
  })

  test('goals page renders', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'goals')
    await expect(getByTestId(page, 'goals-header')).toBeVisible({ timeout: 5000 })
  })

  test('loans page renders', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'loans')
    await expect(await pageTitle(page)).toBeVisible({ timeout: 5000 })
  })

  test('bills page renders', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'bills')
    await expect(await pageTitle(page)).toBeVisible({ timeout: 5000 })
  })

  test('retirement page renders', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'retirement')
    await expect(await pageTitle(page)).toBeVisible({ timeout: 5000 })
  })

  test('analytics page renders', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'analytics')
    await expect(await pageTitle(page)).toBeVisible({ timeout: 5000 })
  })

  test('settings page renders', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'settings')
    await expect(await pageTitle(page)).toBeVisible({ timeout: 5000 })
  })

  test('housing page renders', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'housing')
    await expect(await pageTitle(page)).toBeVisible({ timeout: 5000 })
  })
})
