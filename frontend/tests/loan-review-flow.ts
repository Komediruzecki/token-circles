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
  await charge(monthDay(-back - 3, 2), 'Corner shop groceries', 41.3)
  for (let m = 0; m < 3; m++) await charge(monthDay(-back + m, 6), 'Rata za auto', 375)
  for (let m = 6; m <= back; m++) {
    await charge(monthDay(-back + m, 6), 'NORTHWIND BANK LOAN 0091', 375)
  }
  await charge(monthDay(-back + 4, 9), 'Sample transfer to savings', 120)
  await charge(monthDay(-back + 8, 17), 'Sample reminder', 15)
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

/** The top of `locator` on the screen, in px. */
async function topOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox()
  expect(box, 'the element is not drawn').not.toBeNull()
  return box!.y
}

/**
 * Presses `button` and answers where `place` was on the screen at the press itself: a click may
 * scroll first, so the place is measured as the press goes down.
 */
async function pressMeasuring(button: Locator, place: Locator): Promise<number> {
  const handle = await place.elementHandle()
  await button.evaluate((el, target) => {
    el.addEventListener(
      'pointerdown',
      () => {
        ;(window as unknown as { pressedAt: number }).pressedAt = (
          target as Element
        ).getBoundingClientRect().top
      },
      { once: true, capture: true }
    )
  }, handle)
  await button.click()
  return button.page().evaluate(() => (window as unknown as { pressedAt: number }).pressedAt)
}

/**
 * Every step of the review, from the loan's page. It presses as soon as a button can be pressed,
 * and checks where focus is once the history has been read again, not only right after the press.
 * Scroll anchoring is off, as in Safari: the page keeps its place by itself or not at all.
 */
