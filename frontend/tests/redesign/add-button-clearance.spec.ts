import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import { scrollSidewaysToEnd, sweepUnderAddButton } from './add-button-sweep'
import type { Page } from '@playwright/test'

/**
 * The add button never sits on the page's data (DESIGN.md): the scroll sweep on Bills, Accounts and
 * Transactions with the redesign gate open, in the demo's fullest household, so every list runs
 * past the screen.
 *
 * From 769 px a lane keeps the page clear of the button: nothing under it at any scroll position.
 * A phone has no lane: no control under it at any position, and nothing at all at the end of the
 * scroll; text may pass under it on the way.
 */

const PAGES = [
  { name: 'Bills', route: 'bills', rows: 'recurring-row' },
  {
    name: 'Subscriptions on Bills',
    route: 'bills',
    tab: 'bills-tab-subscriptions',
    rows: 'recurring-row',
  },
  { name: 'Accounts', route: 'accounts', rows: 'account-card' },
  { name: 'Transactions with Recurring open', route: 'transactions', rows: 'recurring-add-row' },
] as const

type Case = (typeof PAGES)[number]

const SMOKE: Record<number, string> = { 1280: 'Accounts', 390: 'Bills' }

/** Open the page in the demo with the gate open, and wait until its rows have stopped arriving. */
async function openPage(page: Page, target: Case) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('tc_redesign', '1')
      localStorage.setItem('finance_onboarding:local', 'skipped')
      // The Recurring list remembers being open under the gate; open it for Transactions.
      localStorage.setItem('recurringListOpen', '1')
    } catch {
      /* a frame without storage */
    }
  })
  await page.goto(`${E2E_BASE}/?demo=high#${target.route}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('orbit-add-btn')).toBeVisible({ timeout: 60000 })
  if ('tab' in target) await page.getByTestId(target.tab).click()
  await expect(page.getByTestId(target.rows).first()).toBeVisible({ timeout: 30000 })
  if (target.route === 'transactions') {
    await expect(page.getByTestId('transactions-row').first()).toBeVisible({ timeout: 30000 })
  }
  // The page's length holds still for half a second: nothing is still arriving.
  let last = -1
  await expect
    .poll(
      async () => {
        const height = await page.evaluate(() => document.documentElement.scrollHeight)
        const still = height === last
        last = height
        return still
      },
      { intervals: [500], timeout: 15000 }
    )
    .toBe(true)
}

const nothingAtTheEnd = { controls: [], texts: [], graphics: [] }

test.describe('the add button never sits on the page data, 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 720 }, storageState: { cookies: [], origins: [] } })

  for (const target of PAGES) {
    const tag = SMOKE[1280] === target.name ? ' @smoke' : ''
    test(`${target.name}: nothing under the button at any scroll position${tag}`, async ({
      page,
    }) => {
      await openPage(page, target)
      const sweep = await sweepUnderAddButton(page)
      expect(sweep.positions, 'the page scrolls').toBeGreaterThan(40)
      expect(sweep.controlHits).toEqual([])
      expect(sweep.textHits).toEqual([])
      expect(sweep.end).toEqual(nothingAtTheEnd)
    })
  }
})

test.describe('the add button never sits on the page data, on a 390 px phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    storageState: { cookies: [], origins: [] },
  })

  for (const target of PAGES) {
    const tag = SMOKE[390] === target.name ? ' @smoke' : ''
    test(`${target.name}: no control under the button at any position, nothing at the end${tag}`, async ({
      page,
    }) => {
      await openPage(page, target)
      const sweep = await sweepUnderAddButton(page)
      expect(sweep.positions, 'the page scrolls').toBeGreaterThan(40)
      expect(sweep.controlHits).toEqual([])
      expect(sweep.end).toEqual(nothingAtTheEnd)
    })
  }

  test('Transactions on a 390 px phone avoids sideways-scrolling tables and stays clear of the button', async ({
    page,
  }) => {
    await openPage(page, PAGES[3])
    expect(
      await scrollSidewaysToEnd(page),
      'redesigned transactions avoids sideways-scrolling tables on 390 px'
    ).toBe(0)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    )
    expect(overflow, 'no horizontal document overflow at 390 px').toBe(true)
    const sweep = await sweepUnderAddButton(page)
    expect(sweep.controlHits).toEqual([])
    expect(sweep.end).toEqual(nothingAtTheEnd)
  })
})
