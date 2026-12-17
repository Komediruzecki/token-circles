/**
 * The first offline start after an update: the service worker of the new build must already hold
 * the chunks the app asks for as it starts, the Orbit rail's and the add button's. Each deploy
 * gives a chunk a new name (it imports the entry by its hashed name, and the entry carries the
 * commit id), so the copy the old worker cached is no use to the new one, and the new worker's
 * install fetches only what the page head names (SHELL_CHUNKS in src/shellChunks.ts).
 *
 * Skipped without two builds of the same tree made with different commit ids:
 *
 *   pnpm exec vite build --mode dev --outDir <first>     # at one commit
 *   pnpm exec vite build --mode dev --outDir <second>    # at the next
 *   REDESIGN_BUILD_DIR=<first> REDESIGN_UPDATE_DIR=<second> \
 *     pnpm exec playwright test tests/redesign/rail-offline.spec.ts
 *
 * Each build is served in turn by a small static host on 127.0.0.1:3951 (REDESIGN_OFFLINE_PORT
 * moves it), as the real host serves it: every path that is not a file answers with index.html. Nothing is kept in the browser's HTTP
 * cache (no-store), so offline the worker's own cache is all there is. Local-first, on the demo
 * data.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from the
   tester's own build directories */
import { expect, test } from '@playwright/test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { orbitAdd } from './orbit-add-helpers'
import { crashScreen, failedColumn, railBox } from './rail-loading-helpers'
import type { Browser, BrowserContext, Page } from '@playwright/test'
import type { Server } from 'node:http'

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
const FIRST = env?.REDESIGN_BUILD_DIR
const UPDATE = env?.REDESIGN_UPDATE_DIR
const PORT = Number(env?.REDESIGN_OFFLINE_PORT || 3951)
const ORIGIN = `http://127.0.0.1:${PORT}`
const APP = `${ORIGIN}/?demo=mid#dashboard`

test.skip(!FIRST || !UPDATE, 'set REDESIGN_BUILD_DIR and REDESIGN_UPDATE_DIR to two dev builds')
// One host on one port, so one test at a time; a failed one does not skip the next. Each test
// loads two whole builds, uncached, and waits on two worker installs.
test.describe.configure({ mode: 'default', timeout: 180000 })

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
}

/** A static host for one build at a time. */
class Host {
  private root = ''
  private readonly server: Server
  /** Every path asked for since the last `serve`, in order. */
  asked: string[] = []

  constructor() {
    this.server = createServer((request, response) => {
      const path = decodeURIComponent(new URL(request.url ?? '/', ORIGIN).pathname)
      this.asked.push(path)
      let file = normalize(join(this.root, path))
      if (!file.startsWith(this.root) || !existsSync(file) || statSync(file).isDirectory()) {
        file = join(this.root, 'index.html')
      }
      response.writeHead(200, {
        'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      })
      response.end(readFileSync(file))
    })
  }

  serve(root: string) {
    this.root = normalize(root)
    this.asked = []
  }

  start() {
    return new Promise<void>((done) => this.server.listen(PORT, '127.0.0.1', done))
  }

  /** Gone from the network: every request after this one is refused. */
  stop() {
    this.server.closeAllConnections()
    return new Promise<void>((done) => {
      this.server.close(() => {
        done()
      })
    })
  }
}

/**
 * A chunk's files (`files` matches them) that a build's page names for the worker to fetch at
 * install, from its index.html, and those its worker ships.
 */
const filesOf = (build: string, files: RegExp) => {
  const html = readFileSync(join(build, 'index.html'), 'utf8')
  const named = new Set(html.match(files) ?? [])
  const shipped = new Set(
    (readFileSync(join(build, 'sw.js'), 'utf8').match(files) ?? []).map((file) => `/${file}`)
  )
  return { named: [...named].map((file) => `/${file}`), shipped: [...shipped] }
}
const railFilesOf = (build: string) => filesOf(build, /assets\/OrbitRail-[\w-]+\.(?:js|css)/g)
const fanFilesOf = (build: string) => filesOf(build, /assets\/OrbitAdd-[\w-]+\.(?:js|css)/g)
/** The quick-add button, which stands in for the add button when its chunk is not there. */
const standIn = (page: Page) => page.getByRole('button', { name: 'Quick add entry' })

async function newContext(browser: Browser, width: number, height: number) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'allow' })
  await context.addInitScript(() => {
    try {
      localStorage.setItem('finance_onboarding:local', 'skipped')
      localStorage.removeItem('sidebarPinned')
    } catch {
      /* a frame without storage */
    }
  })
  return context
}

