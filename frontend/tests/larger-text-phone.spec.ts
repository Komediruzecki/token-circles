/**
 * WCAG 1.4.4 on a phone: the text twice as large (Safari's aA menu scales the text, not the layout)
 * and nothing lost. Every page of the example household at 390 px, three dialogs and a toast with
 * an action, as a guest: no figure cut by an ellipsis or a box, nothing off the right edge outside
 * a box that scrolls, a tab's words inside its pill, nothing drawn over the words (larger-text.ts
 * says how each is measured).
 * The same pages at 820 and 1024 px, where a tablet draws the computer's layout: no figure cut.
 * And at the usual size, what the strips' new rule asks of a name of any length.
 */
import { expect, test } from '@playwright/test'
import { openPage } from './fingertips'
import { setTextSize, textLost, wordsCovered } from './larger-text'
import { E2E_BASE, openPageAdd, openQuickEntry } from './test-helpers'
import type { Page } from '@playwright/test'

const PHONE = { width: 390, height: 844 }

/**
 * Let off: two one-line names that end in an ellipsis by design, where letting them wrap would
 * change long ones at 100%.
 * - An account's last entry under its name, cut at 100% on a 360 px phone already (the entry
 *   itself is on Transactions).
 * - A ranked bar's name, which on Portfolio carries the holding's share of the portfolio.
 */
const EXEMPT = ['[data-test-id="account-last-entry"]', '[data-test-id="ranked-name"]']

/** The pages in four walks, so the walks run side by side. */
const WALKS: Record<string, string[]> = {
  'Dashboard, Transactions, Accounts, Budgets, Goals, Bills': [
    'dashboard',
    'transactions',
    'accounts',
    'budgets',
    'goals',
    'bills',
  ],
  'Categories, Analytics, Loans, Car costs, Gross to Net, Rent or buy': [
    'categories',
    'analytics',
    'loans',
    'carCosts',
    'grossNet',
    'rentBuy',
  ],
  'Compound, Emergency fund, Retirement, Portfolio, People, Counterparties, Progress': [
    'compound',
    'emergency',
    'retirement',
    'portfolio',
    'people',
    'counterparties',
    'progress',
  ],
  'Import, Tags, Household, Settings': [
    'import',
    'tags',
    'household',
    'settings?tab=general',
    'settings?tab=data',
    'settings?tab=about',
  ],
}

/** A guest in the example household, the text at `size` percent, on a fixed day. */
async function openExample(page: Page, route = 'dashboard', size = 200) {
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00'))
  await page.addInitScript(() => {
    localStorage.setItem('finance_storage_mode', 'serverless')
    localStorage.setItem('finance_onboarding:local', 'skipped')
  })
  await setTextSize(page, size)
  await page.goto(`${E2E_BASE}/?demo=high#${route}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('orbit-add-btn')).toBeVisible({ timeout: 60_000 })
}

/** Until the page's length holds still for half a second: nothing is still arriving. */
async function settle(page: Page) {
  let last = -1
  await expect
    .poll(
      async () => {
        const height = await page.evaluate(() => document.documentElement.scrollHeight)
        const still = height === last
        last = height
        return still
      },
      { intervals: [500], timeout: 15_000 }
    )
    .toBe(true)
}

/**
 * Every page in its walk, the text at 200%: what it loses, by page. With `figuresOnly`, the figures
 * alone: no figure cut by an ellipsis, a box or the screen's edge.
 */
function walkEveryPage(figuresOnly = false) {
  for (const [walk, routes] of Object.entries(WALKS)) {
    const what = figuresOnly
      ? 'no figure cut'
      : 'no figure cut, nothing off the edge, no words under others'
    test(`${walk}: ${what}`, async ({ page }) => {
      test.setTimeout(120_000)
      await openExample(page, routes[0])
      const lost: Record<string, string[]> = {}
      for (const route of routes) {
        await page.evaluate((r) => {
          location.hash = r
        }, route)
        await expect(page.locator('main')).toBeVisible({ timeout: 30_000 })
        // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- the page swap starts on the next frame; settle() then waits for its rows
        await page.waitForTimeout(500)
        await settle(page)
        const problems = figuresOnly
          ? await textLost(page, 'main', EXEMPT, true)
          : [...(await textLost(page, 'main', EXEMPT)), ...(await wordsCovered(page, 'main'))]
        if (problems.length) lost[route] = problems
      }
      expect(lost).toEqual({})
    })
  }
}

/** At the usual size, a name of the person's own in a figures strip, as long as they like. */
test('a long goal name wraps inside its half of the strip', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
    storageState: { cookies: [], origins: [] },
  })
  const page = await context.newPage()
  await openExample(page, 'goals', 100)
  const strip = page.getByTestId('goals-kpi-strip')
  const name = page.getByTestId('goals-reached-name')
  await expect(name).toBeVisible({ timeout: 30_000 })
  const half = (await strip.boundingBox())!.width / 2
  // The layout reads only the text: a longer one stands for a goal named that way.
  await name.evaluate((el) => {
    el.textContent = 'Family trip to Japan, Korea and Taiwan in the spring of 2028 complete'
  })
  const cell = (await name.locator('xpath=..').boundingBox())!
  expect(Math.abs(cell.width - half)).toBeLessThanOrEqual(2)
  expect(await name.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await context.close()
})

/**
 * At the usual size, on a computer's layout: a seven-digit total in a four-across strip. The cell at
 * the row's end gives up the pixels its neighbour needs, so the strip keeps one row and every figure
 * whole (before the strips flowed, the total ended in an ellipsis instead).
 */
test('a seven-digit total keeps Transactions four across at 900 px', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 900, height: 900 },
    storageState: { cookies: [], origins: [] },
  })
  const page = await context.newPage()
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00'))
  await page.addInitScript(() => {
    localStorage.setItem('finance_storage_mode', 'serverless')
    localStorage.setItem('finance_onboarding:local', 'skipped')
  })
  await page.goto(`${E2E_BASE}/?demo=mid#transactions?period=all`, {
    waitUntil: 'domcontentloaded',
  })
  const income = page.getByTestId('tx-kpi-income')
  await expect(income).toContainText(/\d{1,3},\d{3},\d{3}/, { timeout: 60_000 })
  const cells = await income.locator('xpath=..').evaluate((grid) =>
    [...grid.children].map((cell) => ({
      top: Math.round(cell.getBoundingClientRect().top),
      cut: [...cell.querySelectorAll('*')].some((el) => el.scrollWidth > el.clientWidth + 1),
    }))
  )
  expect(cells).toHaveLength(4)
  expect(new Set(cells.map((cell) => cell.top)).size).toBe(1)
  expect(cells.filter((cell) => cell.cut)).toEqual([])
  await context.close()
})

