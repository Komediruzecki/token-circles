import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import {
  crashScreen,
  failedColumn,
  framesOf,
  groundOf,
  holdBack,
  placeholder,
  RAIL_MODULE,
  railBox,
  recordFrames,
  reloadControl,
  reloadsOnClick,
  settled,
  tabsTo,
  tokenGround,
} from './rail-loading-helpers'
import type { Page } from '@playwright/test'

/**
 * How the Orbit rail arrives with the gate open: in a chunk of its own, asked for as the app
 * starts, with its column held while it loads.
 *
 * The gate opens through `localStorage.tc_redesign = '1'`, as in rail.spec.ts, signed in as the
 * fixture account. The dev server serves the rail as a module of its own, so a route on it stands
 * in for a slow chunk. rail-build.spec.ts checks the same against a real build.
 */

async function openGate(page: Page) {
  await page.addInitScript(() => {
    try {
      // The first document only: a reload keeps what the page itself stored.
      if (sessionStorage.getItem('rail-loading-spec') === '1') return
      sessionStorage.setItem('rail-loading-spec', '1')
      localStorage.setItem('tc_redesign', '1')
      localStorage.removeItem('sidebarPinned')
    } catch {
      /* a frame without storage */
    }
  })
}

test.describe('the Orbit rail arrives on demand, at 1280 x 720', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('draws the rail on the first frame that draws main, and main never moves @smoke', async ({
    page,
  }) => {
    await openGate(page)
    await recordFrames(page)
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(railBox(page)).toBeVisible({ timeout: 20000 })
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 20000 })
    await settled(page)

    // From the first frame that draws main to the last, the rail is beside it and main starts
    // where the rail ends.
    const withMain = (await framesOf(page)).filter((f) => f.main !== null)
    expect(withMain.length).toBeGreaterThan(0)
    expect(withMain[0]).toEqual({ main: 76, rail: true, held: false })
    expect([...new Set(withMain.map((f) => f.main))]).toEqual([76])
  })

  test('holds the rail column while its chunk is slow, and the page works meanwhile @smoke', async ({
    page,
  }) => {
    const slow = holdBack()
    await page.route(RAIL_MODULE, async (route) => {
      await slow.wait(route.request().url())
      await route.continue()
    })
    await openGate(page)
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })

    // The page draws without the rail, main where the rail leaves it.
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 20000 })
    expect(slow.asked.length).toBeGreaterThan(0)
    await expect(railBox(page)).toHaveCount(0)
    await expect(placeholder(page)).toBeVisible()
    expect(await placeholder(page).boundingBox()).toEqual({ x: 0, y: 0, width: 76, height: 720 })
    expect(await page.locator('main').boundingBox()).toMatchObject({ x: 76, y: 0, width: 1204 })
    // Read now: a chunk still away after 12 s gives the column to the one that says so.
    const ground = await groundOf(page, '[data-test-id="rail-placeholder"]')

    // It works: the add button opens the quick entry (the Dashboard has no adds of its own, so a
    // press opens it at once), and another page opens from the address.
    // The entry stays mounted while shut (it fades), so open and shut are read from aria-modal.
    await page.getByTestId('orbit-add-btn').click()
    const entry = page.getByRole('dialog', { name: 'Add transaction' })
    await expect(entry).toHaveAttribute('aria-modal', 'true')
    await entry.getByRole('button', { name: 'Close' }).click()
    await expect(entry).not.toHaveAttribute('aria-modal', 'true')
    await page.evaluate(() => {
      window.location.hash = 'transactions'
    })
    await expect(page.getByTestId('page-transactions')).toBeVisible({ timeout: 20000 })

    // The rail takes the column it was given: same width and ground, and main stays put.
    slow.release()
    await expect(railBox(page)).toBeVisible({ timeout: 20000 })
    await expect(placeholder(page)).toHaveCount(0)
    expect(await railBox(page).boundingBox()).toEqual({ x: 0, y: 0, width: 76, height: 720 })
    expect(await groundOf(page, '[data-test-id="app-shell"] > [data-layout]')).toEqual(ground)
    expect(await page.locator('main').boundingBox()).toMatchObject({ x: 76, y: 0, width: 1204 })
    await expect(page.getByTestId('nav-link-transactions')).toHaveAttribute('aria-current', 'page')
  })
})

test.describe('a rail chunk that fails to load, at 1280 x 720', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('keeps the page, holds the column and offers a reload there @smoke', async ({ page }) => {
    const asked: string[] = []
    await page.route(RAIL_MODULE, (route) => {
      asked.push(route.request().url())
      return route.abort()
    })
    await openGate(page)
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })

    // The page draws, beside the rail's column, and nothing takes the screen away.
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 20000 })
    await expect(failedColumn(page)).toBeVisible()
    expect(asked.length).toBeGreaterThan(0)
    await expect(crashScreen(page)).toHaveCount(0)
    await expect(placeholder(page)).toHaveCount(0)
    expect(await failedColumn(page).boundingBox()).toEqual({ x: 0, y: 0, width: 76, height: 720 })
    expect(await page.locator('main').boundingBox()).toMatchObject({ x: 76, y: 0, width: 1204 })
    expect(await groundOf(page, '[data-test-id="rail-failed"]')).toEqual(await tokenGround(page))

    // The control: named Reload, and the keyboard reaches it.
    await expect(reloadControl(page)).toBeVisible()
    expect(await tabsTo(page, reloadControl(page))).toBeGreaterThan(0)

    // The page works: the quick entry opens, and another page opens from the address.
    await page.getByRole('button', { name: 'Quick add entry' }).click()
    const entry = page.getByRole('dialog', { name: 'Add transaction' })
    await expect(entry).toHaveAttribute('aria-modal', 'true')
    await entry.getByRole('button', { name: 'Close' }).click()
    await expect(entry).not.toHaveAttribute('aria-modal', 'true')
    await page.evaluate(() => {
      window.location.hash = 'transactions'
    })
    await expect(page.getByTestId('page-transactions')).toBeVisible({ timeout: 20000 })

    // The control reloads the page, which asks for the chunk again.
    const before = asked.length
    expect(await reloadsOnClick(page, reloadControl(page))).toBe(true)
    await expect(failedColumn(page)).toBeVisible({ timeout: 20000 })
    expect(asked.length).toBeGreaterThan(before)
    await expect(crashScreen(page)).toHaveCount(0)
  })
})

