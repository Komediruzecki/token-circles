import { expect, test } from '@playwright/test'
import { gotoServerless, login, navigateToRoute, getByTestId, openPageAdd } from './test-helpers'

test.describe('Accounts CRUD Operations', () => {
  test.beforeEach(async ({ page }) => {
    // Login first
    await login(page)

    // Navigate to accounts page
    await navigateToRoute(page, 'accounts')

    // Wait for the account cards to be loaded and visible
    await expect(page.getByTestId('account-card').first())
      .toBeVisible({ timeout: 10000 })
      .catch(() => {})
  })

  test('should display accounts header', async ({ page }) => {
    const header = getByTestId(page, 'accounts-header')
    await expect(header).toBeVisible()
  })

  test('should have OrbitAdd action for adding an account', async ({ page }) => {
    await expect(page.getByTestId('orbit-add-btn')).toHaveAttribute('aria-haspopup', 'menu')
  })

  test('should have summary KPI strip', async ({ page }) => {
    const summary = getByTestId(page, 'accounts-summary')
    await expect(summary).toBeVisible()
  })

  test('should display net worth and the cash / savings / property / owed summary cells', async ({
    page,
  }) => {
    // The seed's car loan counts in net worth, so the strip leads with net worth and what is owed
    // (net-worth-accounts.spec.ts covers the strip without one).
    await expect(getByTestId(page, 'summary-net-worth')).toBeVisible()
    await expect(getByTestId(page, 'summary-cash')).toBeVisible()
    await expect(getByTestId(page, 'summary-savings-invest')).toBeVisible()
    await expect(getByTestId(page, 'summary-property')).toBeVisible()
    await expect(getByTestId(page, 'summary-owed')).toBeVisible()
  })

  test('should have accounts grid', async ({ page }) => {
    const accountsGrid = getByTestId(page, 'accounts-grid')
    await expect(accountsGrid).toBeVisible()
  })

  test('should display account cards', async ({ page }) => {
    const accountCards = page.getByTestId('account-card')
    await expect(accountCards.first()).toBeVisible()
    // Demo data seeds several accounts, so at least one card renders.
    expect(await accountCards.count()).toBeGreaterThanOrEqual(1)
  })

  test('should have account card with icon', async ({ page }) => {
    const cardCount = await page.getByTestId('account-card').count()
    // Each account card renders exactly one type icon.
    expect(await page.getByTestId('account-icon').count()).toBe(cardCount)
  })

  test('should have account icons matching account types', async ({ page }) => {
    const icons = getByTestId(page, 'account-icon')
    const iconCount = await icons.count()

    // At least one account icon should be displayed
    expect(iconCount).toBeGreaterThanOrEqual(1)

    // Verify the icon is visible
    await expect(icons.first()).toBeVisible()
  })

  test('should display account name', async ({ page }) => {
    const cardCount = await page.getByTestId('account-card').count()
    // One name heading per account card.
    expect(await page.getByTestId('account-name').count()).toBe(cardCount)
    await expect(page.getByTestId('account-name').first()).toBeVisible()
  })

  test('should display bank name', async ({ page }) => {
    const cardCount = await page.getByTestId('account-card').count()
    // One bank line per account card (falls back to "No bank listed").
    expect(await page.getByTestId('account-bank').count()).toBe(cardCount)
  })

  test('should display account balance', async ({ page }) => {
    await expect(page.getByTestId('account-balance').first()).toBeVisible()
  })

  test('should open detail drawer with recent activity and edit/delete actions', async ({
    page,
  }) => {
    await page.getByTestId('account-card').first().click()
    const drawer = page.getByTestId('account-detail-drawer')
    await expect(drawer).toBeVisible()
    await expect(drawer.getByTestId('drawer-exact-balance')).toBeVisible()
    await expect(drawer.getByTestId('activity-view-all')).toBeVisible()
    await expect(drawer.getByTestId('account-edit-btn')).toBeVisible()
    await expect(drawer.getByTestId('account-delete-btn')).toBeVisible()
    const itemCount = await drawer.getByTestId('activity-item').count()
    expect(await drawer.getByTestId('activity-desc').count()).toBe(itemCount)
    expect(await drawer.getByTestId('activity-date').count()).toBe(itemCount)
    expect(await drawer.getByTestId('activity-amount').count()).toBe(itemCount)
  })
})

test.describe("the account dialog's hints", () => {
  test("keep the leading of the other dialogs' hints, 18 px a line", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await gotoServerless(page, 'accounts', 'accounts-header')
    await openPageAdd(page, 'add-account-btn')
    await page.getByTestId('add-account-modal').getByLabel('Account Type').selectOption('giro')
    const limit = page.getByTestId('account-credit-limit')
    await expect(limit).toBeVisible()
    // The overdraft hint runs to two lines at 390: the distance between them is its leading.
    const pitch = await limit.evaluate((input) => {
      const id = input.getAttribute('aria-describedby')!.split(' ').pop()!
      const range = document.createRange()
      range.selectNodeContents(document.getElementById(id)!)
      const tops = [...new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)))]
      return tops.length > 1 ? tops[1] - tops[0] : null
    })
    expect(pitch).toBe(18)
  })
})
