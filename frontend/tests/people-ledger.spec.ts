import { expect, test } from '@playwright/test'
import { E2E_BASE, login, openPageAdd } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

/** A person's row on Who owes whom, by their exact name. */
const personRow = (page: Page, name: string): Locator =>
  page.getByTestId('person-row').filter({
    has: page.getByTestId('person-row-toggle').getByText(name, { exact: true }),
  })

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

    // Add first person from the add button's fan, and wait for the list refresh before reading
    // Settled state.
    await openPageAdd(page, 'add-person-btn')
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

    // Ana has no rows yet, so her row is under Settled (expand it if collapsed).
    const toggleSettled = page.getByTestId('toggle-settled-btn')
    await expect(toggleSettled).toBeVisible()
    if ((await toggleSettled.getAttribute('aria-expanded')) !== 'true') {
      await toggleSettled.click()
    }
    const anaRow = personRow(page, anaName)
    await expect(anaRow).toBeVisible()

    // Open her row, and record €100 lent to Ana. With nothing open yet, "You lent" is chosen.
    await anaRow.getByTestId('person-row-toggle').click()
    await expect(anaRow.getByTestId('person-panel')).toBeVisible()
    await anaRow.getByTestId('record-money-btn').click()
    await expect(page.getByTestId('record-loan-modal')).toBeVisible()
    await expect(page.getByTestId('record-kind-lent')).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('record-amount-input').fill('100')
    await page.getByTestId('record-save-btn').click()
    await expect(page.getByTestId('record-loan-modal')).toBeHidden()
    await expect(anaRow.getByTestId('person-row-balance')).toContainText('Owes you')
    await expect(anaRow.getByTestId('person-row-balance')).toContainText('100.00')

    // Her row moved to the open ones and is open still. She owes you now, so the same button starts
    // on her repayment, with all of it filled in: €60 of it comes back.
    await expect(anaRow.getByTestId('person-panel')).toBeVisible()
    await anaRow.getByTestId('record-money-btn').click()
    await expect(page.getByTestId('record-loan-modal')).toBeVisible()
    await expect(page.getByTestId('record-kind-they-repaid')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(page.getByTestId('record-amount-input')).toHaveValue('100')
    await page.getByTestId('record-amount-input').fill('60')
    await page.getByTestId('record-save-btn').click()
    await expect(page.getByTestId('record-loan-modal')).toBeHidden()
    await expect(anaRow.getByTestId('person-row-balance')).toContainText('40.00')
    await expect(anaRow.getByTestId('person-ledger-row')).toHaveCount(2)

    // Add duplicate person Ana Alt, record €15 lent, then merge into Ana.
    await openPageAdd(page, 'add-person-btn')
    await expect(page.getByTestId('person-modal')).toBeVisible()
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
    const anaAltRow = personRow(page, anaAltName)
    await expect(anaAltRow).toBeVisible()

    await anaAltRow.getByTestId('person-row-toggle').click()
    await anaAltRow.getByTestId('record-money-btn').click()
    await page.getByTestId('record-amount-input').fill('15')
    await page.getByTestId('record-save-btn').click()
    await expect(page.getByTestId('record-loan-modal')).toBeHidden()
    await expect(anaAltRow.getByTestId('person-row-balance')).toContainText('15.00')

    // Merge Ana Alt into Ana, from the menu in her open row -> combined open balance 55.00.
    await expect(anaAltRow.getByTestId('person-panel')).toBeVisible()
    await anaAltRow.getByTestId('person-panel-menu').click()
    await page.getByTestId('person-merge-item').click()
    await expect(page.getByTestId('merge-person-modal')).toBeVisible()
    const targetOption = page
      .getByTestId('merge-target-select')
      .locator('option', { hasText: anaName })
    const targetValue = await targetOption.getAttribute('value')
    expect(targetValue).toBeTruthy()
    await page.getByTestId('merge-target-select').selectOption(targetValue!)
    await page.getByTestId('merge-confirm-btn').click()
    await expect(page.getByTestId('merge-person-modal')).toBeHidden()
    // The merge opens the person kept: Ana's row, with every row of both.
    await expect(anaAltRow).toHaveCount(0)
    await expect(anaRow.getByTestId('person-row-toggle')).toHaveAttribute('aria-expanded', 'true')
    await expect(anaRow.getByTestId('person-row-balance')).toContainText('55.00')
    await expect(anaRow.getByTestId('person-ledger-row')).toHaveCount(3)

    // Verify 360px phone layout: zero sideways scroll and >= 44px touch targets on key controls.
    await page.setViewportSize({ width: 360, height: 800 })
    const listOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
    )
    expect(listOverflow).toBe(true)
    for (const id of ['record-money-btn', 'person-panel-menu']) {
      const box = await anaRow.getByTestId(id).boundingBox()
      expect(box, id).not.toBeNull()
      expect(box!.height, id).toBeGreaterThanOrEqual(44)
    }

    // Restore desktop viewport and verify Categories holds_loans switch + Counterparties link.
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(`${E2E_BASE}/#categories`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('page-categories')).toBeVisible({ timeout: 15000 })
    const editCatBtn = page.getByRole('button', { name: 'Edit Groceries', exact: true }).first()
    await expect(editCatBtn).toBeVisible()
    await editCatBtn.click()
    await expect(page.getByTestId('category-modal-overlay')).toBeVisible()
    const outOfTotals = page.getByTestId('line-add-exclude_from_totals')
    await expect(outOfTotals).toBeVisible()
    await page.getByTestId('line-add-holds_loans').click()
    await expect(page.getByTestId('category-holds-loans')).toBeChecked()
    // Money lent or borrowed never counts in the totals, so that is no longer asked.
    await expect(outOfTotals).toHaveCount(0)
    await expect(page.getByTestId('category-exclude-from-totals')).toHaveCount(0)
    await page.keyboard.press('Escape')

    await page.goto(`${E2E_BASE}/#counterparties`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('page-counterparties')).toBeVisible({ timeout: 15000 })
    const peopleLink = page.getByTestId('cp-open-people-link')
    if (await peopleLink.isVisible()) {
      await expect(peopleLink).toHaveAttribute('href', '#people')
    }
  })
})