/** The worker's state, as the page sees it: which worker serves it, and what is installed. */
const workerState = (page: Page) =>
  page.evaluate(async () => {
    const workers = window.navigator.serviceWorker
    const registration = await workers.getRegistration()
    return {
      controlled: workers.controller !== null,
      active: registration?.active?.state ?? null,
      waiting: registration?.waiting?.state ?? null,
      installing: registration?.installing?.state ?? null,
      caches: await caches.keys(),
    }
  })

/** What the worker's one cache holds for `paths`. */
const cached = (page: Page, paths: readonly string[]) =>
  page.evaluate(async (wanted) => {
    const names = await caches.keys()
    const found: string[] = []
    for (const name of names) {
      const cache = await caches.open(name)
      for (const path of wanted) if (await cache.match(path)) found.push(path)
    }
    return found
  }, paths)

/**
 * The first build is installed and in use, then the update is deployed and installs beside it,
 * then every page closes so the update takes over. `between` runs after the update is in charge,
 * while the host still serves it.
 */
async function updateThenGoOffline(
  host: Host,
  context: BrowserContext,
  between?: () => Promise<void>
) {
  host.serve(FIRST as string)
  const first = await context.newPage()
  await first.goto(APP)
  await expect(first.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
  await expect
    .poll(async () => (await workerState(first)).active, { timeout: 30000 })
    .toBe('activated')
  // In use: a page the first build's worker serves, its chunks in that worker's cache.
  await first.reload()
  await expect(first.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
  await expect(railBox(first)).toBeVisible()
  expect((await workerState(first)).controlled).toBe(true)

  host.serve(UPDATE as string)
  await first.evaluate(async () => {
    await (await window.navigator.serviceWorker.getRegistration())?.update()
  })
  await expect
    .poll(async () => (await workerState(first)).waiting, { timeout: 30000 })
    .toBe('installed')
  await first.close()

  if (between) await between()

  await host.stop()
  await context.setOffline(true)
}

/** The text on screen, for the record: the app's main column when it has one, else the page. */
const onScreen = (page: Page) =>
  page.evaluate(() => (document.querySelector('main') ?? document.body).innerText.trim())

/**
 * Whatever the app settles on for a page: the page itself, the screen for a page that did not load
 * (PageFailure), or the crash screen.
 */
const settledOn = (page: Page, ready: string) =>
  page.getByTestId(ready).or(page.getByTestId('page-failure')).or(crashScreen(page)).first()

/** Open the app offline at 1280 x 720 and wait for its first full draw. */
async function openOffline(context: BrowserContext) {
  const page = await context.newPage()
  await page.goto(APP)
  await expect(page.locator('[data-test-id="app-shell"]')).toBeVisible({ timeout: 30000 })
  // The update is in charge, and alone: its activation dropped the first build's cache.
  const state = await workerState(page)
  expect(state.controlled).toBe(true)
  expect(state.caches).toHaveLength(1)
  return page
}

test.describe('the first offline start after an update, at 1280 x 720', () => {
  let host: Host
  test.beforeEach(async () => {
    host = new Host()
    await host.start()
  })
  test.afterEach(async () => {
    await host.stop().catch(() => undefined)
  })

  test('the update names the rail in its page and its worker fetched it at install', () => {
    const update = railFilesOf(UPDATE as string)
    expect(update.named.length).toBeGreaterThanOrEqual(2)
    for (const file of update.named) expect(update.shipped).toContain(file)
    // A new name for the chunk on each deploy: the old worker's copy is of no use.
    const first = railFilesOf(FIRST as string)
    expect(first.named.filter((file) => file.endsWith('.js'))).not.toEqual(
      update.named.filter((file) => file.endsWith('.js'))
    )
  })

  test("the update names the add button's fan in its page and its worker fetched it at install", () => {
    const update = fanFilesOf(UPDATE as string)
    expect(update.named.length).toBeGreaterThanOrEqual(2)
    for (const file of update.named) expect(update.shipped).toContain(file)
    const first = fanFilesOf(FIRST as string)
    expect(first.named.filter((file) => file.endsWith('.js'))).not.toEqual(
      update.named.filter((file) => file.endsWith('.js'))
    )
  })

  test('draws the rail from the worker, with no page opened since the update', async ({
    browser,
  }) => {
    const context = await newContext(browser, 1280, 720)
    await updateThenGoOffline(host, context)
    const page = await openOffline(context)
    // The rail's files the update ships, all in its worker's cache.
    const shipped = railFilesOf(UPDATE as string).shipped
    expect(shipped.length).toBeGreaterThanOrEqual(2)
    expect(await cached(page, shipped)).toEqual(shipped)
    await expect(railBox(page)).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('nav-link-dashboard')).toBeVisible()
    await expect(failedColumn(page)).toHaveCount(0)
    await expect(crashScreen(page)).toHaveCount(0)
    // So are the add button's, and the button is drawn from them: not the quick-add button that
    // stands in when they are not there.
    const fan = fanFilesOf(UPDATE as string).shipped
    expect(fan.length).toBeGreaterThanOrEqual(2)
    expect(await cached(page, fan)).toEqual(fan)
    await expect(orbitAdd(page)).toBeVisible({ timeout: 30000 })
    await expect(standIn(page)).toHaveCount(0)
    // And every face the first screen asked for came from the worker: a font it does not hold
    // fails to load offline, and the screen draws in a fallback face.
    const faces = await page.evaluate(async () => {
      await document.fonts.ready
      const all = [...document.fonts]
      return {
        loaded: all.filter((face) => face.status === 'loaded').length,
        failed: all
          .filter((face) => face.status === 'error')
          .map((face) => `${face.family} ${face.weight}`),
      }
    })
    expect(faces.failed, 'font faces that failed to load offline').toEqual([])
    expect(faces.loaded).toBeGreaterThan(0)

    // Measured, not asserted: a page whose chunk the update renamed and nobody has opened since.
    // Page chunks import the entry by name too, so the update's worker has none of them yet.
    await expect(settledOn(page, 'dashboard-container')).toBeVisible({ timeout: 30000 })
    test.info().annotations.push({
      type: 'dashboard, not opened since the update',
      description: await onScreen(page),
    })
    await page.screenshot({ path: test.info().outputPath('offline-dashboard-unvisited.png') })
    await context.close()
  })

  test('draws the rail beside a page opened since the update, and that page works', async ({
    browser,
  }) => {
    const context = await newContext(browser, 1280, 720)
    await updateThenGoOffline(host, context, async () => {
      // The update in use once, on a phone: the dashboard's chunks are in its cache now, as after
      // any visit. The phone draws the rail too, as its drawer, shut.
      const phone = await context.newPage()
      await phone.setViewportSize({ width: 390, height: 844 })
      await phone.goto(APP)
      await expect(phone.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
      await expect(railBox(phone)).toHaveAttribute('data-drawer', 'shut', { timeout: 30000 })
      await phone.close()
    })
    const page = await openOffline(context)
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 30000 })
    await expect(railBox(page)).toBeVisible()
    await expect(page.getByTestId('nav-link-dashboard')).toBeVisible()
    await expect(failedColumn(page)).toHaveCount(0)
    await expect(crashScreen(page)).toHaveCount(0)
    // The page works: the add button opens the quick entry over it (the dashboard has no adds of
    // its own), and it closes again.
    await expect(orbitAdd(page)).toBeVisible()
    await expect(standIn(page)).toHaveCount(0)
    await orbitAdd(page).click()
    const dialog = page.getByRole('dialog', { name: 'Add transaction' })
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    // The sheet stays drawn when shut (GuidedOrbit.tsx): shut, its overlay is inert and the sheet
    // no longer modal, as dialog-focus.spec.ts checks it.
    await expect(dialog.locator('xpath=..')).toHaveAttribute('inert', '')
    await expect(page.locator('[role="dialog"][aria-modal="true"]')).toHaveCount(0)

    // Measured, not asserted: a page not opened since the update.
    await page.evaluate(() => (window.location.hash = '#transactions'))
    await expect(settledOn(page, 'page-transactions')).toBeVisible({ timeout: 30000 })
    test.info().annotations.push({
      type: 'transactions, not opened since the update',
      description: await onScreen(page),
    })
    await page.screenshot({ path: test.info().outputPath('offline-transactions-unvisited.png') })
    await context.close()
  })
})
