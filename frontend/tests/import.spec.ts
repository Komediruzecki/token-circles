/**
 * Import page e2e — regression coverage for the refactored import flow
 * (importFlow controller + shared step components on the page surface).
 */
import { expect, test, type Locator } from '@playwright/test'
import { gotoServerless } from './test-helpers'

const PASTED_CSV = [
  'Date,Description,Amount,Category,Type',
  '2026-07-01,Onboarding Test Salary,2000.00,Salary,income',
  '2026-07-02,Onboarding Test Groceries,-52.30,Groceries,expense',
  '2026-07-03,Onboarding Test Coffee,-3.20,Dining,expense',
].join('\n')

/** The space after a heading's first word, in Fraunces, at least as wide as Inter's. */
async function expectWordsApart(heading: Locator) {
  const space = await heading.evaluate(async (element) => {
    await document.fonts.ready
    const style = window.getComputedStyle(element)
    const text = element.firstChild!
    const at = text.textContent!.indexOf(' ')
    const range = document.createRange()
    range.setStart(text, at)
    range.setEnd(text, at + 1)
    const loadedFraunces = [...document.fonts].some(
      (face) =>
        face.family.replace(/^['"]|['"]$/g, '') === 'Fraunces' &&
        face.weight === style.fontWeight &&
        face.status === 'loaded'
    )
    return {
      // Set in Fraunces, so a fallback face with a wider space cannot pass for the fix.
      // Check loaded FontFace entries directly rather than document.fonts.check(): the
      // latin-ext subset stylesheet has no unicode-range and intentionally stays unloaded
      // on ASCII headings now that latin is imported after latin-ext.
      fraunces: style.fontFamily.includes('Fraunces') && loadedFraunces,
      text: range.toString(),
      em: range.getBoundingClientRect().width / parseFloat(style.fontSize),
    }
  })
  expect(space.fraunces).toBe(true)
  expect(space.text).toBe(' ')
  // Inter, the body face, leaves 0.27em between words.
  expect(space.em).toBeGreaterThanOrEqual(0.25)
}

test.describe('import page', () => {
  // The day-2 mail and Getting started open the Bank Imports tab (review M4); the sidebar's
  // #import opens the page on its first tab, as before. The page mounts once per session, so a
  // link followed while it is already open has to move the tab too.
  test('#import/bank opens the Bank Imports tab, and #import the first tab (review M4)', async ({
    page,
  }) => {
    await gotoServerless(page, 'import/bank', 'import-header')
    await expect(page.getByTestId('bank-file-input')).toBeAttached()
    await expect(page.getByTestId('import-sheet-url')).toHaveCount(0)

    await page.evaluate(() => {
      window.location.hash = 'dashboard'
    })
    await expect(page.getByTestId('import-header')).toBeHidden()
    await page.evaluate(() => {
      window.location.hash = 'import'
    })
    await expect(page.getByTestId('import-header')).toBeVisible()
    await page.getByTestId('import-tab-google-sheets').click()
    await expect(page.getByTestId('import-sheet-url')).toBeVisible()
    await page.evaluate(() => {
      window.location.hash = 'import/bank'
    })
    await expect(page.getByTestId('bank-file-input')).toBeAttached()
    await expect(page.getByTestId('import-sheet-url')).toHaveCount(0)
  })

  test('@smoke paste CSV walks upload → mapping → preview → execute', async ({ page }) => {
    await gotoServerless(page, 'import', 'import-header')

    // Method tabs render (refactored ImportDataEntry)
    await expect(page.getByTestId('import-tab-google-sheets')).toBeVisible()
    await expect(page.getByTestId('import-tab-bank-imports')).toBeVisible()

    // Paste CSV
    await page.getByTestId('import-tab-paste-csv').click()
    await page.getByTestId('import-paste-textarea').fill(PASTED_CSV)
    await page.getByTestId('import-paste-parse').click()
    await page.getByTestId('import-continue-mapping').click()

    // Mapping auto-detected the standard headers
    await expect(page.getByTestId('import-map-date')).toHaveValue('0')
    await expect(page.getByTestId('import-map-description')).toHaveValue('1')
    await expect(page.getByTestId('import-map-amount')).toHaveValue('2')
    await page.getByTestId('import-continue-preview').click()

    // Preview shows all rows selected; execute
    await expect(page.getByTestId('import-preview-total')).toHaveText('3')
    await page.getByTestId('import-execute-all').click()
    await expect(page.getByTestId('import-result')).toBeVisible({ timeout: 15000 })
    await expect(page.getByTestId('import-result')).toContainText('Imported')

    // Post-import subscription-scan offer appears and opens the scan modal
    await expect(page.getByTestId('import-scan-offer')).toBeVisible()
    await page.getByTestId('import-scan-open').click()
    await expect(page.getByTestId('sub-scan-modal')).toBeVisible()
  })

  // Review of 19 Nov, round 4: "Map columns" read almost as one word. Fraunces has a narrow space,
  // and the headings' -0.01em letter spacing takes from it: 2.9 px at 15 px, under a fifth of an em.
  // The wider space belongs to the face, so "Recent Imports", on the same page, has it too.
  test('the words of each heading on the Import page stand apart', async ({ page }) => {
    test.setTimeout(90000)
    await gotoServerless(page, 'import', 'import-header')
    await page.getByTestId('import-tab-paste-csv').click()
    await page.getByTestId('import-paste-textarea').fill(PASTED_CSV)
    await page.getByTestId('import-paste-parse').click()
    await page.getByTestId('import-continue-mapping').click()
    const mapColumns = page.getByRole('heading', { name: 'Map columns' })
    await expect(mapColumns).toBeVisible()
    await expectWordsApart(mapColumns)

    // Recent Imports shows once there is an import to list.
    await page.getByTestId('import-continue-preview').click()
    await page.getByTestId('import-execute-all').click()
    await expect(page.getByTestId('import-result')).toContainText('Imported 3', { timeout: 15000 })
    const recentImports = page.getByRole('heading', { name: 'Recent Imports' })
    await expect(recentImports).toBeVisible({ timeout: 15000 })
    await expectWordsApart(recentImports)
  })

  test('re-importing the same rows says nothing is new and logs the skips', async ({ page }) => {
    test.setTimeout(90000)
    await gotoServerless(page, 'import', 'import-header')

    const runPasteImport = async () => {
      await page.getByTestId('import-tab-paste-csv').click()
      await page.getByTestId('import-paste-textarea').fill(PASTED_CSV)
      await page.getByTestId('import-paste-parse').click()
      await page.getByTestId('import-continue-mapping').click()
      await page.getByTestId('import-continue-preview').click()
      await page.getByTestId('import-execute-all').waitFor()
    }

    // Round 1: everything is new — no "already imported" banner.
    await runPasteImport()
    await expect(page.getByTestId('import-existing-dups')).toHaveCount(0)
    await page.getByTestId('import-execute-all').click()
    await expect(page.getByTestId('import-result')).toContainText('Imported 3', {
      timeout: 15000,
    })
    // The flow auto-resets to the upload step after a successful import.
    await expect(page.getByTestId('import-paste-textarea')).toBeVisible({ timeout: 15000 })

    // Round 2: the dry-run warns up front, the result says "nothing new",
    // and the import log records the skipped duplicates.
    await runPasteImport()
    await expect(page.getByTestId('import-existing-dups')).toBeVisible()
    await expect(page.getByTestId('import-existing-dups')).toContainText(
      'Everything here was already imported'
    )
    await page.getByTestId('import-execute-all').click()
    await expect(page.getByTestId('import-result')).toContainText('No new transactions', {
      timeout: 15000,
    })
    await expect(page.getByTestId('import-paste-textarea')).toBeVisible({ timeout: 15000 })
    await expect(page.getByText('3 duplicates skipped').first()).toBeVisible()
  })

  test('bank imports tab shows the inline account picker', async ({ page }) => {
    await gotoServerless(page, 'import', 'import-header')
    await page.getByTestId('import-tab-bank-imports').click()
    await page.getByTestId('bank-file-input').setInputFiles('tests/fixtures/revolut-sample.csv')
    await expect(page.getByTestId('bank-file-row')).toBeVisible()

    // The account dropdown offers in-place creation
    const select = page.getByTestId('bank-target-account')
    await select.selectOption('__create-account__')
    await expect(page.getByTestId('account-select-create')).toBeVisible()
    await page.getByTestId('account-select-name').fill('Onboarding E2E Bank')
    await page.getByTestId('account-select-submit').click()
    // Creation selects the new account in the dropdown
    await expect(select).toHaveValue('Onboarding E2E Bank', { timeout: 10000 })
  })

  test("lists each account it touched with its balance today, and sets it to the bank's (review M2)", async ({
    page,
  }) => {
    test.setTimeout(90000)
    await gotoServerless(page, 'import', 'import-header')
    await page.getByTestId('import-tab-bank-imports').click()
    await page.getByTestId('bank-file-input').setInputFiles('tests/fixtures/revolut-sample.csv')
    await expect(page.getByTestId('bank-file-row')).toBeVisible()
    const select = page.getByTestId('bank-target-account')
    await select.selectOption('__create-account__')
    await page.getByTestId('account-select-name').fill('Balances E2E Bank')
    await page.getByTestId('account-select-submit').click()
    await expect(select).toHaveValue('Balances E2E Bank', { timeout: 10000 })
    await page.getByTestId('bank-process-btn').click()
    await page.getByTestId('import-summary-import').click()
    await expect(page.getByTestId('import-result')).toContainText('Imported', { timeout: 15000 })

    // Only the account the statement went into, at what the statement left: +1,888.85.
    const rows = page.getByTestId('import-balance-row')
    await expect(rows).toHaveCount(1, { timeout: 15000 })
    await expect(rows.first()).toContainText('Balances E2E Bank')
    await expect(rows.first().getByTestId('import-balance-today')).toContainText('1,888.85')
    await rows.first().getByText("Not what your bank shows? Set today's balance").click()
    await rows.first().getByTestId('import-balance-input').fill('500')
    await rows.first().getByTestId('import-balance-save').click()
    await expect(rows.first().getByTestId('import-balance-today')).toContainText('500.00')
    await expect(rows.first().getByTestId('import-balance-input')).toHaveCount(0)
  })

  // A statement from a bank the app knows opens on what it brings in and one button, as setup
  // reads it (review M4); the columns, which said "12 required fields" over three starred ones, are
  // behind Check the columns and go on to the preview as before.
  test('a statement from a bank it knows opens on what it brings in, and one button (review M4)', async ({
    page,
  }) => {
    test.setTimeout(90000)
    await gotoServerless(page, 'import/bank', 'import-header')
    await page.getByTestId('bank-file-input').setInputFiles('tests/fixtures/revolut-sample.csv')
    await expect(page.getByTestId('bank-file-row')).toBeVisible()
    const select = page.getByTestId('bank-target-account')
    await select.selectOption('__create-account__')
    await page.getByTestId('account-select-name').fill('Summary E2E Bank')
    await page.getByTestId('account-select-submit').click()
    await expect(select).toHaveValue('Summary E2E Bank', { timeout: 10000 })
    await page.getByTestId('bank-process-btn').click()

    const summary = page.getByTestId('import-bank-summary')
    await expect(summary).toBeVisible({ timeout: 15000 })
    await expect(page.getByTestId('import-summary-line')).toHaveText(
      /^Revolut file recognised: 7 entries, 14\u00a0Apr(\u00a02026)? to 1\u00a0Jul(\u00a02026)?\.$/
    )
    await expect(summary).toContainText('Goes into Summary E2E Bank.')
    await expect(page.getByTestId('import-summary-import')).toHaveText('Import 7 entries')
    await expect(page.getByTestId('import-map-intro')).toHaveCount(0)
    await expect(page.getByTestId('import-preview-total')).toHaveCount(0)

    // The columns, one tap away, and on to the preview from there.
    await page.getByTestId('import-summary-columns').click()
    await expect(page.getByTestId('import-map-intro')).toHaveText(
      'Match your columns. Starred fields are required.'
    )
    await page.getByTestId('import-continue-preview').click()
    await expect(page.getByTestId('import-preview-total')).toHaveText('7', { timeout: 15000 })
    await expect(summary).toHaveCount(0)

    // Cancel, the statement again, and its one button this time.
    await page
      .locator('[class*="importButtons"]')
      .getByRole('button', { name: 'Cancel', exact: true })
      .click()
    await page.getByTestId('bank-file-input').setInputFiles('tests/fixtures/revolut-sample.csv')
    await expect(page.getByTestId('bank-file-row')).toBeVisible()
    await page.getByTestId('bank-target-account').selectOption('Summary E2E Bank')
    await page.getByTestId('bank-process-btn').click()
    await page.getByTestId('import-summary-import').click()
    await expect(page.getByTestId('import-result')).toContainText('Imported', { timeout: 15000 })
    // Gone as soon as it is in, not when the page starts over three seconds later: a second tap
    // would import the statement again.
    await expect(page.getByTestId('import-summary-import')).toHaveCount(0, { timeout: 1000 })

    // Read again, it is all here already: nothing to import, and it says so.
    await expect(page.getByTestId('bank-file-input')).toBeAttached({ timeout: 15000 })
    await page.getByTestId('bank-file-input').setInputFiles('tests/fixtures/revolut-sample.csv')
    await expect(page.getByTestId('bank-file-row')).toBeVisible()
    await page.getByTestId('bank-target-account').selectOption('Summary E2E Bank')
    await page.getByTestId('bank-process-btn').click()
    await expect(page.getByTestId('import-summary-line')).toHaveText(
      'Revolut file recognised: all 7 entries in it are here already.',
      { timeout: 15000 }
    )
    await expect(page.getByTestId('import-summary-import')).toHaveCount(0)
  })

  // The import log keeps the formats of the statements a session read, in a column of its own
  // (shared/bankFormats.ts): the hint the app takes to where the person lives.
  test("a bank statement's import is logged with its bank's format", async ({ page }) => {
    test.setTimeout(90000)
    await gotoServerless(page, 'import', 'import-header')
    await page.getByTestId('import-tab-bank-imports').click()
    await page.getByTestId('bank-file-input').setInputFiles('tests/fixtures/revolut-sample.csv')
    await expect(page.getByTestId('bank-file-row')).toBeVisible()
    const select = page.getByTestId('bank-target-account')
    await select.selectOption('__create-account__')
    await page.getByTestId('account-select-name').fill('Formats E2E Bank')
    await page.getByTestId('account-select-submit').click()
    await expect(select).toHaveValue('Formats E2E Bank', { timeout: 10000 })

    await page.getByTestId('bank-process-btn').click()
    await page.getByTestId('import-summary-import').click()
    await expect(page.getByTestId('import-result')).toContainText('Imported', { timeout: 15000 })

    const formats = () =>
      page.evaluate(
        () =>
          new Promise<unknown[]>((resolve, reject) => {
            // No version: open whatever is there, never trigger an upgrade from a test.
            // eslint-disable-next-line no-restricted-globals -- reading the store itself is the point
            const req = indexedDB.open('finance-manager')
            req.onerror = () => {
              reject(new Error(String(req.error)))
            }
            req.onsuccess = () => {
              const db = req.result
              const all = db
                .transaction('import_logs', 'readonly')
                .objectStore('import_logs')
                .getAll()
              all.onsuccess = () => {
                db.close()
                resolve(
                  (all.result as Array<{ bank_formats?: unknown }>).map((log) => log.bank_formats)
                )
              }
              all.onerror = () => {
                db.close()
                reject(new Error(String(all.error)))
              }
            }
          })
      )
    await expect.poll(formats, { timeout: 10000 }).toEqual(['revolut'])
  })
})
