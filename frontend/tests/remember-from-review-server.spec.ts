/**
 * Teaching a word from a sheet's preview, against the Worker: rows the sheet left blank or
 * put under Other, "Every “konoba”" under a payee just filed, the sheet's Other row it files at
 * once, a change of mind, one Next time choice at a time and Ask me for a payee of two categories,
 * "Always" on a payee whose earlier rows were all under another category, Move from Other, the
 * import, the card's two Undos, and the next import filing by the word and by Always. A profile of its own with made-up rows,
 * the sheet's rows pasted.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE, firstProfileId } from './test-helpers'
import type { APIRequestContext, Page } from '@playwright/test'

const HEAD = 'Date,Description,Amount,Category,Means of Payment'
const sheetRow = (day: number, description: string, amount: string, category = '') =>
  `2026-11-${String(day).padStart(2, '0')},${description},${amount},${category},Example Current`

/** A profile of its own: an account, four categories and the earlier rows, through the API. */
async function seed(api: APIRequestContext): Promise<number> {
  const home = await firstProfileId({ request: api })
  const made = await api.post(`${E2E_BASE}/api/profiles`, {
    headers: { 'X-Profile-Id': String(home) },
    data: { name: `Teach Probe ${Date.now().toString(36)}` },
  })
  expect(made.ok()).toBeTruthy()
  const pid = ((await made.json()) as { id: number }).id
  const headers = { 'X-Profile-Id': String(pid) }
  const post = async (path: string, data: unknown) => {
    const res = await api.post(`${E2E_BASE}${path}`, { headers, data })
    expect(res.ok(), `${path}: ${res.status()} ${await res.text()}`).toBeTruthy()
    return res.json()
  }
  await post('/api/accounts', {
    name: 'Example Current',
    type: 'giro',
    currency: 'EUR',
    starting_balance: 500,
  })
  for (const name of ['Example Lunch', 'Example Bread', 'Example Home', 'Other']) {
    await post('/api/categories', { name, type: 'expense', color: '#3366aa', icon: 'tag' })
  }
  const earlier: [string, string][] = [
    ['Konoba Zorblatt', 'Example Lunch'],
    ['Konoba Zorblatt', 'Example Lunch'],
    ['Konoba Mlin', 'Example Lunch'],
    ['Konoba Mlin', 'Example Lunch'],
    ['Konoba More', 'Example Lunch'],
    ['Konoba More', 'Example Lunch'],
    ['Konoba Quimby', 'Other'],
    ['Konoba Gazorp', 'Other'],
    ['Bazar Gazorp', 'Example Bread'],
    ['Bazar Gazorp', 'Example Home'],
    ['Fresh Zorbmarket', 'Example Home'],
    ['Fresh Zorbmarket', 'Example Home'],
    ['Fresh Zorbmarket', 'Example Home'],
  ]
  await post('/api/import/execute', {
    rows: earlier.map(([description, category], i) => [
      `2026-10-${String(i + 1).padStart(2, '0')}`,
      description,
      `-${String(6 + i)}.00`,
      category,
      'Example Current',
    ]),
    mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4 },
    defaultCurrency: 'EUR',
    source: { kind: 'google_sheet', ref: 'earlier' },
  })
  return pid
}

/**
 * The sheet's rows, pasted: the Worker reads a real Google Sheet itself, where no route can answer
 * for it, and a pasted sheet is planned the same way.
 */
