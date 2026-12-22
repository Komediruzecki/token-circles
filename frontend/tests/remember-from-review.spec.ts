/**
 * Teaching a word from a statement's preview, local-first: "Every “konoba”" under a payee just
 * filed, the other payees it files at once, a change of mind, Move from Other, "Always" on a payee
 * whose earlier rows were all under another category, one Next time choice at a time, the import,
 * the card's two Undos, and the next import filing by the word and by Always. Measured at 390, 360, 768 and 1280 px
 * in both themes. Made-up shops and amounts in the browser's store. Set REMEMBER_SHOTS to a folder
 * to keep a screenshot of each size and theme.
 */
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { paintedContrast } from './painted-contrast'
import { gotoServerlessZeroState } from './test-helpers'
import type { Page } from '@playwright/test'

const SHOTS = process.env.REMEMBER_SHOTS ?? ''

const HEADER =
  'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance'
const line = (day: number, description: string, amount: string) => {
  const at = `2026-11-${String(day).padStart(2, '0')} 09:00:00`
  return `CARD_PAYMENT,Current,${at},${at},${description},${amount},0.00,EUR,COMPLETED,0.00`
}
const statement = (...lines: string[]) => [HEADER, ...lines].join('\n')

/**
 * An account, four categories, six "konoba" rows in three texts under lunch, two under Other, and
 * three of one shop under home.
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
            id: 951,
            name: 'Example Current',
            type: 'giro',
            currency: 'EUR',
            balance: 500,
            starting_balance: 500,
            profile_id: profile,
          })
          const names = ['Example Lunch', 'Example Bread', 'Example Home', 'Other']
          names.forEach((name, i) =>
            tx
              .objectStore('categories')
              .add({ id: 951 + i, name, type: 'expense', profile_id: profile })
          )
          const rows: [string, number][] = [
            ['Konoba Zorblatt', 951],
            ['Konoba Zorblatt', 951],
            ['Konoba Mlin', 951],
            ['Konoba Mlin', 951],
            ['Konoba More', 951],
            ['Konoba More', 951],
            ['Konoba Quimby', 954],
            ['Konoba Gazorp', 954],
            ['Fresh Zorbmarket', 953],
            ['Fresh Zorbmarket', 953],
            ['Fresh Zorbmarket', 953],
          ]
          rows.forEach(([description, category], i) =>
            tx.objectStore('transactions').add({
              profile_id: profile,
              type: 'expense',
              description,
              amount: 6 + i,
              currency: 'EUR',
              date: `2026-10-${String(i + 1).padStart(2, '0')}`,
              category_id: category,
              account_id: 951,
            })
          )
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

async function upload(page: Page, text: string, name: string): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = 'import'
  })
  await expect(page.getByTestId('import-header')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('import-tab-bank-imports').click()
  await page.getByTestId('bank-file-input').setInputFiles({
    name,
    mimeType: 'text/csv',
    buffer: Buffer.from(text),
  })
  await expect(page.getByTestId('bank-file-row')).toBeVisible()
  await page.getByTestId('bank-target-account').selectOption('Example Current')
  await page.getByTestId('bank-process-btn').click()
  await expect(page.getByTestId('category-review')).toBeVisible({ timeout: 20_000 })
}

const open = (page: Page, name: string) =>
  page.getByTestId('category-review-payee').filter({ hasText: name })
const done = (page: Page, name: string) =>
  page.getByTestId('category-review-done').filter({ hasText: name })

const filed = (page: Page, name: string) =>
  page.getByTestId('category-review-filed-payee').filter({ hasText: name })

/** Opens a payee's sheet from its line: open, picked, or in the Filed list. */
async function sheetOf(page: Page, name: string) {
  const row = open(page, name)
  if ((await row.count()) > 0) await row.getByTestId('category-review-all').click()
  else if ((await done(page, name).count()) > 0)
    await done(page, name)
      .getByRole('button', { name: new RegExp(name) })
      .first()
      .click()
  else {
    const fold = page.getByTestId('category-review-filed-toggle')
    if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.click()
    await filed(page, name)
      .getByRole('button', { name: new RegExp(name) })
      .first()
      .click()
  }
  const sheet = page.getByTestId('category-panel')
  await expect(sheet).toContainText(name)
  return sheet
}

/**
 * Nothing runs past the screen's side, no text is under 11 px, and up to a tablet's width every
 * control is a fingertip.
 */
