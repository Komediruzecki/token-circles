import { expect, test } from '@playwright/test'
import { openGate, orbitAdd, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * The page headers: no add button in any of them, the add button's fan offers each under the same
 * test id, and what sat beside an add is in the row it acts on. Signed in as the fixture account.
 */

const HEADERS = [
  { route: 'transactions', ready: 'transactions-header', add: 'add-transaction-btn' },
  { route: 'bills', ready: 'bills-header', add: 'add-bill-btn' },
  { route: 'accounts', ready: 'accounts-header', add: 'add-account-btn' },
  { route: 'categories', ready: 'categories-header', add: 'add-category-btn' },
  { route: 'goals', ready: 'goals-header', add: 'add-goal-btn' },
  { route: 'loans', ready: 'loans-header', add: 'add-loan-btn' },
  { route: 'housing', ready: 'housing-header', add: 'add-housing-btn' },
  { route: 'portfolio', ready: 'portfolio-header', add: 'add-holding-btn' },
  { route: 'retirement', ready: 'retirement-header', add: 'add-retirement-goal-btn' },
] as const

/** The page's own content: the add button and its fan are outside it. */
const inPage = (page: Page, testId: string) => page.locator(`main [data-test-id="${testId}"]`)

async function visit(page: Page, route: string, ready: string) {
  await page.evaluate((r) => {
    window.location.hash = r
  }, route)
  await expect(page.getByTestId(ready)).toBeVisible({ timeout: 30000 })
}

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test.describe(`the headers at ${viewport.width} px`, () => {
    test.use({ viewport })

    test('carry no add button @smoke', async ({ page }) => {
      await openGate(page)
      await waitForApp(page, 'dashboard')
      for (const { route, ready, add } of HEADERS) {
        await visit(page, route, ready)
        await expect(orbitAdd(page)).toBeVisible()
        await expect(inPage(page, add)).toHaveCount(0)
      }
      // No tool the header held is left on Transactions either.
      await visit(page, 'transactions', 'transactions-header')
      await expect(inPage(page, 'transactions-actions')).toHaveCount(0)
    })
  })
}

test.describe('the tools the headers held, with the gate open, at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test("Transactions: Auto-categorize is in the filter row's three dots and opens its dialog", async ({
    page,
  }) => {
    await openGate(page)
    await waitForApp(page, 'transactions')
    const row = page.getByTestId('filter-bar')
    await expect(row.getByRole('button', { name: 'Clear filters' })).toBeVisible()
    await row.getByRole('button', { name: 'More for Transactions' }).click()
    await page.getByRole('menuitem', { name: /^Auto-categorize/ }).click()
    await expect(page.getByRole('dialog', { name: 'Auto-categorize' })).toBeVisible()
  })

  test('Transactions: the three dots close the filter row, on the line of the filters', async ({
    page,
  }) => {
    await openGate(page)
    await waitForApp(page, 'transactions')
    const row = page.getByTestId('filter-bar')
    const dots = row.getByTestId('tx-tools')
    await expect(dots).toBeVisible()
    const [bar, clear, last] = await Promise.all(
      [row, row.getByRole('button', { name: 'Clear filters' }), dots].map((l) => l.boundingBox())
    )
    expect(last!.x).toBeGreaterThan(clear!.x + clear!.width)
    expect(last!.x + last!.width).toBeLessThanOrEqual(bar!.x + bar!.width + 1)
    const middle = (box: { y: number; height: number }) => box.y + box.height / 2
    expect(Math.abs(middle(last!) - middle(clear!))).toBeLessThanOrEqual(2)
  })

  test('Bills: the subscription tools sit under the tabs on Subscriptions', async ({ page }) => {
    await openGate(page)
    await waitForApp(page, 'bills')
    await expect(page.getByTestId('subscription-tools')).toHaveCount(0)
    await page.getByTestId('bills-tab-subscriptions').click()
    const tools = page.getByTestId('subscription-tools')
    await expect(tools.getByTestId('scan-subscriptions-btn')).toBeVisible()
    await expect(tools.getByTestId('browse-catalog-btn')).toBeVisible()
    // Below the tabs, not beside the title.
    const tabs = await page.getByTestId('bills-tab-subscriptions').boundingBox()
    const scan = await tools.getByTestId('scan-subscriptions-btn').boundingBox()
    expect(scan!.y).toBeGreaterThan(tabs!.y + tabs!.height)
    // Side by side on the narrowest phone too: they took a row each.
    await page.setViewportSize({ width: 320, height: 720 })
    await expect(async () => {
      const [first, second] = await Promise.all(
        ['scan-subscriptions-btn', 'browse-catalog-btn'].map((id) =>
          tools.getByTestId(id).boundingBox()
        )
      )
      expect(second!.y).toBe(first!.y)
      expect(second!.x).toBeGreaterThan(first!.x + first!.width)
      expect(second!.x + second!.width).toBeLessThanOrEqual(320)
    }).toPass({ timeout: 5000 })
  })

  test('Transactions: the Recurring list adds from its last row', async ({ page }) => {
    await openGate(page)
    await waitForApp(page, 'transactions')
    const heading = page.getByRole('heading', { name: 'Recurring transactions' })
    await heading.click()
    const addRow = page.getByTestId('recurring-add-row')
    await expect(addRow).toHaveText('Add recurring transaction')
    await addRow.click()
    await expect(page.getByTestId('recurring-modal')).toBeVisible()
  })
})

for (const { name, use } of [
  { name: 'on a phone, 390 px', use: { viewport: { width: 390, height: 844 } } },
  {
    name: 'on a touch screen, 1280 px',
    use: { viewport: { width: 1280, height: 720 }, hasTouch: true },
  },
]) {
  test.describe(`the tools the headers held, ${name}`, () => {
    test.use(use)

    test("Transactions: the Recurring list's add row is a fingertip tall", async ({ page }) => {
      await openGate(page)
      await waitForApp(page, 'transactions')
      await page.getByRole('heading', { name: 'Recurring transactions' }).click()
      const addRow = page.getByTestId('recurring-add-row')
      await expect(addRow).toBeVisible()
      const height = await addRow.evaluate((el) => (el as HTMLElement).offsetHeight)
      expect(height).toBeGreaterThanOrEqual(44)
    })
  })
}
