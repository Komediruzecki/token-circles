/**
 * The Remembered tab on Categories, measured on two phones and a desktop in both themes: the three
 * parts, their lines and controls, Use again, and Add a word's look at earlier rows. Local-first,
 * with invented words, payees and rows in the browser's store. Set REMEMBERED_SHOTS to a folder to
 * keep a screenshot of each size and theme.
 */
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { gotoServerlessZeroState } from './test-helpers'
import type { Page } from '@playwright/test'

const SHOTS = process.env.REMEMBERED_SHOTS ?? ''

/** Three categories, rows at four payees, two words (one a contradiction stopped) and Ask me. */
async function seed(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const profile = Number(localStorage.getItem('currentProfileId') ?? '1')
        const request = indexedDB.open('finance-manager')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(['categories', 'transactions', 'categoryMappings'], 'readwrite')
          const names = ['Example Lunch', 'Example Bread', 'Example Outings With A Long Name']
          names.forEach((name, i) =>
            tx.objectStore('categories').add({
              id: 911 + i,
              name,
              type: 'expense',
              icon: null,
              color: '#225588',
              profile_id: profile,
            })
          )
          const rows: [string, number, string][] = [
            ['KONOBA ZORBLATT 0042 ZAGREB', 911, '2026-11-02'],
            ['KONOBA ZORBLATT 0042 ZAGREB', 911, '2026-11-09'],
            ['KONOBA VINO', 913, '2026-11-12'],
            ['PEKARA PLUMBUS', 912, '2026-11-03'],
            ['MARKET QUIMBY', 912, '2026-11-04'],
            ['MARKET QUIMBY', 912, '2026-11-14'],
            ['BAZAR GAZORP', 912, '2026-11-05'],
            ['BAZAR GAZORP', 913, '2026-11-15'],
          ]
          rows.forEach(([description, category, date], i) =>
            tx.objectStore('transactions').add({
              id: 921 + i,
              profile_id: profile,
              type: 'expense',
              description,
              amount: 10 + i,
              currency: 'EUR',
              date,
              category_id: category,
            })
          )
          const mappings = tx.objectStore('categoryMappings')
          const word = { profile_id: profile, match: 'word', direction: 'expense', action: 'file' }
          mappings.add({
            ...word,
            id: 931,
            pattern: 'konoba',
            category_id: 911,
            confidence: 1,
            use_count: 1,
            stopped_at: '2026-11-12T10:00:00.000Z',
            stopped_by: 'Konoba Vino',
            stopped_category_id: 913,
          })
          mappings.add({ ...word, id: 932, pattern: 'pekara', category_id: 912, confidence: 1 })
          mappings.add({
            ...word,
            id: 933,
            match: 'payee',
            pattern: 'bazar gazorp',
            action: 'ask',
            category_id: null,
            confidence: 1,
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

async function openRemembered(page: Page): Promise<void> {
  await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
  await page.getByTestId('onboarding-skip').click()
  await page.getByTestId('confirm-accept').click()
  await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)
  await seed(page)
  await page.evaluate(() => {
    window.location.hash = 'categories?view=remembered'
  })
  await expect(page.getByTestId('remembered-view')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('remembered-choices')).toBeVisible({ timeout: 30_000 })
}

async function inTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate((t) => {
    localStorage.setItem('finance-theme', t)
    window.location.hash = 'categories?view=remembered'
  }, theme)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme, { timeout: 30_000 })
  await expect(page.getByTestId('remembered-choices')).toBeVisible({ timeout: 30_000 })
}

/** Nothing runs past the screen's side; every control is a fingertip; no text is under 11 px. */
async function measure(page: Page): Promise<void> {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  ).toBeLessThanOrEqual(0)
  const view = page.getByTestId('remembered-view')
  const small = await view.evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('button, select, input')]
      .filter((el) => el.offsetParent !== null)
      .map((el) => {
        const box = el.getBoundingClientRect()
        const target = el.closest('label') ?? el
        const outer = target.getBoundingClientRect()
        return {
          what: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName,
          height: Math.max(box.height, outer.height),
          width: Math.max(box.width, outer.width),
        }
      })
      .filter((one) => one.height < 44 || one.width < 44)
  )
  expect(small).toEqual([])
  const tiny = await view.evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('*')]
      .filter(
        (el) =>
          el.childNodes.length > 0 &&
          [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())
      )
      .map((el) => ({
        text: el.textContent!.trim().slice(0, 30),
        size: parseFloat(getComputedStyle(el).fontSize),
      }))
      .filter((one) => one.size < 11)
  )
  expect(tiny).toEqual([])
}

const SIZES = [
  { name: 'phone-390', width: 390, height: 844 },
  { name: 'phone-360', width: 360, height: 780 },
  { name: 'desktop-1280', width: 1280, height: 900 },
] as const

test('the three parts fit every size in both themes @smoke', async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await openRemembered(page)
  const lines = page.getByTestId('remembered-line')
  await expect(page.getByTestId('remembered-choices').getByTestId('remembered-line')).toHaveCount(3)
  await expect(page.getByTestId('remembered-rows')).toContainText('Market Quimby')
  await expect(lines.filter({ hasText: '“konoba”' })).toContainText(
    'Stopped 12\u00a0Nov: Konoba Vino went to Example Outings With A Long Name'
  )
  await expect(lines.filter({ hasText: 'Bazar Gazorp' })).toContainText('2 rows, 2 categories')
  for (const theme of ['light', 'dark'] as const) {
    // A phone's width before the reload: shrinking a desktop page leaves its menu mid-change.
    await page.setViewportSize({ width: 390, height: 844 })
    await inTheme(page, theme)
    for (const size of SIZES) {
      await page.setViewportSize({ width: size.width, height: size.height })
      await measure(page)
      if (SHOTS) {
        await page.screenshot({
          path: path.join(SHOTS, `remembered-${size.name}-${theme}.png`),
          fullPage: true,
        })
      }
    }
  }
})

test('Use again files a stopped word again, and Add a word shows its earlier rows', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await openRemembered(page)
  const konoba = page.getByTestId('remembered-line').filter({ hasText: '“konoba”' })
  await konoba.getByTestId('remembered-use-again').click()
  await expect(konoba).toContainText('2 rows, last 9\u00a0Nov')
  await expect(konoba.getByTestId('remembered-category')).toHaveValue('911')

  await page.getByTestId('remembered-add').click()
  const dialog = page.getByTestId('remembered-add-dialog')
  await dialog.getByTestId('remembered-word').fill('Market')
  await dialog.getByTestId('remembered-word-category').selectOption({ label: 'Example Lunch' })
  const preview = dialog.getByTestId('remembered-preview')
  await expect(preview).toContainText('Earlier rows under Example Lunch0')
  await expect(preview).toContainText('Elsewhere2')
  await expect(preview).toContainText('Market Quimby')
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  ).toBeLessThanOrEqual(0)
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'remembered-add-phone-390.png') })
  await dialog.getByTestId('remembered-save').click()
  await expect(dialog).toHaveCount(0)
  await expect(
    page
      .getByTestId('remembered-choices')
      .getByTestId('remembered-line')
      .filter({ hasText: '“market”' })
  ).toContainText('No rows yet')
})
