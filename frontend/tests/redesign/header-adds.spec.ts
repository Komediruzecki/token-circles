import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import { colourOf, openGate, orbitAdd, sameColour, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * The page headers with the redesign gate open: no add button in any of them, the add button's
 * fan offers each under the same test id, and what sat beside an add is in the row it acts on.
 * With the gate closed every header add is where it was. Signed in as the fixture account.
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

    test('carry no add button with the gate open @smoke', async ({ page }) => {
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

    test('carry every add button with the gate closed, and no add fan', async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem('tc_redesign', '0')
      })
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 30000 })
      for (const { route, ready, add } of HEADERS) {
        await visit(page, route, ready)
        // Portfolio draws its add with the page, once its holdings are read.
        await expect(inPage(page, add)).toBeVisible({ timeout: 15000 })
      }
      await expect(orbitAdd(page)).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Quick add entry' })).toBeVisible()
    })
  })
}

test.describe('the tools the headers held, with the gate open, at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('Transactions: Auto-categorize in the filter row opens its dialog', async ({ page }) => {
    await openGate(page)
    await waitForApp(page, 'transactions')
    const row = page.getByTestId('filter-bar')
    await expect(row.getByRole('button', { name: 'Clear filters' })).toBeVisible()
    await row.getByRole('button', { name: 'Auto-categorize' }).click()
    await expect(
      page
        .getByRole('dialog')
        .filter({ hasText: /categor/i })
        .first()
    ).toBeVisible()
  })

  test('Transactions: Auto-categorize is drawn in the accent outline on its tint', async ({
    page,
  }) => {
    await openGate(page, { theme: 'light' })
    await waitForApp(page, 'transactions')
    const button = page.getByTestId('filter-bar').getByRole('button', { name: 'Auto-categorize' })
    await expect(button).toBeVisible()
    const drawn = await button.evaluate((el) => {
      const style = window.getComputedStyle(el)
      const root = window.getComputedStyle(document.documentElement)
      return {
        border: style.borderTopColor,
        background: style.backgroundColor,
        primary: root.getPropertyValue('--primary').trim(),
        tint: root.getPropertyValue('--primary-bg').trim(),
      }
    })
    const [primary, border, background, tint] = await Promise.all(
      [drawn.primary, drawn.border, drawn.background, drawn.tint].map((c) => colourOf(page, c))
    )
    // The accent, at 45 % over nothing.
    expect(sameColour(border, [primary[0], primary[1], primary[2], 0.45])).toBe(true)
    expect(sameColour(background, tint)).toBe(true)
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
  })

  test('Transactions: the Recurring list adds from its last row', async ({ page }) => {
    await openGate(page)
    await waitForApp(page, 'transactions')
    const heading = page.getByRole('heading', { name: 'Recurring Transactions' })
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
      await page.getByRole('heading', { name: 'Recurring Transactions' }).click()
      const addRow = page.getByTestId('recurring-add-row')
      await expect(addRow).toBeVisible()
      const height = await addRow.evaluate((el) => (el as HTMLElement).offsetHeight)
      expect(height).toBeGreaterThanOrEqual(44)
    })
  })
}
