/**
 * F4 on a phone: an import of a Google Sheet remembers the choices made for it, and the next read
 * of that sheet starts from them, after Delete all transactions too. At 360 px, Map columns filled
 * in from memory says so, scrolls nowhere sideways, and every button in it takes a fingertip (44 px
 * or more both ways, measured as deleted-rows-phone.spec.ts measures). Local-first, the sheet
 * answered by a route: made-up rows, no real sheet is ever fetched.
 */
import { expect, test } from '@playwright/test'
import { gotoServerlessZeroState } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

const LINK = 'https://docs.google.com/spreadsheets/d/1ExampleChoicesSheetOnly0000/edit#gid=0'
const CSV = [
  'Date,Description,Amount,Category,Means of Payment',
  '2026-10-01,Example bakery,-4.50,Cafes,Example Card',
  '2026-10-02,Example pay,1500.00,Salary,Example Card',
  '2026-10-03,Example lunch,-12.50,Cafes,Example Card',
].join('\n')

/** The Google Sheet tab: the link pasted and read, on to Map columns. */
async function readTheSheet(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = 'import'
  })
  await expect(page.getByTestId('import-header')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('import-tab-google-sheets').click()
  await page.getByTestId('import-sheet-url').fill(LINK)
  await page.getByTestId('import-sheet-fetch').click()
  await expect(page.getByTestId('import-category-types')).toBeVisible({ timeout: 20_000 })
}

/** A value's line in Category types, and one of its four type buttons. */
function typeButton(page: Page, value: string, type: string): Locator {
  return page
    .getByTestId('import-category-types')
    .locator('tr')
    .filter({ hasText: value })
    .getByRole('button', { name: type, exact: true })
}

/** Each button's size as a tap meets it, named by its words and, in Category types, its value. */
function buttonSizes(buttons: Locator) {
  return buttons.evaluateAll((all) =>
    all.map((button) => {
      const box = button.getBoundingClientRect()
      const value = (button.closest('tr')?.firstElementChild?.textContent ?? '').trim()
      return {
        name: `${value} ${(button.textContent ?? '').trim()}`.trim(),
        w: Math.round(box.width),
        h: Math.round(box.height),
      }
    })
  )
}

/** A fingertip: 44 px or more both ways. */
function expectFingertips(sizes: { name: string; w: number; h: number }[]): void {
  for (const button of sizes) {
    expect(button.h, `${button.name}: ${button.w}x${button.h}`).toBeGreaterThanOrEqual(44)
    expect(button.w, `${button.name}: ${button.w}x${button.h}`).toBeGreaterThanOrEqual(44)
  }
}

async function importAll(page: Page): Promise<void> {
  await page.getByTestId('import-continue-preview').click()
  await page.getByTestId('import-execute').click({ timeout: 20_000 })
  await expect(page.getByTestId('import-result')).toContainText('Imported 3 transactions', {
    timeout: 20_000,
  })
}

