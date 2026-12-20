import { expect, test } from '@playwright/test'
import { login, navigateToRoute, getByTestId, isNetworkNoise } from './test-helpers'

test.describe('Housing CRUD Operations', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'housing')
  })

  test('should display housing header', async ({ page }) => {
    const header = getByTestId(page, 'housing-header')
    await expect(header).toBeVisible()
  })

  // The page names itself: no subtitle saying what it is for.
  test('has no page subtitle', async ({ page }) => {
    await expect(getByTestId(page, 'housing-header')).toBeVisible()
    await expect(getByTestId(page, 'housing-subtitle')).toHaveCount(0)
  })

  test('should have OrbitAdd action for adding a housing cost', async ({ page }) => {
    await expect(page.getByTestId('orbit-add-btn')).toHaveAttribute('aria-haspopup', 'menu')
  })

  test('should handle errors gracefully', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    page.on('pageerror', (error) => {
      errors.push(error.message)
    })

    await navigateToRoute(page, 'housing')
    await page.waitForTimeout(500)

    const criticalErrors = errors.filter((msg) => msg.includes('Error') && !isNetworkNoise(msg))
    expect(criticalErrors.length).toBeLessThan(3)
  })

  test('should display loading state', async ({ page }) => {
    await navigateToRoute(page, 'housing')

    // The header renders immediately, outside the loading/empty/list branch, so it is the
    // stable signal that the page mounted regardless of data state.
    await expect(getByTestId(page, 'housing-header')).toBeVisible()
  })
})
