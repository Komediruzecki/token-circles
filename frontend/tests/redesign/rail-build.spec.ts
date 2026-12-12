/**
 * The Orbit rail and type v2 in a real build with the gate open, which is what the dev deploy and
 * pull request previews serve. A build applies its stylesheet before the entry script runs, while
 * the dev server injects styles from the entry's own modules, so only a build shows what the first
 * style pass sees; and only a build has the rail as the chunk that production would fetch.
 *
 * Skipped without a build:
 *
 *   pnpm exec vite build --mode dev --outDir <dir>
 *   REDESIGN_BUILD_DIR=<dir> pnpm exec playwright test tests/redesign/rail-build.spec.ts
 *
 * The build is served by a Playwright route on a made-up origin, with service workers blocked and
 * every other request aborted, as the release suite serves its candidate
 * (tests/release/s17-benchmarks-gate.spec.ts). Local-first, on the demo data.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from
   REDESIGN_BUILD_DIR, the tester's own build */
import { expect, test } from '@playwright/test'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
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
} from './rail-loading-helpers'
import type { BrowserContext, Page, Route } from '@playwright/test'

const BUILD = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  ?.env?.REDESIGN_BUILD_DIR
const ORIGIN = 'http://127.0.0.1:3813'
/** What core/bootRecovery.ts keeps in sessionStorage while its one reload is spent. */
const RELOAD_GUARD = 'tc-chunk-reloaded'

// Skipped unless a build is given: the dev server cannot show the first style pass a build makes.
test.skip(!BUILD, 'set REDESIGN_BUILD_DIR to a build made with --mode dev')
test.use({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' })

/** Serve the build to this context, as a static host with an SPA fallback; record every path. */
async function serveBuild(context: BrowserContext, fetched: string[]): Promise<void> {
  const root = BUILD as string
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== ORIGIN) return route.abort()
    fetched.push(url.pathname)
    let file = join(root, decodeURIComponent(url.pathname))
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html')
    return route.fulfill({ path: file, headers: { 'Cache-Control': 'no-store' } })
  })
}

async function openDemo(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('tc_redesign', '1')
      localStorage.setItem('finance_onboarding:local', 'skipped')
      localStorage.removeItem('sidebarPinned')
    } catch {
      /* a frame without storage */
    }
  })
  await page.goto(`${ORIGIN}/?demo=mid#dashboard`, { waitUntil: 'domcontentloaded' })
}