test.describe('a rail chunk that never comes, at 1280 x 720', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  // A request that stalls (a captive portal, a hung connection) would otherwise leave an empty
  // column for as long as the browser waits. ChunkBoundary waits 12 s (CHUNK_WAIT_MS).
  test('holds the column for 12 s, then says so, and the rail takes it if it comes', async ({
    page,
  }) => {
    const slow = holdBack()
    await page.route(RAIL_MODULE, async (route) => {
      await slow.wait(route.request().url())
      await route.continue()
    })
    // When each of the column's two stand-ins first appeared, by the page's clock.
    await page.addInitScript(() => {
      const seen: Record<string, number> = {}
      ;(window as unknown as { __seen: typeof seen }).__seen = seen
      new MutationObserver(() => {
        for (const id of ['rail-placeholder', 'rail-failed']) {
          if (!(id in seen) && document.querySelector(`[data-test-id="${id}"]`)) {
            seen[id] = window.performance.now()
          }
        }
      }).observe(document, { childList: true, subtree: true })
    })
    await openGate(page)
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })

    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 20000 })
    await expect(failedColumn(page)).toBeVisible({ timeout: 30000 })
    const seen = await page.evaluate(
      () => (window as unknown as { __seen: Record<string, number> }).__seen
    )
    const held = seen['rail-failed'] - seen['rail-placeholder']
    expect(held).toBeGreaterThan(11000)
    expect(held).toBeLessThan(16000)
    await expect(placeholder(page)).toHaveCount(0)
    await expect(reloadControl(page)).toBeVisible()
    await expect(crashScreen(page)).toHaveCount(0)
    expect(await failedColumn(page).boundingBox()).toEqual({ x: 0, y: 0, width: 76, height: 720 })

    // It comes after all: the rail takes the column.
    slow.release()
    await expect(railBox(page)).toBeVisible({ timeout: 20000 })
    await expect(failedColumn(page)).toHaveCount(0)
    expect(await railBox(page).boundingBox()).toEqual({ x: 0, y: 0, width: 76, height: 720 })
    expect(await page.locator('main').boundingBox()).toMatchObject({ x: 76, y: 0, width: 1204 })
  })
})

test.describe("a failed rail chunk's column, at each layout's width", () => {
  // The narrow rails get an icon button; the open rail a line and a button. One name for both.
  for (const [width, column] of [
    [900, 88],
    [1440, 248],
  ] as const) {
    test.describe(`${width} px wide`, () => {
      test.use({ viewport: { width, height: 800 } })

      test(`holds the ${column} px column with the reload in it`, async ({ page }) => {
        await page.route(RAIL_MODULE, (route) => route.abort())
        await openGate(page)
        await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })

        await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 20000 })
        await expect(failedColumn(page)).toBeVisible()
        await expect(crashScreen(page)).toHaveCount(0)
        const held = { x: 0, y: 0, width: column, height: 800 }
        expect(await failedColumn(page).boundingBox()).toEqual(held)
        expect(await page.locator('main').boundingBox()).toMatchObject({ x: column })
        await expect(reloadControl(page)).toBeVisible()
        if (column === 248) {
          await expect(failedColumn(page).getByText('The menu did not load.')).toBeVisible()
        }
        expect(await tabsTo(page, reloadControl(page))).toBeGreaterThan(0)
      })
    })
  }
})

test.describe("the rail's column while its chunk is slow, at each layout's width", () => {
  // Captioned from 769 px, open from 1440 px with no pin stored: the placeholder takes the column
  // the shell gives the layout (`--rail-offset` in Layout.module.css), and the rail then takes it.
  for (const [width, column] of [
    [900, 88],
    [1440, 248],
  ] as const) {
    test.describe(`${width} px wide`, () => {
      test.use({ viewport: { width, height: 800 } })

      test(`holds the ${column} px column, and the rail takes the same`, async ({ page }) => {
        const slow = holdBack()
        await page.route(RAIL_MODULE, async (route) => {
          await slow.wait(route.request().url())
          await route.continue()
        })
        await openGate(page)
        await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })

        await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 20000 })
        await expect(placeholder(page)).toBeVisible()
        const held = { x: 0, y: 0, width: column, height: 800 }
        expect(await placeholder(page).boundingBox()).toEqual(held)
        expect(await page.locator('main').boundingBox()).toMatchObject({ x: column })

        slow.release()
        await expect(railBox(page)).toBeVisible({ timeout: 20000 })
        await expect(placeholder(page)).toHaveCount(0)
        expect(await railBox(page).boundingBox()).toEqual(held)
        expect(await page.locator('main').boundingBox()).toMatchObject({ x: column })
      })
    })
  }
})
