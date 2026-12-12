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

    // The shell draws without the rail, its column held, main where the rail leaves it. Read
    // before waiting for the page: 12 s after the shell draws, a chunk still away gives the column
    // to the one that says so (CHUNK_WAIT_MS), however long the page's own content takes.
    await expect(placeholder(page)).toBeVisible({ timeout: 20000 })
    expect(slow.asked.length).toBeGreaterThan(0)
    await expect(railBox(page)).toHaveCount(0)
    expect(await placeholder(page).boundingBox()).toEqual({ x: 0, y: 0, width: 76, height: 720 })
    expect(await page.locator('main').boundingBox()).toMatchObject({ x: 76, y: 0, width: 1204 })
    const ground = await groundOf(page, '[data-test-id="rail-placeholder"]')
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 20000 })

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

    // The page works: the add button opens the quick entry, and another page opens from the
    // address. Only the rail's chunk is refused, so the add button has taken the quick-add
    // button's place.
    await page.getByTestId('orbit-add-btn').click()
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
    // By the page's clock: when each of the column's two stand-ins first appeared, and when the
    // browser sent the rail's request (its resource entry, once the request has ended).
    await page.addInitScript((rail) => {
      const seen: Record<string, number> = {}
      ;(window as unknown as { __seen: typeof seen }).__seen = seen
      new MutationObserver(() => {
        for (const id of ['rail-placeholder', 'rail-failed']) {
          if (!(id in seen) && document.querySelector(`[data-test-id="${id}"]`)) {
            seen[id] = window.performance.now()
          }
        }
      }).observe(document, { childList: true, subtree: true })
      // eslint-disable-next-line security/detect-non-literal-regexp -- RAIL_MODULE, handed over as its source
      const railUrl = new RegExp(rail)
      new PerformanceObserver((list) => {
        const entry = list.getEntries().find((e) => railUrl.test(e.name))
        if (entry && !('rail-request' in seen)) seen['rail-request'] = entry.startTime
      }).observe({ type: 'resource' })
    }, RAIL_MODULE.source)
    await openGate(page)
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })

    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 20000 })
    await expect(failedColumn(page)).toBeVisible({ timeout: 30000 })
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

    // The 12 s start when the shell is drawn, which can be under the boot screen, out of sight.
    // That is after the app asked for the rail, as it starts, and before the placeholder is first
    // seen: so at least 12 s from the request, and at most 12 s and a little from the placeholder
    // (from the column itself if the placeholder was never seen).
    const seen = await page.evaluate(
      () => (window as unknown as { __seen: Record<string, number> }).__seen
    )
    expect(seen['rail-failed'] - seen['rail-request']).toBeGreaterThan(11900)
    const placeholderAt = seen['rail-placeholder'] ?? seen['rail-failed']
    expect(seen['rail-failed'] - placeholderAt).toBeLessThan(16000)
  })

  test("a chunk that comes while the column's Reload has focus hands it to the rail's first token", async ({
    page,
  }) => {
    const slow = holdBack()
    await page.route(RAIL_MODULE, async (route) => {
      await slow.wait(route.request().url())
      await route.continue()
    })
    await openGate(page)
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 20000 })
    await expect(failedColumn(page)).toBeVisible({ timeout: 30000 })
    expect(await tabsTo(page, reloadControl(page))).toBeGreaterThan(0)

    slow.release()
    await expect(railBox(page)).toBeVisible({ timeout: 20000 })
    await expect(page.getByTestId('nav-link-dashboard')).toBeFocused()
  })

  test('narrowed to a phone and widened back while the chunk is on its way, the column stays, and the rail takes it when it comes', async ({
    page,
  }) => {
    const slow = holdBack()
    await page.route(RAIL_MODULE, async (route) => {
      await slow.wait(route.request().url())
      await route.continue()
    })
    await openGate(page)
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 20000 })
    await expect(failedColumn(page)).toBeVisible({ timeout: 30000 })

    // On a phone's width the column is the drawer, shut; widened back, it is the column again, as
    // it was, with no placeholder in between and no second request.
    await page.setViewportSize({ width: 600, height: 720 })
    await expect(failedColumn(page)).toHaveAttribute('data-drawer', 'shut')
    await page.evaluate(() => {
      const seen = { placeholder: false }
      ;(window as unknown as { __again: typeof seen }).__again = seen
      new MutationObserver(() => {
        if (document.querySelector('[data-test-id="rail-placeholder"]')) seen.placeholder = true
      }).observe(document, { childList: true, subtree: true })
    })
    await page.setViewportSize({ width: 1280, height: 720 })
    await expect(failedColumn(page)).toBeVisible()
    const again = await page.evaluate(
      () => (window as unknown as { __again: { placeholder: boolean } }).__again
    )
    expect(again.placeholder).toBe(false)
    expect(slow.asked).toHaveLength(1)

    slow.release()
    await expect(railBox(page)).toBeVisible({ timeout: 20000 })
    await expect(failedColumn(page)).toHaveCount(0)
    expect(slow.asked).toHaveLength(1)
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

        // Read before waiting for the page, as above: the column is the placeholder's for 12 s.
        await expect(placeholder(page)).toBeVisible({ timeout: 20000 })
        const held = { x: 0, y: 0, width: column, height: 800 }
        expect(await placeholder(page).boundingBox()).toEqual(held)
        expect(await page.locator('main').boundingBox()).toMatchObject({ x: column })
        await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 20000 })

        slow.release()
        await expect(railBox(page)).toBeVisible({ timeout: 20000 })
        await expect(placeholder(page)).toHaveCount(0)
        expect(await railBox(page).boundingBox()).toEqual(held)
        expect(await page.locator('main').boundingBox()).toMatchObject({ x: column })
      })
    })
  }
})
