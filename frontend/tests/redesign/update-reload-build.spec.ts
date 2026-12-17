/**
 * Reload on the update notice: what the tap shows, and how long it takes to reach the new build.
 *
 * A deploy is usually found by the version poll (it runs on every return to the tab), not by the
 * browser's own worker check (throttled to once in 15 minutes). Before this spec's fix, the poll
 * raised the notice at once, so Reload had to download and install the whole new worker after the
 * tap, and the page sat unchanged for those seconds with the notice already gone. Now the poll
 * starts the install and holds the notice until the worker is waiting, and the tap raises an
 * "Updating" overlay at once.
 *
 * Needs two builds with different commit ids, as rail-offline.spec.ts does:
 *
 *   REDESIGN_BUILD_DIR=<first> REDESIGN_UPDATE_DIR=<second> \
 *     pnpm exec playwright test -c playwright.build.config.ts update-reload-build
 *
 * Each build is served in turn by a static host on 127.0.0.1:3952 (UPDATE_RELOAD_PORT moves it).
 * Local-first, on the demo data.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from the
   tester's own build directories */
import { expect, test } from '@playwright/test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import type { Page } from '@playwright/test'
import type { Server } from 'node:http'

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
const FIRST = env?.REDESIGN_BUILD_DIR
const UPDATE = env?.REDESIGN_UPDATE_DIR
const PORT = Number(env?.UPDATE_RELOAD_PORT || 3952)
const ORIGIN = `http://127.0.0.1:${PORT}`
const APP = `${ORIGIN}/?demo=mid#dashboard`
/** Added to every response, to stand in for a phone's round trip. 0 on CI. */
const LATENCY_MS = Number(env?.UPDATE_RELOAD_LATENCY_MS || 0)

// Skipped unless given two builds: the dev server has no service worker to update.
test.skip(!FIRST || !UPDATE, 'set REDESIGN_BUILD_DIR and REDESIGN_UPDATE_DIR to two dev builds')
test.describe.configure({ mode: 'default', timeout: 180000 })

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}

/** A static host for one build at a time; every path that is not a file answers index.html. */
class Host {
  private root = ''
  private readonly server: Server

  constructor() {
    this.server = createServer((request, response) => {
      const path = decodeURIComponent(new URL(request.url ?? '/', ORIGIN).pathname)
      let file = normalize(join(this.root, path))
      if (!file.startsWith(this.root) || !existsSync(file) || statSync(file).isDirectory()) {
        file = join(this.root, 'index.html')
      }
      const body = readFileSync(file)
      setTimeout(() => {
        response.writeHead(200, {
          'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
          'Cache-Control': 'no-store',
        })
        response.end(body)
      }, LATENCY_MS)
    })
  }

  serve(root: string) {
    this.root = normalize(root)
  }

  start() {
    return new Promise<void>((done) => this.server.listen(PORT, '127.0.0.1', done))
  }

  stop() {
    this.server.closeAllConnections()
    return new Promise<void>((done) => {
      this.server.close(() => {
        done()
      })
    })
  }
}

/** The entry script a build's index.html loads: which build a page is running. */
const entryOf = (build: string) => {
  const match = /assets\/index-[\w-]+\.js/.exec(readFileSync(join(build, 'index.html'), 'utf8'))
  if (!match) throw new Error(`no entry script in ${build}/index.html`)
  return match[0]
}

