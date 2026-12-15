import { expect, test } from '@playwright/test'
import { openGate, orbitAdd, waitForApp } from './orbit-add-helpers'
import type { Locator, Page } from '@playwright/test'

/**
 * Mobile modal layout, overflow, touch-focus, and input font-size guard across phones
 * (360x740 and 390x844, touch-primary emulation).
 *
 * Prevents horizontal page or dialog overflow, accidental iOS/mobile auto-zoom (< 16px inputs),
 * and touch-device keyboard auto-pop when opening dialogs.
 */

const PHONES = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
] as const

async function assertDialogClean(
  page: Page,
  dialog: Locator,
  label: string,
  options: { checkNoAutoFocusedField?: boolean } = {}
) {
  await expect(dialog, `${label}: dialog must be visible`).toBeVisible({ timeout: 15000 })

  const metrics = await dialog.evaluate((el) => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth
    const bodyOverflow = document.body.scrollWidth - window.innerWidth
    const dialogRect = el.getBoundingClientRect()
    const dialogOverflow = el.scrollWidth - el.clientWidth

    const active = document.activeElement as HTMLElement | null
    const activeTag = active?.tagName ?? ''
    const activeIsEditable =
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement ||
      Boolean(active?.isContentEditable)

    const smallFields: { tag: string; type: string; name: string; fontSize: number }[] = []
    const fields = el.querySelectorAll<HTMLElement>('input, select, textarea')
    for (const field of fields) {
      if (field instanceof HTMLInputElement) {
        if (
          field.type === 'hidden' ||
          field.type === 'checkbox' ||
          field.type === 'radio' ||
          field.type === 'color' ||
          field.type === 'range' ||
          field.type === 'file'
        ) {
          continue
        }
      }
      const style = window.getComputedStyle(field)
      if (style.display === 'none' || style.visibility === 'hidden') continue
      const rect = field.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      const fontSize = parseFloat(style.fontSize)
      if (fontSize < 15.9) {
        smallFields.push({
          tag: field.tagName.toLowerCase(),
          type: field instanceof HTMLInputElement ? field.type : '',
          name:
            field.getAttribute('name') ||
            field.getAttribute('aria-label') ||
            field.getAttribute('placeholder') ||
            field.id ||
            '(unnamed)',
          fontSize,
        })
      }
    }

    return {
      docOverflow,
      bodyOverflow,
      dialogOverflow,
      leftEdge: Math.round(dialogRect.left),
      rightEdge: Math.round(dialogRect.right),
      viewportWidth: window.innerWidth,
      activeTag,
      activeIsEditable,
      smallFields,
    }
  })

  expect(metrics.docOverflow, `${label}: documentElement horizontal overflow`).toBeLessThanOrEqual(
    1
  )
  expect(metrics.bodyOverflow, `${label}: body horizontal overflow`).toBeLessThanOrEqual(1)
  expect(metrics.dialogOverflow, `${label}: dialog horizontal overflow`).toBeLessThanOrEqual(1)
  expect(metrics.leftEdge, `${label}: dialog extends past left edge`).toBeGreaterThanOrEqual(-1)
  expect(metrics.rightEdge, `${label}: dialog extends past right edge`).toBeLessThanOrEqual(
    metrics.viewportWidth + 1
  )
  expect(
    metrics.smallFields,
    `${label}: visible text/date/number/select inputs must be >= 16px`
  ).toEqual([])

  if (options.checkNoAutoFocusedField) {
    expect(
      metrics.activeIsEditable,
      `${label}: must not auto-focus editable field (${metrics.activeTag}) on touch devices`
    ).toBe(false)
  }
}

async function openFanAction(page: Page, actionTestId: string) {
  await orbitAdd(page).click()
  const fan = page.getByRole('menu', { name: 'Add' })
  await expect(fan).toBeVisible()
  await fan.getByTestId(actionTestId).click()
}

