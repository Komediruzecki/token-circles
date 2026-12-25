import { expect, test } from '@playwright/test'
import { openGate, orbitAdd, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * Wave-3a Transactions Redesign acceptance checks:
 * 1. Zero horizontal overflow & >= 16px touch inputs at 360x740, 390x844, 740x360, 1024x768, 1440x900.
 * 2. Mobile date-grouped compact rows + sticky day headers + tapping row opens TransactionDetailDrawer
 *    without auto-focusing an input on touch open + TransactionFilterSheet & Search.
 * 3. Desktop 6-column aligned ledger + right slide-over TransactionDetailDrawer + filter pills + search.
 * 4. Add / Edit / Delete transaction round-trip through TransactionDetailDrawer.
 * 5. URL hash account filter (#transactions?accountId=<id>) jumped from AccountDetailDrawer.
 */

async function assertZeroOverflowAnd16pxInputs(
  page: Page,
  contextLabel: string,
  check16px: boolean
) {
  const audit = await page.evaluate((enforce16) => {
    const violations: Array<{ tag: string; label: string; fontSize: number }> = []
    const clipped: Array<{ tag: string; label: string; right: number; viewport: number }> = []
    const els = document.querySelectorAll<HTMLElement>(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="hidden"]):not([type="file"]), select, textarea'
    )
    for (const el of els) {
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) continue
      const style = window.getComputedStyle(el)
      if (style.visibility === 'hidden' || style.display === 'none') continue
      const label =
        el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        el.getAttribute('name') ||
        el.className
      const size = parseFloat(style.fontSize)
      if (enforce16 && Number.isFinite(size) && size < 15.9) {
        violations.push({ tag: el.tagName.toLowerCase(), label, fontSize: size })
      }
      if (rect.right > window.innerWidth + 1) {
        clipped.push({
          tag: el.tagName.toLowerCase(),
          label,
          right: Math.round(rect.right),
          viewport: window.innerWidth,
        })
      }
    }
    return {
      violations,
      clipped,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    }
  }, check16px)

  expect(audit.violations, `${contextLabel}: visible inputs < 16px`).toEqual([])
  expect(audit.clipped, `${contextLabel}: inputs clipped past viewport`).toEqual([])
  expect(audit.overflowX, `${contextLabel}: horizontal overflow`).toBeLessThanOrEqual(1)
}

test.describe('Wave-3a Transactions mobile layout, touch drawer, and filter sheet', () => {
  for (const vp of [
    { name: '360x740 small phone', width: 360, height: 740 },
    { name: '390x844 standard phone', width: 390, height: 844 },
    { name: '740x360 landscape touch phone', width: 740, height: 360 },
  ]) {
    test.describe(vp.name, () => {
      test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true })

      test('renders date-grouped list with zero overflow and touch-safe drawer + filter sheet', async ({
        page,
      }) => {
        await openGate(page)
        await waitForApp(page, 'transactions', 'transactions-header')
        await expect(page.getByTestId('transactions-mobile-list')).toBeVisible({ timeout: 30000 })
        await expect(page.getByTestId('transactions-day-group').first()).toBeVisible()
        await expect(page.getByTestId('transactions-row').first()).toBeVisible()

        await assertZeroOverflowAnd16pxInputs(page, `${vp.name} list`, true)

        // Expand mobile search and verify >= 16px input
        await page.getByTestId('transactions-mobile-search-toggle').click()
        await expect(page.getByTestId('transactions-mobile-search-input')).toBeVisible()
        await assertZeroOverflowAnd16pxInputs(page, `${vp.name} mobile search`, true)
        await page.getByTestId('transactions-mobile-search-toggle').click()

        // Open Filters & Tools sheet, verify >= 16px selects and no auto-focus on touch open
        await page.getByTestId('transactions-filter-toggle').click()
        await expect(page.getByTestId('tx-filter-sheet')).toBeVisible()
        const filterFocusedTag = await page.evaluate(
          () => document.activeElement?.tagName.toLowerCase() ?? ''
        )
        expect(['input', 'select', 'textarea']).not.toContain(filterFocusedTag)
        await assertZeroOverflowAnd16pxInputs(page, `${vp.name} filter sheet`, true)
        await page.getByTestId('tx-filter-sheet-close').click()
        await expect(page.getByTestId('tx-filter-sheet')).toHaveCount(0)

        // Tap first transaction row -> opens TransactionDetailDrawer without auto-focusing inputs
        await page.getByTestId('transactions-row').first().click()
        await expect(page.getByTestId('tx-detail-drawer')).toBeVisible()
        const drawerFocusedTag = await page.evaluate(
          () => document.activeElement?.tagName.toLowerCase() ?? ''
        )
        expect(
          ['input', 'select', 'textarea'],
          `${vp.name} detail drawer must not auto-focus inputs on touch open`
        ).not.toContain(drawerFocusedTag)
        await assertZeroOverflowAnd16pxInputs(page, `${vp.name} detail drawer`, true)
        await page.getByTestId('tx-drawer-close').click()
        await expect(page.getByTestId('tx-detail-drawer')).toHaveCount(0)
      })
    })
  }
})

