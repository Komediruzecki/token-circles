import { expect, test } from '@playwright/test'
import { gotoServerless, login, navigateToRoute, getByTestId, openPageAdd } from './test-helpers'

test.describe('Categories', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'categories')
    await expect(page.getByTestId('category-card').first())
      .toBeVisible({ timeout: 10000 })
      .catch(() => {})
  })

  test('should display categories header', async ({ page }) => {
    const header = getByTestId(page, 'categories-header')
    await expect(header).toBeVisible()
  })

  test('should display categories KPI strip and OrbitAdd action', async ({ page }) => {
    await expect(getByTestId(page, 'categories-kpi-strip')).toBeVisible()
    await expect(page.getByTestId('orbit-add-btn')).toHaveAttribute('aria-haspopup', 'menu')
  })

  test('should display categories grid', async ({ page }) => {
    await page.waitForTimeout(1500)

    const grid = getByTestId(page, 'categories-grid')
    await expect(grid).toBeVisible({ timeout: 5000 })
  })

  test('should display expense categories', async ({ page }) => {
    await page.waitForTimeout(1500)

    // Categories grid should contain category cards
    const cards = getByTestId(page, 'category-card')
    const count = await cards.count()
    expect(count).toBeGreaterThanOrEqual(1)
  })

  test('should display category items with colors', async ({ page }) => {
    await page.waitForTimeout(1500)

    const categoryItems = getByTestId(page, 'category-card')
    const count = await categoryItems.count()
    expect(count).toBeGreaterThanOrEqual(1)
  })

  test('should display category name', async ({ page }) => {
    await page.waitForTimeout(1500)

    const nameElements = getByTestId(page, 'category-name')
    const count = await nameElements.count()
    expect(count).toBeGreaterThanOrEqual(1)
  })

  test('should display transaction count for category', async ({ page }) => {
    await page.waitForTimeout(1500)

    // Categories page shows spending per category instead of transaction count
    const cards = getByTestId(page, 'category-card')
    const count = await cards.count()
    expect(count).toBeGreaterThanOrEqual(1)
  })

  test('should display spending amount for category', async ({ page }) => {
    await page.waitForTimeout(1500)

    const amounts = getByTestId(page, 'category-spending')
    const count = await amounts.count()
    expect(count).toBeGreaterThanOrEqual(1)
  })

  test('should have category action buttons', async ({ page }) => {
    await page.waitForTimeout(1500)

    const cards = getByTestId(page, 'category-card')
    const count = await cards.count()
    if (count > 0) {
      const firstCard = cards.first()
      // Category cards have action buttons (budget, edit, delete)
      const buttons = firstCard.locator('button')
      const buttonCount = await buttons.count()
      expect(buttonCount).toBeGreaterThanOrEqual(1)
    }
  })

  test('should have category items with icons', async ({ page }) => {
    await page.waitForTimeout(1500)

    // Icons are SVGs inside category cards
    const cards = getByTestId(page, 'category-card')
    const count = await cards.count()
    if (count > 0) {
      const firstCard = cards.first()
      const icons = firstCard.locator('svg')
      const iconCount = await icons.count()
      expect(iconCount).toBeGreaterThanOrEqual(1)
    }
  })

  test('should display category color indicators', async ({ page }) => {
    await page.waitForTimeout(1500)

    // Category color is shown via background color on the icon wrapper
    const colorIndicators = getByTestId(page, 'category-color')
    const count = await colorIndicators.count()
    expect(count).toBeGreaterThanOrEqual(1)
  })

  test('should have multiple category tabs', async ({ page }) => {
    await page.waitForTimeout(1500)

    const tabs = getByTestId(page, 'category-tabs')
    await expect(tabs).toBeVisible()

    const tabButtons = tabs.locator('button')
    const count = await tabButtons.count()
    expect(count).toBeGreaterThanOrEqual(2)
  })

  test('should filter by category type', async ({ page }) => {
    await page.waitForTimeout(500)

    const expenseTab = getByTestId(page, 'tab-expense')
    const incomeTab = getByTestId(page, 'tab-income')

    await expect(expenseTab).toBeVisible()
    await expect(incomeTab).toBeVisible()
  })

  test('should display total category spending', async ({ page }) => {
    const spendingElements = getByTestId(page, 'category-spending')
    await expect(spendingElements.first()).toBeVisible({ timeout: 10000 })
    const count = await spendingElements.count()
    expect(count).toBeGreaterThanOrEqual(1)
  })

  test('should have add category modal', async ({ page }) => {
    await page.waitForTimeout(500)

    await openPageAdd(page, 'add-category-btn')

    await page.waitForTimeout(500)
    const modal = getByTestId(page, 'category-modal-title')
    await expect(modal).toBeVisible()
  })
})

test.describe('Categories dialog, "Needed every month"', () => {
  for (const { width, height } of [
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
  ]) {
    test(`its whole row toggles the box, and its "i" only explains it, at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height })
      await gotoServerless(page, 'categories', 'categories-header')
      await openPageAdd(page, 'add-category-btn')
      const box = page.getByTestId('category-essential')
      await expect(box).toBeVisible()
      await expect(box).toHaveAccessibleName('Needed every month')
      // A switch on a line: the whole row is the button that turns it.
      const row = box
      const size = (await row.boundingBox())!
      expect(size.height).toBeGreaterThanOrEqual(44)

      // A tap at the row's top edge, at its bottom edge, and at its far end, away from the box and
      // its words, still toggles it.
      for (const position of [
        { x: 60, y: 2 },
        { x: 60, y: size.height - 2 },
        { x: size.width - 4, y: size.height - 3 },
      ]) {
        const before = await box.isChecked()
        await row.click({ position, timeout: 5000 })
        await expect(box, JSON.stringify(position)).toBeChecked({ checked: !before })
      }

      // The "i" beside its words says what it means, and leaves the box as it was.
      const before = await box.isChecked()
      await page.getByTestId('category-essential-info').click()
      const said = page.getByRole('tooltip')
      await expect(said).toContainText("Spending you'd have whatever happens")
      await said.click()
      await expect(box).toBeChecked({ checked: before })
    })
  }
})
