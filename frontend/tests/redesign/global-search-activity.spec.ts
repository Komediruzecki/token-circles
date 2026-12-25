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
    await expect(page.getByTestId('strip-profile-btn')).toHaveCount(0)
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
        const profileBtn = page.getByTestId('strip-profile-btn')
        await expect(searchBtn).toHaveCount(1)
        await expect(activityBtn).toHaveCount(1)
        await expect(profileBtn).toHaveCount(1)

        const metrics = await page.evaluate(() => {
          const strip = document.querySelector('[data-rail-strip]') as HTMLElement | null
          const s = document.querySelector('[data-global-utility="search"]') as HTMLElement | null
          const a = document.querySelector('[data-global-utility="activity"]') as HTMLElement | null
          const p = document.querySelector(
            '[data-test-id="strip-profile-btn"]'
          ) as HTMLElement | null
          if (!strip || !s || !a || !p) return null
          const sr = strip.getBoundingClientRect()
          const sb = s.getBoundingClientRect()
          const ab = a.getBoundingClientRect()
          const pb = p.getBoundingClientRect()
          return {
            stripHeight: Math.round(sr.height),
            insideStrip:
              sb.top >= sr.top - 1 &&
              sb.bottom <= sr.bottom + 1 &&
              ab.top >= sr.top - 1 &&
              ab.bottom <= sr.bottom + 1 &&
              pb.top >= sr.top - 1 &&
              pb.bottom <= sr.bottom + 1 &&
              sb.right <= ab.left + 1 &&
              ab.right <= pb.left + 1 &&
              pb.right <= window.innerWidth + 1,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
          }
        })
        expect(metrics).not.toBeNull()
        expect(metrics!.stripHeight).toBe(44)
        expect(metrics!.insideStrip).toBe(true)
        expect(metrics!.overflowX).toBeLessThanOrEqual(1)
      }

      // Open Profile panel from the rightmost strip button and verify controls + clearance
      await page.getByTestId('strip-profile-btn').click()
      const profilePanel = page.getByTestId('dashboard-panel-profile')
      await expect(profilePanel).toBeVisible()
      await assertNoAddOverlap(page, 'dashboard-panel-profile')
      await expect(profilePanel.getByTestId('profile-panel-count')).toContainText('selected')
      await expect(profilePanel.getByTestId('profile-panel-create')).toBeVisible()
      await expect(profilePanel.getByTestId('profile-panel-manage-account')).toBeVisible()
      await expect(profilePanel.getByTestId('profile-panel-logout')).toBeVisible()
      const profileOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      )
      expect(profileOverflow).toBeLessThanOrEqual(1)
      await page.keyboard.press('Escape')
      await expect(profilePanel).toHaveCount(0)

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

for (const vp of [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
]) {
  test.describe(`Phone RailStrip with Example data banner + Search + Activity + Profile at ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: vp, hasTouch: true, isMobile: true })

    test('fits the Example data button beside Search, Activity, and Profile on one 44 px row with zero overflow', async ({
      page,
    }) => {
      test.setTimeout(90_000)
      await page.goto(`${E2E_BASE}/?demo=high#accounts`, {
        waitUntil: 'domcontentloaded',
      })
      await expect(page.getByTestId('example-data-banner')).toBeVisible({ timeout: 60_000 })
      await expect(page.locator('[data-global-utility="search"]')).toBeVisible()
      await expect(page.locator('[data-global-utility="activity"]')).toBeVisible()
      await expect(page.getByTestId('strip-profile-btn')).toBeVisible()

      const layout = await page.evaluate(() => {
        const strip = document.querySelector('[data-rail-strip]') as HTMLElement | null
        const cta = document.querySelector(
          '[data-test-id="example-data-toggle"]'
        ) as HTMLElement | null
        const search = document.querySelector(
          '[data-global-utility="search"]'
        ) as HTMLElement | null
        const act = document.querySelector('[data-global-utility="activity"]') as HTMLElement | null
        const profile = document.querySelector(
          '[data-test-id="strip-profile-btn"]'
        ) as HTMLElement | null
        if (!strip || !cta || !search || !act || !profile) return null
        const sr = strip.getBoundingClientRect()
        const cr = cta.getBoundingClientRect()
        const br = search.getBoundingClientRect()
        const ar = act.getBoundingClientRect()
        const pr = profile.getBoundingClientRect()
        return {
          stripHeight: Math.round(sr.height),
          // Every button in the strip is a 44 px target.
          targets: [cr, br, ar, pr].map((r) => Math.round(Math.min(r.width, r.height))),
          ctaClearsSearch: cr.right <= br.left + 1,
          searchClearsActivity: br.right <= ar.left + 1,
          activityClearsProfile: ar.right <= pr.left + 1,
          insideViewport: pr.right <= window.innerWidth + 1,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        }
      })
      expect(layout).toEqual({
        stripHeight: 44,
        targets: [44, 44, 44, 44],
        ctaClearsSearch: true,
        searchClearsActivity: true,
        activityClearsProfile: true,
        insideViewport: true,
        overflowX: 0,
      })

      // Scrolled, the page's name joins the row. It stood on the pill's dot ("Tr•sactions").
      await page.evaluate(() => {
        window.location.hash = 'transactions'
      })
      const name = page.locator('[data-rail-strip] [class*="_strip-name_"]')
      await expect(name).toHaveText('Transactions')
      await expect(async () => {
        await page.evaluate(() => {
          window.scrollTo(0, 400)
        })
        await expect(name).toHaveAttribute('data-shown', '', { timeout: 1_000 })
      }).toPass()
      const row = await Promise.all(
        [
          page.getByTestId('example-data-toggle').locator('[class*="stripPill"]'),
          name,
          page.locator('[data-rail-strip] [data-test-id="page-tour-btn"]'),
        ].map(async (part) => (await part.boundingBox())!)
      )
      expect(row[1].x, "after the pill's dot").toBeGreaterThanOrEqual(row[0].x + row[0].width + 6)
      expect(row[1].x + row[1].width, 'before the icons').toBeLessThanOrEqual(row[2].x + 1)

      // Opening Profile in demo mode shows Example data status and Sign In action.
      await page.getByTestId('strip-profile-btn').click()
      const panel = page.getByTestId('dashboard-panel-profile')
      await expect(panel).toBeVisible()
      await expect(panel.getByTestId('profile-panel-auth-status')).toHaveText('Example data')
      await expect(panel.getByTestId('profile-panel-sign-in')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
    })
  })
}
