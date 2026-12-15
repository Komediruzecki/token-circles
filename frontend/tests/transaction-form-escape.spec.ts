import { expect, test } from '@playwright/test'
import { login, navigateToRoute, openFullTransactionForm } from './test-helpers'

/**
 * Escape shuts Transactions' entry form, and focus goes back to "Add transaction". Reproduced on
 * 19 Nov 2026: the form had no Escape at all, so one Escape and then a second left it open, with
 * focus on the add button behind it or in one of its fields. Something open over the form takes
 * the first Escape for itself, and the form the next.
 */
test.describe("Escape and Transactions' entry form @smoke", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
    await navigateToRoute(page, 'transactions')
  })

  test('opening puts focus in the form, and Escape gives it back to OrbitAdd', async ({ page }) => {
    const add = page.getByTestId('orbit-add-btn')
    const form = await openFullTransactionForm(page)
    await expect.poll(() => form.evaluate((el) => el.contains(document.activeElement))).toBe(true)

    await page.keyboard.press('Escape')
    await expect(form).toBeHidden()
    await expect(add).toBeFocused()
  })

  test('Escape typed in the amount shuts the form, and focus goes back to OrbitAdd', async ({
    page,
  }) => {
    const add = page.getByTestId('orbit-add-btn')
    const form = await openFullTransactionForm(page)
    const amount = page.getByTestId('tx-amount')
    await amount.fill('12.34')
    await expect(amount).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(form).toBeHidden()
    await expect(add).toBeFocused()
  })

  test('an open (i) panel in the form takes the first Escape, the form the second', async ({
    page,
  }) => {
    const form = await openFullTransactionForm(page)
    await form.getByRole('button', { name: /^How much money moved/ }).click()
    const panel = page.getByRole('tooltip')
    await expect(panel).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await expect(form).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(form).toBeHidden()
  })

  test('the keyboard shortcuts over the form take the first Escape, the form the second', async ({
    page,
  }) => {
    const add = page.getByTestId('orbit-add-btn')
    const form = await openFullTransactionForm(page)
    // On a button in the form, not a field, so "?" is not typing.
    await form.getByTestId('tx-drawer-close').focus()
    await page.keyboard.type('?')
    const list = page.getByTestId('shortcuts-modal')
    await expect(list).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(list).toBeHidden()
    await expect(form).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(form).toBeHidden()
    await expect(add).toBeFocused()
  })
})
