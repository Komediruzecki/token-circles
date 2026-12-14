import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import { fanSettled, openGate, orbitAdd, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * The single-key shortcuts with the redesign gate open: N does what a press on the add button
 * does, T adds a transaction from any page, and neither fires while typing in a field, over a
 * dialog or with a modifier held. Settings turns them off, "?" with them. With the gate closed
 * only "?" exists, as it always has. Signed in as the fixture account.
 */

const fan = (page: Page) => page.getByRole('menu', { name: 'Add' })
const quickEntry = (page: Page) => page.getByRole('dialog', { name: 'Add transaction' })
const guide = (page: Page) => page.getByTestId('shortcuts-modal')

/** Focus on nothing in particular, as after a click on the page's ground. */
async function restFocus(page: Page) {
  await page.evaluate(() => {
    ;(document.activeElement as HTMLElement | null)?.blur()
  })
}

async function visit(page: Page, route: string, ready: string) {
  await page.evaluate((r) => {
    window.location.hash = r
  }, route)
  await expect(page.getByTestId(ready)).toBeVisible({ timeout: 30000 })
  await expect(orbitAdd(page)).toBeVisible()
  await restFocus(page)
}

async function shutQuickEntry(page: Page) {
  await page.keyboard.press('Escape')
  await expect(quickEntry(page)).not.toHaveAttribute('aria-modal', 'true')
}

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test.describe(`N and T at ${viewport.width} px`, () => {
    test.use({ viewport })

    test('N presses the add button and T adds a transaction, on Bills, Accounts and Transactions @smoke', async ({
      page,
    }) => {
      await openGate(page)
      await waitForApp(page, 'bills')
      await restFocus(page)

      // Bills: N opens the fan with focus on the top chip; N again shuts it, focus on the button.
      await page.keyboard.press('n')
      await expect(fan(page)).toBeVisible()
      await expect(fan(page).getByRole('menuitem').first()).toBeFocused()
      await expect(fan(page).getByRole('menuitem').first()).toHaveAccessibleName('Add bill')
      await page.keyboard.press('n')
      await expect(orbitAdd(page)).toHaveAttribute('aria-expanded', 'false')
      await expect(orbitAdd(page)).toBeFocused()
      // T from the button, and from the page.
      await page.keyboard.press('t')
      await expect(quickEntry(page)).toHaveAttribute('aria-modal', 'true')
      await shutQuickEntry(page)

      // Accounts: T in the open fan picks Add transaction and shuts the fan.
      await visit(page, 'accounts', 'accounts-header')
      await page.keyboard.press('N')
      await expect(fan(page).getByRole('menuitem').first()).toHaveAccessibleName('Add account')
      await expect(fan(page).getByRole('menuitem').first()).toBeFocused()
      await page.keyboard.press('T')
      await expect(quickEntry(page)).toHaveAttribute('aria-modal', 'true')
      await expect(orbitAdd(page)).toHaveAttribute('aria-expanded', 'false')
      await shutQuickEntry(page)

      // Transactions has no adds of its own: N is the quick entry, as a press there is.
      await visit(page, 'transactions', 'transactions-header')
      await page.keyboard.press('n')
      await expect(quickEntry(page)).toHaveAttribute('aria-modal', 'true')
      await shutQuickEntry(page)
      await restFocus(page)
      await page.keyboard.press('t')
      await expect(quickEntry(page)).toHaveAttribute('aria-modal', 'true')
    })

    test('N and T stand aside while typing, over a dialog and with Alt held', async ({ page }) => {
      await openGate(page)
      await waitForApp(page, 'transactions')

      // Typing: the letters go into the search field.
      const mobileSearchToggle = page.getByTestId('transactions-mobile-search-toggle')
      const desktopSearch = page.getByTestId('transactions-search-input')
      let search
      if (await mobileSearchToggle.isVisible()) {
        await mobileSearchToggle.click()
        search = page.getByTestId('transactions-mobile-search-input')
      } else if (await desktopSearch.isVisible()) {
        search = desktopSearch
      } else {
        search = page.getByTestId('filter-bar').getByRole('textbox').first()
      }
      await search.click()
      await page.keyboard.type('nt')
      await expect(search).toHaveValue('nt')
      await expect(quickEntry(page)).not.toHaveAttribute('aria-modal', 'true')

      // A modifier held.
      await restFocus(page)
      await page.keyboard.press('Alt+n')
      await page.keyboard.press('Alt+t')
      await expect(quickEntry(page)).not.toHaveAttribute('aria-modal', 'true')

      // A dialog open, with focus on its close button rather than a field.
      await visit(page, 'bills', 'bills-header')
      await orbitAdd(page).click()
      // The chips unroll for 240 ms; a click on a label not yet out lands on nothing.
      await fanSettled(page)
      await fan(page).getByTestId('add-bill-btn').click()
      const billDialog = page.getByTestId('bill-modal')
      await expect(billDialog).toBeVisible()
      await billDialog.getByRole('button').first().focus()
      await page.keyboard.press('n')
      await page.keyboard.press('t')
      await expect(orbitAdd(page)).toHaveAttribute('aria-expanded', 'false')
      await expect(quickEntry(page)).not.toHaveAttribute('aria-modal', 'true')
      await expect(billDialog).toBeVisible()
    })
  })
}

