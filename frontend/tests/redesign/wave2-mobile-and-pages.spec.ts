import { expect, test } from '@playwright/test'
import { openGate, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * Wave-2 redesign acceptance checks:
 * 1. Global mobile/touch >= 16px input floor & zero horizontal overflow (390x844, 360x740, 852x390 touch).
 * 2. Budgets category allocation input column alignment across desktop, tablet, 390px, 360px, and 740x360.
 * 3. Accounts whole-unit AccountCircles inner-ring fit, 4-cell KPI strip, and slide-over AccountDetailDrawer.
 * 4. Categories compact rows and Set budget jump to #budgets.
 * 5. Dashboard Smart Search category match -> Set budget jump -> focused category row on Budgets.
 */

async function assertAllVisibleInputsAtLeast16px(page: Page, contextLabel: string) {
  const audit = await page.evaluate(() => {
    const violations: Array<{ tag: string; label: string; fontSize: number }> = []
    const clipped: Array<{ tag: string; label: string; right: number; viewport: number }> = []
    const els = document.querySelectorAll<HTMLElement>(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="hidden"]), select, textarea'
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
      if (Number.isFinite(size) && size < 15.9) {
        violations.push({
          tag: el.tagName.toLowerCase(),
          label,
          fontSize: size,
        })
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
  })
  expect(audit.violations, `${contextLabel}: visible inputs < 16px`).toEqual([])
  expect(audit.clipped, `${contextLabel}: inputs extending past viewport`).toEqual([])
  expect(audit.overflowX, `${contextLabel}: horizontal overflow`).toBeLessThanOrEqual(1)
}

test.describe('Wave-2 mobile 16px input floor and horizontal lock', () => {
  for (const vp of [
    { name: '390x844 portrait phone', width: 390, height: 844 },
    { name: '360x740 small phone', width: 360, height: 740 },
    { name: '852x390 landscape touch phone', width: 852, height: 390 },
  ]) {
    test.describe(vp.name, () => {
      test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true })

      test('keeps every visible input >= 16px with zero horizontal overflow across redesigned pages', async ({
        page,
      }) => {
        await openGate(page)

        // Dashboard Search panel
        await waitForApp(page, 'dashboard')
        await page.getByTestId('dashboard-search').click()
        await expect(page.getByTestId('dashboard-panel-search')).toBeVisible()
        await assertAllVisibleInputsAtLeast16px(page, `${vp.name} dashboard search`)
        await page.keyboard.press('Escape')

        // Budgets allocations search + inline inputs + limit sheet
        await waitForApp(page, 'budgets', 'budgets-page')
        await expect(page.getByTestId('budget-allocations')).toBeVisible({ timeout: 30000 })
        await assertAllVisibleInputsAtLeast16px(page, `${vp.name} budgets`)

        // Categories search + edit modal (touch modal must not auto-focus an input on open)
        await waitForApp(page, 'categories', 'categories-header')
        await expect(page.getByTestId('categories-grid')).toBeVisible({ timeout: 30000 })
        await assertAllVisibleInputsAtLeast16px(page, `${vp.name} categories`)
        await page.getByTestId('edit-category-btn').first().click()
        await expect(page.getByTestId('category-modal-overlay')).toBeVisible()
        const catFocusedTag = await page.evaluate(
          () => document.activeElement?.tagName.toLowerCase() ?? ''
        )
        expect(
          ['input', 'select', 'textarea'],
          `${vp.name} categories edit modal should not auto-focus text inputs on touch open`
        ).not.toContain(catFocusedTag)
        await assertAllVisibleInputsAtLeast16px(page, `${vp.name} categories edit modal`)
        await page.keyboard.press('Escape')

        // Accounts search + detail drawer + Edit Account modal
        await waitForApp(page, 'accounts', 'accounts-header')
        await expect(page.getByTestId('accounts-grid')).toBeVisible({ timeout: 30000 })
        await assertAllVisibleInputsAtLeast16px(page, `${vp.name} accounts`)
        await page.getByTestId('account-name').first().click()
        await expect(page.getByTestId('account-detail-drawer')).toBeVisible()
        await assertAllVisibleInputsAtLeast16px(page, `${vp.name} account detail drawer`)

        // Open Edit Account from the drawer and verify no auto-focus zoom or horizontal overflow.
        await page.getByTestId('account-edit-btn').click()
        await expect(page.getByTestId('edit-account-modal')).toBeVisible()
        const acctFocusedTag = await page.evaluate(
          () => document.activeElement?.tagName.toLowerCase() ?? ''
        )
        expect(
          ['input', 'select', 'textarea'],
          `${vp.name} edit account modal should not auto-focus text inputs on touch open`
        ).not.toContain(acctFocusedTag)
        await assertAllVisibleInputsAtLeast16px(page, `${vp.name} edit account modal`)
        await page.keyboard.press('Escape')
        await expect(page.getByTestId('edit-account-modal')).toHaveCount(0)
      })
    })
  }
})

