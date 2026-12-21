/**
 * The category review on a statement's preview, measured on a phone and a desktop: the list, its
 * sheet or panel, and Go through one payee at a time over the same picks. Local-first, a statement
 * of made-up shops, and earlier rows of one of them in the browser's store.
 */
import { expect, test } from '@playwright/test'
import { gotoServerlessZeroState } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

const HEADER =
  'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance'
const line = (day: number, description: string, amount: string) => {
  const at = `2026-11-${String(day).padStart(2, '0')} 09:00:00`
  return `CARD_PAYMENT,Current,${at},${at},${description},${amount},0.00,EUR,COMPLETED,0.00`
}
const STATEMENT = [
  HEADER,
  line(2, 'Zorblatt Bakery', '-4.20'),
  line(3, 'Zorblatt Bakery', '-3.80'),
  line(4, 'Quimby Hardware', '-31.00'),
  line(5, 'Plumbus Repair of a Very Long Name', '-64.90'),
  line(6, 'Gazorp Lending Library', '-7.50'),
  // Two the built-in words know: likely, on a ledger with nothing to prove a word on yet.
  line(7, 'SPOTIFY 0042', '-10.99'),
  line(8, 'NETFLIX.COM', '-9.99'),
].join('\n')

/** Two categories and an account, and earlier rows at the bakery that disagree. */
async function seed(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const profile = Number(localStorage.getItem('currentProfileId') ?? '1')
        const request = indexedDB.open('finance-manager')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(['accounts', 'categories', 'transactions'], 'readwrite')
          tx.objectStore('accounts').add({
            id: 901,
            name: 'Example Current',
            type: 'giro',
            currency: 'EUR',
            balance: 500,
            starting_balance: 500,
            profile_id: profile,
          })
          const names = ['Example Bread', 'Example Lunch', 'Example Home']
          names.forEach((name, i) =>
            tx.objectStore('categories').add({
              id: 901 + i,
              name,
              type: 'expense',
              profile_id: profile,
            })
          )
          for (let i = 0; i < 4; i++)
            tx.objectStore('transactions').add({
              profile_id: profile,
              type: 'expense',
              description: 'Zorblatt Bakery',
              amount: 5 + i,
              currency: 'EUR',
              date: `2026-10-0${i + 1}`,
              category_id: i < 2 ? 901 : 902,
              category_name: i < 2 ? 'Example Bread' : 'Example Lunch',
              account_id: 901,
            })
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => {
            reject(tx.error ?? new Error('could not seed the store'))
          }
        }
        request.onerror = () => {
          reject(request.error ?? new Error('could not open the store'))
        }
      })
  )
}

async function openTheStatement(page: Page, statement = STATEMENT): Promise<void> {
  await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
  await page.getByTestId('onboarding-skip').click()
  await page.getByTestId('confirm-accept').click()
  await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)
  await seed(page)
  await page.evaluate(() => {
    window.location.hash = 'import'
  })
  await expect(page.getByTestId('import-header')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('import-tab-bank-imports').click()
  await page.getByTestId('bank-file-input').setInputFiles({
    name: 'statement-2026-11.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(statement),
  })
  await expect(page.getByTestId('bank-file-row')).toBeVisible()
  await page.getByTestId('bank-target-account').selectOption('Example Current')
  await page.getByTestId('bank-process-btn').click()
  await expect(page.getByTestId('category-review')).toBeVisible({ timeout: 20_000 })
}

/** Nothing on the page or in the box runs past the screen's side. */
async function fits(page: Page): Promise<void> {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  ).toBeLessThanOrEqual(0)
}

const payee = (page: Page, name: RegExp) =>
  page.getByTestId('category-review-payee').filter({ hasText: name })
const heightOf = async (part: Locator) => (await part.boundingBox())!.height

