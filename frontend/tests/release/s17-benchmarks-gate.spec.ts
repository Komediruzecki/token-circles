/**
 * The benchmarks gate in the production build (circles part 2, design.md section 3): until a lawyer
 * has read the copy, prod holds back the benchmark cards, the free-money question and check, the
 * Dashboard gauge's band, and setup's region and household questions. The ledger, the circle views
 * and the questions that feed them show. Dev and every local build show everything, so only a
 * production build can show the gate closed.
 *
 * Like s15, it needs a PRODUCTION build of the candidate and is skipped without one:
 *
 *   VITE_API_URL=http://127.0.0.1:9 pnpm exec vite build && cp -r dist <builds>/rc
 *   RELEASE_BUILDS_DIR=<builds> pnpm run test:e2e:release tests/release/s17-benchmarks-gate.spec.ts
 *
 * The build is served by a Playwright page route on a made-up origin, with service workers blocked
 * and every other request aborted, so nothing leaves the machine. Local-first, on the demo data,
 * with US dollars as the base currency: the circles then compare with the US, where free money is
 * asked about, so an open gate would show its check (the demo's euros read as the EU, where it
 * never shows, gate or not). A build with the gate open fails this spec, its scripts holding the
 * held-back copy included.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from
   RELEASE_BUILDS_DIR, the tester's own build of the candidate */
import { expect, test } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'

const BUILDS = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  ?.env?.RELEASE_BUILDS_DIR
const ORIGIN = 'http://127.0.0.1:3812'

// Skipped unless a production build is given: dev opens the gate, so only prod shows it closed.
test.skip(!BUILDS, 'set RELEASE_BUILDS_DIR to a folder holding the candidate build as rc/')

/** Serve the candidate's production build to this tab, as a static host with an SPA fallback. */
async function serveCandidate(page: Page, fetched: string[]): Promise<void> {
  const root = join(BUILDS as string, 'rc')
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== ORIGIN) return route.abort()
    fetched.push(url.pathname)
    let file = join(root, decodeURIComponent(url.pathname))
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html')
    return route.fulfill({ path: file, headers: { 'Cache-Control': 'no-store' } })
  })
}

/**
 * Held-back copy, a few lines of each part that a production build compiles out
 * (__BENCHMARKS_SHOWN__ in vite.config.ts): the free-money questions (DE, HR, UK, US), setup's
 * region and household questions and the lead of its About this space, the housing card's tenure
 * question, how the region was set, and the How you compare heading. These lines are in no file it
 * ships, fetched or not. Not every held-back word is: the benchmark cards' own chunk (cards-*.js,
 * with benchmarks.json and the cards' words) still ships, never fetched while the gate is closed, and
 * short labels beside them, such as the gauge's "No goal of your own yet.", are only hidden at run time.
 */
const HELD_BACK = [
  'salary conversion',
  'voluntary 3rd pillar pension fund',
  'Are you enrolled in your workplace pension',
  'Does your employer match your 401(k)',
  'Where do you live?',
  'We compare your numbers with official statistics',
  'Who does this space cover?',
  'Another EU country',
  'How do you live?',
  'Rent social housing',
  'going by your base currency',
  'Both are optional. They pick the official figures we compare your numbers with.',
  'How you compare',
]

/** Dev-only preview strings that must never ship in production builds. */
const DEV_ONLY = [
  'tc_dev_explore_all_levels',
  'tc_dev_explore_region',
  'Explore all levels (preview)',
  'Dev preview: exploring all 7 circles',
  'Exit preview',
  'Preview mode is active on Progress',
]

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((to) => {
    window.location.hash = to
  }, hash)
}

