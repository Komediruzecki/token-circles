/**
 * Net worth with loans and a home on the Dashboard (shared/netWorth.ts): the line under the
 * figure's change, the question about loans saved before loans counted, and the lists behind the
 * figure. Local-first, each case in a workspace of its own. Invented names and amounts.
 *
 * With NW_SHOTS set to a folder, each case is also photographed at 390, 320 and 1280 px in both
 * themes; NW_BEFORE=1 takes the same pictures of an older build and checks nothing.
 */
import { expect, test } from '@playwright/test'
import { aSpaceOnly, go } from './circles-fixture'
import { viaApp } from './form-errors-helpers'
import type { Page } from '@playwright/test'

const SHOTS = process.env.NW_SHOTS
const BEFORE = process.env.NW_BEFORE === '1'

type Case = 'none' | 'unanswered' | 'counted' | 'home' | 'negative'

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

async function seed(page: Page, which: Case): Promise<void> {
  await viaApp(page, 'POST', '/api/accounts', {
    name: 'Sample Current',
    type: 'giro',
    starting_balance: 45756.4,
  })
  if (which === 'none') return
  const car = (
    await viaApp<{ id: number }>(page, 'POST', '/api/loans', owing('Sample Car Loan', 2333.73))
  ).id
  if (which === 'counted') return
  let homeId: number | null = null
  if (which === 'home') {
    homeId = (
      await viaApp<{ id: number }>(page, 'POST', '/api/accounts', {
        name: 'Sample Home',
        type: 'property',
        balance: 230000,
        starting_date: '2020-01-01',
      })
    ).id
  }
  const home = (
    await viaApp<{ id: number }>(
      page,
      'POST',
      '/api/loans',
      owing('Sample Home Loan', 170009.75, homeId ? { property_account_id: homeId } : {})
    )
  ).id
  if (which === 'unanswered') {
    for (const id of [car, home])
      await viaApp(page, 'PUT', `/api/loans/${id}`, { in_net_worth: null })
  }
}

async function openDashboard(page: Page): Promise<void> {
  // A fresh read of everything the seed wrote: setup leaves the Dashboard open behind it.
  await go(page, 'dashboard')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('dashboard-metric-networth-value')).toBeVisible({ timeout: 30_000 })
  await page.waitForLoadState('networkidle')
}

async function inTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate((t) => {
    localStorage.setItem('finance-theme', t)
  }, theme)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme, { timeout: 30_000 })
  await expect(page.getByTestId('dashboard-metric-networth-value')).toBeVisible({ timeout: 30_000 })
  await page.waitForLoadState('networkidle')
}

