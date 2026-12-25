/**
 * Rows changed in a Google Sheet since they were imported (shared/editedRows.ts), on the Import
 * page: the preview lists each with what the app has and what the sheet says now, the table marks
 * the cell, the button says how many it updates, and the transactions take the change. Local-first,
 * at a phone's width and a desktop's, the sheet answered by a route: made-up rows, no real sheet is
 * ever fetched.
 *
 * With EDIT_SHOTS set to a folder, the preview is photographed in both themes.
 */
import { expect, test } from '@playwright/test'
import { gotoServerlessZeroState } from './test-helpers'
import type { Page } from '@playwright/test'

const LINK = 'https://docs.google.com/spreadsheets/d/1ExampleEditedSheetOnly000000/edit#gid=0'
const HEADER = 'Date,Description,Amount,Category,Means of Payment'
const BEFORE = [
  '2026-10-01,Example rent,-650.00,Home,Example Card',
  '2026-10-03,Example bakery,-3.40,Cafes,Example Card',
  '2026-10-05,Example cinema,-12.00,Fun,Example Card',
  '2026-10-07,Example market,-21.50,Home,Example Card',
]
/** The bakery's amount and the cinema's day put right, and one new row. */
const AFTER = [
  BEFORE[0],
  '2026-10-03,Example bakery,-4.30,Cafes,Example Card',
  '2026-10-04,Example cinema,-12.00,Fun,Example Card',
  BEFORE[3],
  '2026-10-08,Example library,-2.00,Fun,Example Card',
]

/** The link pasted and read, on to the preview. */
async function toPreview(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = 'import'
  })
  await expect(page.getByTestId('import-header')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('import-tab-google-sheets').click()
  await page.getByTestId('import-sheet-url').fill(LINK)
  await page.getByTestId('import-sheet-fetch').click()
  await page.getByTestId('import-continue-preview').click({ timeout: 20_000 })
}

/** The transactions in this browser's store. */
function storedRows(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const request = indexedDB.open('finance-manager')
        request.onsuccess = () => {
          const db = request.result
          const all = db.transaction('transactions').objectStore('transactions').getAll()
          all.onsuccess = () => {
            db.close()
            const rows = all.result as { date: string; description: string; amount: number }[]
            resolve(
              rows
                .map((row) => `${row.date.slice(0, 10)} ${row.description} ${Math.abs(row.amount)}`)
                .sort()
            )
          }
          all.onerror = () => {
            reject(all.error ?? new Error('could not read the transactions'))
          }
        }
        request.onerror = () => {
          reject(request.error ?? new Error('could not open the store'))
        }
      })
  )
}

for (const width of [390, 1280]) {
  test(`at ${width} px: a changed row updates its transaction`, async ({ page }) => {
    test.setTimeout(120_000)
    let rows = BEFORE
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.route('https://docs.google.com/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/csv',
        headers: { 'access-control-allow-origin': '*' },
        body: [HEADER, ...rows].join('\n'),
      })
    )
    await page.route('https://corsproxy.io/**', (route) => route.abort())
    await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
    await page.getByTestId('onboarding-skip').click()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)

    await toPreview(page)
    await expect(page.getByTestId('import-execute')).toHaveText('Import 4 new rows')
    await page.getByTestId('import-execute').click()
    await expect(page.getByTestId('import-result')).toContainText('Imported 4 transactions')

    rows = AFTER
    await toPreview(page)
    const action = page.getByTestId('import-execute')
    await expect(action).toHaveText('Import 1 new row, update 2', { timeout: 20_000 })
    const edits = page.getByTestId('import-row-edit')
    await expect(edits).toHaveCount(2)
    await expect(edits.nth(0)).toContainText('Example bakery')
    await expect(edits.nth(0)).toContainText('3.40 EUR')
    await expect(edits.nth(0)).toContainText('4.30 EUR')
    await expect(edits.nth(1)).toContainText('Example cinema')
    await expect(edits.nth(1)).toContainText(/5.Oct.*4.Oct/)

    // The table's Changed rows, the cell that changed with what the app has.
    await page.getByTestId('import-filter-changed').click()
    const table = page.locator('table').filter({ has: page.getByRole('checkbox') })
    await expect(table.locator('tbody tr')).toHaveCount(2)
    await expect(table.getByText(/^was /)).toHaveText(['was 3.40 EUR', /was 5.Oct/])
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(0)

    const shots = process.env.EDIT_SHOTS
    if (shots) {
      for (const theme of ['dark', 'light']) {
        await page.evaluate((name) => {
          document.documentElement.setAttribute('data-theme', name)
          document.documentElement.setAttribute('data-scheme', name)
        }, theme)
        await page.screenshot({ path: `${shots}/${width}-${theme}.png`, fullPage: true })
      }
    }

    await action.click()
    const result = page.getByTestId('import-result')
    await expect(result).toContainText('1 added, 2 updated, 2 already here.')
    expect(await storedRows(page)).toEqual([
      '2026-10-01 Example rent 650',
      '2026-10-03 Example bakery 4.3',
      '2026-10-04 Example cinema 12',
      '2026-10-07 Example market 21.5',
      '2026-10-08 Example library 2',
    ])

    // One amount more, and nothing new: the card still says what the account holds now.
    rows = AFTER.with(3, '2026-10-07,Example market,-20.50,Home,Example Card')
    await toPreview(page)
    await expect(action).toHaveText('Update 1 transaction', { timeout: 20_000 })
    await action.click()
    await expect(result).toContainText('1 updated, 4 already here.')
    await expect(page.getByTestId('import-after-balances')).toContainText('Example Card')
    expect(await storedRows(page)).toContain('2026-10-07 Example market 20.5')
  })
}