test('on a phone: the likely ones together, the sheet, Go through, then the import @smoke', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await openTheStatement(page)
  await fits(page)
  const count = page.getByTestId('category-review-count')
  await expect(count).toHaveText('6 payees, 7 rows')

  // The head's title and its button both show whole, and the button is a fingertip.
  const through = page.getByTestId('category-review-go-through')
  await expect(through).toHaveText('Go through 6')
  for (const part of [through, page.getByTestId('category-review-title')]) {
    const box = await part.evaluate((el) => ({
      cut: el.scrollWidth > el.clientWidth + 1,
      right: el.getBoundingClientRect().right,
    }))
    expect(box.cut).toBe(false)
    expect(box.right).toBeLessThanOrEqual(390)
  }
  expect(await heightOf(through)).toBeGreaterThanOrEqual(44)

  // What the button files stands above it, on the same screen, each payee with its category.
  const file = page.getByTestId('category-review-file-group')
  await expect(file).toHaveText('File 2 payees')
  await file.scrollIntoViewIfNeeded()
  const likely = page.getByTestId('category-review-likely')
  await expect(likely).toHaveCount(2)
  for (const one of await likely.all()) {
    await expect(one).toBeInViewport({ ratio: 1 })
    await expect(one.getByTestId('category-review-change')).toHaveText(/\w/)
    expect((await one.boundingBox())!.y).toBeLessThan((await file.boundingBox())!.y)
  }
  // One undo takes the press back whole.
  await file.click()
  await expect(count).toHaveText('4 payees, 5 rows')
  await page.getByTestId('category-review-undo-group').click()
  await expect(count).toHaveText('6 payees, 7 rows')
  await file.click()

  // One payee from its sheet, the bank's own text in it, and no keyboard over the categories.
  await payee(page, /Quimby/i)
    .getByTestId('category-review-all')
    .click()
  const sheet = page.getByTestId('category-panel')
  await expect(sheet).toContainText('Quimby Hardware')
  await expect(sheet.getByTestId('category-new')).toBeInViewport()
  await expect(sheet.getByTestId('category-find')).not.toBeFocused()
  await sheet.getByRole('button', { name: 'Example Home' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(count).toHaveText('3 payees, 4 rows')

  // Go through the rest: pick, Back, pick again, name a new category, skip.
  await through.click()
  await expect(page.getByTestId('category-deck-step')).toHaveText('1 of 3')
  await expect(page.getByTestId('category-deck-payee')).toHaveText(/Zorblatt/i)
  await expect(page.getByTestId('category-deck-offer')).toHaveCount(2)
  for (const offer of await page.getByTestId('category-deck-offer').all())
    expect(await heightOf(offer)).toBeGreaterThanOrEqual(44)
  await fits(page)
  await page.getByTestId('category-deck-offer').first().click()
  await expect(page.getByTestId('category-deck-step')).toHaveText('2 of 3')
  await page.getByTestId('category-deck-back').click()
  await expect(page.getByTestId('category-deck-payee')).toHaveText(/Zorblatt/i)
  await page.getByTestId('category-deck-offer').first().click()
  await page.getByTestId('category-new').click()
  await page.getByTestId('category-find').fill('Example Repairs')
  await expect(page.getByTestId('category-new')).toHaveText('Add “Example Repairs”')
  await page.getByTestId('category-new').click()
  await page.getByTestId('category-deck-skip').click()
  await expect(page.getByTestId('category-deck-end')).toContainText('1 payee skipped')
  await page.getByTestId('category-deck-import').click()

  // The card says what is left, and its link opens those rows.
  await expect(page.getByTestId('import-after-uncategorised')).toContainText('1 row', {
    timeout: 20_000,
  })
  await page.getByTestId('import-after-open-uncategorised').click()
  await expect(page).toHaveURL(/#transactions/)
  await expect(page.getByText('Gazorp Lending Library').first()).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('Quimby Hardware')).toHaveCount(0)
})

test('a press files only payees in view: five and their button fit a small phone @smoke', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 375, height: 667 })
  await openTheStatement(
    page,
    [
      HEADER,
      line(2, 'Zorblatt Restaurant 0042', '-10.99'),
      line(3, 'Quimby Pizzeria 0042', '-9.99'),
      line(4, 'Plumbus Pharmacy 0042', '-22.40'),
      line(5, 'Gazorp Bistro 0042', '-18.10'),
      line(6, 'Fleeb Hotel 0042', '-54.10'),
      line(7, 'Schleem Gelateria 0042', '-14.25'),
    ].join('\n')
  )
  const likely = page.getByTestId('category-review-likely')
  await expect(likely).toHaveCount(5)
  const file = page.getByTestId('category-review-file-group')
  await expect(file).toHaveText('File 5 payees')
  await file.evaluate((el) => {
    el.scrollIntoView({ block: 'end' })
  })
  await expect(file).toBeInViewport({ ratio: 1 })
  // Not merely inside the window: nothing lies over a payee, the bar at the top included.
  for (const row of await likely.all()) {
    await expect(row).toBeInViewport({ ratio: 1 })
    expect(
      await row.evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect()
        return [top + 2, top + height / 2, top + height - 2].every((y) =>
          el.contains(document.elementFromPoint(left + width / 2, y))
        )
      })
    ).toBe(true)
  }
  // The sixth comes up in a group of its own, and one undo takes the five back.
  await file.click()
  await expect(likely).toHaveCount(1)
  await expect(file).toHaveText('File 1 payee')
  await page.getByTestId('category-review-undo-group').click()
  await expect(likely).toHaveCount(5)
})