export async function walkReview(page: Page, loanId: number, base: string): Promise<void> {
  await page.goto(`${base}/#loans/${String(loanId)}`, { waitUntil: 'domcontentloaded' })
  await page.addStyleTag({ content: 'html, body, * { overflow-anchor: none !important; }' })
  const review = page.getByTestId('loan-payment-review')
  await expect(review).toHaveText(/^Review \d+ payments$/, { timeout: 30_000 })
  await fingertip(review)
  await noSidewaysScroll(page)
  await review.click()

  const card = page.getByTestId('loan-review-card')
  const count = page.getByTestId('loan-review-count')
  await expect(card).toBeVisible()
  await expect(page.locator('#loan-review-head')).toBeFocused()
  await expect(count).toHaveText('0 of 12 linked')
  const titles = card.getByTestId('loan-review-question-title')
  await expect(titles).toHaveText([
    '3 payments to Rata za auto',
    '6 payments to NORTHWIND BANK LOAN 0091',
  ])
  await noSidewaysScroll(page)
  for (const button of await card.getByTestId('loan-review-link').all()) await fingertip(button)

  // Opened again from another page, as "Review 9 payments" on a message does: the loan's page is
  // still there, unseen, and the card's title takes focus once it is on the screen.
  await page.evaluate(() => {
    window.location.hash = 'transactions'
  })
  await expect(card).toBeHidden()
  await page.evaluate((id) => {
    window.location.hash = `loans/${id}/schedule?review=1`
  }, String(loanId))
  await expect(page.locator('#loan-review-head')).toBeFocused()

  // One press leaves out all it asks about, and Undo brings all of it back.
  const none = card.getByTestId('loan-review-rest')
  await expect(none).toHaveText('Not this loan: all 9 payments')
  await fingertip(none)
  await none.click()
  await expect(card).toHaveCount(0)
  await expect(page.getByText('Left out 9 payments: not this loan.')).toBeVisible()
  await toastAction(page, 'Undo')
  await expect(titles).toHaveCount(2)
  await expect(count).toHaveText('0 of 12 linked')

  // Link the first question: focus is on the next title, and stays there after the read.
  await card.getByTestId('loan-review-link').first().click()
  await expect(titles).toHaveText(['6 payments to NORTHWIND BANK LOAN 0091'])
  await expect(count).toHaveText('3 of 12 linked')
  await expect(titles.first()).toBeFocused()
  // Undo it, then link it again and say "Not this loan" for the other at once.
  await toastAction(page, 'Undo')
  await expect(titles).toHaveCount(2)
  await expect(count).toHaveText('0 of 12 linked')
  await card.getByTestId('loan-review-link').first().click()
  await card.getByTestId('loan-review-not').first().click()
  await expect(card).toHaveCount(0)
  const folded = page.getByTestId('loan-review-folded')
  await expect(folded).toBeVisible()
  // Nothing is left to answer: focus is on the first folded line, after the read too.
  const missingOpen = page.getByTestId('loan-review-missing-open')
  await expect(missingOpen).toBeFocused()

  // The months nothing pays: pick a payment for one, mark another as paid another way.
  await missingOpen.click()
  const months = page.getByTestId('loan-review-missing-month')
  await expect(months).toHaveCount(9)
  await months.nth(1).getByTestId('loan-review-pick').click()
  const sheet = page.getByTestId('loan-pick-sheet')
  await expect(sheet).toBeVisible()
  await expect(sheet.locator('h2')).toHaveText(/^Payment for [A-Z][a-z]{2,3} \d{4}$/)
  await expect(sheet.getByTestId('loan-pick-due')).toHaveText(/^Due .+ · .+\d\.\d{2}$/)
  const pick = sheet.getByTestId('loan-pick-charge').first()
  await expect(pick).toContainText('Sample transfer to savings')
  await pick.click()
  await expect(sheet).toHaveCount(0)
  await expect(months).toHaveCount(8)
  // The next month's Pick a payment took the picked one's place, and has focus.
  await expect(months.nth(1).getByTestId('loan-review-pick')).toBeFocused()
  // Show, on its message: the month it pays is on the screen, marked, and has focus.
  const cells = page.getByTestId('loans-schedule-paid')
  const marked = page.locator('[data-test-id="loans-schedule-row"][data-shown]')
  await toastAction(page, 'Show')
  await expect(marked).toHaveCount(1)
  await expect(cells.nth(4)).toBeFocused()
  await expect(cells.nth(4)).toBeInViewport({ ratio: 1 })
  // Once there, the address asks for it no more. The month every page keeps stays in it.
  await expect
    .poll(() => new URL(page.url()).hash)
    .toMatch(new RegExp(`^#loans/${String(loanId)}/schedule(\\?period=[\\d-]+)?$`))
  await months.first().getByTestId('loan-review-outside').click()
  await expect(months).toHaveCount(7)
  await expect(months.first().getByTestId('loan-review-outside')).toBeFocused()

  // Linked says what each run holds, newest first.
  await page.getByTestId('loan-review-runs-open').click()
  const runs = page.getByTestId('loan-review-run')
  await expect(runs).toHaveCount(3)
  const runTitles = page.getByTestId('loan-review-run-title')
  await expect(runTitles.nth(0)).toHaveText(/^[A-Z][a-z]{2,3}\s\d{4}, paid\sanother\sway$/)
  await expect(runTitles.nth(1)).toHaveText(/^[A-Z][a-z]{2,3}\s\d{4}$/)
  await expect(runTitles.nth(2)).toHaveText(/–.*\s· 3\spayments$/)
  await expect(runs.first()).toContainText(/Linked \d{1,2} [A-Z][a-z]{2,3} \d{4}/)
  // Show, on a run: its three months, the first of them in view.
  const showRun = runs.nth(2).getByTestId('loan-review-run-show')
  await fingertip(showRun)
  await showRun.click()
  await expect(marked).toHaveCount(3)
  await expect(cells.nth(0)).toBeFocused()
  await expect(cells.nth(0)).toBeInViewport({ ratio: 1 })
  await noSidewaysScroll(page)

  // Take back the run of the first question: its question comes back in the card above, and the
  // page keeps its place, measured on the Linked line focus goes to.
  const runsOpen = page.getByTestId('loan-review-runs-open')
  const before = await pressMeasuring(runs.nth(2).getByTestId('loan-review-take-back'), runsOpen)
  await expect(runs).toHaveCount(2)
  await expect(card).toBeVisible()
  await expect(titles).toHaveText(['3 payments to Rata za auto'])
  await expect(runsOpen).toBeFocused()
  await expect.poll(async () => Math.abs((await topOf(runsOpen)) - before)).toBeLessThanOrEqual(2)
  await expect(months).toHaveCount(7)

  // The schedule's Paid column: month 4 another way, month 5 paid, the rest open, later empty.
  await expect(cells.nth(0).locator('[data-paid="open"]')).toBeVisible()
  await expect(cells.nth(3).locator('[data-paid="outside"]')).toBeVisible()
  await expect(cells.nth(4).locator('[data-paid="paid"]')).toBeVisible()
  await expect(cells.nth(20).locator('[data-paid]')).toHaveCount(0)
  await cells.nth(4).locator('button').click()
  const paid = page.getByTestId('loan-paid-sheet')
  await expect(paid).toContainText('Sample transfer to savings')
  await expect(paid.getByTestId('loan-paid-open')).toHaveText('Open transaction')
  await expect(paid.getByTestId('loan-paid-take-back')).toHaveText('Take back')
  await noSidewaysScroll(page)
  // Take back the month from its sheet: it says which month went, the cell is open again and has
  // focus, and the page keeps its place.
  const cellTop = await pressMeasuring(paid.getByTestId('loan-paid-take-back'), cells.nth(4))
  await expect(paid).toHaveCount(0)
  await expect(page.getByText(/^[A-Z][a-z]{2,3} \d{4} taken back\.$/).last()).toBeVisible()
  await expect(cells.nth(4).locator('[data-paid="open"]')).toBeVisible()
  await expect(months).toHaveCount(8)
  await expect(cells.nth(4)).toBeFocused()
  await expect
    .poll(async () => Math.abs((await topOf(cells.nth(4))) - cellTop))
    .toBeLessThanOrEqual(2)
}

