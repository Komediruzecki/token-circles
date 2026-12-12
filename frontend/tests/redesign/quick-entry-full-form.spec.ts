import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import { openGate, orbitAdd, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * With the redesign gate open the Transactions header has no add button, so the full form's door
 * for a new entry is "Transfer or more fields" in the Add transaction sheet: it closes the sheet
 * and opens the full form on Transactions with what was entered. With the gate closed the sheet is
 * as it was.
 *
 * Signed in as the fixture account, so the data is the server's (the cloud mode). One case runs
 * local-first, with the data in the browser's own storage.
 */

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Add transaction' })
const moreFields = (page: Page) =>
  sheet(page).getByRole('button', { name: 'Transfer or more fields' })
const fullForm = (page: Page) => page.getByTestId('tx-modal')

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test.describe(`the way into the full form, ${viewport.width} px`, () => {
    test.use({ viewport })

    test('carries what was entered from Bills into the full form, and on to a transfer @smoke', async ({
      page,
    }) => {
      await openGate(page)
      await waitForApp(page, 'bills')
      await orbitAdd(page).click()
      await page.getByRole('menuitem', { name: 'Add transaction' }).click()
      await expect(sheet(page)).toHaveAttribute('aria-modal', 'true')
      await expect(moreFields(page)).toBeVisible()
      // A fingertip tall on a phone.
      if (viewport.width <= 768) {
        const height = await moreFields(page).evaluate((el) => (el as HTMLElement).offsetHeight)
        expect(height).toBeGreaterThanOrEqual(44)
      }

      // The amount from the keyboard, a category, then a note on the last step.
      await page.keyboard.type('42.5')
      await sheet(page).getByRole('button', { name: 'Next' }).click()
      await expect(moreFields(page)).toBeVisible()
      const category = sheet(page).getByTestId('orbit-category').first()
      const categoryName = (await category.textContent())?.trim() ?? ''
      await category.click()
      await sheet(page).getByPlaceholder(categoryName).fill('Market run')
      await expect(moreFields(page)).toBeVisible()
      await moreFields(page).click()

      await expect(sheet(page)).not.toHaveAttribute('aria-modal', 'true')
      // Transactions, with the focus period in the address once one is set (core/periodStore.ts).
      await expect(page).toHaveURL(/#transactions(\?|$)/)
      await expect(fullForm(page)).toBeVisible()
      await expect(page.getByTestId('tx-amount')).toHaveValue('42.5')
      await expect(page.getByTestId('tx-description')).toHaveValue('Market run')
      await expect(page.getByTestId('tx-category').locator('option:checked')).toHaveText(
        categoryName
      )
      await expect(page.getByTestId('tx-account')).not.toHaveValue('')

      // What the sheet does not offer is one press away.
      await page.getByTestId('tx-type-transfer').click()
      await expect(page.getByTestId('tx-transfer-account')).toBeVisible()
      await expect(page.getByTestId('tx-amount')).toHaveValue('42.5')
    })
  })
}

test.describe('the way into the full form on a touch screen, 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 720 }, hasTouch: true })

  test('"Transfer or more fields" is a fingertip tall', async ({ page }) => {
    await openGate(page)
    await waitForApp(page, 'bills')
    await orbitAdd(page).click()
    await page.getByRole('menuitem', { name: 'Add transaction' }).click()
    await expect(sheet(page)).toHaveAttribute('aria-modal', 'true')
    await expect(moreFields(page)).toBeVisible()
    const height = await moreFields(page).evaluate((el) => (el as HTMLElement).offsetHeight)
    expect(height).toBeGreaterThanOrEqual(44)
  })
})

test.describe('the way into the full form from the keyboard, 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('Enter on "Transfer or more fields" on the last step opens the full form and saves nothing', async ({
    page,
  }) => {
    const saves: string[] = []
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (request.method() === 'POST' && path.endsWith('/transactions')) saves.push(path)
    })
    await openGate(page)
    await waitForApp(page, 'bills')
    await orbitAdd(page).click()
    await page.getByRole('menuitem', { name: 'Add transaction' }).click()
    await expect(sheet(page)).toHaveAttribute('aria-modal', 'true')
    await page.keyboard.type('7')
    await sheet(page).getByRole('button', { name: 'Next' }).click()
    await sheet(page).getByTestId('orbit-category').first().click()
    await expect(sheet(page).locator('input[type="date"]')).toBeVisible()

    await moreFields(page).focus()
    await page.keyboard.press('Enter')

    await expect(fullForm(page)).toBeVisible()
    await expect(page.getByTestId('tx-amount')).toHaveValue('7')
    expect(saves).toEqual([])
  })
})

test.describe('the way into the full form, local-first, 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('carries the amount into the full form with the data in the browser', async ({ page }) => {
    const toServer: string[] = []
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (path.startsWith('/api/transactions') || path.startsWith('/api/accounts')) {
        toServer.push(path)
      }
    })
    await page.addInitScript(() => {
      localStorage.setItem('finance_storage_mode', 'serverless')
    })
    // The setup wizard can open over local-first's example data: leave it if it shows up.
    // Leaving always asks first (OnboardingWizard's requestLeave), so the question is waited for
    // as long as any other step.
    await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
      await page.getByTestId('onboarding-skip').click()
      const confirm = page.getByTestId('confirm-accept')
      await expect(confirm).toBeVisible()
      await confirm.click()
    })
    await openGate(page)
    await waitForApp(page, 'bills')
    await orbitAdd(page).click()
    await page.getByRole('menuitem', { name: 'Add transaction' }).click()
    await expect(sheet(page)).toHaveAttribute('aria-modal', 'true')

    await page.keyboard.type('42.5')
    await moreFields(page).click()

    await expect(sheet(page)).not.toHaveAttribute('aria-modal', 'true')
    await expect(page).toHaveURL(/#transactions(\?|$)/)
    await expect(fullForm(page)).toBeVisible()
    await expect(page.getByTestId('tx-amount')).toHaveValue('42.5')
    await expect(page.getByTestId('tx-account')).not.toHaveValue('')
    // Every answer came from the browser's own storage.
    expect(toServer).toEqual([])
  })
})

test.describe('the Add transaction sheet with the gate closed', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('offers no way into the full form, as before', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('tc_redesign', '0')
    })
    await page.goto(`${E2E_BASE}/#bills`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('bills-header')).toBeVisible({ timeout: 30000 })
    await page.getByRole('button', { name: 'Quick add entry' }).click()
    await expect(sheet(page)).toHaveAttribute('aria-modal', 'true')
    await expect(sheet(page).getByRole('button', { name: 'Next' })).toBeVisible()
    await expect(page.getByTestId('orbit-more-fields')).toHaveCount(0)
  })
})
