/**
 * The Dashboard never sits on "Loading..." for a read that does not answer, and the card whose read
 * failed says why, with Try again that works once the read answers, at a phone's width and a
 * desktop's.
 *
 * The page read its tag list and its heatmap in a way that suspended the whole page, so a tag read
 * that never answered held the Dashboard on "Loading..." for good: what a phone on a stalled
 * connection showed. Each case here routes the Dashboard's first read, /api/dashboard (the summary,
 * Where it went, Upcoming and the recent entries), the way a phone or Cloudflare can answer it.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './test-helpers'
import type { Page, Route } from '@playwright/test'

const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 1280, height: 800 },
] as const

const CLOUDFLARE_522 = `<!DOCTYPE html><html lang="en-US"><head><title>sample.invalid | 522: Connection timed out</title></head>
<body><div id="cf-error-details"><h1>Connection timed out</h1><p>Error code 522</p></div></body></html>`

interface Case {
  name: string
  /** What the summary card says in place of its figures. */
  says: string
  fail: (route: Route) => Promise<void> | void
}

const CASES: Case[] = [
  {
    name: 'never answers',
    says: "Couldn't load this. Try again.",
    fail: () => {
      // No answer, ever: the read's 20 s deadline has to end it.
    },
  },
  {
    name: 'answers 429 with Retry-After',
    says: 'Too many requests just now. Try again in 30 seconds.',
    fail: (route) =>
      route.fulfill({
        status: 429,
        headers: { 'retry-after': '30' },
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Too many requests' }),
      }),
  },
  {
    name: 'answers 503',
    says: "Couldn't load this. Try again.",
    fail: (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Service unavailable' }),
      }),
  },
  {
    name: "answers with Cloudflare's 522 page",
    says: "Couldn't load this. Try again.",
    fail: (route) => route.fulfill({ status: 522, contentType: 'text/html', body: CLOUDFLARE_522 }),
  },
  {
    name: 'fails on the network',
    says: "Couldn't reach Token Circles. Check your connection and try again.",
    fail: (route) => route.abort('failed'),
  },
]

/** Route `path`: failing in `how` until `answer()` is called, then answered for real. */
async function routeRead(page: Page, path: string, how: Case['fail']): Promise<() => void> {
  let answering = false
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      if (answering) await route.continue()
      else await how(route)
    }
  )
  return () => {
    answering = true
  }
}

for (const viewport of VIEWPORTS) {
  test.describe(`the Dashboard at ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport })

    test('draws its cards while the tag list never answers', async ({ page }) => {
      test.setTimeout(60_000)
      await routeRead(page, '/api/tags', () => {
        // Never answers.
      })
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15_000 })
      await expect(page.locator('[data-page-loader]')).toHaveCount(0)
      await expect(page.getByTestId('dashboard-metrics')).toBeVisible()
      await expect(page.getByTestId('dashboard-metrics').locator('[role="alert"]')).toHaveCount(0)
    })

    for (const testCase of CASES) {
      test(`says why when its first read ${testCase.name}, and Try again loads it`, async ({
        page,
      }) => {
        test.setTimeout(90_000)
        const answer = await routeRead(page, '/api/dashboard', testCase.fail)
        await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
        // The page itself draws while the read is out.
        await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15_000 })

        const summary = page.getByTestId('dashboard-metrics')
        const failure = summary.locator('[role="alert"]')
        // Within the read's 20 s deadline, with room for a slow start.
        await expect(failure).toContainText(testCase.says, { timeout: 30_000 })
        await expect(page.locator('body')).not.toContainText('Error code 522')
        await expect(page.locator('body')).not.toContainText('Service unavailable')

        answer()
        await summary.getByRole('button', { name: 'Try again' }).click()
        await expect(failure).toHaveCount(0, { timeout: 30_000 })
        await expect(
          page.locator('[data-test-id="dashboard-container"] [role="alert"]')
        ).toHaveCount(0)
      })
    }
  })
}
