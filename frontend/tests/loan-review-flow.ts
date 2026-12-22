/**
 * The review of a loan's payments, from the loan's page to Month by month, as a person on a phone
 * goes through it (features/loans/LoanReview.tsx). The same steps run against the Worker
 * (loan-review.spec.ts) and local-first (loan-review-local.spec.ts); only how the data is put in
 * differs.
 *
 * The loan: 12 payments due so far on the 6th, no bill. Months 1 to 3 were paid under one text
 * ("Rata za auto"), months 7 to 12 under the bank's, months 4 to 6 by nothing the matcher finds; a
 * charge of another amount sits near month 5 for Pick a payment. Invented names and amounts.
 */
import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

/** Puts one row in through the runtime under test: POST `path` with `body` in profile `pid`. */
export type Post = (path: string, body: unknown, pid: number) => Promise<{ id: number }>

const pad = (n: number) => String(n).padStart(2, '0')
/** The person's date `months` months from today's month, on `day`, as YYYY-MM-DD. */
export function monthDay(months: number, day: number): string {
  const now = new Date()
  const d = new Date(now.getFullYear(), now.getMonth() + months, day)
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** The loan and its charges, in profile `pid`. Answers the loan's id. */
export async function seedReview(post: Post, pid: number): Promise<number> {
  // The first payment 11 months before this month's (on the 6th; this month's is due when the
  // test runs on or after the 6th, so the 12th is the last one seen either way).
  const today = new Date().getDate()
  const back = today >= 6 ? 11 : 12
  const start = monthDay(-back, 6)
  const loan = await post(
    '/api/loans',
    {
      name: 'Sample car loan',
      principal: 18000,
      interest_rate: 0,
      term_months: 48,
      start_date: start,
      rate_periods: [],
    },
    pid
  )
  const charge = (date: string, description: string, amount: number, type = 'expense') =>
    post('/api/transactions', { date, description, amount, type }, pid)
  // A first transaction long before, so no month is before the app's history.
  await charge(monthDay(-back - 3, 2), 'Sample groceries', 41.3)
  for (let m = 0; m < 3; m++) await charge(monthDay(-back + m, 6), 'Rata za auto', 375)
  for (let m = 6; m <= back; m++) {
    await charge(monthDay(-back + m, 6), 'NORTHWIND BANK LOAN 0091', 375)
  }
  await charge(monthDay(-back + 4, 9), 'Sample transfer to savings', 120)
  return loan.id
}

async function noSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0)
}

async function fingertip(button: Locator): Promise<void> {
  const box = await button.boundingBox()
  expect(box, 'the button is not drawn').not.toBeNull()
  expect(box!.height, 'the button is under 44 px tall').toBeGreaterThanOrEqual(44)
}

/** The toast's own button, pressed. */
async function toastAction(page: Page, label: string): Promise<void> {
  const button = page.getByRole('button', { name: label, exact: true }).last()
  await expect(button).toBeVisible()
  await button.click()
}

/** Every step of the review, from the loan's page. */
export async function walkReview(page: Page, loanId: number, base: string): Promise<void> {
  await page.goto(`${base}/#loans/${String(loanId)}`, { waitUntil: 'domcontentloaded' })
  const review = page.getByTestId('loan-payment-review')
  await expect(review).toHaveText(/^Review \d+ payments$/, { timeout: 30_000 })
  await fingertip(review)
  await noSidewaysScroll(page)
  await review.click()

  const card = page.getByTestId('loan-review-card')
  await expect(card).toBeVisible()
  await expect(page.locator('#loan-review-head')).toBeFocused()
  await expect(page.getByTestId('loan-review-count')).toHaveText('0 of 12 linked')
  const titles = card.getByTestId('loan-review-question-title')
  await expect(titles).toHaveText([
    '3 payments to Rata za auto',
    '6 payments to NORTHWIND BANK LOAN 0091',
  ])
  await noSidewaysScroll(page)
  for (const button of await card.getByTestId('loan-review-link').all()) await fingertip(button)

  // Link the first question, undo it, link it again.
  const first = card.getByTestId('loan-review-question').first()
  await first.getByTestId('loan-review-link').click()
  await expect(titles).toHaveText(['6 payments to NORTHWIND BANK LOAN 0091'])
  await expect(page.getByTestId('loan-review-count')).toHaveText('3 of 12 linked')
  await toastAction(page, 'Undo')
  await expect(titles).toHaveCount(2)
  await expect(page.getByTestId('loan-review-count')).toHaveText('0 of 12 linked')
  await card.getByTestId('loan-review-question').first().getByTestId('loan-review-link').click()
  await expect(page.getByTestId('loan-review-count')).toHaveText('3 of 12 linked')

  // Not this loan for the other: the card is gone, the folded lines stay.
  await card.getByTestId('loan-review-not').click()
  await expect(card).toHaveCount(0)
  const folded = page.getByTestId('loan-review-folded')
  await expect(folded).toBeVisible()

  // The months nothing pays: pick a payment for one, mark another as paid another way.
  await page.getByTestId('loan-review-missing-open').click()
  const months = page.getByTestId('loan-review-missing-month')
  await expect(months).toHaveCount(9)
  await months.nth(1).getByTestId('loan-review-pick').click()
  const sheet = page.getByTestId('loan-pick-sheet')
  await expect(sheet).toBeVisible()
  const pick = sheet.getByTestId('loan-pick-charge').first()
  await expect(pick).toContainText('Sample transfer to savings')
  await pick.click()
  await expect(sheet).toHaveCount(0)
  await expect(months).toHaveCount(8)
  await months.first().getByTestId('loan-review-outside').click()
  await expect(months).toHaveCount(7)

  // Take back the latest run (paid another way).
  await page.getByTestId('loan-review-runs-open').click()
  const runs = page.getByTestId('loan-review-run')
  await expect(runs).toHaveCount(3)
  await runs.first().getByTestId('loan-review-take-back').click()
  await expect(runs).toHaveCount(2)
  await expect(months).toHaveCount(8)

  // The schedule's Paid column: months 1 to 3 and 5 paid, month 4 open, later months empty.
  const cells = page.getByTestId('loans-schedule-paid')
  await expect(cells.nth(0).locator('[data-paid="paid"]')).toBeVisible()
  await expect(cells.nth(2).locator('[data-paid="paid"]')).toBeVisible()
  await expect(cells.nth(3).locator('[data-paid="open"]')).toBeVisible()
  await expect(cells.nth(4).locator('[data-paid="paid"]')).toBeVisible()
  await expect(cells.nth(20).locator('[data-paid]')).toHaveCount(0)
  await cells.nth(4).locator('button').click()
  const paid = page.getByTestId('loan-paid-sheet')
  await expect(paid).toContainText('Sample transfer to savings')
  await expect(paid.getByTestId('loan-paid-open')).toHaveText('Open transaction')
  await expect(paid.getByTestId('loan-paid-take-back')).toHaveText('Take back')
  await noSidewaysScroll(page)
}