async function measure(page: Page, where: string): Promise<void> {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  ).toBeLessThanOrEqual(0)
  const report = await page.evaluate(
    (selector) => {
      const roots = [...document.querySelectorAll<HTMLElement>(selector)]
      const small: string[] = []
      const tiny: string[] = []
      for (const root of roots) {
        for (const el of root.querySelectorAll<HTMLElement>('button, select, input')) {
          if (el.offsetParent === null) continue
          const box = el.getBoundingClientRect()
          const after = getComputedStyle(el, '::after')
          const reach = after.content !== 'none' && after.position === 'absolute' ? 8 : 0
          // A desktop's pointer: the review's own 36 px rows and chips, as before.
          if (window.innerWidth > 768) continue
          if (box.height + reach < 44 || box.width < 44) {
            small.push(`${(el.textContent ?? '').trim().slice(0, 30)} ${box.width}x${box.height}`)
          }
        }
        for (const el of root.querySelectorAll<HTMLElement>('*')) {
          const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())
          if (own && parseFloat(getComputedStyle(el).fontSize) < 11)
            tiny.push(el.textContent!.trim())
        }
      }
      return { small, tiny }
    },
    [
      '[data-test-id="category-review"]',
      '[data-test-id="category-panel"]',
      // The card's rows this adds; its others are as they were.
      '[data-test-id="import-after-moved"]',
      '[data-test-id="import-after-remembered"]',
      '[data-test-id="import-after-teach-failed"]',
    ].join(', ')
  )
  expect(report, where).toEqual({ small: [], tiny: [] })
}

const SIZES = [
  { name: '390', width: 390, height: 844 },
  { name: '360', width: 360, height: 780 },
  { name: '768', width: 768, height: 1024 },
  { name: '1280', width: 1280, height: 900 },
] as const

async function eachSize(page: Page, theme: string, what: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height })
    await measure(page, `${what} at ${size.name} ${theme}`)
    if (SHOTS) {
      await page.screenshot({
        path: path.join(SHOTS, `remember-${what}-${size.name}-${theme}.png`),
        fullPage: true,
      })
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
}