test('on a desktop: the panel beside the list, and the keys @smoke', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openTheStatement(page)
  await fits(page)
  const panel = page.getByTestId('category-panel')
  const count = page.getByTestId('category-review-count')
  await expect(panel).toBeVisible()
  const names = page
    .getByTestId('category-review')
    .locator('li button:first-child span:first-child')
  await expect(panel).toContainText((await names.first().textContent())!)

  // The keys act on the payee the list has selected.
  await page.getByTestId('category-review-likely').first().getByRole('button').first().focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(panel).toContainText(/Zorblatt/i)
  await page.keyboard.press('1')
  await expect(page.getByTestId('category-review-done')).toContainText(/Zorblatt/i)
  await expect(count).toHaveText('5 payees, 5 rows')
  await expect(panel).not.toContainText(/Zorblatt/i)

  await page.getByTestId('category-review-go-through').click()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('category-deck-step')).toHaveText('2 of 5')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('category-deck')).toHaveCount(0)
  await expect(count).toHaveText('5 payees, 5 rows')
})

test('in setup: the first statement is rows to sort, and Escape in Go through stays in setup @smoke', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
  await page.getByTestId('onboarding-next').click()
  await expect(page.getByTestId('onboarding-step-about')).toBeVisible()
  await page.getByTestId('onboarding-next').click()
  await page.getByTestId('onboarding-account-skip').click()
  await page.getByTestId('onboarding-import-input').setInputFiles({
    name: 'statement-2026-11.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(STATEMENT),
  })
  await expect(page.getByTestId('category-review-title')).toHaveText('6 payees to sort', {
    timeout: 20_000,
  })
  await fits(page)
  await page.getByTestId('category-review-file-group').click()
  await page.getByTestId('category-review-go-through').click()
  await expect(page.getByTestId('category-deck')).toBeInViewport()
  await page.getByTestId('category-deck-option').filter({ hasText: 'Eating out' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('category-deck')).toHaveCount(0)
  await expect(page.getByTestId('confirm-accept')).toHaveCount(0)
  await expect(page.getByTestId('category-review-title')).toHaveText('3 payees to sort')
  await expect(page.getByTestId('category-review-count')).toHaveText('4 rows')

  // Setup's own button takes the picks along.
  await page.getByTestId('onboarding-import-selected').click()
  await expect(page.getByTestId('onboarding-step-subscriptions')).toBeVisible({ timeout: 20_000 })
  const open = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const request = indexedDB.open('finance-manager')
        request.onsuccess = () => {
          const db = request.result
          const all = db.transaction('transactions').objectStore('transactions').getAll()
          all.onsuccess = () => {
            db.close()
            resolve((all.result as { category_id?: number }[]).filter((t) => !t.category_id).length)
          }
        }
      })
  )
  expect(open).toBe(4)
})
