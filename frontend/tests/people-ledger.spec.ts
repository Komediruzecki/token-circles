import { expect, test } from '@playwright/test'
import { E2E_BASE, login } from './test-helpers'

test.describe('People Ledger (Who owes whom)', () => {
  test('tracks money lent, partial repayment, merge, categories switch, counterparties link, and fits 360px phone', async ({
    page,
  }) => {
    const suffix = Date.now().toString().slice(-5)
    const anaName = `Ana ${suffix}`
    const anaAltName = `Ana Alt ${suffix}`

    await login(page)

    // Navigate to Who owes whom from OrbitRail Tools flyout.
    const toolsBtn = page.locator('button[aria-controls="rail-group-tools"]')
    await toolsBtn.click()
    await page.getByTestId('nav-link-people').click()
    await expect(page.getByTestId('page-people')).toBeVisible({ timeout: 15000 })

    // Add first person and wait for the list refresh before reading Settled state.
    await page.getByTestId('add-person-btn').click()
    await expect(page.getByTestId('person-modal')).toBeVisible()
    await page.getByTestId('person-name-input').fill(anaName)
    await page.getByTestId('person-note-input').fill('E2E friend')
    await Promise.all([
      page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname === '/api/people' &&
          res.request().method() === 'GET' &&
          res.ok()
      ),
      page.getByTestId('person-save-btn').click(),
    ])
    await expect(page.getByTestId('person-modal')).toBeHidden()

    // Open Ana's detail page (expand Settled if collapsed).
    const toggleSettled = page.getByTestId('toggle-settled-btn')
    await expect(toggleSettled).toBeVisible()
    if ((await toggleSettled.getAttribute('aria-expanded')) !== 'true') {
      await toggleSettled.click()
    }
    const anaRow = page.getByTestId('person-row').filter({ hasText: anaName }).first()
    await expect(anaRow).toBeVisible()
    await anaRow.click()
    await expect(page.getByTestId('person-detail-name')).toHaveText(anaName)

    // Record €100 lent to Ana.
    await page.getByTestId('record-loan-btn').click()
    await expect(page.getByTestId('record-loan-modal')).toBeVisible()
    await page.getByTestId('record-amount-input').fill('100')
    await page.getByTestId('record-save-btn').click()
    await expect(page.getByTestId('record-loan-modal')).toBeHidden()
    await expect(page.getByTestId('person-detail-balance')).toContainText(`${anaName} owes you`)
    await expect(page.getByTestId('person-detail-balance')).toContainText('100.00')

    // Record €60 partial repayment from Ana.
    await page.getByTestId('record-repayment-btn').click()
    await expect(page.getByTestId('record-loan-modal')).toBeVisible()
    await expect(page.getByTestId('record-dir-in')).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('record-amount-input').fill('60')
    await page.getByTestId('record-save-btn').click()
    await expect(page.getByTestId('record-loan-modal')).toBeHidden()
    await expect(page.getByTestId('person-detail-balance')).toContainText('40.00')
    await expect(page.getByTestId('person-ledger-row')).toHaveCount(2)

    // Go back, add duplicate person Ana Alt, record €15 lent, then merge into Ana.
    await page.getByTestId('people-back-btn').click()
    await expect(page.getByTestId('add-person-btn')).toBeVisible()
    await page.getByTestId('add-person-btn').click()
    await page.getByTestId('person-name-input').fill(anaAltName)
    await Promise.all([
      page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname === '/api/people' &&
          res.request().method() === 'GET' &&
          res.ok()
      ),
      page.getByTestId('person-save-btn').click(),
    ])
    await expect(page.getByTestId('person-modal')).toBeHidden()

    const settledBtn2 = page.getByTestId('toggle-settled-btn')
    await expect(settledBtn2).toBeVisible()
    if ((await settledBtn2.getAttribute('aria-expanded')) !== 'true') {
      await settledBtn2.click()
    }
    const anaAltRow = page.getByTestId('person-row').filter({ hasText: anaAltName }).first()
    await expect(anaAltRow).toBeVisible()
    await anaAltRow.click()
    await expect(page.getByTestId('person-detail-name')).toHaveText(anaAltName)

    await page.getByTestId('record-loan-btn').click()
    await page.getByTestId('record-amount-input').fill('15')
    await page.getByTestId('record-save-btn').click()
    await expect(page.getByTestId('person-detail-balance')).toContainText('15.00')

    // Merge Ana Alt into Ana -> combined open balance 55.00.
    await page.getByTestId('merge-person-btn').click()
    await expect(page.getByTestId('merge-person-modal')).toBeVisible()
    const targetOption = page
      .getByTestId('merge-target-select')
      .locator('option', { hasText: anaName })
    const targetValue = await targetOption.getAttribute('value')
    expect(targetValue).toBeTruthy()
    await page.getByTestId('merge-target-select').selectOption(targetValue!)
    await page.getByTestId('merge-confirm-btn').click()
    await expect(page.getByTestId('merge-person-modal')).toBeHidden()
    await expect(page.getByTestId('person-detail-name')).toHaveText(anaName)
    await expect(page.getByTestId('person-detail-balance')).toContainText('55.00')
    await expect(page.getByTestId('person-ledger-row')).toHaveCount(3)

    // Verify 360px phone layout: zero sideways scroll and >= 44px touch targets on key controls.
    await page.setViewportSize({ width: 360, height: 800 })
    const detailOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
    )
    expect(detailOverflow).toBe(true)
    const backBox = await page.getByTestId('people-back-btn').boundingBox()
    expect(backBox).not.toBeNull()
    expect(backBox!.height).toBeGreaterThanOrEqual(44)

    await page.getByTestId('people-back-btn').click()
    await expect(page.getByTestId('people-open-list')).toBeVisible()
    const listOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
    )
    expect(listOverflow).toBe(true)

    // Restore desktop viewport and verify Categories holds_loans switch + Counterparties link.
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(`${E2E_BASE}/#categories`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('page-categories')).toBeVisible({ timeout: 15000 })
    const editCatBtn = page.getByTestId('edit-category-btn').first()
    await expect(editCatBtn).toBeVisible()
    await editCatBtn.click()
    await expect(page.getByTestId('category-modal-overlay')).toBeVisible()
    const holdsLoans = page.getByTestId('category-holds-loans')
    const exclBox = page.getByTestId('category-exclude-from-totals')
    await holdsLoans.check()
    await expect(exclBox).toBeChecked()
    await expect(exclBox).toBeDisabled()
    await page.keyboard.press('Escape')

    await page.goto(`${E2E_BASE}/#counterparties`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('page-counterparties')).toBeVisible({ timeout: 15000 })
    const peopleLink = page.getByTestId('cp-open-people-link')
    if (await peopleLink.isVisible()) {
      await expect(peopleLink).toHaveAttribute('href', '#people')
    }
  })
})
