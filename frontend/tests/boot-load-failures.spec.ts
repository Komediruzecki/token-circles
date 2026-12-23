/**
 * Start-up never waits without a word, and a failed start says why, at a phone's width and a
 * desktop's.
 *
 * Signed in, start-up reads the profile list before it draws the Dashboard. That read had no
 * deadline and its failure was swallowed, so a phone on a stalled connection sat on the boot
 * screen for good. Each case routes that read the way a phone or Cloudflare can answer it, and
 * asserts the boot screen's notice for the reason within the deadline (20 s for a read,
 * core/apiFetch.ts), then that Try again (or the wait running out, for a 429) opens the Dashboard
 * once the read answers, with no page reload.
 *
 * Also here: a reload while requests are on their way logs nothing, and local-first start-up held
 * by another tab's connection to the local database says to close it, then carries on by itself.
 */
import { expect, test } from '@playwright/test'
import { bootApp } from './boot'
import { onboardingDecided } from './onboarding-decided'
import { deleteAccount, signIn, signUpAndIn } from './own-account'
import { E2E_BASE } from './test-helpers'
import type { Page, Route } from '@playwright/test'

const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 1280, height: 800 },
] as const

/** Cloudflare's page for an origin that does not answer: HTML, not JSON. */
const CLOUDFLARE_522 = `<!DOCTYPE html><html lang="en-US"><head><title>sample.invalid | 522: Connection timed out</title></head>
<body><div id="cf-error-details"><h1>Connection timed out</h1><p>Error code 522</p></div></body></html>`

interface Case {
  name: string
  kind: string
  title: string
  /** How the routed read answers while it fails. */
  fail: (route: Route) => Promise<void> | void
  /** Try again is pressed; a 429 tries again by itself when its wait ends. */
  retriesByItself?: boolean
}

const CASES: Case[] = [
  {
    name: 'never answers',
    kind: 'timeout',
    title: 'Token Circles is taking too long',
    fail: () => {
      // No answer, ever: the request's deadline has to end it.
    },
  },
  {
    name: 'answers 429 with Retry-After',
    kind: 'rate-limited',
    title: 'Too many requests',
    fail: (route) =>
      route.fulfill({
        status: 429,
        // As the Worker answers a page on another address (its exposeHeaders, worker/src/index.ts).
        headers: { 'retry-after': '4', 'access-control-expose-headers': 'Retry-After' },
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Too many requests' }),
      }),
    retriesByItself: true,
  },
  {
    name: 'answers 503',
    kind: 'server',
    title: 'Token Circles hit a problem',
    fail: (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Service unavailable' }),
      }),
  },
  {
    name: "answers with Cloudflare's 522 page",
    kind: 'server',
    title: 'Token Circles hit a problem',
    fail: (route) => route.fulfill({ status: 522, contentType: 'text/html', body: CLOUDFLARE_522 }),
  },
  {
    name: 'fails on the network',
    kind: 'unreachable',
    title: "Can't reach Token Circles",
    fail: (route) => route.abort('failed'),
  },
]

/** Route the profile list: failing in `how` until `answer()` is called, then answered for real. */
async function routeProfiles(page: Page, how: Case['fail']): Promise<() => void> {
  let answering = false
  await page.route(
    (url) => url.pathname === '/api/profiles',
    async (route) => {
      if (answering) await route.continue()
      else await how(route)
    }
  )
  return () => {
    answering = true
  }
}

/** Marks the page, so a recovery that reloaded it shows: the mark is gone after a reload. */
async function markPage(page: Page) {
  await page.evaluate(() => {
    ;(window as unknown as { __noReload?: boolean }).__noReload = true
  })
}

async function expectNoReload(page: Page) {
  expect(
    await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload === true)
  ).toBe(true)
}

