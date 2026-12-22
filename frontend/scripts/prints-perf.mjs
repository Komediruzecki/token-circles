// ============================================================
// prints-perf: what Progress costs on a slow phone with 26 years of entries, in the built app.
//
// Opens the app local-first on the example profiles (every month from 2000-01, so 26 prints and a
// plate) at 390x844 and DPR 3, throttles the CPU through CDP, opens Progress and records the main
// thread's long tasks in two windows, and the page's markup:
//
//   open    from asking for Progress until its circles, newest print, years and badges are on the
//           page and its opening motion has run.
//   sheet   from pressing the newest print until it is large in its sheet and paged one back.
//
// Budget: no task over 50 ms in either window at 4x, and under 150 kB of markup.
//
// Run it by hand before a release, not in CI, where load invents timings. Against a production
// build in dist/, on a port of your own. vite.config.ts writes the export pages and version.json to
// dist/ whatever --outDir says, so a build elsewhere goes without them, or fails with ENOENT when
// there is no dist/ yet.
//   cd frontend && pnpm run build && pnpm exec vite preview --port 3995 --strictPort
//   BASE_URL=http://127.0.0.1:3995 node scripts/prints-perf.mjs
//
// Env vars:
//   BASE_URL   app URL (default http://127.0.0.1:3800)
//   CPU        throttle rates to measure, comma-separated (default 1,4,6)
//   RUNS       runs per rate; the median is reported (default 5)
//   CHROMIUM   chromium executable path (optional)
//
// Exit codes: 0 within budget, 1 over it, 2 could not measure.
// ============================================================
import { chromium, selectors } from '@playwright/test'

const BASE = process.env.BASE_URL || `http://127.0.0.1:${process.env.E2E_PORT || 3800}`
const RATES = (process.env.CPU || '1,4,6').split(',').map(Number)
const RUNS = Number(process.env.RUNS || 5)
const BUDGET_MS = 50
const BUDGET_RATE = 4
const MARKUP_BUDGET = 150_000

// The app's test ids, as playwright.config.ts names the attribute.
selectors.setTestIdAttribute('data-test-id')

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

async function oneRun(browser, rate) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  })
  try {
    await context.addInitScript(() => {
      localStorage.setItem('finance_storage_mode', 'serverless')
      window.__longTasks = []
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          window.__longTasks.push({ start: e.startTime, ms: e.duration })
        }
      }).observe({ type: 'longtask', buffered: true })
    })
    const page = await context.newPage()
    await page.goto(`${BASE}/#dashboard`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    // The example profiles are written on first load; the badges' snapshot follows them.
    await page.getByTestId('dashboard-header').waitFor({ timeout: 60_000 })
    await page.waitForTimeout(3000)

    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate })

    // Asked for from inside a page task, so the work it starts is seen by the observer.
    const t0 = await page.evaluate(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            const at = performance.now()
            window.location.hash = 'progress'
            resolve(at)
          }, 0)
        })
    )
    // Looked for once a frame by the page itself: Playwright's own waiting searches the document
    // on the main thread, and would be measured along with the page.
    const t1 = await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const until = performance.now() + 60_000
          const look = () => {
            const there = ['prints-seal', 'progress-years', 'badges-all'].every((id) =>
              document.querySelector(`[data-test-id="${id}"]`)
            )
            if (there) resolve(performance.now())
            else if (performance.now() > until) reject(new Error('Progress was not drawn in 60 s'))
            else requestAnimationFrame(look)
          }
          look()
        })
    )
    await page.waitForTimeout(2500)
    const t2 = await page.evaluate(() => performance.now())
    const markup = await page
      .getByTestId('progress-page')
      .evaluate((el) => new TextEncoder().encode(el.outerHTML).length)

    await page.getByTestId('prints-seal').scrollIntoViewIfNeeded()
    await page.waitForTimeout(500)
    const press = (id) =>
      page.evaluate((testId) => {
        setTimeout(() => document.querySelector(`[data-test-id="${testId}"]`).click(), 0)
      }, id)
    const t3 = await page.evaluate(() => performance.now())
    await press('prints-seal')
    await page.waitForTimeout(1500)
    await press('sheet-previous')
    await page.waitForTimeout(1500)
    const t4 = await page.evaluate(() => performance.now())
    await page.getByTestId('prints-figure').waitFor({ timeout: 30_000 })
    const tasks = await page.evaluate(() => window.__longTasks)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })

    const within = (from, to) => tasks.filter((t) => t.start >= from && t.start < to)
    const longest = (list) => Math.max(0, ...list.map((t) => t.ms))
    const [open, sheet] = [within(t0, t2), within(t3, t4)]
    return {
      openMs: t1 - t0,
      openLongest: longest(open),
      sheetLongest: longest(sheet),
      over: [...open, ...sheet].filter((t) => t.ms > BUDGET_MS).length,
      markup,
    }
  } finally {
    await context.close()
  }
}

const launchOpts = { headless: true }
if (process.env.CHROMIUM) launchOpts.executablePath = process.env.CHROMIUM
let browser
try {
  browser = await chromium.launch(launchOpts)
} catch (e) {
  console.error(`Could not start Chromium: ${e.message}`)
  process.exit(2)
}

let over = false
try {
  console.log(`prints-perf: ${BASE}, 390x844 DPR 3, ${RUNS} runs per rate, median shown`)
  for (const rate of RATES) {
    const runs = []
    for (let i = 0; i < RUNS; i++) runs.push(await oneRun(browser, rate))
    const worst = Math.max(...runs.map((r) => Math.max(r.openLongest, r.sheetLongest)))
    const markup = Math.max(...runs.map((r) => r.markup))
    console.log(
      `${rate}x  open ${median(runs.map((r) => r.openMs)).toFixed(0)} ms, longest task ` +
        `${median(runs.map((r) => r.openLongest)).toFixed(0)} ms  |  sheet, longest task ` +
        `${median(runs.map((r) => r.sheetLongest)).toFixed(0)} ms  |  worst run ${worst.toFixed(0)} ms, ` +
        `${runs.reduce((n, r) => n + r.over, 0)} over ${BUDGET_MS} ms in all runs  |  ` +
        `${(markup / 1000).toFixed(0)} kB of markup`
    )
    if (rate === BUDGET_RATE && worst > BUDGET_MS) over = true
    if (markup > MARKUP_BUDGET) over = true
  }
} catch (e) {
  console.error(`Could not measure: ${e.message}`)
  process.exitCode = 2
} finally {
  await browser.close()
}
if (process.exitCode !== 2) {
  console.log(over ? 'OVER BUDGET' : 'Within budget')
  process.exitCode = over ? 1 : 0
}
