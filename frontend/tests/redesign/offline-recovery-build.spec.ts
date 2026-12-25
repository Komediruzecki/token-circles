/**
 * Losing the connection on a real build: at start, mid-use, and between an update notice and its
 * reload. Each case is something seen on an iPhone on 18 Dec 2026 (Firefox and Chrome there are
 * both WKWebView):
 *
 * - offline, a part of an old build that was never on the device failed to load, and the crash
 *   screen said "A new version came out". After reconnecting, Reload and Clear cache & reload did
 *   nothing. Now the screen says offline, Reload waits for the connection, and once the connection
 *   is back the page reloads by itself onto the build the origin serves.
 * - signed out and offline, the app did not load. Now the sign-in screen says signing in needs a
 *   connection, keeps one column with the keyboard up, and Continue with no account still works.
 * - signed in and offline, the app now opens and says so, and starts again once the connection is
 *   back.
 * - the connection dropping between the update notice and its Reload now ends on the new build
 *   once it is back, with no tap.
 * - signed in, opened with no connection, the quick entry said "Your categories didn't load", so
 *   nothing could be entered to wait for the connection. Now the categories and accounts of the
 *   last good read stand in, the entry waits on the device, and it lands once when back. The same
 *   on the floating + (the Guided Orbit) at phone size, where Add also closes it at once.
 *
 * Needs two builds of the same tree with different commit ids, as rail-offline.spec.ts does, built
 * with the API on the same origin and no captcha key, so nothing here reaches past 127.0.0.1:
 *
 *   VITE_API_URL= VITE_TURNSTILE_SITE_KEY= pnpm exec vite build --mode dev --outDir <first>
 *   git commit --allow-empty -m tmp
 *   VITE_API_URL= VITE_TURNSTILE_SITE_KEY= pnpm exec vite build --mode dev --outDir <second>
 *   REDESIGN_BUILD_DIR=<first> REDESIGN_UPDATE_DIR=<second> \
 *     pnpm exec playwright test -c playwright.build.config.ts offline-recovery-build
 *
 * Each build is served in turn by a static host on 127.0.0.1:3953 (OFFLINE_RECOVERY_PORT moves it)
 * that answers as the real one does: a missing file under /assets is a 404 nothing may keep, any
 * other path is index.html, and the API says nobody is signed in. Chromium only: Playwright's
 * WebKit is not the WKWebView an iPhone browser runs.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from the
   tester's own build directories */
import { expect, test } from '@playwright/test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { openQuickEntry } from '../test-helpers'
import type { Browser, BrowserContext, Page } from '@playwright/test'
import type { Server } from 'node:http'

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
const FIRST = env?.REDESIGN_BUILD_DIR
const UPDATE = env?.REDESIGN_UPDATE_DIR
const PORT = Number(env?.OFFLINE_RECOVERY_PORT || 3953)
const ORIGIN = `http://127.0.0.1:${PORT}`
const DEMO = `${ORIGIN}/?demo=mid#dashboard`

// Skipped unless given two builds: the dev server has no service worker, and no second build.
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
  '.txt': 'text/plain; charset=utf-8',
}

/** A static host for one build at a time, answering as the assets Worker and the API do. */
class Host {
  private root = ''
  private readonly server: Server

  constructor() {
    this.server = createServer((request, response) => {
      const path = decodeURIComponent(new URL(request.url ?? '/', ORIGIN).pathname)
      if (path.startsWith('/api/')) {
        // Nobody is signed in.
        response.writeHead(401, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        })
        response.end(JSON.stringify({ error: 'Unauthorized' }))
        return
      }
      let file = normalize(join(this.root, path))
      const missing =
        !file.startsWith(this.root) || !existsSync(file) || statSync(file).isDirectory()
      if (missing && path.startsWith('/assets/')) {
        // A file this build does not have, as the assets Worker answers it now.
        response.writeHead(404, { 'Cache-Control': 'no-store' })
        response.end()
        return
      }
      if (missing) file = join(this.root, 'index.html')
      response.writeHead(200, {
        'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      })
      response.end(request.method === 'HEAD' ? undefined : readFileSync(file))
    })
  }

  serve(root: string) {
    this.root = normalize(root)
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
    }
  })

/**
 * A signed-in account, for the API to answer as the Worker does: who is signed in, one profile,
 * its categories and accounts, and the entries it saved, one per key (worker migration 0059).
 * Anything else it is asked is answered with nothing to show.
 */
class Account {
  readonly saved: Array<Record<string, unknown>> = []
  readonly keysSent: string[] = []

