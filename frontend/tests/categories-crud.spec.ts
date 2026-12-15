import { expect, test } from '@playwright/test'
import { login, navigateToRoute, getByTestId, isNetworkNoise } from './test-helpers'

test.describe('Categories CRUD Operations @smoke', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'categories')
  })

  test('should display categories header', async ({ page }) => {
    const header = getByTestId(page, 'categories-header')
    await expect(header).toBeVisible()
  })

  test('should display categories KPI strip and OrbitAdd action', async ({ page }) => {
    await expect(getByTestId(page, 'categories-kpi-strip')).toBeVisible({ timeout: 10000 })
    await expect(page.getByTestId('orbit-add-btn')).toHaveAttribute('aria-haspopup', 'menu', {
      timeout: 10000,
    })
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

    await navigateToRoute(page, 'categories')
    await page.waitForTimeout(500)

    const criticalErrors = errors.filter((msg) => msg.includes('Error') && !isNetworkNoise(msg))
    expect(criticalErrors.length).toBeLessThan(3)
  })

  test('should display loading state', async ({ page }) => {
    await navigateToRoute(page, 'categories')
    await page.waitForTimeout(500)

    const loadingText = getByTestId(page, 'loading-state')
    const contentArea = getByTestId(page, 'categories-grid')
    await expect(async () => {
      const hasLoading = await loadingText.isVisible()
      const hasContent = await contentArea.isVisible()
      expect(hasLoading || hasContent).toBeTruthy()
    }).toPass({ timeout: 10000 })
  })
})