for (const vp of PHONES) {
  test.describe(`Mobile modals stay inside viewport with >=16px inputs (${vp.width}x${vp.height})`, () => {
    test.use({ viewport: vp, hasTouch: true, isMobile: true })

    test('Loans Add loan modal has zero overflow, no touch auto-focus, and >=16px inputs', async ({
      page,
    }) => {
      await openGate(page)
      await waitForApp(page, 'loans', 'loans-header')

      // Tap OrbitAdd -> Add loan
      await openFanAction(page, 'add-loan-btn')
      const loanModal = page.getByTestId('loans-modal')
      await assertDialogClean(page, loanModal, 'LoanForm', { checkNoAutoFocusedField: true })

      // Close cleanly and verify page itself still has zero overflow after fan + modal close.
      await page.keyboard.press('Escape')
      await expect(loanModal).toHaveCount(0)
      const afterOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      )
      expect(afterOverflow).toBeLessThanOrEqual(1)
    })

    test('GuidedOrbit, ProfileModal, Housing, Accounts, Categories (+IconPicker), Bills, and Portfolio modals fit without overflow', async ({
      page,
    }) => {
      test.setTimeout(120_000)
      await openGate(page)

      // 1. GuidedOrbit ("Add transaction") from Dashboard
      await waitForApp(page, 'dashboard')
      await orbitAdd(page).click()
      const txDialog = page.getByRole('dialog', { name: 'Add transaction' })
      await assertDialogClean(page, txDialog, 'GuidedOrbit', { checkNoAutoFocusedField: true })
      await page.keyboard.press('Escape')
      await expect(page.locator('[aria-modal="true"]')).toHaveCount(0)

      // 2. ProfileModal via strip-profile-btn -> Create Profile
      await page.getByTestId('strip-profile-btn').click()
      await expect(page.getByTestId('dashboard-panel-profile')).toBeVisible()
      await page.getByTestId('profile-panel-create').click()
      const profileDialog = page.getByRole('dialog', { name: /profile/i }).first()
      await assertDialogClean(page, profileDialog, 'ProfileModal', {
        checkNoAutoFocusedField: true,
      })
      await page.keyboard.press('Escape')
      await expect(profileDialog).toHaveCount(0)

      // 3. Housing -> Add housing cost
      await waitForApp(page, 'housing', 'housing-header')
      await openFanAction(page, 'add-housing-btn')
      const housingDialog = page.locator('[role="dialog"][aria-modal="true"]').last()
      await assertDialogClean(page, housingDialog, 'Housing modal', {
        checkNoAutoFocusedField: true,
      })
      await page.keyboard.press('Escape')
      await expect(page.locator('[role="dialog"][aria-modal="true"]')).toHaveCount(0)

      // 4. Accounts -> Add account
      await waitForApp(page, 'accounts', 'accounts-header')
      await openFanAction(page, 'add-account-btn')
      const accountDialog = page.locator('[role="dialog"][aria-modal="true"]').last()
      await assertDialogClean(page, accountDialog, 'Accounts modal', {
        checkNoAutoFocusedField: true,
      })
      await page.keyboard.press('Escape')
      await expect(page.locator('[role="dialog"][aria-modal="true"]')).toHaveCount(0)

      // 5. Categories -> Add category + IconPicker
      await waitForApp(page, 'categories', 'categories-header')
      await openFanAction(page, 'add-category-btn')
      const catDialog = page.locator('[role="dialog"][aria-modal="true"]').last()
      await assertDialogClean(page, catDialog, 'Categories modal', {
        checkNoAutoFocusedField: true,
      })

      await page.getByTestId('category-icon-browse').click()
      const iconPickerDialog = page.locator('[role="dialog"][aria-modal="true"]').last()
      await expect(page.getByTestId('icon-picker-grid')).toBeVisible()
      await assertDialogClean(page, iconPickerDialog, 'IconPicker', {
        checkNoAutoFocusedField: true,
      })
      await page.getByTestId('icon-picker-close').click()
      await expect(page.getByTestId('icon-picker-grid')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(page.locator('[role="dialog"][aria-modal="true"]')).toHaveCount(0)

      // 6. Bills -> Add bill
      await waitForApp(page, 'bills', 'bills-header')
      await openFanAction(page, 'add-bill-btn')
      const billDialog = page.getByTestId('bill-modal')
      await assertDialogClean(page, billDialog, 'Bills modal', { checkNoAutoFocusedField: true })
      await page.keyboard.press('Escape')
      await expect(billDialog).toHaveCount(0)

      // 7. Portfolio -> Add holding
      await waitForApp(page, 'portfolio', 'portfolio-header')
      await openFanAction(page, 'add-holding-btn')
      const holdingDialog = page.locator('[role="dialog"][aria-modal="true"]').last()
      await assertDialogClean(page, holdingDialog, 'Portfolio modal', {
        checkNoAutoFocusedField: true,
      })
      await page.keyboard.press('Escape')
      await expect(page.locator('[role="dialog"][aria-modal="true"]')).toHaveCount(0)
    })
  })
}