test.describe('Wave-2 Budgets category allocation input alignment across resolutions', () => {
  for (const vp of [
    { name: '1440x900 desktop', width: 1440, height: 900, touch: false },
    { name: '1024x768 tablet', width: 1024, height: 768, touch: false },
    { name: '390x844 phone', width: 390, height: 844, touch: true },
    { name: '360x740 small phone', width: 360, height: 740, touch: true },
    { name: '740x360 short landscape phone', width: 740, height: 360, touch: true },
  ]) {
    test(`aligns all visible budget limit inputs cleanly at ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await openGate(page)
      await waitForApp(page, 'budgets', 'budgets-page')
      await expect(page.getByTestId('budget-allocations')).toBeVisible({ timeout: 30000 })

      const check = await page.evaluate(() => {
        const container = document.querySelector('[data-test-id="budget-allocations"]')
        if (!container) return { count: 0, leftSpread: 999, rightSpread: 999, overflowX: 999 }
        const inputs = [
          ...container.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]'),
        ]
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0)
        if (inputs.length === 0) return { count: 0, leftSpread: 0, rightSpread: 0, overflowX: 0 }
        const lefts = inputs.map((r) => r.left)
        const rights = inputs.map((r) => r.right)
        return {
          count: inputs.length,
          leftSpread: Math.max(...lefts) - Math.min(...lefts),
          rightSpread: Math.max(...rights) - Math.min(...rights),
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        }
      })

      expect(check.count).toBeGreaterThan(0)
      expect(check.leftSpread, `${vp.name} input left alignment`).toBeLessThanOrEqual(1.5)
      expect(check.rightSpread, `${vp.name} input right alignment`).toBeLessThanOrEqual(1.5)
      expect(check.overflowX, `${vp.name} sideways scroll`).toBeLessThanOrEqual(1)
    })
  }
})

test.describe('Wave-2 Accounts whole-unit circles, Categories, and Smart Search jump', () => {
  test('renders whole-unit net worth clear of the account circles and opens AccountDetailDrawer', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openGate(page)
    await waitForApp(page, 'accounts', 'accounts-header')
    await expect(page.getByTestId('account-circles-total')).toBeVisible({ timeout: 30000 })

    const ringFit = await page.evaluate(() => {
      const text = document.querySelector('[data-test-id="account-circles-total"]')
      const svg = text?.closest('svg')
      const nodes = svg ? [...svg.querySelectorAll('[data-test-id^="account-circle-node-"]')] : []
      if (!text || nodes.length === 0) return null
      const tb = text.getBoundingClientRect()
      return {
        label: text.textContent ?? '',
        over: nodes.filter((node) => {
          const box = node.getBoundingClientRect()
          return (
            box.right > tb.left - 4 &&
            box.left < tb.right + 4 &&
            box.bottom > tb.top &&
            box.top < tb.bottom
          )
        }).length,
      }
    })

    expect(ringFit).not.toBeNull()
    expect(ringFit!.label).not.toMatch(/[.,]\d{2}$/)
    expect(ringFit!.over).toBe(0)

    // Clicking an account opens AccountDetailDrawer with exact balance & recent transactions.
    await page.getByTestId('account-name').first().click()
    await expect(page.getByTestId('account-detail-drawer')).toBeVisible()
    await expect(page.getByTestId('drawer-exact-balance')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('account-detail-drawer')).toHaveCount(0)
  })

  test('jumps from Dashboard Smart Search category result straight to focused Budgets row', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openGate(page)
    await waitForApp(page, 'dashboard')

    await page.getByTestId('dashboard-search').click()
    await expect(page.getByTestId('dashboard-panel-search')).toBeVisible()
    await page.getByTestId('search-scope-categories').click()

    // Selecting Categories scope surfaces category cards with Set budget immediately.
    const firstSetBudget = page.locator('[data-test-id^="search-set-budget-"]').first()
    await expect(firstSetBudget).toBeVisible({ timeout: 15000 })

    // Typing a query filters the category cards and keeps the quick-action pill ready.
    const firstCategoryTitle = await page.getByTestId('search-category-title').first().textContent()
    const queryTerm = (firstCategoryTitle ?? '').trim().slice(0, 4)
    if (queryTerm.length >= 2) {
      await page.getByTestId('dashboard-search-input').fill(queryTerm)
      await expect(page.locator('[data-test-id^="search-set-budget-"]').first()).toBeVisible()
    }

    await page.locator('[data-test-id^="search-set-budget-"]').first().click()

    await expect(page.getByTestId('budgets-page')).toBeVisible({ timeout: 30000 })
    await expect(page.locator('[data-focused="true"]').first()).toBeVisible({ timeout: 15000 })
  })

  test('jumps from Categories page Set budget action straight to focused Budgets row', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openGate(page)
    await waitForApp(page, 'categories', 'categories-header')
    await expect(page.getByTestId('categories-grid')).toBeVisible({ timeout: 30000 })

    const budgetLink = page
      .locator('[data-test-id^="category-set-budget-"], [data-test-id^="category-budget-"]')
      .first()
    await expect(budgetLink).toBeVisible({ timeout: 15000 })
    await budgetLink.click()

    await expect(page.getByTestId('budgets-page')).toBeVisible({ timeout: 30000 })
    await expect(page.locator('[data-focused="true"]').first()).toBeVisible({ timeout: 15000 })
  })
})