for (const viewport of VIEWPORTS) {
  test.describe(`start-up at ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport })

    for (const testCase of CASES) {
      test(`says why when the profile list ${testCase.name}, and Try again opens the Dashboard`, async ({
        page,
      }) => {
        test.setTimeout(90_000)
        const answer = await routeProfiles(page, testCase.fail)
        await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
        await markPage(page)

        if (testCase.kind === 'timeout') {
          // Past 8 s the boot screen says it is still loading, and what for.
          await expect(page.getByTestId('boot-still-loading')).toHaveText(
            'Still loading. Loading your profiles from Token Circles.',
            { timeout: 15_000 }
          )
        }

        const failure = page.getByTestId('boot-failure')
        // Within the read's 20 s deadline, with room for a slow start.
        await expect(failure).toHaveAttribute('data-kind', testCase.kind, { timeout: 30_000 })
        await expect(failure.locator('h1')).toHaveText(testCase.title)
        await expect(page.getByTestId('boot-failure-reload')).toBeVisible()
        await expect(page.locator('body')).not.toContainText('522')
        await expect(page.locator('body')).not.toContainText('Service unavailable')

        answer()
        if (testCase.retriesByItself) {
          await expect(failure).toContainText('Trying again in')
        } else {
          await page.getByTestId('boot-failure-retry').click()
        }
        await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })
        await expect(failure).toHaveCount(0)
        await expectNoReload(page)
      })
    }
  })
}

/** No sideways scroll, and every button on the failure screen a 44 px target inside the page. */
async function failureFits(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(overflow, 'no sideways scroll').toBeLessThanOrEqual(0)
  const width = page.viewportSize()!.width
  for (const button of await page.getByTestId('boot-failure').locator('button').all()) {
    const box = (await button.boundingBox())!
    expect(Math.round(box.height), 'a 44 px target').toBeGreaterThanOrEqual(44)
    expect(box.x, 'inside the page').toBeGreaterThanOrEqual(0)
    expect(box.x + box.width, 'inside the page').toBeLessThanOrEqual(width)
  }
}

const SERVER_FAILS = (route: Route) =>
  route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'Service unavailable' }),
  })

for (const viewport of VIEWPORTS) {
  test.describe(`a start that keeps failing, at ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport })

    test('offers Open anyway once Try again failed too, which opens on the remembered profile and says why', async ({
      page,
    }) => {
      test.setTimeout(120_000)
      const answer = await routeProfiles(page, SERVER_FAILS)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await markPage(page)

      const failure = page.getByTestId('boot-failure')
      await expect(failure).toHaveAttribute('data-kind', 'server', { timeout: 30_000 })
      // Signed in, Sign out is there from the first failure; Open anyway once trying again failed.
      await expect(page.getByTestId('boot-failure-sign-out')).toBeVisible()
      await expect(page.getByTestId('boot-failure-open-anyway')).toHaveCount(0)
      await page.getByTestId('boot-failure-retry').click()
      await expect(page.getByTestId('boot-failure-open-anyway')).toBeVisible({ timeout: 30_000 })
      await failureFits(page)

      await page.getByTestId('boot-failure-open-anyway').click()
      await expect(failure).toHaveCount(0)
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })
      await expect(page.getByTestId('connection-notice')).toContainText(
        "Token Circles isn't answering right now."
      )
      // The profile list is read again 5 s after Open anyway; once it answers, the notice goes.
      answer()
      await expect(page.getByTestId('connection-notice')).toHaveCount(0, { timeout: 30_000 })
      await expectNoReload(page)
    })
  })
}

test.describe('a start that fails, signed in, at 360 x 800', () => {
  test('Sign out ends the session for good, though the Worker did not hear the logout then', async ({
    browser,
  }) => {
    test.setTimeout(150_000)
    // An account of its own: this sign-out is real, and the run's other cases share their session.
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      viewport: { width: 360, height: 800 },
    })
    const page = await context.newPage()
    const { email } = await signUpAndIn(context)
    try {
      await bootApp(context, 'server', email)
      await routeProfiles(page, SERVER_FAILS)
      // Token Circles does not answer the logout either, as when start-up fails.
      await page.route(
        (url) => url.pathname === '/api/auth/logout',
        (route) => route.abort('failed')
      )
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('boot-failure')).toHaveAttribute('data-kind', 'server', {
        timeout: 30_000,
      })
      await failureFits(page)
      await page.getByTestId('boot-failure-sign-out').click()
      await expect(page.getByTestId('sign-in-screen')).toBeVisible({ timeout: 10_000 })
      // Nothing reached the Worker: its session still holds.
      expect((await context.request.get(`${E2E_BASE}/api/auth/me`)).status()).toBe(200)

      // The tab goes, and Token Circles is opened again once it answers: the start never shows
      // the session signed out, and ends it by its id (core/pendingSignOut.ts).
      await page.close()
      const next = await context.newPage()
      await next.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(next.getByTestId('sign-in-screen')).toBeVisible({ timeout: 30_000 })
      await expect(next.getByTestId('app-shell')).toHaveCount(0)
      await expect
        .poll(async () => (await context.request.get(`${E2E_BASE}/api/auth/me`)).status(), {
          timeout: 15_000,
        })
        .toBe(401)
    } finally {
      await signIn(context, email).catch(() => undefined)
      await deleteAccount(context, email)
      await context.close()
    }
  })
})

