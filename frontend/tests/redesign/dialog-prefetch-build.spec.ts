/**
 * The dialogs a click opens are in before the click, in a real build (core/prefetchOnIdle.ts).
 * Each is a chunk of its own, drawn inside <OnDemand> in App.tsx, and only a build has them as
 * chunks: the dev server serves every module on its own.
 *
 * Skipped without a build:
 *
 *   pnpm exec vite build --mode dev --outDir <dir>
 *   REDESIGN_BUILD_DIR=<dir> pnpm exec playwright test tests/redesign/dialog-prefetch-build.spec.ts
 *
 * The build is served by a Playwright route on a made-up origin, with service workers blocked and
 * every other request aborted, as add-button-build.spec.ts serves it. Local-first, on the demo
 * data, at a phone's size.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from
   REDESIGN_BUILD_DIR, the tester's own build */
import { expect, test } from '@playwright/test'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { crashScreen } from './rail-loading-helpers'
import type { BrowserContext, Page } from '@playwright/test'

const BUILD = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  ?.env?.REDESIGN_BUILD_DIR
const ORIGIN = 'http://127.0.0.1:3816'

/** The chunks of the dialogs a click opens in local-first mode, as a build names them. */
const DIALOGS = {
  profile: /\/assets\/ProfileModal-[\w-]+\.js$/,
  tours: /\/assets\/TourSelectionModal-[\w-]+\.js$/,
  tour: /\/assets\/Spotlight-[\w-]+\.js$/,
  shortcuts: /\/assets\/KeyboardShortcutsModal-[\w-]+\.js$/,
  // The quick-entry sheets: the add button's and the command bar's (App.tsx mounts them shut).
  orbit: /\/assets\/GuidedOrbit-[\w-]+\.js$/,
  commandBar: /\/assets\/CommandBar-[\w-]+\.js$/,
} as const

// Skipped unless a build is given: only a build has the dialogs as chunks of their own.
test.skip(!BUILD, 'set REDESIGN_BUILD_DIR to a build made with --mode dev')
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })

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
      localStorage.setItem('finance_onboarding:local', 'skipped')
    } catch {
      /* a frame without storage */
    }
  })
  await page.goto(`${ORIGIN}/?demo=mid#dashboard`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60_000 })
}

const scripts = (fetched: readonly string[]) => fetched.filter((path) => path.endsWith('.js'))

test('the dialogs a click opens are fetched once the first screen is up, before any click', async ({
  context,
  page,
}) => {
  const fetched: string[] = []
  await serveBuild(context, fetched)
  await openDemo(page)
  for (const [dialog, chunk] of Object.entries(DIALOGS)) {
    await expect
      .poll(() => fetched.some((path) => chunk.test(path)), { message: dialog, timeout: 15_000 })
      .toBe(true)
  }

  // The badges are worked out a moment after the first screen, and fetch their rules then
  // (evaluateSoon in achievementsStore.ts): not the dialog's.
  for (const chunk of [/\/assets\/badgeRules-/, /\/assets\/billLinks-/]) {
    await expect
      .poll(() => fetched.some((path) => chunk.test(path)), { message: String(chunk) })
      .toBe(true)
  }

  // Create Profile opens with nothing more to fetch.
  const before = scripts(fetched).length
  await page.getByTestId('strip-profile-btn').click()
  await page.getByTestId('profile-panel-create').click()
  await expect(page.getByTestId('profile-modal')).toBeVisible()
  expect(scripts(fetched).slice(before)).toEqual([])
})

test("the add button's sheet is drawn shut before the first click, and opens with nothing to fetch", async ({
  context,
  page,
}) => {
  const fetched: string[] = []
  await serveBuild(context, fetched)
  await openDemo(page)
  const sheet = page.getByRole('dialog', { name: 'Add transaction', includeHidden: true })
  // Mounted once its chunk is in: shut, its overlay is inert, so the first open slides in.
  await expect(sheet).toHaveCount(1, { timeout: 15_000 })
  await expect(sheet.locator('xpath=..')).toHaveAttribute('inert', '')

  const before = scripts(fetched).length
  await page.getByTestId('orbit-add-btn').click()
  await expect(page.getByRole('dialog', { name: 'Add transaction' })).toBeVisible()
  expect(scripts(fetched).slice(before)).toEqual([])
})

test('a dialog whose fetch fails reloads nothing, and the click still opens it', async ({
  context,
  page,
}) => {
  const fetched: string[] = []
  await serveBuild(context, fetched)
  const pages = () => fetched.filter((path) => path === '/').length
  // Refused until the page has asked for it ahead of the click, as after a deploy that replaced
  // it, or on a train between two stations.
  let refused = 0
  let refusing = true
  await page.route(DIALOGS.profile, (route) => {
    if (!refusing) return route.fallback()
    refused += 1
    return route.abort()
  })
  await openDemo(page)
  await expect.poll(() => refused, { timeout: 15_000 }).toBeGreaterThan(0)
  // Nobody asked for the dialog yet: the page stays as it is, with no reload of its own. A reload
  // would fetch the page again before the network goes quiet.
  await page.waitForLoadState('networkidle')
  expect(pages()).toBe(1)
  await expect(crashScreen(page)).toHaveCount(0)
  await expect(page.getByTestId('dashboard-container')).toBeVisible()

  refusing = false
  await page.getByTestId('strip-profile-btn').click()
  await page.getByTestId('profile-panel-create').click()
  await expect(page.getByTestId('profile-modal')).toBeVisible({ timeout: 15_000 })
})

test('a click while the prefetch is still out, and the chunk fails: one reload, as a click always got', async ({
  context,
  page,
}) => {
  const fetched: string[] = []
  await serveBuild(context, fetched)
  const pages = () => fetched.filter((path) => path === '/').length
  // The prefetch's request is held until the click has asked for the dialog too, then fails: a
  // slow phone, after a deploy that replaced the chunk. Every later request is answered.
  let clicked!: () => void
  const afterClick = new Promise<void>((resolve) => {
    clicked = resolve
  })
  let holding = 0
  await page.route(DIALOGS.profile, async (route) => {
    if (holding > 0) return route.fallback()
    holding += 1
    await afterClick
    return route.abort()
  })
  await openDemo(page)
  await expect.poll(() => holding, { timeout: 15_000 }).toBe(1)

  await page.getByTestId('strip-profile-btn').click()
  await page.getByTestId('profile-panel-create').click()
  clicked()
  // The click's failure is the prefetch's own request failing, and it reloads the page once to
  // the current build, which then draws the dashboard again.
  await expect.poll(pages, { timeout: 15_000 }).toBe(2)
  await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60_000 })
  await expect(crashScreen(page)).toHaveCount(0)
})