test.describe('Wave-3a Transactions desktop ledger, filtering, round-trip CRUD, and Account jump', () => {
  for (const vp of [
    { name: '1024x768 compact desktop', width: 1024, height: 768 },
    { name: '1440x900 wide desktop', width: 1440, height: 900 },
  ]) {
    test(`renders aligned 6-column ledger and right slide-over drawer at ${vp.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await openGate(page)
      await waitForApp(page, 'transactions', 'transactions-header')
      await expect(page.getByTestId('transactions-table')).toBeVisible({ timeout: 30000 })
      await expect(page.getByTestId('transactions-row').first()).toBeVisible()
      await assertZeroOverflowAnd16pxInputs(page, `${vp.name} ledger`, false)

      // Type filter pills work
      await page.getByTestId('tx-filter-income').click()
      await expect(page.getByTestId('tx-filter-income')).toHaveAttribute('aria-selected', 'true')
      await page.getByTestId('tx-filter-expense').click()
      await expect(page.getByTestId('tx-filter-expense')).toHaveAttribute('aria-selected', 'true')
      await page.getByTestId('tx-filter-all').click()
      await expect(page.getByTestId('tx-filter-all')).toHaveAttribute('aria-selected', 'true')

      // Search filters rows live. The list shows the running month, and Rent is the one row the
      // test account has in it on every day of the month (e2e-seed.ts).
      await page.getByTestId('transactions-search-input').fill('Rent')
      await expect(page.getByTestId('transactions-row')).toHaveCount(1)
      await page.getByTestId('transactions-search-input').fill('')
      await expect(page.getByTestId('transactions-row').first()).toBeVisible()

      // Clicking row opens 420px right slide-over drawer
      await page.getByTestId('transactions-row').first().click()
      const drawer = page.getByTestId('tx-detail-drawer')
      await expect(drawer).toBeVisible()
      const box = await drawer.boundingBox()
      expect(box).not.toBeNull()
      expect(box!.width).toBeLessThanOrEqual(422)
      expect(Math.abs(box!.x + box!.width - vp.width)).toBeLessThanOrEqual(2)
      await page.keyboard.press('Escape')
      await expect(drawer).toHaveCount(0)
    })
  }

  test('supports Add, Edit, and Delete round-trip through TransactionDetailDrawer', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openGate(page)
    await waitForApp(page, 'transactions', 'transactions-header')
    await expect(page.getByTestId('transactions-table')).toBeVisible({ timeout: 30000 })

    // Open full TransactionDetailDrawer via OrbitAdd -> Transfer or more fields
    await orbitAdd(page).click()
    const moreFields = page.getByTestId('orbit-more-fields')
    await expect(moreFields).toBeVisible({ timeout: 10000 })
    await moreFields.click()
    await expect(page.getByTestId('tx-detail-drawer')).toBeVisible({ timeout: 10000 })

    const marker = `Wave3 Bakery ${Date.now()}`
    await page.getByTestId('tx-description').fill(marker)
    await page.getByTestId('tx-amount').fill('19.50')
    // Pick first available non-empty category and account
    const catSelect = page.getByTestId('tx-category')
    const firstCatVal = await catSelect.evaluate((el: HTMLSelectElement) => {
      const opt = Array.from(el.options).find((o) => o.value !== '')
      return opt?.value ?? ''
    })
    await catSelect.selectOption(firstCatVal)
    await page.getByTestId('tx-save-btn').click()
    await expect(page.getByTestId('tx-detail-drawer')).toHaveCount(0)

    // Verify new row appears in ledger
    await page.getByTestId('transactions-search-input').fill(marker)
    const createdRow = page.getByTestId('transactions-row').first()
    await expect(createdRow).toContainText(marker)

    // Edit the row through TransactionDetailDrawer
    await createdRow.click()
    await expect(page.getByTestId('tx-detail-drawer')).toBeVisible()
    const editedMarker = `${marker} Edited`
    await page.getByTestId('tx-description').fill(editedMarker)
    await page.getByTestId('tx-save-btn').click()
    await expect(page.getByTestId('tx-detail-drawer')).toHaveCount(0)

    await page.getByTestId('transactions-search-input').fill(editedMarker)
    await expect(page.getByTestId('transactions-row').first()).toContainText(editedMarker)

    // Delete the edited row from the drawer's menu
    await page.getByTestId('transactions-row').first().click()
    await expect(page.getByTestId('tx-detail-drawer')).toBeVisible()
    await page.getByTestId('tx-drawer-more').click()
    await page.getByTestId('tx-delete-btn').click()
    const confirmDialog = page.getByRole('alertdialog').filter({ hasText: editedMarker }).last()
    await expect(confirmDialog).toBeVisible()
    await confirmDialog.getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByTestId('tx-detail-drawer')).toHaveCount(0)
    await expect(page.getByTestId('transactions-row')).toHaveCount(0)
  })

  test('pre-filters Transactions when jumping via All entries from AccountDetailDrawer', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openGate(page)
    await waitForApp(page, 'accounts', 'accounts-header')
    await expect(page.getByTestId('accounts-grid')).toBeVisible({ timeout: 30000 })

    await page.getByTestId('account-name').first().click()
    await expect(page.getByTestId('account-detail-drawer')).toBeVisible()
    await page.getByTestId('activity-view-all').click()

    await expect(page.getByTestId('transactions-header')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('transactions-active-chips')).toBeVisible()
    await expect(page.locator('[data-test-id^="active-chip-acc-"]').first()).toBeVisible()
  })
})
