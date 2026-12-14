import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import { openGate, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * Lifted global Search and Activity (notifications) across all pages on desktop (> 768 px)
 * and inside the 44 px phone RailStrip (<= 768 px).
 */

async function assertNoAddOverlap(page: Page, panelTestId: string) {
  const overlap = await page.evaluate((id) => {
    const panelEl = document.querySelector(`[data-test-id="${id}"]`)
    const addBtn =
      document.getElementById('orbit-add-btn') ??
      document.querySelector('[data-test-id="quick-add-btn"]')
    if (!panelEl || !addBtn) return false
    const p = panelEl.getBoundingClientRect()
    const a = addBtn.getBoundingClientRect()
    if (a.width === 0 || a.height === 0) return false
    return !(p.right <= a.left || p.left >= a.right || p.bottom <= a.top || p.top >= a.bottom)
  }, panelTestId)
  expect(overlap, `${panelTestId} must not overlap the add button`).toBe(false)
}

test.describe('Global Search and Activity on desktop (1280x720)', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('renders Search and Activity inline on redesigned pages and via fallback on non-redesigned pages, with `/` shortcut @smoke', async ({
    page,
  }) => {
    await openGate(page)

    // Accounts (inline header actions)
    await waitForApp(page, 'accounts', 'accounts-header')
    await expect(page.locator('[data-global-utility="search"]')).toHaveCount(1)
    await expect(page.locator('[data-global-utility="activity"]')).toHaveCount(1)
    await expect(page.getByTestId('global-utility-bar')).toHaveCount(0)

    // Open Search via `/` shortcut
    await page.keyboard.press('/')
    await expect(page.getByTestId('dashboard-panel-search')).toBeVisible()
    await expect(page.getByTestId('dashboard-search-input')).toBeFocused()
    await assertNoAddOverlap(page, 'dashboard-panel-search')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('dashboard-panel-search')).toHaveCount(0)

    // Transactions (inline header actions)
    await waitForApp(page, 'transactions', 'transactions-header')
    await expect(page.locator('[data-global-utility="search"]')).toHaveCount(1)
    await page.getByTestId('global-activity').click()
    await expect(page.getByTestId('dashboard-panel-activity')).toBeVisible()
    await assertNoAddOverlap(page, 'dashboard-panel-activity')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('dashboard-panel-activity')).toHaveCount(0)

    // Settings (non-redesigned page using desktop fallback utility bar)
    await waitForApp(page, 'settings', 'settings-header')
    await expect(page.getByTestId('global-utility-bar')).toBeVisible()
    await expect(page.locator('[data-global-utility="search"]')).toHaveCount(1)
    await page.getByTestId('global-search').click()
    await expect(page.getByTestId('dashboard-panel-search')).toBeVisible()
    await assertNoAddOverlap(page, 'dashboard-panel-search')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('dashboard-panel-search')).toHaveCount(0)
  })
})

for (const vp of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
]) {
  test.describe(`Global Search and Activity in phone RailStrip (${vp.width}x${vp.height})`, () => {
    test.use({ viewport: vp, hasTouch: true, isMobile: true })

    test('places Search and Activity cleanly inside the 44 px top strip across pages with zero duplicates or overflow', async ({
      page,
    }) => {
      await openGate(page)

      const routes = [
        { route: 'dashboard', ready: undefined },
        { route: 'accounts', ready: 'accounts-header' },
        { route: 'transactions', ready: 'transactions-header' },
        { route: 'settings', ready: 'settings-header' },
      ] as const
      for (const { route, ready } of routes) {
        await waitForApp(page, route, ready)
        const searchBtn = page.locator('[data-global-utility="search"]')
        const activityBtn = page.locator('[data-global-utility="activity"]')
        await expect(searchBtn).toHaveCount(1)
        await expect(activityBtn).toHaveCount(1)

        const metrics = await page.evaluate(() => {
          const strip = document.querySelector('[data-rail-strip]') as HTMLElement | null
          const s = document.querySelector('[data-global-utility="search"]') as HTMLElement | null
          const a = document.querySelector('[data-global-utility="activity"]') as HTMLElement | null
          if (!strip || !s || !a) return null
          const sr = strip.getBoundingClientRect()
          const sb = s.getBoundingClientRect()
          const ab = a.getBoundingClientRect()
          return {
            stripHeight: Math.round(sr.height),
            insideStrip:
              sb.top >= sr.top - 1 &&
              sb.bottom <= sr.bottom + 1 &&
              ab.top >= sr.top - 1 &&
              ab.bottom <= sr.bottom + 1 &&
              ab.right <= window.innerWidth,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
          }
        })
        expect(metrics).not.toBeNull()
        expect(metrics!.stripHeight).toBe(44)
        expect(metrics!.insideStrip).toBe(true)
        expect(metrics!.overflowX).toBeLessThanOrEqual(1)
      }

      // Open Search from RailStrip on Settings and verify panel clears the add button & inputs >= 16px
      await page.locator('[data-global-utility="search"]').click()
      await expect(page.getByTestId('dashboard-panel-search')).toBeVisible()
      await assertNoAddOverlap(page, 'dashboard-panel-search')
      const inputFont = await page
        .getByTestId('dashboard-search-input')
        .evaluate((el) => parseFloat(window.getComputedStyle(el).fontSize))
      expect(inputFont).toBeGreaterThanOrEqual(16)
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('dashboard-panel-search')).toHaveCount(0)
    })
  })
}

test.describe('Phone RailStrip with Example data banner + Search + Activity at 360x740', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

  test('fits Example data CTA beside Search and Activity on one 44 px row with zero overflow', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await page.addInitScript(() => {
      localStorage.setItem('tc_redesign', '1')
    })
    await page.goto(`${E2E_BASE}/?redesign=1&demo=high#accounts`, {
      waitUntil: 'domcontentloaded',
    })
    await expect(page.getByTestId('example-data-banner')).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('[data-global-utility="search"]')).toBeVisible()
    await expect(page.locator('[data-global-utility="activity"]')).toBeVisible()

    const layout = await page.evaluate(() => {
      const strip = document.querySelector('[data-rail-strip]') as HTMLElement | null
      const cta = document.querySelector('[data-test-id="example-data-cta"]') as HTMLElement | null
      const search = document.querySelector('[data-global-utility="search"]') as HTMLElement | null
      const act = document.querySelector('[data-global-utility="activity"]') as HTMLElement | null
      if (!strip || !cta || !search || !act) return null
      const sr = strip.getBoundingClientRect()
      const cr = cta.getBoundingClientRect()
      const br = search.getBoundingClientRect()
      const ar = act.getBoundingClientRect()
      return {
        stripHeight: Math.round(sr.height),
        ctaClearsSearch: cr.right <= br.left + 1,
        searchClearsActivity: br.right <= ar.left + 1,
        insideViewport: ar.right <= window.innerWidth + 1,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
      }
    })
    expect(layout).toEqual({
      stripHeight: 44,
      ctaClearsSearch: true,
      searchClearsActivity: true,
      insideViewport: true,
      overflowX: 0,
    })
  })
})
