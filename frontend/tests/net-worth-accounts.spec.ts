/**
 * Net worth with loans and a home on Accounts, in Add account, on a loan's form and in the pickers
 * (shared/netWorth.ts). Local-first, each case in a workspace of its own. Invented names and
 * amounts.
 *
 * With NW_SHOTS set to a folder, the pages are photographed at 390, 320 and 1280 px in both
 * themes; NW_BEFORE=1 takes the same pictures of an older build and checks nothing.
 */
import { expect, test } from '@playwright/test'
import { aSpaceOnly, go } from './circles-fixture'
import { viaApp } from './form-errors-helpers'
import { choicesOf, choose, ensureLine, expectValue, setAmount } from './line-form'
import { openPageAdd } from './test-helpers'
import type { Page } from '@playwright/test'

const SHOTS = process.env.NW_SHOTS
const BEFORE = process.env.NW_BEFORE === '1'

/** Paid out in 2020, first payment in 2090: it owes its whole principal on any day. */
const owing = (name: string, principal: number, extra: Record<string, unknown> = {}) => ({
  name,
  principal,
  interest_rate: 0,
  term_months: 12,
  start_date: '2090-01-01',
  payout_date: '2020-01-01',
  rate_periods: [],
  ...extra,
})

/** A current account and a savings account; with `home`, a flat and its loan, and a car loan. */
async function seed(page: Page, home: boolean): Promise<{ flat?: number; loan?: number }> {
  await viaApp(page, 'POST', '/api/accounts', {
    name: 'Sample Current',
    type: 'giro',
    starting_balance: 2356.4,
  })
  await viaApp(page, 'POST', '/api/accounts', {
    name: 'Sample Savings',
    type: 'savings',
    starting_balance: 43400,
  })
  if (!home) return {}
  const flat = (
    await viaApp<{ id: number }>(page, 'POST', '/api/accounts', {
      name: 'Sample Flat',
      type: 'property',
      balance: 230000,
      starting_date: '2026-12-01',
    })
  ).id
  const loan = (
    await viaApp<{ id: number }>(
      page,
      'POST',
      '/api/loans',
      owing('Sample Home Loan', 170009.75, { property_account_id: flat })
    )
  ).id
  await viaApp(page, 'POST', '/api/loans', owing('Sample Car Loan', 2333.73))
  return { flat, loan }
}

async function openAccounts(page: Page): Promise<void> {
  await go(page, 'accounts')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('accounts-summary')).toBeVisible({ timeout: 30_000 })
  await page.waitForLoadState('networkidle')
}

async function inTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate((t) => {
    localStorage.setItem('finance-theme', t)
  }, theme)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme, { timeout: 30_000 })
  await expect(page.getByTestId('accounts-summary')).toBeVisible({ timeout: 30_000 })
  await page.waitForLoadState('networkidle')
}

async function photograph(page: Page, name: string): Promise<void> {
  if (!SHOTS) return
  const side = BEFORE ? 'before' : 'after'
  for (const theme of ['light', 'dark'] as const) {
    for (const [width, height] of [
      [390, 844],
      [320, 700],
      [1280, 900],
    ] as const) {
      await page.setViewportSize({ width, height })
      await inTheme(page, theme)
      await page.screenshot({
        path: `${SHOTS}/${name}-${width}-${theme}-${side}.png`,
        fullPage: true,
      })
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await inTheme(page, 'light')
}

/** A screen that is open now, at the three widths, without reloading what is open. */
async function shootWidths(page: Page, name: string, fullPage = false): Promise<void> {
  if (!SHOTS) return
  for (const [width, height] of [
    [390, 844],
    [320, 700],
    [1280, 900],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(250)
    await page.screenshot({ path: `${SHOTS}/${name}-${width}-light-after.png`, fullPage })
  }
  await page.setViewportSize({ width: 390, height: 844 })
}

/** Whole euros as the tiles show them. */
const euros = (text: string | null) =>
  Number((text ?? '').replace(/[^\d-−]/g, '').replace('−', '-'))

/**
 * What iOS WebKit's theme does to a date box still drawn with appearance: auto (RenderThemeIOS.mm,
 * adjustInputElementButtonStyle). No engine Playwright runs on Linux has that theme.
 */
async function drawDatesAsIos(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const input of document.querySelectorAll<HTMLInputElement>('input[type="date"]')) {
      if (getComputedStyle(input).appearance === 'none') continue
      input.style.setProperty('box-sizing', 'content-box', 'important')
      input.style.setProperty('padding-inline', '0.5em', 'important')
    }
  })
}

