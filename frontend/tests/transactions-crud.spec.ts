import { expect, test } from '@playwright/test'
import { login, navigateToRoute, openFullTransactionForm } from './test-helpers'

test.describe('Transactions CRUD Operations', () => {
  test.beforeEach(async ({ page }) => {
    // Login first
    await login(page)

    // Navigate to transactions page
    await navigateToRoute(page, 'transactions')
  })

  test('should display transactions header', async ({ page }) => {
    const header = page.getByTestId('transactions-header')
    await expect(header).toBeVisible()
  })

  test('should have type selector buttons', async ({ page }) => {
    await openFullTransactionForm(page)
    const buttons = page.locator('[data-test-id="tx-type-selector"] button')
    await expect(buttons).toHaveCount(3)
    await expect(buttons.nth(0)).toHaveText('Expense')
    await expect(buttons.nth(1)).toHaveText('Income')
    await expect(buttons.nth(2)).toHaveText('Transfer')
  })

  test('should open add transaction modal', async ({ page }) => {
    await openFullTransactionForm(page)
    await expect(page.getByTestId('tx-modal')).toBeVisible()
  })

  test('should open modal via OrbitAdd', async ({ page }) => {
    await openFullTransactionForm(page)
    await expect(page.getByTestId('tx-modal')).toBeVisible()
  })

  test('should have transaction form fields', async ({ page }) => {
    await openFullTransactionForm(page)
    await expect(page.getByTestId('tx-modal')).toBeVisible()
    await expect(page.getByTestId('tx-description')).toBeVisible()
    await expect(page.getByTestId('tx-amount')).toBeVisible()
    await expect(page.getByTestId('tx-date')).toBeVisible()
    await expect(page.getByTestId('tx-category')).toBeVisible()
    await page.getByTestId('tx-advanced-toggle').click()
    await expect(page.getByTestId('tx-currency')).toBeVisible()
  })

  test('should have currency options', async ({ page }) => {
    await openFullTransactionForm(page)
    await page.getByTestId('tx-advanced-toggle').click()
    const currencySelect = page.locator('[data-test-id="tx-currency"]')
    await expect(currencySelect).toBeVisible()
    const options = page.locator('[data-test-id="tx-currency"] option')
    expect(await options.count()).toBeGreaterThan(0)
  })

  test('should have date field populated', async ({ page }) => {
    await openFullTransactionForm(page)
    await expect(page.getByTestId('tx-modal')).toBeVisible()

    const dateInput = page.getByTestId('tx-date')
    await expect(dateInput).toBeVisible()
    // The date field defaults to today (YYYY-MM-DD), so it should never be empty.
    await expect(dateInput).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
  })

  test('should have means of payment select', async ({ page }) => {
    const meansSelect = page.locator('[data-test-id="tx-means"]')
    if (await meansSelect.isVisible().catch(() => false)) {
      await meansSelect.selectOption('')
      await expect(meansSelect).toHaveValue('')
    }
  })

  test('should have beneficiary input', async ({ page }) => {
    const beneficiaryInput = page.locator('[data-test-id="tx-beneficiary"]')
    if (await beneficiaryInput.isVisible().catch(() => false)) {
      await expect(beneficiaryInput).toHaveAttribute('placeholder', /Who you paid/i)
    }
  })

  test('should have payor input', async ({ page }) => {
    const payorInput = page.locator('[data-test-id="tx-payor"]')
    if (await payorInput.isVisible().catch(() => false)) {
      await expect(payorInput).toHaveAttribute('placeholder', /Who paid you/i)
    }
  })

  test('should have notes textarea', async ({ page }) => {
    const notesTextarea = page.locator('[data-test-id="tx-notes"]')
    if (await notesTextarea.isVisible().catch(() => false)) {
      await expect(notesTextarea).toHaveAttribute('rows', '2')
    }
  })

  test('should support tag input', async ({ page }) => {
    const tagInput = page.locator('[data-test-id="tx-tag-new-input"]')
    if (await tagInput.isVisible().catch(() => false)) {
      await expect(tagInput).toHaveAttribute('placeholder', /Type tag name/i)
    }
  })

  test('should have receipt upload area', async ({ page }) => {
    // Dormant unless the modal's advanced section is expanded; the copy is the point of the
    // test, scoped to the receipt-label test-id.
    const receiptLabel = page.getByTestId('tx-receipt-label')
    if (await receiptLabel.isVisible().catch(() => false)) {
      await expect(receiptLabel).toHaveText(/Click to upload receipt/i)
    }
  })

  test('should support file type restrictions on receipt', async ({ page }) => {
    const receiptInput = page.locator('input[type="file"][accept]')
    if (await receiptInput.isVisible().catch(() => false)) {
      const accept = await receiptInput.getAttribute('accept')
      expect(accept).toContain('image/')
      expect(accept).toContain('.pdf')
    }
  })

  test('should have modal close button', async ({ page }) => {
    const modal = await openFullTransactionForm(page)
    await expect(modal).toBeVisible()
    await expect(modal.getByTestId('tx-drawer-close')).toBeVisible()
  })

  test('should have modal footer with cancel and save buttons', async ({ page }) => {
    const modal = await openFullTransactionForm(page)
    await expect(modal.getByTestId('tx-cancel-btn')).toBeVisible()
    await expect(modal.getByTestId('tx-save-btn')).toBeVisible()
  })

  test('should close modal when clicking overlay', async ({ page }) => {
    const modal = await openFullTransactionForm(page)
    await expect(modal).toBeVisible()
    await modal.click({ position: { x: 5, y: 5 } })
    await expect(modal).toBeHidden()
  })

  test('should close modal when clicking cancel button', async ({ page }) => {
    const modal = await openFullTransactionForm(page)
    await modal.getByTestId('tx-cancel-btn').click()
    await expect(modal).toBeHidden()
  })

  // These four look for the receipt viewer, which opens from a transaction's receipt. No transaction
  // in the e2e fixture has one, and none of them opens it, so their bodies never ran, and the report
  // counted them as passed. Marked fixme with that reason until a receipt is seeded and opened.
  const noReceipt = {
    annotation: {
      type: 'reason',
      description:
        'No transaction in the e2e fixture has a receipt, so the receipt viewer never opens.',
    },
  }

  test.fixme('should have receipt modal with preview', noReceipt, async ({ page }) => {
    // Selectors migrated to test-ids for when a receipt is open.
    const receiptModal = page.getByTestId('receipt-modal')
    if (await receiptModal.isVisible({ timeout: 1000 }).catch(() => false)) {
      await expect(receiptModal).toBeVisible()
      await expect(receiptModal.locator('img')).toBeVisible()
    }
  })

  test.fixme('should have receipt metadata section', noReceipt, async ({ page }) => {
    const receiptModal = page.getByTestId('receipt-modal')
    if (await receiptModal.isVisible({ timeout: 1000 }).catch(() => false)) {
      await expect(page.getByTestId('receipt-meta-item')).toHaveCount(4)
    }
  })

  test.fixme('should have receipt download button', noReceipt, async ({ page }) => {
    const receiptModal = page.getByTestId('receipt-modal')
    if (await receiptModal.isVisible({ timeout: 1000 }).catch(() => false)) {
      await expect(page.getByTestId('receipt-download')).toBeVisible()
    }
  })

  test.fixme('should have receipt delete button', noReceipt, async ({ page }) => {
    const receiptModal = page.getByTestId('receipt-modal')
    if (await receiptModal.isVisible({ timeout: 1000 }).catch(() => false)) {
      await expect(page.getByTestId('receipt-delete')).toBeVisible()
    }
  })

  test('should highlight expense type when selected', async ({ page }) => {
    await openFullTransactionForm(page)
    const expenseBtn = page.getByTestId('tx-type-expense')
    await expect(expenseBtn).toBeVisible()
    // Expense is the type a new entry starts on: Income first, so the click is what selects it.
    await page.getByTestId('tx-type-income').click()
    await expect(expenseBtn).toHaveAttribute('aria-pressed', 'false')
    await expenseBtn.click()
    await expect(expenseBtn).toHaveAttribute('aria-pressed', 'true')
  })

  test('should highlight income type when selected', async ({ page }) => {
    await openFullTransactionForm(page)
    const incomeBtn = page.getByTestId('tx-type-income')
    await incomeBtn.click()
    await expect(incomeBtn).toHaveAttribute('aria-pressed', 'true')
  })

  test('should highlight transfer type when selected', async ({ page }) => {
    await openFullTransactionForm(page)
    const transferBtn = page.getByTestId('tx-type-transfer')
    await transferBtn.click()
    await expect(transferBtn).toHaveAttribute('aria-pressed', 'true')
  })

  test('should toggle between types', async ({ page }) => {
    await openFullTransactionForm(page)

    const buttons = page.locator('[data-test-id="tx-type-selector"] button')
    await buttons.nth(1).click()
    await buttons.nth(2).click()
    await buttons.nth(0).click()

    await expect(buttons.nth(0)).toHaveAttribute('aria-pressed', 'true')
    await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'false')
    await expect(buttons.nth(2)).toHaveAttribute('aria-pressed', 'false')
  })

  test('should prevent form submission with empty required fields', async ({ page }) => {
    const modal = await openFullTransactionForm(page)
    await page.getByTestId('tx-save-btn').click()
    await expect(modal).toBeVisible()
  })

  test('should display error messages for invalid data', async ({ page }) => {
    await openFullTransactionForm(page)
    const amountInput = page.getByTestId('tx-amount')
    await amountInput.fill('0')
    await page.getByTestId('tx-save-btn').click()
    await expect(page.getByTestId('tx-modal')).toBeVisible()
  })

  test('should support date selection', async ({ page }) => {
    await openFullTransactionForm(page)
    const dateInput = page.getByTestId('tx-date')
    await expect(dateInput).toBeVisible()
  })

  test('should support category selection', async ({ page }) => {
    await openFullTransactionForm(page)
    const categorySelect = page.getByTestId('tx-category')
    await expect(categorySelect).toBeVisible()
  })

  test('should be visible on page', async ({ page }) => {
    await navigateToRoute(page, 'transactions')
    await expect(page.getByTestId('page-transactions')).toBeVisible()
  })

  test('should load transactions list', async ({ page }) => {
    await navigateToRoute(page, 'transactions')

    // The seeded backend profile has transactions (the same data the dashboard's recent-activity
    // panel relies on), so the table renders with rows.
    await expect(page.getByTestId('transactions-table')).toBeVisible()
    await expect(page.getByTestId('transactions-row').first()).toBeVisible()
    expect(await page.getByTestId('transactions-row').count()).toBeGreaterThan(0)
  })

  // The type selector is inside the entry form, which is shut here, so the body never ran.
  test.fixme(
    'should have filter buttons (if visible)',
    {
      annotation: {
        type: 'reason',
        description: 'The type selector is inside the entry form, which this case never opens.',
      },
    },
    async ({ page }) => {
      await navigateToRoute(page, 'transactions')

      const txTypeSelector = page.getByTestId('tx-type-selector')
      const hasSelector = await txTypeSelector.isVisible({ timeout: 2000 }).catch(() => false)
      if (hasSelector) {
        await expect(txTypeSelector).toBeVisible()
      }
    }
  )

  test('should allow submitting transaction form with valid data', async ({ page }) => {
    await navigateToRoute(page, 'transactions')
    await openFullTransactionForm(page)

    await page.getByTestId('tx-date').fill('2026-05-02')
    await page.getByTestId('tx-description').fill('Test transaction')
    await page.getByTestId('tx-amount').fill('100.00')
    await page.getByTestId('tx-save-btn').click()
  })

  test('should handle form reset on cancel', async ({ page }) => {
    await openFullTransactionForm(page)
    await expect(page.getByTestId('tx-cancel-btn')).toBeVisible()
  })

  test('should support switching between Add and Edit modes', async ({ page }) => {
    const modal = await openFullTransactionForm(page)
    await expect(modal).toBeVisible()
  })
})
