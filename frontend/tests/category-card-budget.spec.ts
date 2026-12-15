/**
 * The budget pill on a category row.
 *
 * Categories renders compact rows with a single hairline separator between rows and a pill button
 * carrying the monthly limit (e.g. `€500/mo`) inline beside the edit action, keeping every row
 * compact and free of horizontal overflow on narrow phones.
 */
import { expect, test, type Locator } from '@playwright/test'
import { getByTestId, login, navigateToRoute } from './test-helpers'

/** The first category row that actually has a budget pill rendered. */
async function budgetedCard(page: import('@playwright/test').Page): Promise<Locator> {
  const cards = getByTestId(page, 'category-card')
  await expect(cards.first()).toBeVisible({ timeout: 10000 })
  const count = await cards.count()
  for (let i = 0; i < count; i++) {
    const card = cards.nth(i)
    if ((await card.locator('[data-test-id^="category-budget-"]').count()) > 0) return card
  }
  throw new Error('no budgeted category in the fixture')
}

test.describe('a category row with a budget', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'categories')
  })

  test('draws at most one hairline divider on the row', async ({ page }) => {
    const card = await budgetedCard(page)

    const borders = await card.evaluate((root) => {
      const drawn: string[] = []
      for (const el of [root, ...root.querySelectorAll('*')]) {
        if (el.tagName === 'BUTTON') continue
        const cs = getComputedStyle(el)
        if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') {
          drawn.push(`${el.className || el.tagName}`)
        }
      }
      return drawn
    })

    // No nested horizontal double-divider inside the row.
    expect(borders.length).toBeLessThanOrEqual(1)
  })

  test('keeps the budget pill inline on a compact row', async ({ page }) => {
    const card = await budgetedCard(page)
    const pill = card.locator('[data-test-id^="category-budget-"]')
    await expect(pill).toBeVisible()

    const [nameBox, pillBox, rowBox] = await Promise.all([
      card.getByTestId('category-name').boundingBox(),
      pill.boundingBox(),
      card.boundingBox(),
    ])

    // The budget pill sits to the right of the category name on the same row.
    expect(pillBox!.x).toBeGreaterThan(nameBox!.x)
    expect(rowBox!.height).toBeLessThan(96)
  })

  test('shows the monthly limit on the budget pill with an accessible label', async ({ page }) => {
    const card = await budgetedCard(page)
    const pill = card.locator('[data-test-id^="category-budget-"]')

    await expect(pill).toHaveText(/\/mo$/)
    await expect(pill).toHaveAccessibleName(/budget \(.+ per month\)/)
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 760 } })

  test('the row does not overflow sideways', async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'categories')
    const card = await budgetedCard(page)
    const box = (await card.boundingBox())!

    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(360 + 1)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    ).toBe(false)
  })
})