/**
 * After the review: payments it doesn't ask about, linked from their own details. The bank's
 * payments were all answered "Not this loan"; one of them is the loan's after all. Then a fee,
 * which has to be asked about.
 */
export async function linkLater(page: Page): Promise<void> {
  const back = new Date().getDate() >= 6 ? 11 : 12
  const marked = page.locator('[data-test-id="loans-schedule-row"][data-shown]')
  const picker = page.getByTestId('loan-payment-picker')
  /** Opens the details of the one entry `text` in the month of `date`, and picks the loan for it. */
  const pickLoan = async (date: string, text: string) => {
    await page.evaluate(
      (month) => {
        window.location.hash = `transactions?period=${month}`
      },
      date.slice(0, 7)
    )
    const row = page.getByTestId('transactions-row').filter({ hasText: text })
    await expect(row).toHaveCount(1, { timeout: 20_000 })
    await row.getByTestId('transactions-cell-description').click()
    await page.getByTestId('tx-drawer-more').click()
    const action = page.getByTestId('tx-loan-payment')
    await fingertip(action)
    await action.click()
    await expect(picker.locator('h3')).toHaveText('Which loan does it pay?')
    await picker.getByTestId('loan-payment-choice').click()
  }

  // The eighth payment: its day and its amount say which one it is.
  await pickLoan(monthDay(-back + 7, 6), 'NORTHWIND BANK LOAN 0091')
  await expect(picker).toHaveCount(0)
  await expect(
    page.getByText(/^Linked to "Sample car loan" for [A-Z][a-z]{2,3} \d{4}\.$/).last()
  ).toBeVisible()
  await toastAction(page, 'Show')
  const cell = page.getByTestId('loans-schedule-paid').nth(7)
  await expect(marked).toHaveCount(1, { timeout: 20_000 })
  await expect(cell.locator('[data-paid="paid"]')).toBeVisible()
  await expect(cell).toBeFocused()
  await expect(cell).toBeInViewport({ ratio: 1 })

  // Its details are open on Transactions as they were left.
  await page.evaluate(() => {
    window.location.hash = 'transactions'
  })
  await page.getByTestId('tx-drawer-close').click()
  await expect(page.getByTestId('tx-modal')).toBeHidden()

  // The reminder's fee: neither its day nor its amount says what it was.
  await pickLoan(monthDay(-back + 8, 17), 'Sample reminder')
  await expect(picker.locator('h3')).toHaveText('What was it?')
  await expect(picker.locator('h3')).toBeFocused()
  await expect(picker.getByTestId('loan-payment-facts')).toHaveText(
    /^Sample car loan · 15\.00 on 17 [A-Z][a-z]{2,3} \d{4}$/
  )
  const answers = picker.getByTestId('loan-payment-answer')
  await expect(answers).toHaveCount(5)
  for (const answer of await answers.all()) await fingertip(answer)
  await noSidewaysScroll(page)
  await answers.filter({ hasText: /^Fee$/ }).click()
  await expect(picker).toHaveCount(0)
  await expect(page.getByText('Linked to "Sample car loan" as a fee.').last()).toBeVisible()
  // It pays no month, so Show opens what was linked, at its own line.
  await toastAction(page, 'Show')
  const run = page.getByTestId('loan-review-run').filter({ hasText: 'Fee' })
  await expect(run).toHaveCount(1, { timeout: 20_000 })
  await expect(run).toBeInViewport({ ratio: 1 })
}