test.describe('net worth with loans and a home on Accounts', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await aSpaceOnly(page)
  })

  test('without a home or a counted loan, the page is as it was', async ({ page }) => {
    await seed(page, false)
    await openAccounts(page)
    if (!BEFORE) {
      await expect(page.getByTestId('summary-total-balance')).toBeVisible()
      await expect(page.getByTestId('summary-net-worth')).toHaveCount(0)
      await expect(page.getByTestId('accounts-loan-row')).toHaveCount(0)
    }
    await photograph(page, 'accounts-none')
  })

  test('with a home and loans: net worth first, the four parts add up, and both groups', async ({
    page,
  }) => {
    await seed(page, true)
    await openAccounts(page)
    if (!BEFORE) {
      await expect(page.getByTestId('summary-net-worth')).toContainText('€103,413')
      const parts = await Promise.all(
        ['summary-cash', 'summary-savings-invest', 'summary-property', 'summary-owed'].map(
          async (id) => euros(await page.getByTestId(id).locator('span').nth(1).textContent())
        )
      )
      expect(parts).toEqual([2356, 43400, 230000, -172343])
      expect(parts.reduce((a, b) => a + b, 0)).toBe(103413)
      await expect(
        page.getByTestId('accounts-group').filter({ hasText: 'Property' })
      ).toContainText('Value from 1 Dec')
      await expect(page.getByTestId('accounts-loan-row')).toHaveCount(2)
      await expect(page.getByTestId('accounts-loan-owed').first()).toHaveText('−€170,010')
      await expect(page.getByTestId('summary-owed')).toContainText('−€172,343')
      // A payment in another year says its year.
      await expect(page.getByTestId('accounts-loan-row').first()).toContainText('1 Jan 2090')
      // The circles hold money only, and the middle is what they add up to: money.
      await expect(page.getByTestId('accounts-circles-card')).toContainText('€45,756Money')
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 800 })
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        ).toBe(0)
      }
      await page.setViewportSize({ width: 390, height: 844 })
    }
    await photograph(page, 'accounts-home')
    if (!BEFORE) {
      await page.getByTestId('accounts-loan-row').first().click()
      await expect(page).toHaveURL(/#loans\/\d+/)
    }
  })

  test('Add account on Property asks for its name, its worth and the day, nothing else', async ({
    page,
  }) => {
    await seed(page, false)
    await openAccounts(page)
    if (BEFORE) return
    await openPageAdd(page, 'add-account-btn')
    const dialog = page.getByTestId('add-account-modal')
    await choose(dialog, 'account-form-type', { value: 'property' })
    await expect(dialog.getByTestId('account-form-worth')).toBeVisible()
    await expect(dialog.getByTestId('account-form-worth')).toHaveAccessibleName('Worth')
    await expect(dialog.getByTestId('account-form-date')).toHaveAccessibleName('Valued on')
    await expect(dialog.getByTestId('account-form-date')).not.toHaveAttribute('data-value', '')
    await expect(dialog.getByTestId('account-form-bank')).toHaveCount(0)
    await expect(dialog.getByTestId('line-add-bank_name')).toHaveCount(0)
    await expect(dialog.getByTestId('account-form-balance')).toHaveCount(0)
    await dialog.getByTestId('account-form-name').fill('Sample Cottage')
    await setAmount(dialog.getByTestId('account-form-worth'), '120000')
    await shootWidths(page, 'add-property')
    await dialog.getByTestId('account-form-submit').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('summary-net-worth')).toContainText('€165,756')
  })

  test("a loan's form: what it paid for, and the switch that takes the home along", async ({
    page,
  }) => {
    const { loan } = await seed(page, true)
    if (BEFORE) return
    await go(page, `loans/${loan}/compare`)
    await page.getByTestId('loans-detail-edit').click()
    const form = page.getByTestId('loans-modal')
    await expectValue(form.getByTestId('loans-form-property'), /\d+/)
    const toggle = form.getByTestId('loans-form-in-net-worth')
    await expect(toggle).toBeChecked()
    await expect(form).toContainText('Sample Flat with it')
    // The switch sits above the questions of "Match my bank to the cent", which this loan has answers to.
    const switchBox = (await toggle.boundingBox())!
    const bankBox = (await form.getByTestId('loans-form-type').boundingBox())!
    expect(switchBox.y).toBeLessThan(bankBox.y)
    await form.getByTestId('loans-form-type').scrollIntoViewIfNeeded()
    await shootWidths(page, 'loan-form')
    // Off, the home goes out with it.
    await toggle.click()
    await form.getByRole('button', { name: /Save/ }).click()
    await expect(form).toHaveCount(0)
    const accounts = await viaApp<{ type: string; in_net_worth: number }[]>(
      page,
      'GET',
      '/api/accounts'
    )
    expect(accounts.find((a) => a.type === 'property')?.in_net_worth).toBe(0)
  })

  test('the transaction form offers no home or car to put money in', async ({ page }) => {
    await seed(page, true)
    if (BEFORE) return
    await go(page, 'transactions')
    await openPageAdd(page, 'add-transaction-btn')
    const form = page.getByTestId('tx-modal')
    await expect(form.getByTestId('tx-account')).toBeVisible({ timeout: 30_000 })
    const offered = (await choicesOf(form, 'tx-account')).map((o) => o.label).join('|')
    expect(offered).toContain('Sample Current')
    expect(offered).not.toContain('Sample Flat')
  })

  test("Add your home's value from the Dashboard, and the loans count once it is in", async ({
    page,
  }) => {
    await seed(page, false)
    const loan = (
      await viaApp<{ id: number }>(page, 'POST', '/api/loans', owing('Sample Home Loan', 170009.75))
    ).id
    await viaApp(page, 'PUT', `/api/loans/${loan}`, { in_net_worth: null })
    if (BEFORE) return
    await go(page, 'dashboard')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.getByTestId('net-worth-ask-home').click()
    const dialog = page.getByTestId('add-account-modal')
    await expect(dialog.getByTestId('account-form-type')).toHaveAttribute('data-value', 'property')
    await dialog.getByTestId('account-form-name').fill('Sample Flat')
    await setAmount(dialog.getByTestId('account-form-worth'), '230000')
    await dialog.getByTestId('account-form-submit').click()
    await expect(dialog).toHaveCount(0)
    await expect
      .poll(
        async () =>
          (await viaApp<{ in_net_worth: number | null }>(page, 'GET', `/api/loans/${loan}`))
            .in_net_worth
      )
      .toBe(1)
  })

  test("a home's new value: its own words, and nothing to look at", async ({ page }) => {
    const flat = (
      await viaApp<{ id: number }>(page, 'POST', '/api/accounts', {
        name: 'Sample Flat',
        type: 'property',
        balance: 230000,
        starting_date: '2025-06-30',
      })
    ).id
    if (BEFORE) return
    await openAccounts(page)
    await page.getByTestId('account-name').filter({ hasText: 'Sample Flat' }).click()
    const sheet = page.getByRole('dialog').filter({ has: page.getByTestId('drawer-exact-balance') })
    await expect(sheet).toContainText('Worth')
    await expect(sheet).not.toContainText('Current balance')
    await expect(sheet).not.toContainText('Recent transactions')
    await shootWidths(page, 'property-sheet')
    await sheet.getByRole('button', { name: 'Update value' }).click()
    const dialog = page.getByTestId('property-value')
    await expect(dialog.getByRole('heading', { name: 'Update value' })).toBeVisible()
    await expect(dialog).toContainText('Worth now')
    await dialog.getByTestId('property-value-add').click()
    await expect(dialog.getByTestId('property-value-day')).not.toHaveValue('')
    // The day's box ends where its row ends, on an iPhone as well (styles/controls.css).
    await drawDatesAsIos(page)
    expect(
      await dialog
        .getByTestId('property-value-day')
        .evaluate(
          (day) =>
            day.getBoundingClientRect().right - day.parentElement!.getBoundingClientRect().right
        )
    ).toBeLessThanOrEqual(0.5)
    await dialog.getByTestId('property-value-worth').fill('245000')
    await dialog.getByTestId('property-value-save').click()
    await expect(dialog.getByTestId('property-value-change').first()).toHaveText('+€15,000.00')
    for (const words of ['What your bank shows', 'opening balance', 'The app counted', 'Checks']) {
      await expect(dialog).not.toContainText(words)
    }
    await shootWidths(page, 'update-value')
    await dialog.getByTestId('property-value-close').click()
    await openAccounts(page)
    await expect(page.getByTestId('account-balance-check')).toHaveCount(0)
    const checks = await viaApp<{ checks: { account_id: number }[] }>(
      page,
      'GET',
      '/api/balance-checks'
    )
    expect(checks.checks.filter((check) => check.account_id === flat)).toEqual([])
  })

  test('a home added from the question is tied to its loan, which then counts', async ({
    page,
  }) => {
    await seed(page, false)
    const loan = (
      await viaApp<{ id: number }>(page, 'POST', '/api/loans', owing('Sample Home Loan', 170009.75))
    ).id
    await viaApp(page, 'PUT', `/api/loans/${loan}`, { in_net_worth: null })
    if (BEFORE) return
    await go(page, 'dashboard')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.getByTestId('net-worth-ask-home').click()
    const dialog = page.getByTestId('add-account-modal')
    // The loans on it are a question of several answers: the one asked about is chosen.
    const row = dialog.getByTestId('account-home-loans')
    await expect(row).toContainText('Loan on this property')
    await expect(row).toContainText('Sample Home Loan')
    await expect(row).toHaveAttribute('data-value', String(loan))
    await dialog.getByTestId('account-form-name').fill('Sample Flat')
    await setAmount(dialog.getByTestId('account-form-worth'), '230000')
    await shootWidths(page, 'add-home-loan')
    await dialog.getByTestId('account-form-submit').click()
    await expect(dialog).toHaveCount(0)
    await expect
      .poll(async () => {
        const stored = await viaApp<{
          in_net_worth: number | null
          property_account_id: number | null
        }>(page, 'GET', `/api/loans/${loan}`)
        return [stored.in_net_worth, stored.property_account_id !== null]
      })
      .toEqual([1, true])
    const worth = await viaApp<{ asksForHome: boolean }>(page, 'GET', '/api/dashboard/net-worth')
    expect(worth.asksForHome).toBe(false)
  })

  test('picked by hand, Property leaves the loans unticked, and a worth is required', async ({
    page,
  }) => {
    await seed(page, false)
    const loan = (
      await viaApp<{ id: number }>(page, 'POST', '/api/loans', owing('Sample Home Loan', 170009.75))
    ).id
    if (BEFORE) return
    await openAccounts(page)
    await openPageAdd(page, 'add-account-btn')
    const dialog = page.getByTestId('add-account-modal')
    await choose(dialog, 'account-form-type', { value: 'property' })
    const loans = dialog.getByTestId('account-home-loans')
    await expect(loans).toHaveAttribute('data-value', '')
    expect((await choicesOf(dialog, 'account-home-loans')).map((c) => c.value)).toEqual([
      String(loan),
    ])
    await dialog.getByTestId('account-form-name').fill('Sample Car')
    await dialog.getByTestId('account-form-submit').click()
    await expect(dialog).toContainText("Enter what it's worth, like 230000.")
  })

  test("a loan's switch shows whether it counts now, and brings its home back", async ({
    page,
  }) => {
    const { flat, loan } = await seed(page, true)
    if (BEFORE) return
    // The home out by its own switch takes the loan with it.
    await viaApp(page, 'PUT', `/api/accounts/${flat}`, { in_net_worth: 0 })
    await openAccounts(page)
    await expect(page.getByTestId('accounts-group').filter({ hasText: 'Property' })).toContainText(
      'not counted'
    )
    await shootWidths(page, 'home-left-out', true)
    await go(page, `loans/${loan}/compare`)
    await page.getByTestId('loans-detail-edit').click()
    const form = page.getByTestId('loans-modal')
    const toggle = form.getByTestId('loans-form-in-net-worth')
    await expect(toggle).not.toBeChecked()
    await toggle.click()
    await form.getByRole('button', { name: /Save/ }).click()
    await expect(form).toHaveCount(0)
    const accounts = await viaApp<{ id: number; in_net_worth: number }[]>(
      page,
      'GET',
      '/api/accounts'
    )
    expect(accounts.find((a) => a.id === flat)?.in_net_worth).toBe(1)
  })

  test('a loan not answered yet, given a home, counts with it', async ({ page }) => {
    await seed(page, false)
    const flat = (
      await viaApp<{ id: number }>(page, 'POST', '/api/accounts', {
        name: 'Sample Flat',
        type: 'property',
        balance: 230000,
        starting_date: '2025-06-30',
      })
    ).id
    const loan = (
      await viaApp<{ id: number }>(page, 'POST', '/api/loans', owing('Sample Home Loan', 170009.75))
    ).id
    await viaApp(page, 'PUT', `/api/loans/${loan}`, { in_net_worth: null })
    if (BEFORE) return
    await go(page, `loans/${loan}/compare`)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.getByTestId('loans-detail-edit').click()
    const form = page.getByTestId('loans-modal')
    const toggle = form.getByTestId('loans-form-in-net-worth')
    await expect(toggle).not.toBeChecked()
    await ensureLine(form, 'property_account_id', form.getByTestId('loans-form-property'))
    await choose(form, 'loans-form-property', { value: String(flat) })
    await expect(toggle).toBeChecked()
    await form.getByRole('button', { name: /Save/ }).click()
    await expect(form).toHaveCount(0)
    const stored = await viaApp<{
      in_net_worth: number | null
      property_account_id: number | null
    }>(page, 'GET', `/api/loans/${loan}`)
    expect([stored.in_net_worth, stored.property_account_id]).toEqual([1, flat])
  })
})