test.describe('circles part 2: the benchmarks gate in the production build', () => {
  test("the held-back copy is in none of the build's scripts @release", () => {
    const assets = join(BUILDS as string, 'rc', 'assets')
    const scripts = readdirSync(assets)
      .filter((name) => name.endsWith('.js'))
      .map((name) => readFileSync(join(assets, name), 'utf8'))
      .join('\n')
    // The questions every build asks are there, so these are the app's scripts.
    expect(scripts).toContain('Do you set aside money for yearly bills each month?')
    expect(HELD_BACK.filter((line) => scripts.includes(line))).toEqual([])
    expect(DEV_ONLY.filter((line) => scripts.includes(line))).toEqual([])
  })

  test('the gated pieces are held back, and the circles show @release', async ({ browser }) => {
    test.setTimeout(240_000)
    const context = await browser.newContext({ serviceWorkers: 'block' })
    await context.route('**/*', (route) => route.abort())
    const page = await context.newPage()
    const fetched: string[] = []
    await serveCandidate(page, fetched)
    try {
      await page.goto(`${ORIGIN}/robots.txt`)
      await page.evaluate(() => {
        localStorage.setItem('finance_storage_mode', 'serverless')
        // The base currency names the region: dollars read as the US, a free-money region.
        localStorage.setItem('localCurrency', 'USD')
      })
      await page.goto(`${ORIGIN}/`)
      await expect(page.getByTestId('profile-dropdown-btn')).toContainText('Example', {
        timeout: 120_000,
      })

      // The circles show: the ledger's seven rows, and a circle's view with its checks.
      await go(page, 'progress')
      await expect(page.locator('[data-circle-row]')).toHaveCount(7, { timeout: 60_000 })
      await expect(page.getByTestId('explore-levels-banner')).toHaveCount(0)
      await go(page, 'progress/4')
      const view = page.getByTestId('circle-view')
      await expect(view.getByTestId('circle-checks')).toBeVisible({ timeout: 60_000 })
      await view.getByTestId('circle-fold-numbers').locator('summary').click()
      await expect(view.getByTestId('circle-numbers')).toBeVisible()
      await expect(view.getByTestId('circle-numbers'), 'dollars, so the US').toContainText('$')

      // Held back: How you compare and its cards, and the free-money check and question, which
      // the US would have with the gate open.
      await expect(view.getByTestId('circle-compare')).toHaveCount(0)
      await expect(view.locator('[data-check="free-money"]')).toHaveCount(0)
      await expect(view.getByTestId('circle-question-free-money')).toHaveCount(0)
      await expect(view).not.toContainText('How you compare')

      // Held back on Dashboard (Wealth focus view): the gauge's typical band, its sentence and the
      // region it compares with. The gauge shows, aiming for 20% as it does without the band.
      await go(page, 'dashboard')
      await page.getByTestId('dashboard-focus-wealth').click()
      const gauge = page.getByTestId('savings-gauge')
      await expect(gauge.getByTestId('savings-gauge-title')).toBeVisible({ timeout: 60_000 })
      await expect(gauge.getByTestId('gauge-goal')).toHaveCount(1)
      await expect(gauge.getByTestId('gauge-band')).toHaveCount(0)
      await expect(gauge.getByTestId('savings-gauge-compare')).toHaveCount(0)
      await expect(gauge.getByTestId('savings-gauge-region')).toHaveCount(0)
      await expect(gauge).not.toContainText('Typical in')

      // About this space lists the circles' answers, without setup's region question.
      await go(page, 'settings')
      await page.getByTestId('settings-tab-general').click()
      const space = page.getByTestId('settings-about-space')
      await expect(space.getByTestId('settings-circle-answers')).toBeVisible({ timeout: 30_000 })
      await expect(space).not.toContainText('Where do you live?')
      await expect(space.getByTestId('settings-space-region')).toHaveCount(0)
      await expect(space.getByTestId('explore-all-levels-card')).toHaveCount(0)
      await expect(space.getByTestId('explore-all-levels-toggle')).toHaveCount(0)

      // The cards' chunk, benchmarks.json with it, was never fetched.
      expect(fetched.filter((path) => /\/(cards|benchmarks)[-.]/.test(path))).toEqual([])
    } finally {
      await context.close()
    }
  })
})