const runningEntry = (page: Page) =>
  page
    .evaluate(() =>
      [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')]
        .map((script) => new URL(script.src).pathname.slice(1))
        .find((src) => src.startsWith('assets/index-'))
    )
    .catch(() => undefined)

const workerState = (page: Page) =>
  page.evaluate(async () => {
    const registration = await window.navigator.serviceWorker.getRegistration()
    return {
      controlled: window.navigator.serviceWorker.controller !== null,
      active: registration?.active?.state ?? null,
      waiting: registration?.waiting?.state ?? null,
      installing: registration?.installing?.state ?? null,
    }
  })

test.describe('Reload on the update notice', () => {
  let host: Host
  test.beforeEach(async () => {
    host = new Host()
    await host.start()
  })
  test.afterEach(async () => {
    await host.stop().catch(() => undefined)
  })

  test('the new worker is ready before the notice, and the tap shows progress until it takes over', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      serviceWorkers: 'allow',
    })
    await context.addInitScript(() => {
      try {
        localStorage.setItem('finance_onboarding:local', 'skipped')
      } catch {
        /* a frame without storage */
      }
      // Stamp the tap, the first moment the update overlay is drawn, and when each document's
      // navigation started. sessionStorage survives the reload, so the old page's stamps are
      // readable on the new one even when the overlay lived only milliseconds.
      document.addEventListener(
        'click',
        (event) => {
          const button = (event.target as Element | null)?.closest('button')
          if (button?.textContent?.trim() === 'Reload') {
            sessionStorage.setItem('e2e-tap-at', String(Date.now()))
          }
        },
        true
      )
      new MutationObserver(() => {
        if (sessionStorage.getItem('e2e-overlay-at')) return
        if (document.querySelector('[data-test-id="update-overlay"]')) {
          sessionStorage.setItem('e2e-overlay-at', String(Date.now()))
        }
      }).observe(document, { childList: true, subtree: true })
    })
    const page = await context.newPage()

    // The first build, installed and in control.
    host.serve(FIRST as string)
    await page.goto(APP)
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await expect
      .poll(async () => (await workerState(page)).active, { timeout: 30000 })
      .toBe('activated')
    await page.reload()
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    expect((await workerState(page)).controlled).toBe(true)

    // The deploy lands; the user comes back to the tab, which runs the version poll.
    host.serve(UPDATE as string)
    const deployedAt = Date.now()
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    const reload = page.getByRole('region', { name: 'Notifications' }).getByRole('button', {
      name: 'Reload',
    })
    await expect(reload).toBeVisible({ timeout: 45000 })
    const noticeAt = Date.now()
    const atNotice = await workerState(page)

    const tapAt = Date.now()
    const loaded = page.waitForEvent('load', { timeout: 30000 })
    await reload.click()
    await loaded
    const reloadedAt = Date.now()
    await expect.poll(() => runningEntry(page), { timeout: 30000 }).toBe(entryOf(UPDATE as string))
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    const drawnAt = Date.now()
    const stamps = await page.evaluate(() => ({
      tap: Number(sessionStorage.getItem('e2e-tap-at') ?? '0'),
      overlay: Number(sessionStorage.getItem('e2e-overlay-at') ?? '0'),
      navigationStart: Math.round(window.performance.timeOrigin),
    }))
    const tappedAt = stamps.tap || tapAt

    const timings = {
      latencyMs: LATENCY_MS,
      deployToNoticeMs: noticeAt - deployedAt,
      workerAtNotice: atNotice,
      tapToOverlayMs: stamps.overlay ? stamps.overlay - tappedAt : null,
      tapToNavigationMs: stamps.navigationStart - tappedAt,
      tapToLoadMs: reloadedAt - tappedAt,
      tapToNewBuildDrawnMs: drawnAt - tappedAt,
    }
    test.info().annotations.push({ type: 'timings', description: JSON.stringify(timings) })
    console.info('update-reload timings', JSON.stringify(timings))

    // The notice went up only once the new worker had installed, so the tap is a swap.
    expect.soft(atNotice.waiting, 'new worker waiting when the notice shows').toBe('installed')
    // The tap drew the overlay at once (well inside one frame budget plus the click round trip).
    expect.soft(timings.tapToOverlayMs, 'the overlay appeared after the tap').not.toBeNull()
    expect.soft(timings.tapToOverlayMs ?? Infinity).toBeLessThan(100)
    // A swap to a worker that is already installed is fast: no download after the tap.
    expect.soft(timings.tapToNavigationMs).toBeLessThan(1000)
    await context.close()
  })
})
