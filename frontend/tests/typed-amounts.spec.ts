/**
 * Amounts as people in Croatia, Germany or Spain type them: a thousand as "1.150", a home as
 * "230.000". The transaction's amount was a number field, which handed over 1.15 for "1.150" and
 * nothing at all for "1.150,50"; a home's value read "230.000" as 230. Both read every amount by
 * one rule now (core/typedNumber.ts), signed in and local-first alike.
 */
import { expect, test } from '@playwright/test'
import { caseStamp, errorToasts, MODES, money, sweepProfiles, viaApp } from './form-errors-helpers'
import { openFullTransactionForm } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

const modal = (page: Page): Locator => page.getByTestId('tx-modal')
const control = (page: Page, testId: string): Locator => modal(page).getByTestId(testId)

/** The values a select offers, its placeholder left out. */
async function options(select: Locator): Promise<string[]> {
  return select.evaluate((el: HTMLSelectElement) =>
    Array.from(el.options)
      .map((o) => o.value)
      .filter((v) => v !== '')
  )
}

async function pickFirst(select: Locator): Promise<void> {
  await expect.poll(async () => (await options(select)).length).toBeGreaterThan(0)
  const [first] = await options(select)
  await select.selectOption(first!)
}

interface Row {
  id: number
  description: string
  amount: number
}

for (const mode of MODES) {
  test.describe(`a typed amount, ${mode.name}`, () => {
    let stamp = ''

    test.beforeEach(() => {
      test.setTimeout(120_000)
      stamp = caseStamp()
    })

    test.afterEach(async ({ page }) => {
      await sweepProfiles(page, mode, stamp)
    })

    test('a transaction typed as 1.150,50 is saved and listed as 1,150.50', async ({ page }) => {
      await mode.open(
        page,
        'transactions',
        (p) => p.getByTestId('transactions-header'),
        `zz-typed-${stamp}`
      )
      // A space of its own has no account to put the entry on: give it one.
      await viaApp(page, 'POST', '/api/accounts', {
        name: `Everyday ${stamp}`,
        type: 'giro',
        starting_balance: 0,
      })
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('transactions-header')).toBeVisible({ timeout: 30_000 })

      const name = `zz-amount-${stamp}`
      await openFullTransactionForm(page)
      await expect(modal(page)).toBeVisible()
      await control(page, 'tx-description').fill(name)
      await control(page, 'tx-amount').fill('1.150,50')
      await pickFirst(control(page, 'tx-category'))
      await pickFirst(control(page, 'tx-account'))
      await control(page, 'tx-save-btn').click()

      await expect(modal(page)).toBeHidden({ timeout: 15_000 })
      await page.getByTestId('transactions-search-input').fill(name)
      const row = page.getByTestId('transactions-row').filter({ hasText: name })
      await expect(row).toHaveCount(1)
      await expect(row.getByTestId('transactions-cell-amount')).toContainText(
        (await money(page, 1150.5)).replace(/^-/, '')
      )
      const listed = await viaApp<Row[] | { rows?: Row[] }>(
        page,
        'GET',
        `/api/transactions?search=${name}`
      )
      const rows = Array.isArray(listed) ? listed : (listed.rows ?? [])
      expect(rows.map((r) => r.amount)).toEqual([1150.5])
      await expect(errorToasts(page)).toHaveCount(0)
    })

    test("a home's value typed as 230.000 is two hundred and thirty thousand", async ({ page }) => {
      await mode.open(
        page,
        'accounts',
        (p) => p.getByTestId('accounts-summary'),
        `zz-home-${stamp}`
      )
      const flat = (
        await viaApp<{ id: number }>(page, 'POST', '/api/accounts', {
          name: `Sample Flat ${stamp}`,
          type: 'property',
          balance: 200000,
          starting_date: '2025-06-30',
        })
      ).id
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('accounts-summary')).toBeVisible({ timeout: 30_000 })
      await page
        .getByTestId('account-name')
        .filter({ hasText: `Sample Flat ${stamp}` })
        .click()
      const sheet = page
        .getByRole('dialog')
        .filter({ has: page.getByTestId('drawer-exact-balance') })
      await sheet.getByRole('button', { name: 'Update value' }).click()
      const dialog = page.getByTestId('property-value')
      await dialog.getByTestId('property-value-add').click()
      await dialog.getByTestId('property-value-worth').fill('230.000')
      await dialog.getByTestId('property-value-save').click()

      await expect(dialog.getByTestId('property-value-change').first()).toHaveText(
        `+${await money(page, 30000)}`
      )
      const anchors = await viaApp<{ anchors?: { balance: number }[] } | { balance: number }[]>(
        page,
        'GET',
        `/api/accounts/${String(flat)}/anchors`
      )
      const list = Array.isArray(anchors) ? anchors : (anchors.anchors ?? [])
      expect(list.map((a) => a.balance)).toContain(230000)
      await expect(errorToasts(page)).toHaveCount(0)
    })
  })
}