test.describe('the Settings switch, at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('turns N, T and ? off on this device, and back on @smoke', async ({ page }) => {
    await openGate(page)
    await waitForApp(page, 'bills')

    // On by default: "?" lists N and T, and Add transaction shows its key.
    await restFocus(page)
    await page.keyboard.press('?')
    await expect(guide(page)).toBeVisible()
    await expect(guide(page)).toContainText('Press the add button at the bottom right')
    await expect(guide(page)).toContainText('Add a transaction, from any page')
    await page.keyboard.press('Escape')
    await expect(guide(page)).toHaveCount(0)
    await orbitAdd(page).click()
    await expect(page.getByTestId('orbit-add-transaction').locator('kbd')).toHaveText('T')
    await page.keyboard.press('Escape')

    // Off.
    await visit(page, 'settings', 'settings-tab-general')
    const toggle = page.getByRole('switch', { name: 'Single-key shortcuts' })
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')

    // It holds across a reload, and none of the three keys does anything.
    await page.reload()
    await visit(page, 'bills', 'bills-header')
    for (const key of ['n', 't', '?']) await page.keyboard.press(key)
    await expect(orbitAdd(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(quickEntry(page)).not.toHaveAttribute('aria-modal', 'true')
    await expect(guide(page)).toHaveCount(0)
    await orbitAdd(page).click()
    await expect(page.getByTestId('orbit-add-transaction').locator('kbd')).toHaveCount(0)
    await page.keyboard.press('Escape')

    // The guide, opened from Settings, says they are off and where to turn them on.
    await visit(page, 'settings', 'settings-tab-general')
    await page.getByTestId('settings-tab-about').click()
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
    await expect(page.getByTestId('shortcuts-off')).toHaveText(
      'N, T and ? are off on this device. Settings turns them back on, under Appearance.'
    )
    await page.keyboard.press('Escape')

    // Back on.
    await page.getByTestId('settings-tab-general').click()
    await page.getByRole('switch', { name: 'Single-key shortcuts' }).click()
    await visit(page, 'bills', 'bills-header')
    await page.keyboard.press('n')
    await expect(fan(page)).toBeVisible()
  })
})

test.describe('the Settings switch across tabs, at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('follows the switch flipped in another tab, without a reload', async ({ page, context }) => {
    await openGate(page)
    await waitForApp(page, 'bills')
    const other = await context.newPage()
    await openGate(other)
    await waitForApp(other, 'settings', 'settings-tab-general')
    const toggle = other.getByRole('switch', { name: 'Single-key shortcuts' })
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')

    // The first tab, never reloaded: N does nothing, and Add transaction shows no key.
    await page.bringToFront()
    await restFocus(page)
    await page.keyboard.press('n')
    await expect(orbitAdd(page)).toHaveAttribute('aria-expanded', 'false')
    await orbitAdd(page).click()
    await expect(page.getByTestId('orbit-add-transaction').locator('kbd')).toHaveCount(0)
    await page.keyboard.press('Escape')

    // Back on in the other tab, and N opens the fan here.
    await other.bringToFront()
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await page.bringToFront()
    await restFocus(page)
    await page.keyboard.press('n')
    await expect(fan(page)).toBeVisible()
    await other.close()
  })
})

test.describe('with the redesign gate closed, at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('only "?" works, whatever the switch last said, and Settings has no switch', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('tc_redesign', '0')
      localStorage.setItem('finance-single-key-shortcuts', 'false')
    })
    await page.goto(`${E2E_BASE}/#bills`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('bills-header')).toBeVisible({ timeout: 30000 })
    await restFocus(page)
    await page.keyboard.press('n')
    await page.keyboard.press('t')
    await expect(page.getByRole('dialog', { name: 'Add transaction' })).not.toHaveAttribute(
      'aria-modal',
      'true'
    )
    await page.keyboard.press('?')
    await expect(guide(page)).toBeVisible()
    await expect(guide(page)).not.toContainText('Press the add button')
    await page.keyboard.press('Escape')

    await page.evaluate(() => {
      window.location.hash = 'settings'
    })
    await expect(page.getByTestId('settings-tab-general')).toBeVisible({ timeout: 30000 })
    await expect(page.locator('#setting-sticky-period')).toBeVisible()
    await expect(page.getByRole('switch', { name: 'Single-key shortcuts' })).toHaveCount(0)
  })
})
