/**
 * A bank line joins the payment the person added (shared/joinedLines.ts): the statement's
 * summary names the pairs, each with Same payment and Two payments, the import counts them, and
 * the transaction's details show the line with Separate. Local-first, on a phone and a desktop,
 * with a statement of made-up shops and rows the person typed in the browser's store.
 *
 * With JOIN_SHOTS set to a folder, the last test photographs every screen the change touches, in
 * both themes, at 390 and 1280 px, for the before and after pictures.
 */
import { expect, test } from '@playwright/test'
import { atRest, gotoServerlessZeroState } from './test-helpers'
import type { Page } from '@playwright/test'

const HEADER =
  'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance'
const line = (day: number, description: string, amount: string) => {
  const at = `2026-11-${String(day).padStart(2, '0')} 09:00:00`
  return `CARD_PAYMENT,Current,${at},${at},${description},${amount},0.00,EUR,COMPLETED,0.00`
}
const STATEMENT = [
  HEADER,
  line(4, 'CINESTAR 0042', '-12.00'),
  line(6, 'LJEKARNA 7', '-8.50'),
  line(2, 'Zorblatt Bakery', '-4.20'),
  line(9, 'Quimby Hardware', '-31.00'),
  line(10, 'Gazorp Lending Library', '-7.50'),
].join('\n')

/**
 * The account, the categories, the rows the person typed (Kino s Anom, Ljekarna, rolls under
 * Example Lunch) and earlier bakery rows under Example Bread: the bakery line would be filed
 * elsewhere than the rolls and shares no word with them, so it asks.
 */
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
          const names = ['Example Fun', 'Example Health', 'Example Bread', 'Example Lunch']
          names.forEach((name, i) =>
            tx
              .objectStore('categories')
              .add({ id: 901 + i, name, type: 'expense', color: '#22C55E', profile_id: profile })
          )
          const typed = (description: string, amount: number, date: string, category: number) =>
            tx.objectStore('transactions').add({
              profile_id: profile,
              type: 'expense',
              description,
              amount,
              currency: 'EUR',
              date,
              category_id: category,
              account_id: 901,
              notes: '',
            })
          typed('Kino s Anom', 12, '2026-11-03', 901)
          typed('Ljekarna', 8.5, '2026-11-05', 902)
          typed('Rolls with Iva', 4.2, '2026-11-02', 904)
          for (let i = 0; i < 4; i++) typed('Zorblatt Bakery', 5 + i, `2026-10-0${i + 1}`, 903)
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

async function openTheStatement(page: Page): Promise<void> {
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
    buffer: Buffer.from(STATEMENT),
  })
  await expect(page.getByTestId('bank-file-row')).toBeVisible()
  await page.getByTestId('bank-target-account').selectOption('Example Current')
  await page.getByTestId('bank-process-btn').click()
  await expect(page.getByTestId('import-bank-summary')).toBeVisible({ timeout: 20_000 })
}

/** Nothing on the page runs past the screen's side. */
async function fits(page: Page): Promise<void> {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  ).toBeLessThanOrEqual(0)
}

const pairs = (page: Page) => page.getByTestId('import-join-pair')