test.describe('the Orbit rail in a build with the gate open, at 1280 x 720', () => {
  test('asks for no Inter file: the first style pass already has the gate', async ({
    context,
    page,
  }) => {
    const fetched: string[] = []
    await serveBuild(context, fetched)
    await openDemo(page)
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await expect(railBox(page)).toBeVisible()
    // Every face the page has asked for so far has arrived.
    await page.evaluate(() => document.fonts.ready)

    expect(await page.evaluate(() => document.documentElement.hasAttribute('data-redesign'))).toBe(
      true
    )
    const fonts = fetched.filter((path) => path.endsWith('.woff2'))
    // The gate's own text face is fetched, so this is the open gate's page.
    expect(fonts.some((path) => /\/ibm-plex-sans-latin-400-normal-/.test(path))).toBe(true)
    expect(fonts.filter((path) => /\/inter-/.test(path))).toEqual([])
  })

  test('draws the rail on the first frame that draws main, and main never moves', async ({
    context,
    page,
  }) => {
    await serveBuild(context, [])
    await recordFrames(page)
    await openDemo(page)
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await expect(railBox(page)).toBeVisible()
    await settled(page)

    const withMain = (await framesOf(page)).filter((f) => f.main !== null)
    expect(withMain.length).toBeGreaterThan(0)
    expect(withMain[0]).toEqual({ main: 76, rail: true, held: false })
    expect([...new Set(withMain.map((f) => f.main))]).toEqual([76])
  })

  test('holds the rail column while its chunk is slow, and the page works meanwhile', async ({
    context,
    page,
  }) => {
    const fetched: string[] = []
    await serveBuild(context, fetched)
    const slow = holdBack()
    await page.route(RAIL_MODULE, async (route) => {
      await slow.wait(route.request().url())
      await route.fallback()
    })
    await openDemo(page)

    // Read before waiting for the page: 12 s after the shell draws, a chunk still away gives the
    // column to the one that says so, however long the page's own content takes.
    await expect(placeholder(page)).toBeVisible({ timeout: 60000 })
    expect(slow.asked).toHaveLength(1)
    await expect(railBox(page)).toHaveCount(0)
    expect(await placeholder(page).boundingBox()).toEqual({ x: 0, y: 0, width: 76, height: 720 })
    expect(await page.locator('main').boundingBox()).toMatchObject({ x: 76, y: 0, width: 1204 })
    const ground = await groundOf(page, '[data-test-id="rail-placeholder"]')
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })

    await page.getByRole('button', { name: 'Quick add entry' }).click()
    const entry = page.getByRole('dialog', { name: 'Add transaction' })
    await expect(entry).toHaveAttribute('aria-modal', 'true')
    await entry.getByRole('button', { name: 'Close' }).click()
    await expect(entry).not.toHaveAttribute('aria-modal', 'true')
    await page.evaluate(() => {
      window.location.hash = 'transactions'
    })
    await expect(page.getByTestId('page-transactions')).toBeVisible({ timeout: 30000 })

    slow.release()
    await expect(railBox(page)).toBeVisible({ timeout: 30000 })
    await expect(placeholder(page)).toHaveCount(0)
    expect(await railBox(page).boundingBox()).toEqual({ x: 0, y: 0, width: 76, height: 720 })
    expect(await groundOf(page, '[data-test-id="app-shell"] > [data-layout]')).toEqual(ground)
    expect(await page.locator('main').boundingBox()).toMatchObject({ x: 76, y: 0, width: 1204 })
    await expect(page.getByTestId('nav-link-transactions')).toHaveAttribute('aria-current', 'page')
    // The rail's stylesheet came with it, once.
    expect(fetched.filter((path) => /\/assets\/OrbitRail-[\w-]+\.css$/.test(path))).toHaveLength(1)
  })

  test('a rail chunk that fails to load: one reload on its own, then the column offers one', async ({
    context,
    page,
  }) => {
    const fetched: string[] = []
    await serveBuild(context, fetched)
    await page.route(RAIL_MODULE, (route) => route.abort())
    await openDemo(page)

    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await expect(failedColumn(page)).toBeVisible({ timeout: 30000 })
    await expect(crashScreen(page)).toHaveCount(0)
    // The usual cause is a deploy that replaced the chunk, and core/bootRecovery.ts reloads once
    // for that: the page was asked for twice, and no more.
    const pages = () => fetched.filter((path) => path === '/').length
    expect(pages()).toBe(2)
    expect(await failedColumn(page).boundingBox()).toEqual({ x: 0, y: 0, width: 76, height: 720 })
    expect(await page.locator('main').boundingBox()).toMatchObject({ x: 76, y: 0, width: 1204 })

    await expect(reloadControl(page)).toBeVisible()
    expect(await reloadsOnClick(page, reloadControl(page))).toBe(true)
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await expect(failedColumn(page)).toBeVisible({ timeout: 30000 })
    await expect(crashScreen(page)).toHaveCount(0)
  })

  test('a rail chunk whose stylesheet fails too: the column, and never the crash screen', async ({
    context,
    page,
  }) => {
    // Offline or blocked, the stylesheet fails as well, and Vite reports it first, in words of its
    // own ("Unable to preload CSS"): that is a chunk that did not arrive, not a bug in the rail.
    const fetched: string[] = []
    await serveBuild(context, fetched)
    await page.route(/\/assets\/OrbitRail-[\w-]+\.(?:js|css)$/, (route) => route.abort())
    await openDemo(page)

    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await expect(failedColumn(page)).toBeVisible({ timeout: 30000 })
    await expect(crashScreen(page)).toHaveCount(0)
    expect(fetched.filter((path) => path === '/')).toHaveLength(2)
  })

  test('a rail chunk that stalls and fails later: its column stays, and no reload on its own', async ({
    context,
    page,
  }) => {
    // By then the column has offered a reload for a while, and the page may hold something half
    // typed: reloading it by itself would lose that.
    const fetched: string[] = []
    await serveBuild(context, fetched)
    const stalled: Route[] = []
    await page.route(RAIL_MODULE, (route) => {
      stalled.push(route)
    })
    await openDemo(page)
    await expect(failedColumn(page)).toBeVisible({ timeout: 60000 })
    const pages = () => fetched.filter((path) => path === '/').length
    expect(pages()).toBe(1)
    expect(stalled).toHaveLength(1)
    expect(await tabsTo(page, reloadControl(page))).toBeGreaterThan(0)

    // The connection gives up on it.
    await stalled[0].abort()
    // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- an observation window: what is checked is that no reload comes in it
    await page.waitForTimeout(3000)
    expect(pages()).toBe(1)
    await expect(failedColumn(page)).toBeVisible()
    await expect(crashScreen(page)).toHaveCount(0)
    // A column of its own took the place of the one that waited, and focus stayed on Reload.
    await expect(reloadControl(page)).toBeFocused()
  })

  test("a page's chunk that fails while the rail's request is stalled still gets its reload", async ({
    context,
    page,
  }) => {
    const fetched: string[] = []
    await serveBuild(context, fetched)
    await page.route(RAIL_MODULE, () => {
      // Never answered.
    })
    await page.route(/\/assets\/Transactions-[\w-]+\.js$/, (route) => route.abort())
    await openDemo(page)
    await expect(failedColumn(page)).toBeVisible({ timeout: 60000 })
    const pages = () => fetched.filter((path) => path === '/').length
    expect(pages()).toBe(1)

    await page.evaluate(() => {
      window.location.hash = 'transactions'
    })
    await expect.poll(pages, { timeout: 20000 }).toBe(2)
  })

  test('a failed rail chunk keeps its column when the window narrows and widens: no reload on its own', async ({
    context,
    page,
  }) => {
    const fetched: string[] = []
    await serveBuild(context, fetched)
    const asked: string[] = []
    await page.route(RAIL_MODULE, (route) => {
      asked.push(route.request().url())
      return route.abort()
    })
    await openDemo(page)
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await expect(failedColumn(page)).toBeVisible({ timeout: 30000 })
    const pages = () => fetched.filter((path) => path === '/').length
    expect(pages()).toBe(2)

    // bootRecovery lets a failure reload the page again once it drops its guard, 10 s after the
    // app has booted. Drawn again after that, a rail that asked for its chunk again would set it
    // off, and anything typed on the page would go with it.
    await expect
      .poll(() => page.evaluate((key) => sessionStorage.getItem(key), RELOAD_GUARD), {
        timeout: 20000,
      })
      .toBeNull()
    const before = asked.length
    // On a phone's width the column is the drawer, shut.
    await page.setViewportSize({ width: 600, height: 720 })
    await expect(failedColumn(page)).toHaveAttribute('data-drawer', 'shut')
    await page.setViewportSize({ width: 1280, height: 720 })
    await expect(failedColumn(page)).toBeVisible()
    // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- an observation window: what is checked is that no request and no reload come in it
    await page.waitForTimeout(3000)
    expect(pages()).toBe(2)
    expect(asked).toHaveLength(before)
    await expect(failedColumn(page)).toBeVisible()
    await expect(crashScreen(page)).toHaveCount(0)
  })
})
