/**
 * WCAG 1.4.4 on a phone: the text twice as large (Safari's aA menu scales the text, not the layout)
 * and nothing lost. Every page of the example household at 390 px, three dialogs and a toast with
 * an action, as a guest: no figure cut by an ellipsis or a box, nothing off the right edge outside
 * a box that scrolls, a tab's words inside its pill (larger-text.ts says how each is measured).
 */
import { expect, test } from '@playwright/test'
import { setTextSize, textLost } from './larger-text'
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
const EXEMPT = ['[data-test-id="account-last-entry"]', '[data-test-id="ranked-bar-name"]']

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
  'Compound, Emergency fund, Retirement, Portfolio, People, Progress': [
    'compound',
    'emergency',
    'retirement',
    'portfolio',
    'people',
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

/** A guest in the example household, the text at 200%, on a fixed day. */
async function openExample(page: Page, route = 'dashboard') {
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00'))
  await page.addInitScript(() => {
    localStorage.setItem('finance_storage_mode', 'serverless')
    localStorage.setItem('finance_onboarding:local', 'skipped')
  })
  await setTextSize(page, 200)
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

test.describe('Text at 200% on a 390 px phone', () => {
  test.use({
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
    storageState: { cookies: [], origins: [] },
  })

  for (const [walk, routes] of Object.entries(WALKS)) {
    test(`${walk}: no figure cut, nothing off the edge, tabs keep their words`, async ({
      page,
    }) => {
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
        const problems = await textLost(page, 'main', EXEMPT)
        if (problems.length) lost[route] = problems
      }
      expect(lost).toEqual({})
    })
  }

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

    await page.evaluate(() => {
      location.hash = 'bills'
    })
    await openPageAdd(page, 'add-bill-btn')
    await expect(open).toHaveCount(1)
    expect(await textLost(page, '[role="dialog"][aria-modal="true"]')).toEqual([])
    await page.keyboard.press('Escape')
    await expect(open).toHaveCount(0)

    await page.evaluate(() => {
      location.hash = 'dashboard'
    })
    await openQuickEntry(page)
    expect(await textLost(page, '[role="dialog"][aria-modal="true"]')).toEqual([])
  })

  test('a message with a button: the button goes under the words, not the words into a column', async ({
    page,
  }) => {
    await openExample(page)
    // The example household's first visit says what it has earned, with a button to see it.
    const toast = page.getByRole('region', { name: 'Notifications' }).getByRole('status').first()
    await expect(toast).toBeVisible({ timeout: 30_000 })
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