async function readSheet(page: Page, csv: string): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = 'import'
  })
  await expect(page.getByTestId('import-header')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('import-tab-paste-csv').click()
  await page.getByTestId('import-paste-textarea').fill(csv)
  await page.getByTestId('import-paste-parse').click()
  await page.getByTestId('import-continue-mapping').click()
  await page.getByTestId('import-continue-preview').click({ timeout: 20_000 })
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

test('a word taught on a sheet’s preview against the Worker, its card and the next import', async ({
  page,
}) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 390, height: 844 })
  const pid = await seed(page.request)
  const first = [
    HEAD,
    sheetRow(2, 'Konoba Plava', '-14.20'),
    sheetRow(3, 'Konoba Sunce', '-9.80', 'Other'),
    sheetRow(4, 'Bazar Gazorp', '-20.00'),
    sheetRow(5, 'Fresh Zorbmarket', '-22.00'),
  ].join('\n')
  await page.addInitScript(
    ({ pid }) => {
      localStorage.setItem('finance_storage_mode', 'self-hosted')
      localStorage.setItem('currentProfileId', String(pid))
      sessionStorage.removeItem('tc:tab-profile')
      localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
    },
    { pid }
  )
  await page.goto(`${E2E_BASE}/#import`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await readSheet(page, first)

  // The sheet's Other row keeps its word until something else is picked.
  await expect(open(page, 'Konoba Sunce')).toContainText('Other on the sheet')
  await (await sheetOf(page, 'Konoba Plava')).getByRole('button', { name: 'Example Lunch' }).click()
  const every = done(page, 'Konoba Plava').getByTestId('category-review-every')
  await expect(every).toHaveText('Every “konoba”6 of 6 earlier rows')
  await every.click()
  await expect(done(page, 'Konoba Sunce').getByTestId('category-review-by-word')).toHaveText(
    'By “konoba”'
  )
  // A change of mind on the payee it was taught on: the word follows, and the Other row with it.
  await (await sheetOf(page, 'Konoba Plava')).getByRole('button', { name: 'Example Home' }).click()
  await expect(done(page, 'Konoba Sunce')).toContainText('Example Home')
  let sheet = await sheetOf(page, 'Konoba Plava')
  await sheet.getByRole('button', { name: 'Example Lunch' }).click()
  sheet = await sheetOf(page, 'Konoba Plava')
  await sheet.getByTestId('category-next-move').click()
  await expect(sheet.getByTestId('category-next-move')).toHaveAttribute('aria-checked', 'true')
  await sheet.getByTestId('category-panel-close').click()

  // A payee of two categories: no chip, and the panel's Next time is one choice. Ask me, here.
  sheet = await sheetOf(page, 'Bazar Gazorp')
  await sheet.getByRole('button', { name: 'Example Home' }).click()
  await expect(done(page, 'Bazar Gazorp').getByTestId('category-review-always')).toHaveCount(0)
  sheet = await sheetOf(page, 'Bazar Gazorp')
  const nextAlways = sheet.getByTestId('category-next-always')
  const nextAsk = sheet.getByTestId('category-next-ask')
  await expect(nextAlways).toHaveText('Always Example Home2 earlier rows in 2 categories')
  await nextAlways.click()
  await nextAsk.click()
  await expect(nextAlways).toHaveAttribute('aria-pressed', 'false')
  await expect(nextAsk).toHaveAttribute('aria-pressed', 'true')
  await nextAsk.click()
  await expect(nextAsk).toHaveAttribute('aria-pressed', 'false')
  await nextAsk.click()
  await expect(nextAsk).toHaveAttribute('aria-pressed', 'true')
  await sheet.getByTestId('category-panel-close').click()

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
  await pressed.getByTestId('category-review-always-on-undo').click()
  await always.click()
  await expect(pressed).toContainText('Always Example Bread')

  await page.getByTestId('category-review-import').click()
  const moved = page.getByTestId('import-after-moved')
  await expect(moved).toContainText('Moved 2 rows from Other', { timeout: 20_000 })
  const remembered = page.getByTestId('import-after-remembered')
  await expect(remembered).toContainText('Remembered “konoba”, Bazar Gazorp and 1 more')
  await moved.getByTestId('import-after-moved-undo').click()
  await expect(moved).toContainText('2 rows back under Other')
  await remembered.getByTestId('import-after-remembered-undo').click()
  await expect(remembered).toContainText('Forgot “konoba”, Bazar Gazorp and 1 more')

  // Taught again on the next read of the sheet with Always on the shop, and the read after files
  // by both.
  await readSheet(
    page,
    [
      HEAD,
      sheetRow(12, 'Konoba Zvijezda', '-8.00'),
      sheetRow(13, 'Fresh Zorbmarket', '-19.00'),
    ].join('\n')
  )
  let shop = await sheetOf(page, 'Fresh Zorbmarket')
  await shop.getByRole('button', { name: 'Example Bread' }).click()
  shop = await sheetOf(page, 'Fresh Zorbmarket')
  await shop.getByTestId('category-next-always').click()
  await shop.getByTestId('category-panel-close').click()
  await (
    await sheetOf(page, 'Konoba Zvijezda')
  )
    .getByRole('button', { name: 'Example Lunch' })
    .click()
  await done(page, 'Konoba Zvijezda').getByTestId('category-review-every').click()
  await page.getByTestId('category-review-import').click()
  await expect(page.getByTestId('import-after-remembered')).toContainText(
    'Remembered “konoba” and Fresh Zorbmarket',
    { timeout: 20_000 }
  )
  await readSheet(
    page,
    [HEAD, sheetRow(14, 'Konoba Lipa', '-6.40'), sheetRow(15, 'Fresh Zorbmarket', '-21.00')].join(
      '\n'
    )
  )
  await page.getByTestId('category-review-filed-toggle').click()
  await expect(filed(page, 'Konoba Lipa')).toContainText('Your word “konoba”')
  await expect(filed(page, 'Fresh Zorbmarket')).toContainText('Your choice for this payee')

  // The profile goes, and everything in it.
  const home = await firstProfileId(page)
  await page.request.delete(`${E2E_BASE}/api/profiles/${String(pid)}`, {
    headers: { 'X-Profile-Id': String(home) },
  })
})