for (const width of [390, 1280]) {
  test(`at ${width} px: the pairs, their choice, the import and Separate`, async ({ page }) => {
    test.setTimeout(150_000)
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await openTheStatement(page)
    await fits(page)

    // What the import will do, in one sentence, and the pairs themselves.
    const summary = page.getByTestId('import-summary-joins')
    await expect(summary).toHaveText(
      '2 entries join payments you added (Kino s Anom, Ljekarna). 1 more may be one too.'
    )
    await expect(pairs(page)).toHaveCount(3)
    const kino = pairs(page).filter({ hasText: 'CINESTAR 0042' })
    await expect(kino).toContainText('Kino s Anom')
    await expect(kino).toContainText('Example Fun')
    const same = kino.getByRole('button', { name: 'Same payment' })
    const two = kino.getByRole('button', { name: 'Two payments' })
    await expect(same).toHaveAttribute('aria-pressed', 'true')
    for (const choice of [same, two]) {
      expect((await choice.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
    const bakery = pairs(page).filter({ hasText: 'Zorblatt Bakery' })
    await expect(bakery.getByRole('button', { name: 'Two payments' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    // The two that join are not new rows.
    await expect(page.getByTestId('import-summary-import')).toHaveText('Import 3 new rows', {
      timeout: 20_000,
    })

    // One control turns them all; turned back, the import counts as before.
    const all = page.getByTestId('import-join-all')
    await all.click()
    await expect(page.getByTestId('import-summary-import')).toHaveText('Import 2 new rows', {
      timeout: 20_000,
    })
    await all.click()
    await expect(page.getByTestId('import-summary-import')).toHaveText('Import 5 new rows', {
      timeout: 20_000,
    })
    await bakery.getByRole('button', { name: 'Two payments' }).click()
    await kino.getByRole('button', { name: 'Same payment' }).click()
    await pairs(page)
      .filter({ hasText: 'LJEKARNA 7' })
      .getByRole('button', { name: 'Same payment' })
      .click()
    await expect(page.getByTestId('import-summary-import')).toHaveText('Import 3 new rows', {
      timeout: 20_000,
    })
    await fits(page)

    await page.getByTestId('import-summary-import').click()
    await expect(page.getByTestId('import-result')).toHaveText('3 added, 2 joined.', {
      timeout: 20_000,
    })

    // The details show the bank line, and Separate gives it a row of its own.
    await page.evaluate(() => {
      window.location.hash = 'transactions?period=2026-11'
    })
    await page.getByText('Kino s Anom', { exact: true }).filter({ visible: true }).first().click()
    const held = page.getByTestId('tx-joined-line')
    await expect(held).toHaveText(/Bank line: CINESTAR 0042, 4\sNov/)
    const separate = page.getByTestId('tx-separate-btn')
    // A fingertip: its face is lower, and the room round it takes the press as well.
    await atRest(page)
    const reach = await separate.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const x = box.left + box.width / 2
      let taken = 0
      for (let y = Math.ceil(box.top) - 12; y < box.bottom + 12; y += 1)
        if (el.contains(document.elementFromPoint(x, y))) taken += 1
      return taken
    })
    expect(reach).toBeGreaterThanOrEqual(44)
    await separate.click()
    await page.getByTestId('confirm-accept').click()
    await expect(
      page.getByText('CINESTAR 0042', { exact: true }).filter({ visible: true }).first()
    ).toBeVisible({ timeout: 20_000 })
  })
}

test('pictures of every screen the join touches', async ({ browser }) => {
  const dir = process.env.JOIN_SHOTS
  test.skip(!dir, 'JOIN_SHOTS names the folder the pictures go to')
  test.setTimeout(600_000)
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [390, 1280]) {
      const tag = `${width}-${theme}`
      const context = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 900 },
      })
      const page = await context.newPage()
      const shot = async (name: string) => {
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${dir}/${name}-${tag}.png`, fullPage: true })
      }
      await page.addInitScript((t) => {
        localStorage.setItem('finance-theme', t)
      }, theme)
      await openTheStatement(page)
      await page.waitForTimeout(1500)
      await shot('summary')
      await page.getByTestId('import-summary-columns').click()
      await page.getByTestId('import-continue-preview').click()
      await expect(page.getByTestId('import-preview-total')).toBeVisible({ timeout: 20_000 })
      await page.waitForTimeout(1500)
      await shot('preview')
      await page.getByTestId('import-execute').click()
      await expect(page.getByTestId('import-result')).toBeVisible({ timeout: 20_000 })
      await shot('result')
      const log = page.getByTestId('import-log').first()
      await log.locator('summary').click()
      await log.scrollIntoViewIfNeeded()
      await shot('recent')
      await page.evaluate(() => {
        window.location.hash = 'transactions?period=2026-11'
      })
      await page.getByText('Kino s Anom', { exact: true }).filter({ visible: true }).first().click()
      await page.waitForTimeout(800)
      await shot('details')
      await context.close()
    }
  }
})