test.describe('a sign-in check that never answers', () => {
  test.use({ viewport: { width: 360, height: 800 } })

  test('opens the app last seen, says Token Circles is not answering, and loads once it answers', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    // A browser that was on the app last time, as a phone that opens it every day is.
    await page.addInitScript(() => {
      localStorage.setItem('finance-screen', 'app')
    })
    // The first check never answers. Start-up asks again until one does (core/startAgain.ts); those
    // wait here until the notice has been read, then answer.
    let asked = 0
    const held: Array<() => void> = []
    let holding = true
    await page.route(
      (url) => url.pathname === '/api/auth/me',
      async (route) => {
        asked += 1
        if (asked === 1) return
        if (holding) {
          await new Promise<void>((resolve) => {
            held.push(resolve)
          })
        }
        await route.continue().catch(() => undefined)
      }
    )
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('boot-still-loading')).toHaveText(
      'Still loading. Checking your sign-in with Token Circles.',
      { timeout: 15_000 }
    )
    await expect(page.getByTestId('connection-notice')).toHaveText(
      "Token Circles isn't answering right now. Your account loads once it does.",
      { timeout: 30_000 }
    )
    // The check that answers starts the app again with its answer, and the notice goes.
    holding = false
    for (const answer of held.splice(0)) answer()
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 45_000 })
    await expect(page.getByTestId('connection-notice')).toHaveCount(0, { timeout: 45_000 })
  })
})

test.describe('a reload while requests are on their way', () => {
  test('logs nothing: the browser cancelled them, nothing failed', async ({ page }) => {
    test.setTimeout(60_000)
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })
    await page.evaluate(() => {
      localStorage.removeItem('app_logs')
    })
    // Every read the Dashboard makes from here on waits, so a reload finds them on their way.
    const held = (url: URL) => url.pathname.startsWith('/api/') && url.pathname !== '/api/auth/me'
    await page.route(held, () => {
      // Held until the reload cancels it.
    })
    // The app reads everything again on a reconnect (core/dataRevalidation.ts).
    await page.evaluate(() => {
      window.dispatchEvent(new Event('online'))
    })
    await page.waitForTimeout(1500)
    await page.unroute(held)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })

    const errors = await page.evaluate(() => {
      const logs = JSON.parse(localStorage.getItem('app_logs') ?? '[]') as Array<{
        level: string
        message: string
      }>
      return logs.filter((entry) => entry.level === 'error').map((entry) => entry.message)
    })
    expect(errors).toEqual([])
  })
})

test.describe('local-first start-up held by another tab', () => {
  test('says to close the other tab, then carries on by itself once it closes', async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    const context = await browser.newContext({
      baseURL: E2E_BASE,
      storageState: { cookies: [], origins: [] },
      viewport: { width: 360, height: 800 },
    })
    try {
      await context.addInitScript(
        (decided) => {
          localStorage.setItem('finance_storage_mode', 'serverless')
          localStorage.setItem('darkMode', 'false')
          for (const [key, value] of decided) localStorage.setItem(key, value)
        },
        onboardingDecided(['local'])
      )
      // The other tab: an older build holding the local database open at v12, which never lets
      // go on its own, as builds before the connection handlers did not.
      const older = await context.newPage()
      await older.goto(`${E2E_BASE}/favicon.svg`)
      await older.evaluate(async (base) => {
        const { createV12Schema } = (await import(
          /* @vite-ignore */ `${base}/src/core/storage/__tests__/v12Schema.ts`
        )) as { createV12Schema: (db: IDBDatabase) => void }
        await new Promise<void>((resolve, reject) => {
          const request = indexedDB.open('finance-manager', 12)
          request.onupgradeneeded = () => {
            createV12Schema(request.result)
          }
          request.onsuccess = () => {
            ;(window as unknown as { held: IDBDatabase }).held = request.result
            resolve()
          }
          request.onerror = () => {
            reject(new Error('the older tab could not open the database'))
          }
        })
      }, E2E_BASE)

      const page = await context.newPage()
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      const failure = page.getByTestId('boot-failure')
      await expect(failure).toHaveAttribute('data-kind', 'storage', { timeout: 30_000 })
      await expect(failure.locator('h1')).toHaveText("Can't open your data on this device")
      await expect(failure.locator('p')).toHaveText(
        'Another Token Circles tab or window is holding this update up. Close Token Circles everywhere else on this device, the installed app too, and this one carries on by itself.'
      )

      await older.close()
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 60_000 })
      await expect(failure).toHaveCount(0)
    } finally {
      await context.close()
    }
  })
})