for (const theme of ['light', 'dark'] as const) {
  test(`a word taught on a statement's preview, its card and the next import, ${theme}`, async ({
    page,
  }) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript((t) => localStorage.setItem('finance-theme', t), theme)
    await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
    await page.getByTestId('onboarding-skip').click()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)
    await seed(page)
    await upload(
      page,
      statement(
        line(2, 'Konoba Plava', '-14.20'),
        line(3, 'Konoba Rent', '-120.00'),
        line(4, 'Konoba Sunce', '-9.80'),
        line(5, 'Quimby Hardware', '-31.00'),
        line(6, 'Fresh Zorbmarket', '-22.00')
      ),
      'statement-2026-11.csv'
    )

    // Filed by hand, the payee offers its word, counted from the earlier rows.
    await (
      await sheetOf(page, 'Konoba Plava')
    )
      .getByRole('button', { name: 'Example Lunch' })
      .click()
    const every = done(page, 'Konoba Plava').getByTestId('category-review-every')
    await expect(every).toHaveText('Every “konoba”6 of 6 earlier rows')
    // Reachable from the keyboard, and pressed with it.
    await every.focus()
    await page.keyboard.press('Enter')
    await expect(
      done(page, 'Konoba Plava').getByTestId('category-review-remembered')
    ).toContainText('“konoba” remembered')
    await expect(page.getByTestId('category-review-said')).toHaveText(
      '“konoba” remembered. 2 more payees filed'
    )
    for (const name of ['Konoba Rent', 'Konoba Sunce']) {
      await expect(done(page, name).getByTestId('category-review-by-word')).toHaveText(
        'By “konoba”'
      )
      await expect(done(page, name)).toContainText('Example Lunch')
    }

    // A change of mind: the rent goes elsewhere and keeps its own pick.
    await (
      await sheetOf(page, 'Konoba Rent')
    )
      .getByRole('button', { name: 'Example Bread' })
      .click()
    await expect(done(page, 'Konoba Rent').getByTestId('category-review-by-word')).toHaveCount(0)
    await expect(done(page, 'Konoba Sunce').getByTestId('category-review-by-word')).toHaveCount(1)

    // The panel counts the word again for another category, and the word follows it.
    let sheet = await sheetOf(page, 'Konoba Plava')
    const word = sheet.getByTestId('category-next-word').first()
    await expect(word).toHaveAttribute('aria-pressed', 'true')
    await expect(word).toContainText('6 earlier rows, 0 elsewhere')
    await sheet.getByRole('button', { name: 'Example Home' }).click()
    await expect(done(page, 'Konoba Sunce')).toContainText('Example Home')
    sheet = await sheetOf(page, 'Konoba Plava')
    // Under home its rows are elsewhere: not listed for home, but still the payee's choice.
    const kept = sheet.getByTestId('category-next-word').filter({ hasText: 'konoba' })
    await expect(kept).toContainText('0 earlier rows, 6 elsewhere')
    await expect(kept).toHaveAttribute('aria-pressed', 'true')
    await expect(sheet.getByTestId('category-next-word').first()).toContainText('“plava”')
    await sheet.getByRole('button', { name: 'Example Lunch' }).click()
    sheet = await sheetOf(page, 'Konoba Plava')
    const move = sheet.getByTestId('category-next-move')
    await expect(move).toHaveText('Move 2 rows from Other')
    await expect(move).toHaveAttribute('aria-checked', 'false')
    await move.click()
    await expect(move).toHaveAttribute('aria-checked', 'true')
    for (const line of await paintedContrast(page, {
      root: '[data-test-id="category-panel"]',
      marks: true,
    }))
      expect(line.ratio, `${theme} panel: ${line.what}`).toBeGreaterThanOrEqual(line.need)
    if (SHOTS) {
      await page.screenshot({ path: path.join(SHOTS, `remember-panel-390-${theme}.png`) })
    }
    await sheet.getByTestId('category-panel-close').click()

    await (
      await sheetOf(page, 'Quimby Hardware')
    )
      .getByRole('button', { name: 'Example Home' })
      .click()

    // Filed by the app under home, as its three earlier rows are; changed, it offers Always.
    await (
      await sheetOf(page, 'Fresh Zorbmarket')
    )
      .getByRole('button', { name: 'Example Bread' })
      .click()
    const always = filed(page, 'Fresh Zorbmarket').getByTestId('category-review-always')
    await expect(always).toHaveText('Always Example Bread3 rows under Example Home')
    await always.click()
    const pressed = filed(page, 'Fresh Zorbmarket').getByTestId('category-review-always-on')
    await expect(pressed).toContainText('Always Example Bread')
    await expect(page.getByTestId('category-review-said')).toHaveText(
      'Fresh Zorbmarket remembered: always Example Bread'
    )
    await pressed.getByTestId('category-review-always-on-undo').click()
    await expect(always).toBeVisible()
    // The panel holds one choice at a time; pressed again, none.
    sheet = await sheetOf(page, 'Fresh Zorbmarket')
    const nextAlways = sheet.getByTestId('category-next-always')
    const nextAsk = sheet.getByTestId('category-next-ask')
    await expect(nextAlways).toContainText('3 rows under Example Home')
    await expect(sheet.getByTestId('category-next-word')).toHaveCount(0)
    const states = async () => [
      await nextAlways.getAttribute('aria-pressed'),
      await nextAsk.getAttribute('aria-pressed'),
    ]
    expect(await states()).toEqual(['false', 'false'])
    await nextAlways.click()
    expect(await states()).toEqual(['true', 'false'])
    await nextAsk.click()
    expect(await states()).toEqual(['false', 'true'])
    // The line keeps it in view once the sheet is shut.
    await sheet.getByTestId('category-panel-close').click()
    const asked = filed(page, 'Fresh Zorbmarket').getByTestId('category-review-ask-on')
    await expect(asked).toContainText('Ask me next time')
    // Under Other there is no category to go to: Ask me alone, still pressed.
    sheet = await sheetOf(page, 'Fresh Zorbmarket')
    await sheet.getByRole('button', { name: 'Other', exact: true }).click()
    await expect(asked).toBeVisible()
    sheet = await sheetOf(page, 'Fresh Zorbmarket')
    await expect(nextAlways).toHaveCount(0)
    await expect(sheet.getByTestId('category-next-word')).toHaveCount(0)
    await expect(nextAsk).toHaveAttribute('aria-pressed', 'true')
    if (SHOTS) {
      await page.screenshot({ path: path.join(SHOTS, `remember-ask-panel-390-${theme}.png`) })
    }
    await sheet.getByRole('button', { name: 'Example Bread' }).click()
    if (SHOTS) {
      await page.screenshot({ path: path.join(SHOTS, `remember-ask-line-390-${theme}.png`) })
    }
    sheet = await sheetOf(page, 'Fresh Zorbmarket')
    expect(await states()).toEqual(['false', 'true'])
    await nextAsk.click()
    expect(await states()).toEqual(['false', 'false'])
    await nextAlways.click()
    expect(await states()).toEqual(['true', 'false'])
    if (SHOTS) {
      await page.screenshot({ path: path.join(SHOTS, `remember-always-panel-390-${theme}.png`) })
    }
    await sheet.getByTestId('category-panel-close').click()
    await expect(pressed).toBeVisible()

    for (const line of await paintedContrast(page, {
      root: '[data-test-id="category-review"]',
      marks: true,
    }))
      expect(line.ratio, `${theme} review: ${line.what}`).toBeGreaterThanOrEqual(line.need)
    await eachSize(page, theme, 'review')

    // The import, and its card: the rows moved and the word remembered, each with Undo.
    await page.getByTestId('category-review-import').click()
    const moved = page.getByTestId('import-after-moved')
    await expect(moved).toContainText('Moved 2 rows from Other', { timeout: 20_000 })
    const remembered = page.getByTestId('import-after-remembered')
    await expect(remembered).toContainText('Remembered “konoba”, Konoba Rent and 1 more')
    await eachSize(page, theme, 'card')
    await moved.getByTestId('import-after-moved-undo').click()
    await expect(moved).toContainText('2 rows back under Other')
    await remembered.getByTestId('import-after-remembered-undo').click()
    await expect(remembered).toContainText('Forgot “konoba”, Konoba Rent and 1 more')

    // Forgotten, the word can be taught again. Konoba Rent is under another category now, so it is
    // not offered under the payee, but the panel has it, with that row counted; the next import
    // files by it. The shop's rows are under two categories now: Always is the panel's alone.
    await upload(
      page,
      statement(line(12, 'Konoba Zvijezda', '-8.00'), line(13, 'Fresh Zorbmarket', '-19.00')),
      'statement-2026-11b.csv'
    )
    let shop = await sheetOf(page, 'Fresh Zorbmarket')
    await shop.getByRole('button', { name: 'Example Bread' }).click()
    await expect(page.getByTestId('category-review-always')).toHaveCount(0)
    shop = await sheetOf(page, 'Fresh Zorbmarket')
    await expect(shop.getByTestId('category-next-always')).toContainText(
      '4 earlier rows in 2 categories'
    )
    await shop.getByTestId('category-next-always').click()
    await shop.getByTestId('category-panel-close').click()
    let panel = await sheetOf(page, 'Konoba Zvijezda')
    await panel.getByRole('button', { name: 'Example Lunch' }).click()
    await expect(done(page, 'Konoba Zvijezda').getByTestId('category-review-every')).toHaveCount(0)
    panel = await sheetOf(page, 'Konoba Zvijezda')
    const konoba = panel.getByTestId('category-next-word').first()
    await expect(konoba).toContainText('earlier rows, 1 elsewhere')
    await konoba.click()
    await expect(konoba).toHaveAttribute('aria-pressed', 'true')
    await panel.getByTestId('category-panel-close').click()
    await page.getByTestId('category-review-import').click()
    await expect(page.getByTestId('import-after-remembered')).toContainText('Remembered “konoba”', {
      timeout: 20_000,
    })
    await expect(page.getByTestId('import-after-remembered')).toContainText(
      'Remembered “konoba” and Fresh Zorbmarket'
    )
    await upload(
      page,
      statement(line(14, 'Konoba Lipa', '-6.40'), line(15, 'Fresh Zorbmarket', '-21.00')),
      'statement-2026-11c.csv'
    )
    await page.getByTestId('category-review-filed-toggle').click()
    await expect(filed(page, 'Konoba Lipa')).toContainText('Your word “konoba”')
    await expect(filed(page, 'Fresh Zorbmarket')).toContainText('Your choice for this payee')
    await expect(filed(page, 'Fresh Zorbmarket')).toContainText('Example Bread')
    // The panel shows what is remembered already, without a press here.
    const last = await sheetOf(page, 'Fresh Zorbmarket')
    await expect(last.getByTestId('category-next-always')).toHaveAttribute('aria-pressed', 'true')
    await last.getByTestId('category-panel-close').click()
  })
}