  answer(method: string, path: string, body: string | null): { status: number; json: unknown } {
    const today = new Date().toISOString()
    if (path === '/api/auth/me') {
      return {
        status: 200,
        json: {
          id: 12,
          email: 'offline@example.test',
          email_verified: true,
          auth_provider: 'password',
        },
      }
    }
    if (path === '/api/profiles') {
      return { status: 200, json: [{ id: 1, name: 'Personal', created_at: today, is_owner: true }] }
    }
    if (path === '/api/categories') {
      return {
        status: 200,
        json: [
          {
            id: 7,
            name: 'Coffee',
            color: '#8b5a2b',
            icon: 'coffee',
            type: 'expense',
            parent_id: null,
            tax_deductible: false,
            created_at: today,
            profile_id: 1,
          },
        ],
      }
    }
    if (path === '/api/accounts') {
      return {
        status: 200,
        json: [
          {
            id: 3,
            name: 'Current account',
            type: 'checking',
            currency: 'EUR',
            balance: 812.4,
            profile_id: 1,
          },
        ],
      }
    }
    if (path === '/api/transactions' && method === 'POST') {
      const sent = JSON.parse(body ?? '{}') as Record<string, unknown>
      const key = typeof sent.client_key === 'string' ? sent.client_key : ''
      this.keysSent.push(key)
      const before = this.saved.find((row) => row.client_key === key)
      if (before) return { status: 200, json: before }
      const row = {
        beneficiary: '',
        payor: '',
        notes: '',
        exchange_rate: 1,
        amount_local: null,
        ...sent,
        id: 100 + this.saved.length,
        created_at: today,
        updated_at: today,
        profile_id: 1,
      }
      this.saved.push(row)
      return { status: 201, json: row }
    }
    if (path === '/api/transactions') {
      return {
        status: 200,
        json: { rows: this.saved, total: this.saved.length, limit: 100, offset: 0 },
      }
    }
    return { status: 200, json: method === 'GET' ? [] : {} }
  }
}

interface Phone {
  context: BrowserContext
  /** Take the connection away or give it back: the browser's, and the API's. */
  setOnline: (online: boolean) => Promise<void>
}

async function newContext(
  browser: Browser,
  mode: 'local' | 'account',
  viewport = { width: 390, height: 844 },
  account?: Account
): Promise<Phone> {
  const context = await browser.newContext({
    viewport,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'allow',
  })
  let offline = false
  // The API answers that nobody is signed in, wherever the build puts it (a dev build may name
  // another origin); offline it does not answer at all. Nothing else past this host is reached.
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) {
      if (offline) {
        await route.abort('internetdisconnected')
        return
      }
      const cors = {
        'Access-Control-Allow-Origin': ORIGIN,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] ?? '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      }
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: cors })
        return
      }
      const answer = account?.answer(request.method(), url.pathname, request.postData()) ?? {
        status: 401,
        json: { error: 'Unauthorized' },
      }
      await route.fulfill({
        status: answer.status,
        headers: { ...cors, 'Content-Type': 'application/json' },
        body: JSON.stringify(answer.json),
      })
      return
    }
    if (url.origin === ORIGIN) {
      await route.fallback()
      return
    }
    await route.abort()
  })
  await context.addInitScript((accountMode: boolean) => {
    try {
      localStorage.setItem('finance_onboarding:local', 'skipped')
      // Account mode until the page chooses otherwise (Continue with no account does).
      if (accountMode && localStorage.getItem('finance_storage_mode') === null) {
        localStorage.setItem('finance_storage_mode', 'self-hosted')
      }
    } catch {
      /* a frame without storage */
    }
  }, mode === 'account')
  return {
    context,
    setOnline: async (online: boolean) => {
      offline = !online
      await context.setOffline(!online)
    },
  }
}

/** Open `url` on the build being served and wait until its worker serves the page. */
async function installed(context: BrowserContext, url: string, ready: string): Promise<Page> {
  const page = await context.newPage()
  await page.goto(url)
  await expect(page.getByTestId(ready)).toBeVisible({ timeout: 60000 })
  await expect
    .poll(async () => (await workerState(page)).active, { timeout: 30000 })
    .toBe('activated')
  await page.reload()
  await expect(page.getByTestId(ready)).toBeVisible({ timeout: 60000 })
  expect((await workerState(page)).controlled).toBe(true)
  return page
}

/** Open the command bar (Ctrl+K), as a keyboard does. */
async function openCommandBar(page: Page) {
  await page.keyboard.press('Control+k')
  await expect(page.getByLabel('Quick entry', { exact: true })).toBeVisible({ timeout: 10000 })
}