/** Every picture of one case: three widths, two themes, and the drawer on a phone. */
async function photograph(page: Page, which: Case): Promise<void> {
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
      await page.screenshot({ path: `${SHOTS}/${which}-${width}-${theme}-${side}.png` })
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await inTheme(page, 'light')
  await page.getByTestId('dashboard-trace-networth').click()
  await expect(page.getByTestId('trace-drawer')).toBeVisible()
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}/${which}-drawer-390-light-${side}.png` })
  await page.getByTestId('trace-drawer-close').click()
}

/** The heights of the Income, Expenses and Kept rows, in px. */
async function otherRows(page: Page): Promise<number[]> {
  const heights: number[] = []
  for (const id of [
    'dashboard-metric-income',
    'dashboard-metric-expenses',
    'dashboard-metric-balance',
  ]) {
    const box = await page.getByTestId(id).boundingBox()
    heights.push(Math.round((box?.height ?? 0) * 10) / 10)
  }
  return heights
}

/** The width of the page beyond the window, in px: 0 when nothing scrolls sideways. */
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

test.describe('net worth with loans and a home on the Dashboard', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await aSpaceOnly(page)
  })

  test('a figure that is money alone says nothing more and asks nothing', async ({ page }) => {
    await seed(page, 'none')
    await openDashboard(page)
    if (!BEFORE) {
      await expect(page.getByTestId('dashboard-metric-networth-value')).toHaveText('€45,756.40')
      await expect(page.getByTestId('summary-networth-parts')).toHaveCount(0)
      await expect(page.getByTestId('net-worth-ask')).toHaveCount(0)
    }
    await photograph(page, 'none')
  })

  test('loans not answered yet are asked about once, with what each owes', async ({ page }) => {
    await seed(page, 'unanswered')
    await openDashboard(page)
    if (!BEFORE) {
      await expect(page.getByTestId('dashboard-metric-networth-value')).toHaveText('€45,756.40')
      await expect(page.getByTestId('summary-networth-parts')).toHaveText(
        'Loans of €172,343 not counted'
      )
      const ask = page.getByTestId('net-worth-ask')
      await expect(ask).toContainText('Count your loans in net worth?')
      await expect(page.getByTestId('net-worth-ask-loan')).toHaveText([
        /Sample Home Loan\s*−€170,010/,
        /Sample Car Loan\s*−€2,334/,
      ])
      // One hand on a phone, the smallest first.
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 700 })
        expect(await sideways(page)).toBe(0)
        for (const id of ['net-worth-ask-close', 'net-worth-ask-count']) {
          const box = await page.getByTestId(id).boundingBox()
          expect(box!.height, id).toBeGreaterThanOrEqual(44)
          expect(box!.width, id).toBeGreaterThanOrEqual(44)
        }
      }
      await page.setViewportSize({ width: 390, height: 844 })
    }
    await photograph(page, 'unanswered')
    if (!BEFORE) {
      // Closed, it stays closed; the line asks again.
      await page.getByTestId('net-worth-ask-close').click()
      await expect(page.getByTestId('net-worth-ask')).toHaveCount(0)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await openDashboard(page)
      await expect(page.getByTestId('net-worth-ask')).toHaveCount(0)
      await page.getByTestId('summary-networth-parts').click()
      await page.getByTestId('net-worth-ask-count').click()
      await expect(page.getByTestId('net-worth-ask')).toHaveCount(0)
      await expect(page.getByTestId('dashboard-metric-networth-value')).toHaveText('-€126,587.08')
      await expect(page.getByTestId('summary-networth-parts')).toHaveText('Loans −€172,343')
    }
  })

  test('a counted loan is said under the figure', async ({ page }) => {
    await seed(page, 'counted')
    await openDashboard(page)
    if (!BEFORE) {
      await expect(page.getByTestId('dashboard-metric-networth-value')).toHaveText('€43,422.67')
      await expect(page.getByTestId('summary-networth-parts')).toHaveText('Loans −€2,334')
      await expect(page.getByTestId('net-worth-ask')).toHaveCount(0)
    }
    await photograph(page, 'counted')
  })

  test('a home and its loan: the line, the drawer, and the other rows keep their height', async ({
    page,
  }) => {
    await seed(page, 'home')
    await openDashboard(page)
    if (!BEFORE) {
      await expect(page.getByTestId('dashboard-metric-networth-value')).toHaveText('€103,412.92')
      await expect(page.getByTestId('summary-networth-parts')).toHaveText(
        'Property €230,000 · Loans −€172,343'
      )
      // One line, on the figure's right edge.
      const parts = await page.getByTestId('summary-networth-parts').boundingBox()
      const figure = await page.getByTestId('dashboard-metric-networth-value').boundingBox()
      expect(parts!.height).toBeLessThanOrEqual(17)
      expect(Math.abs(parts!.x + parts!.width - (figure!.x + figure!.width))).toBeLessThan(1)
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 })
        expect(await sideways(page)).toBe(0)
      }
      await page.setViewportSize({ width: 390, height: 844 })
      await page.getByTestId('dashboard-trace-networth').click()
      await expect(page.getByTestId('trace-drawer-title')).toHaveText('Net worth')
      // The total, and under it the three sums that add up to it.
      await expect(page.getByTestId('trace-drawer-total')).toHaveText('€103,412.92')
      await expect(page.getByTestId('trace-drawer-group-property')).toContainText(
        '€59,990.25 of it yours'
      )
      await expect(page.getByTestId('trace-drawer-group-loans')).toContainText('−€172,343.48')
      await page.getByTestId('trace-drawer-close').click()
    }
    await photograph(page, 'home')
    if (!BEFORE) {
      // The same rows without the line: none of the three below net worth moves.
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 })
        await openDashboard(page)
        const withLine = await otherRows(page)
        const loans = await viaApp<{ id: number }[]>(page, 'GET', '/api/loans')
        const accounts = await viaApp<{ id: number; type: string }[]>(page, 'GET', '/api/accounts')
        const saved = { loans, home: accounts.find((a) => a.type === 'property')! }
        for (const loan of loans)
          await viaApp(page, 'PUT', `/api/loans/${loan.id}`, { in_net_worth: 0 })
        await viaApp(page, 'PUT', `/api/accounts/${saved.home.id}`, { in_net_worth: 0 })
        // Left out on purpose is still said: take the loans away to see the plain figure.
        for (const loan of loans) await viaApp(page, 'DELETE', `/api/loans/${loan.id}`)
        await page.reload({ waitUntil: 'domcontentloaded' })
        await openDashboard(page)
        await expect(page.getByTestId('summary-networth-parts')).toHaveCount(0)
        const without = await otherRows(page)
        if (width < 1024) {
          // On a phone the card's own rows set its height: the line adds 20 px to net worth's row.
          expect(without, `at ${width} px`).toEqual(withLine)
        } else {
          // Beside the hero, the hero sets the row's height and the Summary shares it: the three
          // rows give the line 20 px between them, no more than 5 px each, and stay equal.
          for (let i = 0; i < 3; i++) {
            expect(without[i] - withLine[i], `row ${i} at ${width} px`).toBeLessThanOrEqual(5)
            expect(withLine[i]).toBe(withLine[0])
          }
        }
        // Put them back for the next width.
        await viaApp(page, 'PUT', `/api/accounts/${saved.home.id}`, { in_net_worth: 1 })
        await viaApp(page, 'POST', '/api/loans', owing('Sample Car Loan', 2333.73))
        await viaApp(
          page,
          'POST',
          '/api/loans',
          owing('Sample Home Loan', 170009.75, { property_account_id: saved.home.id })
        )
      }
    }
  })

  test('a negative total reads as one, with what it is made of', async ({ page }) => {
    await seed(page, 'negative')
    await openDashboard(page)
    if (!BEFORE) {
      await expect(page.getByTestId('dashboard-metric-networth-value')).toHaveText('-€126,587.08')
      await expect(page.getByTestId('summary-networth-parts')).toHaveText('Loans −€172,343')
    }
    await photograph(page, 'negative')
  })

  test('the longest line stays clear of the divider at every phone width', async ({ page }) => {
    // A home, its loan counted with it, and a second six-figure loan left out on purpose.
    await seed(page, 'none')
    const home = (
      await viaApp<{ id: number }>(page, 'POST', '/api/accounts', {
        name: 'Sample Home',
        type: 'property',
        balance: 230000,
        starting_date: '2020-01-01',
      })
    ).id
    await viaApp(
      page,
      'POST',
      '/api/loans',
      owing('Sample Home Loan', 170009.75, { property_account_id: home })
    )
    const second = (
      await viaApp<{ id: number }>(page, 'POST', '/api/loans', owing('Sample Second Loan', 105000))
    ).id
    await viaApp(page, 'PUT', `/api/loans/${second}`, { in_net_worth: 0 })
    await openDashboard(page)
    if (BEFORE) return
    await expect(page.getByTestId('summary-networth-parts')).toHaveText(
      'Property €230,000 · Loans −€170,010 · €105,000 not counted'
    )
    for (const theme of ['light', 'dark'] as const) {
      for (const width of [320, 360, 390]) {
        await page.setViewportSize({ width, height: 800 })
        if (SHOTS) await inTheme(page, theme)
        expect(await sideways(page), `${width} px`).toBe(0)
        // Both at one moment: a card that arrives above them moves the two together.
        const { line, row } = await page.getByTestId('dashboard-metric-networth').evaluate((el) => {
          const parts = el.querySelector('[data-test-id="summary-networth-parts"]')!
          const read = ({ y, height }: DOMRect) => ({ y, height })
          return {
            line: read(parts.getBoundingClientRect()),
            row: read(el.getBoundingClientRect()),
          }
        })
        // A piece is never split: "€105,000 not counted" stays on one line.
        const pieces = page.getByTestId('summary-networth-parts').locator('span')
        for (const piece of await pieces.all()) {
          const box = (await piece.boundingBox())!
          expect(box.height, `${width} px`).toBeLessThanOrEqual(17)
        }
        // Inside its own row, above the hairline at the row's foot.
        expect(line.y + line.height, `${width} px`).toBeLessThanOrEqual(row.y + row.height - 4)
        if (SHOTS) {
          await page.screenshot({ path: `${SHOTS}/longest-${width}-${theme}-after.png` })
        }
      }
    }
  })
})
