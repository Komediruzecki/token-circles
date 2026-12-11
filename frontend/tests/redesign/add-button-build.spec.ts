/**
 * The add button in a real build with the gate open, which is what the dev deploy and pull request
 * previews serve. Only a build has the fan as the chunk production would fetch, and only a build
 * reloads once on its own when a chunk fails to load (core/bootRecovery.ts), as after a deploy
 * that replaced it.
 *
 * Skipped without a build:
 *
 *   pnpm exec vite build --mode dev --outDir <dir>
 *   REDESIGN_BUILD_DIR=<dir> pnpm exec playwright test tests/redesign/add-button-build.spec.ts
 *
 * The build is served by a Playwright route on a made-up origin, with service workers blocked and
 * every other request aborted, as rail-build.spec.ts serves it. Local-first, on the demo data.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from
   REDESIGN_BUILD_DIR, the tester's own build */
import { expect, test } from '@playwright/test'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { orbitAdd } from './orbit-add-helpers'
import { crashScreen, holdBack } from './rail-loading-helpers'
import type { BrowserContext, Page, Route } from '@playwright/test'

const BUILD = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  ?.env?.REDESIGN_BUILD_DIR
const ORIGIN = 'http://127.0.0.1:3815'
/** The fan's chunk, as a build names it. */
const FAN_MODULE = /\/assets\/OrbitAdd-[\w-]+\.js$/

/** The pages that keep their adds in the add button with the gate open, and their own adds. */
const HEADERS = [
  { route: 'transactions', ready: 'transactions-header', add: 'add-transaction-btn' },
  { route: 'bills', ready: 'bills-header', add: 'add-bill-btn' },
  { route: 'accounts', ready: 'accounts-header', add: 'add-account-btn' },
  { route: 'categories', ready: 'categories-header', add: 'add-category-btn' },
  { route: 'goals', ready: 'goals-header', add: 'add-goal-btn' },
  { route: 'loans', ready: 'loans-header', add: 'add-loan-btn' },
  { route: 'housing', ready: 'housing-header', add: 'add-housing-btn' },
  { route: 'portfolio', ready: 'portfolio-header', add: 'add-holding-btn' },
  { route: 'retirement', ready: 'retirement-header', add: 'add-retirement-goal-btn' },
] as const

// Skipped unless a build is given: only a build has the fan as a chunk of its own and reloads once
// for a chunk that failed.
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

/** The quick-add button, which holds the add button's place and stands in for it. */
const standIn = (page: Page) => page.getByRole('button', { name: 'Quick add entry' })
/** A page's own add, in its content: the add button and its fan are outside it. */
const ownAdd = (page: Page, testId: string) => page.locator(`main [data-test-id="${testId}"]`)

async function visit(page: Page, route: string, ready: string) {
  await page.evaluate((r) => {
    window.location.hash = r
  }, route)
  await expect(page.getByTestId(ready)).toBeVisible({ timeout: 30000 })
}

/**
 * Start the Accounts tour from the Tours list and walk it to its step on adding an account. The
 * step's card, and the box its highlight draws, as the spotlight draws them.
 */
async function accountsAddStep(page: Page) {
  await page.getByTestId('whats-new-btn').click()
  const picker = page.getByRole('dialog', { name: 'Tours' })
  await picker.getByRole('button', { name: /^Accounts/ }).click()
  const card = page.locator('[data-tour-card]')
  await expect(card).toBeVisible()
  const title = card.getByRole('heading', { level: 3 })
  for (let step = 0; step < 12; step++) {
    if ((await title.textContent()) === 'Add an account') break
    await card.getByRole('button', { name: 'Next' }).click()
  }
  await expect(title).toHaveText('Add an account')
  // The highlight's border, which the spotlight draws once the step has found its target.
  const glow = page.locator('svg[class*="backdropSvg"] rect[stroke-width="2"]')
  await expect(glow).toHaveCount(1)
  // Read once it has stopped moving: a step can still be scrolling its target into view.
  let box = await glow.boundingBox()
  await expect
    .poll(async () => {
      const now = await glow.boundingBox()
      const same = JSON.stringify(now) === JSON.stringify(box)
      box = now
      return same
    })
    .toBe(true)
  return { card, box }
}