test.describe('Text at 200% on a 390 px phone', () => {
  test.use({
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
    storageState: { cookies: [], origins: [] },
  })

  walkEveryPage()

  test('Add account, the bill editor and the quick entry sheet keep their words', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const open = page.locator('[role="dialog"][aria-modal="true"]')
    await openExample(page, 'accounts')
    await openPageAdd(page, 'add-account-btn')
    await expect(open).toHaveCount(1)
    expect(await textLost(page, '[role="dialog"][aria-modal="true"]')).toEqual([])
    await page.keyboard.press('Escape')
    await expect(open).toHaveCount(0)

    await openPage(page, 'bills')
    await openPageAdd(page, 'add-bill-btn')
    await expect(open).toHaveCount(1)
    expect(await textLost(page, '[role="dialog"][aria-modal="true"]')).toEqual([])
    await page.keyboard.press('Escape')
    await expect(open).toHaveCount(0)

    await openPage(page, 'dashboard')
    await openQuickEntry(page)
    expect(await textLost(page, '[role="dialog"][aria-modal="true"]')).toEqual([])
  })

  test('a message with a button: the button goes under the words, not the words into a column', async ({
    page,
  }) => {
    await openExample(page)
    // The longest one there is: what a first run on a long history has earned (core/achievementsStore.ts).
    // The example data announces no badges, so its words are put up here.
    await page.evaluate(async () => {
      const store = (await import('/src/core/toastStore.ts' as string)) as {
        addToast: (message: string, type: string, opts: unknown) => void
      }
      store.addToast('23 badges and 27 prints from your history so far.', 'success', {
        durationMs: 120_000,
        action: { label: 'See my prints', onClick: () => {} },
      })
    })
    const toast = page.getByRole('region', { name: 'Notifications' }).getByRole('status').first()
    await expect(toast).toBeVisible()
    const action = toast.locator('button:not([aria-label="Dismiss notification"])')
    await expect(action).toBeVisible()
    const [words, button, whole] = await Promise.all([
      toast.locator(':scope > span:nth-child(2)').boundingBox(),
      action.boundingBox(),
      toast.boundingBox(),
    ])
    // The words keep most of the toast's width, and the button sits under them.
    expect(words!.width).toBeGreaterThan(whole!.width * 0.6)
    expect(button!.y).toBeGreaterThanOrEqual(words!.y + words!.height - 1)
  })
})

/**
 * From 769 px the app draws the computer's layout, and a tablet scales its text as a phone does:
 * the same pages at 820 and 1024 px wide. A name may end in an ellipsis there, as it does at the
 * usual size; a figure may not.
 */
for (const viewport of [
  { width: 820, height: 1180 },
  { width: 1024, height: 1366 },
]) {
  test.describe(`Text at 200% on a ${viewport.width} px tablet`, () => {
    test.use({
      viewport,
      isMobile: true,
      hasTouch: true,
      storageState: { cookies: [], origins: [] },
    })

    walkEveryPage(true)
  })
}
