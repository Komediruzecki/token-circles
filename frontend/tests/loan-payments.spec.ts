/**
 * A loan payment from a transaction, on a 360 px phone with touch, against the Worker:
 * - a fresh profile with a loan (its schedule pays on the 6th) and the bank's charge for it this
 *   month, seeded through the API;
 * - #transactions: the charge's drawer offers "This is a loan payment"; picking the loan binds it;
 * - #bills: the payment is listed under "Loan payments" with a Loan badge;
 * - #loans: the loan's card says "Paid this month".
 * The press adds the loan's bill, and the app then reads its bills again, a read that has the Worker
 * link the charge by itself (worker/src/billMatching.ts). Here that read always comes before Mark
 * paid: the press says the payment is linked all the same.
 * No sideways scroll on any of the three, and every button tapped is at least 44 px tall.
 * Invented names and amounts.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE, firstProfileId } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

const today = new Date()
const pad = (n: number) => String(n).padStart(2, '0')
const thisMonth = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`
// The charge lands on the 1st..today of this month, so "Paid this month" holds whatever today is.
const chargeDay = Math.min(today.getDate(), 10)
const chargeDate = `${thisMonth}-${pad(chargeDay)}`

async function noSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0)
}

/** Asked until it holds: a sheet on its way in is drawn a little smaller than it ends up. */
async function fingertip(button: Locator): Promise<void> {
  await expect
    .poll(async () => (await button.boundingBox())?.height ?? 0, {
      message: 'the button is under 44 px tall',
    })
    .toBeGreaterThanOrEqual(44)
}

test('a transaction bound to a loan shows on Bills and Loans', async ({ page }) => {
  const ctx = page.context()
  const home = await firstProfileId(ctx)
  const created = await ctx.request.post(`${E2E_BASE}/api/profiles`, {
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(home) },
    data: { name: `Loan Payments ${Date.now()}` },
  })
  expect(created.ok()).toBeTruthy()
  const profile = ((await created.json()) as { id: number }).id
  const headers = { 'Content-Type': 'application/json', 'X-Profile-Id': String(profile) }

  const loan = await ctx.request.post(`${E2E_BASE}/api/loans`, {
    headers,
    data: {
      name: 'Sample car loan',
      principal: 18000,
      interest_rate: 4.9,
      term_months: 48,
      start_date: '2026-02-06',
      rate_periods: [],
    },
  })
  expect(loan.ok(), await loan.text()).toBeTruthy()
  const charge = await ctx.request.post(`${E2E_BASE}/api/transactions`, {
    headers,
    data: {
      description: 'NORTHWIND BANK LOAN 0091',
      amount: 414.2,
      type: 'expense',
      date: chargeDate,
    },
  })
  expect(charge.ok(), await charge.text()).toBeTruthy()

  await ctx.addInitScript(
    ({ pid }) => {
      localStorage.setItem('finance_storage_mode', 'self-hosted')
      localStorage.setItem('darkMode', 'false')
      localStorage.setItem('currentProfileId', String(pid))
      sessionStorage.removeItem('tc:tab-profile')
      localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
    },
    { pid: profile }
  )

  // Transactions: the charge's drawer.
  await page.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  const row = page.getByTestId('transactions-row').filter({ hasText: 'NORTHWIND BANK LOAN' })
  await expect(row).toHaveCount(1, { timeout: 20000 })
  await row.getByTestId('transactions-cell-description').click()
  const more = page.getByTestId('tx-drawer-more')
  await fingertip(more)
  await more.tap()
  const action = page.getByTestId('tx-loan-payment')
  await expect(action).toHaveText('This is a loan payment')
  await fingertip(action)
  await noSidewaysScroll(page)
  await action.tap()

  const picker = page.getByTestId('loan-payment-picker')
  await expect(picker).toContainText('Which loan does it pay?')
  await expect(picker.getByTestId('loan-payment-facts')).toHaveText(
    /^414\.20 on \d{1,2} [A-Z][a-z]{2,3} \d{4}$/
  )
  const choice = picker.getByTestId('loan-payment-choice')
  await expect(choice).toHaveText(['Sample car loan'])
  await fingertip(choice)
  await fingertip(picker.getByTestId('loan-payment-new'))
  await noSidewaysScroll(page)
  await page.route('**/api/bills/*/mark-paid', async (route) => {
    const bills = await ctx.request.get(`${E2E_BASE}/api/bills`, { headers })
    expect(bills.ok()).toBeTruthy()
    await route.continue()
  })
  await choice.tap()
  await expect(picker).toHaveCount(0)
  await expect(page.getByText('Its payments show on the Loans page.')).toBeVisible()

  // Bills: under "Loan payments", with a Loan badge.
  await page.goto(`${E2E_BASE}/#bills`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await expect(page.getByTestId('bills-loan-payments')).toHaveText('Loan payments', {
    timeout: 20000,
  })
  const listed = page.getByTestId('bills-loan-payments-list').getByTestId('recurring-row')
  await expect(listed).toHaveCount(1)
  await expect(listed.getByTestId('recurring-row-name')).toHaveText('Sample car loan')
  await expect(listed.getByTestId('recurring-row-loan-badge')).toHaveText('Loan')
  await expect(listed.getByTestId('recurring-row-loan-badge')).toBeVisible()
  await noSidewaysScroll(page)

  // Loans: the card says the payment was seen this month.
  await page.goto(`${E2E_BASE}/#loans`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  const status = page.getByTestId('loan-payment-status')
  await expect(status).toContainText('Paid this month', { timeout: 20000 })
  await noSidewaysScroll(page)
})