/** Whether `inner`'s centre lies inside `outer`. */
function centreInside(
  inner: { x: number; y: number; width: number; height: number } | null,
  outer: { x: number; y: number; width: number; height: number } | null
): boolean {
  if (!inner || !outer) return false
  const x = inner.x + inner.width / 2
  const y = inner.y + inner.height / 2
  return x >= outer.x && x <= outer.x + outer.width && y >= outer.y && y <= outer.y + outer.height
}

test.describe('the add button in a build with the gate open, at 1280 x 720', () => {
  test('arrives in its chunk: the pages keep their adds in it, and the tours point at it', async ({
    context,
    page,
  }) => {
    const fetched: string[] = []
    await serveBuild(context, fetched)
    await openDemo(page)
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await expect(orbitAdd(page)).toBeVisible({ timeout: 30000 })
    await expect(standIn(page)).toHaveCount(0)
    // The fan's own files, each fetched once: what the failure cases below refuse.
    expect(fetched.filter((path) => FAN_MODULE.test(path))).toHaveLength(1)
    expect(fetched.filter((path) => /\/assets\/OrbitAdd-[\w-]+\.css$/.test(path))).toHaveLength(1)

    await visit(page, 'accounts', 'accounts-header')
    await expect(ownAdd(page, 'add-account-btn')).toHaveCount(0)
    const { card, box } = await accountsAddStep(page)
    await expect(card).toContainText('Press the add button at the bottom right, then Add account.')
    expect(centreInside(await orbitAdd(page).boundingBox(), box)).toBe(true)
  })

  test("a fan chunk that fails to load: one reload on its own, then the quick-add button, the pages' own adds, and tours that point at them", async ({
    context,
    page,
  }) => {
    const fetched: string[] = []
    await serveBuild(context, fetched)
    const pages = () => fetched.filter((path) => path === '/').length
    /** For each request for the chunk, how many times the page had been fetched by then. */
    const asked: number[] = []
    await page.route(FAN_MODULE, (route) => {
      asked.push(pages())
      return route.abort()
    })
    await openDemo(page)

    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await expect(standIn(page)).toBeVisible({ timeout: 30000 })
    await expect(orbitAdd(page)).toHaveCount(0)
    await expect(crashScreen(page)).toHaveCount(0)
    // The usual cause is a deploy that replaced the chunk, and core/bootRecovery.ts reloads once
    // for that: the page was fetched twice and no more, and the chunk asked for on both. Each
    // page asks more than once (Vite's preload link, the import, and the component's own load
    // once the first has failed), so the count itself says nothing; that it stops does.
    expect(pages()).toBe(2)
    expect([...new Set(asked)]).toEqual([1, 2])
    const askedByNow = asked.length

    // The quick-add button works as it does with the gate closed: it opens the quick entry.
    await standIn(page).click()
    const entry = page.getByRole('dialog', { name: 'Add transaction' })
    await expect(entry).toHaveAttribute('aria-modal', 'true')
    await entry.getByRole('button', { name: 'Close' }).click()
    await expect(entry).not.toHaveAttribute('aria-modal', 'true')

    // Every page that keeps its adds in the add button draws its own again.
    for (const { route, ready, add } of HEADERS) {
      await visit(page, route, ready)
      await expect(ownAdd(page, add), route).toBeVisible({ timeout: 15000 })
      await expect(standIn(page)).toBeVisible()
    }

    // And the tours point at those, in their own words.
    await visit(page, 'accounts', 'accounts-header')
    const { card, box } = await accountsAddStep(page)
    await expect(card).toContainText('Create giro, savings, investment, or cash accounts')
    await expect(card).not.toContainText('Press the add button')
    expect(centreInside(await ownAdd(page, 'add-account-btn').boundingBox(), box)).toBe(true)
    // Nothing asked for the chunk again, and the page was not reloaded again.
    expect(asked).toHaveLength(askedByNow)
    expect(pages()).toBe(2)
    await expect(crashScreen(page)).toHaveCount(0)
  })

  test('a fan chunk whose stylesheet fails too: the quick-add button, and never the crash screen', async ({
    context,
    page,
  }) => {
    // Offline or blocked, the stylesheet fails as well, and Vite reports it first, in words of its
    // own ("Unable to preload CSS"): that is a chunk that did not arrive, not a bug in the fan.
    const fetched: string[] = []
    await serveBuild(context, fetched)
    await page.route(/\/assets\/OrbitAdd-[\w-]+\.(?:js|css)$/, (route) => route.abort())
    await openDemo(page)

    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await expect(standIn(page)).toBeVisible({ timeout: 30000 })
    await expect(crashScreen(page)).toHaveCount(0)
    expect(fetched.filter((path) => path === '/')).toHaveLength(2)
    await visit(page, 'accounts', 'accounts-header')
    await expect(ownAdd(page, 'add-account-btn')).toBeVisible({ timeout: 15000 })
  })

  test("holds the add button's place while its chunk is slow, and the fan takes it on arrival", async ({
    context,
    page,
  }) => {
    await serveBuild(context, [])
    const slow = holdBack()
    await page.route(FAN_MODULE, async (route) => {
      await slow.wait(route.request().url())
      await route.fallback()
    })
    await openDemo(page)

    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    expect(slow.asked).toHaveLength(1)
    await expect(standIn(page)).toBeVisible()
    await expect(orbitAdd(page)).toHaveCount(0)
    const held = await standIn(page).boundingBox()
    // Held is not failed: the pages leave their adds to the button that is on its way.
    await visit(page, 'accounts', 'accounts-header')
    await expect(ownAdd(page, 'add-account-btn')).toHaveCount(0)
    await standIn(page).focus()

    slow.release()
    await expect(orbitAdd(page)).toBeVisible({ timeout: 30000 })
    await expect(standIn(page)).toHaveCount(0)
    await expect(ownAdd(page, 'add-account-btn')).toHaveCount(0)
    // The same place: nothing under the pointer moves when the fan arrives.
    expect(await orbitAdd(page).boundingBox()).toEqual(held)
    // Focus moves with it, to the add button and not to a chip of the shut fan.
    await expect(orbitAdd(page)).toBeFocused()
    await expect(crashScreen(page)).toHaveCount(0)
  })

  test("a fan chunk that stalls: after 12 s the quick-add button and the pages' own adds, and the add button once it comes, with focus", async ({
    context,
    page,
  }) => {
    const fetched: string[] = []
    await serveBuild(context, fetched)
    const pages = () => fetched.filter((path) => path === '/').length
    const stalled: Route[] = []
    await page.route(FAN_MODULE, (route) => {
      stalled.push(route)
    })
    await openDemo(page)
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await visit(page, 'accounts', 'accounts-header')
    // 12 s after the shell draws, a chunk still away gives the pages their own adds back.
    await expect(ownAdd(page, 'add-account-btn')).toBeVisible({ timeout: 30000 })
    await expect(standIn(page)).toBeVisible()
    expect(stalled).toHaveLength(1)
    expect(pages()).toBe(1)
    await standIn(page).focus()

    // The request comes through after all: the same request, not a new one.
    await stalled[0].fallback()
    await expect(orbitAdd(page)).toBeVisible({ timeout: 30000 })
    await expect(standIn(page)).toHaveCount(0)
    await expect(ownAdd(page, 'add-account-btn')).toHaveCount(0)
    await expect(orbitAdd(page)).toBeFocused()
    expect(stalled).toHaveLength(1)
    expect(pages()).toBe(1)
    await expect(crashScreen(page)).toHaveCount(0)
  })

  test('a fan chunk that stalls and fails later: the quick-add button stays, with focus, and no reload on its own', async ({
    context,
    page,
  }) => {
    // By then the pages have drawn their own adds for a while, and the quick entry may hold
    // something half typed: reloading the page by itself would lose that.
    const fetched: string[] = []
    await serveBuild(context, fetched)
    const pages = () => fetched.filter((path) => path === '/').length
    const stalled: Route[] = []
    await page.route(FAN_MODULE, (route) => {
      stalled.push(route)
    })
    await openDemo(page)
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await visit(page, 'accounts', 'accounts-header')
    await expect(ownAdd(page, 'add-account-btn')).toBeVisible({ timeout: 30000 })
    expect(stalled).toHaveLength(1)
    expect(pages()).toBe(1)
    await standIn(page).focus()

    // The connection gives up on it.
    await stalled[0].abort()
    // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- an observation window: what is checked is that no reload comes in it
    await page.waitForTimeout(3000)
    expect(pages()).toBe(1)
    await expect(standIn(page)).toBeVisible()
    await expect(ownAdd(page, 'add-account-btn')).toBeVisible()
    await expect(orbitAdd(page)).toHaveCount(0)
    await expect(crashScreen(page)).toHaveCount(0)
    // A quick-add button of its own took the place of the one that waited, and kept focus.
    await expect(standIn(page)).toBeFocused()
  })
})