test.describe('offline recovery', () => {
  let host: Host
  test.beforeEach(async () => {
    host = new Host()
    await host.start()
  })
  test.afterEach(async () => {
    await host.stop().catch(() => undefined)
  })

  test('a part of an old build that never reached the device: says offline, then lands on the new build once back', async ({
    browser,
  }) => {
    const { context, setOnline } = await newContext(browser, 'local')
    host.serve(FIRST as string)
    const page = await installed(context, DEMO, 'dashboard-container')

    // The deploy lands while the phone has no connection: the old build's files are gone.
    host.serve(UPDATE as string)
    await setOnline(false)
    // A page this build's worker never fetched, so it is not on the device.
    await page.evaluate(() => (window.location.hash = '#analytics'))

    const crash = page.getByTestId('crash-modal')
    await expect(crash).toBeVisible({ timeout: 30000 })
    await expect(crash).toHaveAttribute('data-cause', 'offline')
    await expect(crash.getByRole('heading')).toHaveText("You're offline")
    await expect(crash).not.toContainText('new version')
    await expect(crash).not.toContainText('Update available')
    // Nothing that clears the cache or erases data: the cache is the only copy of the app here.
    await expect(crash.getByRole('button', { name: 'Clear cache & reload' })).toHaveCount(0)
    await expect(
      crash.getByRole('button', { name: /Clear (local storage|IndexedDB)/ })
    ).toHaveCount(0)

    // Reload waits for the connection instead of firing into nothing, and says so at once.
    const reload = crash.getByTestId('crash-reload')
    await reload.click()
    await expect(reload).toHaveText('Waiting for a connection…', { timeout: 3000 })
    await expect(crash.getByTestId('crash-status')).toHaveText(
      "It reloads by itself once you're back online."
    )
    expect(await runningEntry(page)).toBe(entryOf(FIRST as string))

    // Back online: no tap. It reloads by itself, onto the build the origin serves now.
    const backAt = Date.now()
    const loaded = page.waitForEvent('load', { timeout: 30000 })
    await setOnline(true)
    await loaded
    await expect.poll(() => runningEntry(page), { timeout: 30000 }).toBe(entryOf(UPDATE as string))
    await expect(page.getByTestId('crash-modal')).toHaveCount(0)
    await expect(page.locator('[data-page-container="analytics"]')).toBeVisible({ timeout: 30000 })
    test.info().annotations.push({
      type: 'reconnect to new build drawn',
      description: `${Date.now() - backAt} ms`,
    })
    // Same page; the fresh-navigation marker, if the ladder used it, is gone from the address.
    expect(new URL(page.url()).hash).toMatch(/^#analytics(?:\?|$)/)
    expect(page.url()).not.toContain('pwa-fresh')
    await context.close()
  })

  test('offline, a bill opened from Upcoming has its menu with the loan payment, and the app stays up', async ({
    browser,
  }) => {
    // The bill editor loads that menu on demand (BillEditorLoanRow): its chunk has to come with
    // the install (SHELL_CHUNKS), as the editor's own does through the Dashboard.
    const { context, setOnline } = await newContext(browser, 'local')
    host.serve(FIRST as string)
    const page = await installed(context, DEMO, 'dashboard-container')
    await setOnline(false)

    const open = page.getByTestId('dashboard-upcoming-open').first()
    await expect(open).toBeVisible({ timeout: 30000 })
    await open.click()
    await expect(page.getByTestId('bill-modal')).toBeVisible({ timeout: 30000 })
    await page.getByTestId('bill-editor-more').click({ timeout: 15000 })
    await expect(
      page.getByTestId('bill-editor-loan-payment').or(page.getByTestId('bill-editor-unbind'))
    ).toBeVisible()
    await expect(page.getByTestId('crash-modal')).toHaveCount(0)
    await context.close()
  })

  test('signed out and offline: the sign-in screen says so, keeps one column with the keyboard up, and Continue with no account works', async ({
    browser,
  }) => {
    const { context, setOnline } = await newContext(browser, 'account')
    host.serve(UPDATE as string)
    const page = await installed(context, `${ORIGIN}/`, 'sign-in-screen')
    await expect(page.getByTestId('connection-notice')).toHaveCount(0)

    // The connection goes, and the app is opened again.
    await host.stop()
    await setOnline(false)
    await page.reload()
    await expect(page.getByTestId('sign-in-screen')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('connection-notice')).toHaveText(
      "You're offline. Connect to the internet to sign in."
    )
    await expect(page.getByTestId('crash-modal')).toHaveCount(0)

    // A portrait phone with the software keyboard up: the layout viewport cut to about 450 px,
    // as Chrome and Firefox on iOS do. Still one column, the notice and the field in view.
    await page.setViewportSize({ width: 390, height: 450 })
    await page.getByTestId('login-email').focus()
    const layout = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>('[data-test-id="sign-in-card"]')!
      const notice = document.querySelector<HTMLElement>('[data-test-id="connection-notice"]')!
      return {
        display: window.getComputedStyle(card).display,
        cardWidth: Math.round(card.getBoundingClientRect().width),
        noticeTop: Math.round(notice.getBoundingClientRect().top),
        sideScroll: document.scrollingElement!.scrollWidth > window.innerWidth,
      }
    })
    expect(layout.display, 'one column with the keyboard up').not.toBe('grid')
    expect(layout.sideScroll).toBe(false)
    expect(layout.noticeTop).toBeGreaterThanOrEqual(0)
    await expect(page.getByTestId('login-email')).toBeInViewport()

    // Continue with no account needs no network: the worker serves the reload.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByTestId('try-no-account').click()
    await expect(page.getByTestId('app-shell')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('connection-notice')).toHaveText(
      "You're offline. Your data on this device still works."
    )
    await expect(page.getByTestId('crash-modal')).toHaveCount(0)
    await context.close()
  })

  test('signed in and offline at start: the app opens and says so, and starts again once back', async ({
    browser,
  }) => {
    const { context, setOnline } = await newContext(browser, 'account')
    host.serve(UPDATE as string)
    const page = await installed(context, `${ORIGIN}/`, 'sign-in-screen')
    // This browser was on the app last time (the API says signed out once it answers).
    await page.evaluate(() => {
      localStorage.setItem('finance-screen', 'app')
    })

    await host.stop()
    await setOnline(false)
    await page.reload()
    await expect(page.getByTestId('app-shell')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('connection-notice')).toHaveText(
      "You're offline. Connect to the internet to reach your account."
    )
    await expect(page.getByTestId('sign-in-screen')).toHaveCount(0)
    await expect(page.getByTestId('crash-modal')).toHaveCount(0)

    // Back: start-up runs again with an answer, here that nobody is signed in.
    const loaded = page.waitForEvent('load', { timeout: 30000 })
    await host.start()
    await setOnline(true)
    await loaded
    await expect(page.getByTestId('sign-in-screen')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('connection-notice')).toHaveCount(0)
    await context.close()
  })

  test('signed in, opened offline: the quick entry still offers the lists, the entry waits, and it lands once when back', async ({
    browser,
  }) => {
    const account = new Account()
    const { context, setOnline } = await newContext(browser, 'account', undefined, account)
    host.serve(UPDATE as string)
    const page = await installed(context, `${ORIGIN}/#dashboard`, 'app-shell')

    // Online once: the command bar reads its lists, and keeps them for an offline start.
    await openCommandBar(page)
    await page.getByLabel('Quick entry', { exact: true }).fill('coffee 1')
    await expect(page.getByRole('button', { name: 'Add entry' })).toBeEnabled({ timeout: 15000 })
    await page.getByLabel('Quick entry', { exact: true }).fill('')
    await page.keyboard.press('Escape')

    // The app opened again with no connection: the worker serves it, nothing answers the API.
    await host.stop()
    await setOnline(false)
    await page.reload()
    await expect(page.getByTestId('app-shell')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('connection-notice')).toHaveText(
      "You're offline. Connect to the internet to reach your account."
    )

    await openCommandBar(page)
    await page.getByLabel('Quick entry', { exact: true }).fill('coffee 4.50')
    await expect(page.getByText(/categories didn.t load/i)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Add entry' })).toBeEnabled({ timeout: 15000 })
    await page.getByLabel('Quick entry', { exact: true }).press('Enter')
    await expect(
      page
        .getByRole('region', { name: 'Notifications' })
        .getByText(
          "No connection, so this entry waits on this device. It's added to your account once you're back online."
        )
    ).toBeVisible({ timeout: 15000 })
    await expect(page.getByTestId('entries-waiting')).toHaveText('1 entry waiting')
    expect(account.saved).toHaveLength(0)

    // Back: the entry goes with its key, and is in the account once.
    await host.start()
    await setOnline(true)
    await expect.poll(() => account.saved.length, { timeout: 45000 }).toBe(1)
    await expect(page.getByTestId('entries-waiting')).toHaveCount(0, { timeout: 30000 })
    expect(account.saved[0]).toMatchObject({ amount: 4.5, category_id: 7, account_id: 3 })
    expect(new Set(account.keysSent).size).toBe(1)
    // What was kept for the offline start: both lists, and no balance among them.
    await expect
      .poll(() =>
        page.evaluate(() =>
          Object.keys(localStorage)
            .filter((key) => key.startsWith('tc-quick-lists:'))
            .sort()
        )
      )
      .toEqual(['tc-quick-lists:account-12:1:accounts', 'tc-quick-lists:account-12:1:categories'])
    const kept = await page.evaluate(() =>
      localStorage.getItem('tc-quick-lists:account-12:1:accounts')
    )
    expect(kept).not.toContain('balance')
    expect(kept).not.toContain('812')

    await expect(page.getByTestId('crash-modal')).toHaveCount(0)
    await context.close()
  })

  test('signed in, opened offline: the orb offers the lists, Add closes it at once, the entry waits, and it lands once when back', async ({
    browser,
  }) => {
    const account = new Account()
    const { context, setOnline } = await newContext(browser, 'account', undefined, account)
    host.serve(UPDATE as string)
    const page = await installed(context, `${ORIGIN}/#dashboard`, 'app-shell')
    const orbDialog = page.locator(
      '[role="dialog"][aria-label="Add transaction"][aria-modal="true"]'
    )

    // Online once: the orb reads its lists, and keeps them for an offline start.
    let orb = await openQuickEntry(page)
    await orb.getByRole('button', { name: '1', exact: true }).tap()
    await orb.getByRole('button', { name: 'Next', exact: true }).tap()
    await expect(orb.getByTestId('orbit-category').first()).toBeVisible({ timeout: 15000 })
    await orb.getByRole('button', { name: 'Close' }).tap()
    await expect(orbDialog).toHaveCount(0)

    // Opened again with no connection: the worker serves it, nothing answers the API.
    await host.stop()
    await setOnline(false)
    await page.reload()
    await expect(page.getByTestId('app-shell')).toBeVisible({ timeout: 30000 })

    orb = await openQuickEntry(page)
    for (const digit of '50') await orb.getByRole('button', { name: digit, exact: true }).tap()
    await orb.getByRole('button', { name: 'Next', exact: true }).tap()
    await expect(orb.getByRole('button', { name: 'Coffee', exact: true })).toBeVisible({
      timeout: 5000,
    })
    await orb.getByRole('button', { name: 'Coffee', exact: true }).tap()
    const add = orb.getByRole('button', { name: /^Add / })
    await expect(add).toBeEnabled()
    const tappedAt = Date.now()
    await add.tap()
    await expect(orbDialog).toHaveCount(0, { timeout: 1500 })
    test.info().annotations.push({
      type: 'orb closed after Add',
      description: `${Date.now() - tappedAt} ms`,
    })
    await expect(
      page
        .getByRole('region', { name: 'Notifications' })
        .getByText(
          "No connection, so this entry waits on this device. It's added to your account once you're back online."
        )
    ).toBeVisible()
    await expect(page.getByTestId('entries-waiting')).toHaveText('1 entry waiting')
    expect(account.saved).toHaveLength(0)

    await host.start()
    await setOnline(true)
    await expect.poll(() => account.saved.length, { timeout: 45000 }).toBe(1)
    await expect(page.getByTestId('entries-waiting')).toHaveCount(0, { timeout: 30000 })
    expect(account.saved[0]).toMatchObject({ amount: 50, category_id: 7, account_id: 3 })
    expect(new Set(account.keysSent).size).toBe(1)
    await expect(page.getByTestId('crash-modal')).toHaveCount(0)
    await context.close()
  })

  test('the connection drops between the update notice and Reload: it updates by itself once back', async ({
    browser,
  }) => {
    const { context, setOnline } = await newContext(browser, 'local')
    host.serve(FIRST as string)
    const page = await installed(context, DEMO, 'dashboard-container')

    host.serve(UPDATE as string)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    const notice = page.getByRole('region', { name: 'Notifications' }).getByRole('button', {
      name: 'Reload',
    })
    await expect(notice).toBeVisible({ timeout: 45000 })

    await setOnline(false)
    await notice.click()
    const overlay = page.getByTestId('update-overlay')
    await expect(overlay.getByRole('heading')).toHaveText("You're offline", { timeout: 3000 })
    await expect(overlay).toContainText("It carries on by itself once you're back online.")
    expect(await runningEntry(page)).toBe(entryOf(FIRST as string))

    const loaded = page.waitForEvent('load', { timeout: 30000 })
    await setOnline(true)
    await loaded
    await expect.poll(() => runningEntry(page), { timeout: 30000 }).toBe(entryOf(UPDATE as string))
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await context.close()
  })
})