test.describe('the choices an import of a sheet made, at 360 px', () => {
  test('fill in Map columns after Delete all, fit the screen, and a change is kept', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await page.route('https://docs.google.com/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/csv',
        headers: { 'access-control-allow-origin': '*' },
        body: CSV,
      })
    )
    await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
    await page.getByTestId('onboarding-skip').click()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)

    // The first read: nothing remembered, no check banner, and Cafes an expense, as the amounts say.
    await readTheSheet(page)
    await expect(page.getByTestId('import-map-remembered')).toHaveCount(0)
    await expect(page.getByTestId('import-map-check')).toHaveCount(0)
    await expect(typeButton(page, 'Cafes', 'Expense')).toHaveClass(/expenseActive/)
    await typeButton(page, 'Cafes', 'Excluded from totals').click()
    await expect(typeButton(page, 'Cafes', 'Excluded from totals')).toHaveClass(/excludedActive/)
    await importAll(page)

    // Delete all transactions, from Settings.
    await page.evaluate(() => {
      window.location.hash = 'settings'
    })
    await page.getByTestId('settings-tab-data').click()
    await page.getByRole('button', { name: 'Delete transactions', exact: true }).click()
    await expect(page.getByTestId('danger-delete-all-line')).toBeVisible()
    // Settings reloads the app once they are gone (DangerZone.tsx executeDelete). The next import
    // bringing all three rows in again is what shows they went.
    await Promise.all([
      page.waitForEvent('load', { timeout: 15_000 }),
      page.getByRole('button', { name: 'Yes, delete transactions' }).click(),
    ])
    await expect(page.getByTestId('settings-header')).toBeVisible({ timeout: 30_000 })

    // The same sheet again: Map columns starts from the last import's choices, says why it opened
    // after Delete all, and carries the remembered banner.
    await readTheSheet(page)
    const checkBanner = page.getByTestId('import-map-check')
    await expect(checkBanner).toHaveText(
      'Rows from this sheet were deleted. Check these choices before you import it again.'
    )
    const remembered = page.getByTestId('import-map-remembered')
    await expect(remembered).toHaveText('Filled in from your last import of this sheet.')
    await expect(typeButton(page, 'Cafes', 'Excluded from totals')).toHaveClass(/excludedActive/)
    await expect(typeButton(page, 'Cafes', 'Expense')).not.toHaveClass(/expenseActive/)

    // Nothing on the page reaches past the screen's edge, and it scrolls nowhere sideways.
    const overflow = await page.evaluate(() => {
      const edge = document.documentElement.clientWidth
      const past = [...document.querySelectorAll('main *')]
        .filter((el) => {
          const box = el.getBoundingClientRect()
          return box.width > 0 && box.right > edge + 0.5
        })
        .map((el) => `${el.tagName} ${(el.textContent ?? '').trim().slice(0, 40)}`)
      return {
        past,
        scrolls: (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth,
      }
    })
    expect(overflow).toEqual({ past: [], scrolls: 0 })
    expect(await checkBanner.evaluate((p) => p.getBoundingClientRect().right)).toBeLessThanOrEqual(
      360
    )
    expect(await remembered.evaluate((p) => p.getBoundingClientRect().right)).toBeLessThanOrEqual(
      360
    )

    // Every button that holds a remembered choice: the five types of each value (Expense, Income,
    // Account, Excluded from totals, Money lent or borrowed), for each of three values (Cafes,
    // Salary and Example Card). And the one under Example Card's starting balance, for below zero.
    const types = await buttonSizes(page.getByTestId('import-category-types').locator('button'))
    expect(types).toHaveLength(16)
    expect(types.map((button) => button.name)).toContain('Example Card Overdrawn')
    expectFingertips(types)

    // And the step's own two, beside its row count: Cancel and Continue to preview.
    const actions = await buttonSizes(
      page.getByTestId('import-continue-preview').locator('..').getByRole('button')
    )
    expect(actions.map((button) => button.name)).toEqual(['Cancel', 'Continue to preview'])
    expectFingertips(actions)

    // Cafes an expense this time: the import keeps that, clears the check mark, and the next read
    // starts from it without the deleted-rows banner.
    await typeButton(page, 'Cafes', 'Expense').click()
    await expect(typeButton(page, 'Cafes', 'Expense')).toHaveClass(/expenseActive/)
    await importAll(page)
    await expect(page.getByTestId('import-sheet-url')).toBeVisible({ timeout: 10_000 })
    await readTheSheet(page)
    await expect(page.getByTestId('import-map-check')).toHaveCount(0)
    await expect(remembered).toBeVisible()
    await expect(typeButton(page, 'Cafes', 'Expense')).toHaveClass(/expenseActive/)
    await expect(typeButton(page, 'Cafes', 'Excluded from totals')).not.toHaveClass(
      /excludedActive/
    )
  })
})
