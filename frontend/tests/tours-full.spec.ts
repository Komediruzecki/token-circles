/**
 * Smart Guided Tour E2E Suite:
 * 1. Full Tour (all 59 steps) on the seeded account:
 *    - Auto-switches Dashboard focus back to Overview and Settings tab back to General,
 *      and switches Analytics to Flow & Heatmap for the Sankey step.
 *    - Resets scroll cleanly to the top on cross-page switches.
 *    - Every step highlights a visible element (>= 14x14px) with zero targetMissing notices.
 * 2. Transactions tour on mobile (390x844):
 *    - Smart filters (mobile toggle) and Transaction table (mobile grouped list) both spotlight cleanly.
 * 3. Empty zero-data serverless workspace:
 *    - Walking Loans, Portfolio, Goals, Transactions, Budgets, Accounts, and Analytics tours
 *      produces zero targetMissing banners, skips inapplicable steps quickly (no 6s dead waits),
 *      and displays tailored empty-state descriptions.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './test-helpers'
import type { Page } from '@playwright/test'

const MIN_HIGHLIGHT_PX = 14

async function waitForStepSettled(page: Page, expectedStepNum: number) {
  let result: {
    status: 'found' | 'missing' | 'ended'
    title: string
    description: string
    stepText: string
    box: { x: number; y: number; width: number; height: number } | null
    scrollY: number
    hash: string
  } = {
    status: 'ended',
    title: '',
    description: '',
    stepText: '',
    box: null,
    scrollY: 0,
    hash: '',
  }

  await expect
    .poll(
      async () => {
        const snapshot = await page.evaluate((want) => {
          const card = document.querySelector<HTMLElement>('[data-tour-card]')
          // The card is drawn by Spotlight, a chunk loaded on demand (App.tsx): between the click
          // that starts a tour and that chunk's arrival there is no card yet, and that is not the
          // end of the tour. Only a card that has been seen can end.
          if (!card && want === 1) return { state: 'waiting' as const, stepText: '' }
          if (!card) return { state: 'ended' as const }
          const counter = card.querySelector('[class*="stepCounter"]')
          const stepText = (counter?.textContent ?? '').trim()
          const match = /^Step (\d+) of (\d+)$/.exec(stepText)
          const at = match ? Number(match[1]) : -1
          if (at !== want) return { state: 'waiting' as const, stepText }
          const hasMissing = card.querySelector('[class*="targetMissing"]') !== null
          const isVisible = /visible/.test(card.className)
          if (!isVisible) return { state: 'waiting' as const, stepText }
          const glow = document.querySelector<SVGRectElement>(
            'svg[class*="backdropSvg"] rect[stroke-width="2"]'
          )
          const r = glow?.getBoundingClientRect()
          return {
            state: hasMissing ? ('missing' as const) : ('found' as const),
            title: (card.querySelector('h3')?.textContent ?? '').trim(),
            description: (card.querySelector('p')?.textContent ?? '').trim(),
            stepText,
            box: r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null,
            scrollY: Math.round(window.scrollY),
            hash: window.location.hash.replace(/^#/, '').split('?')[0] || 'dashboard',
          }
        }, expectedStepNum)

        if (snapshot.state === 'waiting') return 'waiting'
        if (snapshot.state === 'ended') {
          result = {
            status: 'ended',
            title: '',
            description: '',
            stepText: '',
            box: null,
            scrollY: 0,
            hash: '',
          }
          return 'ended'
        }
        result = {
          status: snapshot.state,
          title: snapshot.title,
          description: snapshot.description,
          stepText: snapshot.stepText,
          box: snapshot.box,
          scrollY: snapshot.scrollY,
          hash: snapshot.hash,
        }
        return snapshot.state
      },
      { timeout: 10000, intervals: [50, 100, 150] }
    )
    .not.toBe('waiting')

  return result
}

async function openTourModal(page: Page) {
  const btn = page.getByTestId('whats-new-btn')
  const toggle = page.locator('[aria-label="Toggle sidebar"]').first()

  const inViewport = async () => {
    const box = await btn.boundingBox({ timeout: 500 }).catch(() => null)
    const vw = page.viewportSize()?.width ?? 1280
    return box !== null && box.x >= 0 && box.x < vw
  }

  for (let i = 0; i < 4 && !(await inViewport()); i++) {
    await toggle.click({ timeout: 5000 }).catch(() => {})
    await expect
      .poll(inViewport, { timeout: 2000 })
      .toBe(true)
      .catch(() => {})
  }

  await btn.scrollIntoViewIfNeeded()
  await btn.click()
  await expect(page.getByRole('dialog', { name: 'Tours' })).toBeVisible({ timeout: 8000 })
}

test.describe('Smart Guided Tours', () => {
  test('Full Tour (59 steps) on seeded account resets scroll on page switches and spotlights every step cleanly @smoke', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.addInitScript(() => {
      localStorage.removeItem('finance_spotlight_tours')
    })

    // First visit Settings and switch away from General to prove the tour restores General.
    await page.goto(`${E2E_BASE}/#settings`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('settings-header')).toBeVisible({ timeout: 30000 })
    await page.getByTestId('settings-tab-household').click()
    await expect(page.locator('[data-tour="settings-currency"]')).toHaveCount(0)

    // Visit Dashboard and switch focus away from Overview to prove the tour restores Overview.
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30000 })
    await page.getByTestId('dashboard-focus-spending').click()
    await expect(page.locator('[data-tour="dashboard-metrics"]')).toHaveCount(0)

    // Scroll down on Dashboard before starting the tour.
    await page.evaluate(() => window.scrollTo(0, 600))

    await openTourModal(page)
    await page.getByTestId('tour-full-btn').click()

    const seenTitles: string[] = []
    let prevHash = ''
    let stepNum = 1

    while (stepNum <= 65) {
      const settled = await waitForStepSettled(page, stepNum)
      if (settled.status === 'ended') break

      expect(
        settled.status,
        `step ${stepNum} "${settled.title}" on #${settled.hash} must not show targetMissing`
      ).toBe('found')
      expect(
        settled.box,
        `step ${stepNum} "${settled.title}" on #${settled.hash} must have a highlight box`
      ).not.toBeNull()
      expect(
        settled.box!.width,
        `step ${stepNum} "${settled.title}" highlight width`
      ).toBeGreaterThanOrEqual(MIN_HIGHLIGHT_PX)
      expect(
        settled.box!.height,
        `step ${stepNum} "${settled.title}" highlight height`
      ).toBeGreaterThanOrEqual(MIN_HIGHLIGHT_PX)

      // On every cross-page jump into a page header step, scrollY must have reset cleanly to top.
      if (prevHash && settled.hash !== prevHash && settled.box!.y < 260) {
        expect(
          settled.scrollY,
          `cross-page switch ${prevHash} -> ${settled.hash} ("${settled.title}") should reset scroll near top`
        ).toBeLessThanOrEqual(120)
      }

      seenTitles.push(`${settled.hash}:${settled.title}`)
      prevHash = settled.hash

      const nextBtn = page.locator('[data-tour-card] [class*="btnPrimary"]').last()
      await expect(nextBtn).toBeVisible()
      await nextBtn.click()
      stepNum++
    }

    // All 59 steps walked cleanly on the seeded account.
    expect(seenTitles).toHaveLength(59)
    expect(seenTitles).toContain('transactions:Smart filters')
    expect(seenTitles).toContain('transactions:Transaction table')
    expect(seenTitles).toContain('analytics:Cash flow')
    expect(seenTitles).toContain('settings:Currency')
    expect(seenTitles).toContain('settings:Theme')
    expect(seenTitles).toContain('settings:Storage mode')
    await expect(page.locator('[data-tour-card]')).toHaveCount(0)
  })

  test('a tour started before the Spotlight chunk arrives still shows its first step', async ({
    page,
  }) => {
    // The dev server serves the module itself and a build serves a hashed chunk; hold back either.
    await page.route(
      /\/(src\/components\/Spotlight\.tsx|assets\/Spotlight-[\w-]+\.js)(\?.*)?$/,
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 2000))
        await route.continue()
      }
    )
    await page.addInitScript(() => {
      localStorage.removeItem('finance_spotlight_tours')
    })
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30000 })

    await openTourModal(page)
    await page
      .locator('[class*="tourCard"]')
      .filter({ has: page.locator('[class*="tourLabel"]:text-is("Transactions")') })
      .first()
      .click()
    await page.getByTestId('tour-continue-btn').click()

    const first = await waitForStepSettled(page, 1)
    expect(first.status).toBe('found')
    expect(first.title).toBe('Transactions')
  })

  test('Transactions tour spotlights Smart filters and Transaction table cleanly on mobile (390x844)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      localStorage.removeItem('finance_spotlight_tours')
    })

    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30000 })

    await openTourModal(page)
    await page
      .locator('[class*="tourCard"]')
      .filter({ has: page.locator('[class*="tourLabel"]:text-is("Transactions")') })
      .first()
      .click()
    await page.getByTestId('tour-continue-btn').click()

    const titles: string[] = []
    for (let stepNum = 1; stepNum <= 4; stepNum++) {
      const settled = await waitForStepSettled(page, stepNum)
      expect(settled.status, `mobile transactions step ${stepNum} "${settled.title}"`).toBe('found')
      expect(settled.box!.width).toBeGreaterThanOrEqual(MIN_HIGHLIGHT_PX)
      expect(settled.box!.height).toBeGreaterThanOrEqual(MIN_HIGHLIGHT_PX)
      titles.push(settled.title)
      await page.locator('[data-tour-card] [class*="btnPrimary"]').last().click()
    }

    expect(titles).toEqual([
      'Transactions',
      'Add a transaction',
      'Smart filters',
      'Transaction table',
    ])
    await expect(page.locator('[data-tour-card]')).toHaveCount(0)
  })

  test('Empty zero-data workspace skips inapplicable steps quickly and shows empty-state guidance with zero missing banners', async ({
    browser,
  }) => {
    test.setTimeout(90_000)
    // Fresh context without seeded server auth state so IndexedDB is genuinely empty.
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      storageState: { cookies: [], origins: [] },
    })
    const page = await context.newPage()

    try {
      await page.addInitScript(() => {
        localStorage.setItem('finance_storage_mode', 'serverless')
        localStorage.setItem('finance_had_profiles', '1')
        localStorage.setItem('finance_onboarding:local', 'skipped')
        localStorage.removeItem('finance_spotlight_tours')
      })

      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30000 })

      const walkEmptyTour = async (label: string) => {
        const started = Date.now()
        await openTourModal(page)
        await page
          .locator('[class*="tourCard"]')
          .filter({ has: page.locator(`[class*="tourLabel"]:text-is("${label}")`) })
          .first()
          .click()
        await page.getByTestId('tour-continue-btn').click()

        const steps: Array<{ title: string; description: string }> = []
        for (let stepNum = 1; stepNum <= 10; stepNum++) {
          const settled = await waitForStepSettled(page, stepNum)
          if (settled.status === 'ended') break
          expect(
            settled.status,
            `empty workspace "${label}" step ${stepNum} "${settled.title}" must not show targetMissing`
          ).toBe('found')
          expect(settled.box!.width).toBeGreaterThanOrEqual(MIN_HIGHLIGHT_PX)
          expect(settled.box!.height).toBeGreaterThanOrEqual(MIN_HIGHLIGHT_PX)
          steps.push({ title: settled.title, description: settled.description })
          await page.locator('[data-tour-card] [class*="btnPrimary"]').last().click()
        }
        await expect(page.locator('[data-tour-card]')).toHaveCount(0)
        return { steps, elapsedMs: Date.now() - started }
      }

      // Loans: skips "What if" cleanly when 0 loans exist, shows empty guidance on "Your loans".
      const loans = await walkEmptyTour('Loans')
      expect(loans.steps.map((s) => s.title)).toEqual(['Loans', 'Add a loan', 'Your loans'])
      expect(loans.steps[2]!.description).toContain('Add your first loan here')
      expect(loans.elapsedMs).toBeLessThan(5000)

      // Portfolio: skips "Refresh prices" quickly (no 6s wait) and shows empty guidance on "Holdings".
      const portfolio = await walkEmptyTour('Portfolio')
      expect(portfolio.steps.map((s) => s.title)).toEqual(['Portfolio', 'Holdings'])
      expect(portfolio.steps[1]!.description).toContain('Add your first stock')
      expect(portfolio.elapsedMs).toBeLessThan(5000)

      // Goals, Transactions, Budgets, Accounts, Analytics all succeed with 0 missing banners.
      const goals = await walkEmptyTour('Savings Goals')
      expect(goals.steps.map((s) => s.title)).toEqual(['Savings goals', 'Add a goal', 'Your goals'])
      expect(goals.steps[2]!.description).toContain('Add your first savings goal')

      const transactions = await walkEmptyTour('Transactions')
      expect(transactions.steps.map((s) => s.title)).toEqual([
        'Transactions',
        'Add a transaction',
        'Smart filters',
        'Transaction table',
      ])
      expect(transactions.steps[3]!.description).toContain('Your transactions appear here')

      // Budgets: default categories exist in empty serverless mode (with 0 limits set), so
      // Summary and Category allocations both render cleanly with zero missing banners.
      const budgets = await walkEmptyTour('Budgets')
      expect(budgets.steps.map((s) => s.title)).toContain('Budgets')
      expect(budgets.steps.map((s) => s.title)).toContain('Month')
      expect(budgets.steps.map((s) => s.title)).toContain('Category allocations')
      expect(budgets.steps.at(-1)!.description).toContain('monthly category limits')
      expect(budgets.elapsedMs).toBeLessThan(5000)

      const accounts = await walkEmptyTour('Accounts')
      expect(accounts.steps.map((s) => s.title)).toEqual([
        'Accounts',
        'Balances',
        'Your accounts',
        'Add an account',
      ])
      expect(accounts.steps[2]!.description).toContain('Add your first checking')

      const analytics = await walkEmptyTour('Analytics')
      expect(analytics.steps.map((s) => s.title)).toEqual(['Analytics', 'Category trends'])
      expect(analytics.steps[1]!.description).toContain('Record or import transactions')
      expect(analytics.elapsedMs).toBeLessThan(5000)
    } finally {
      await context.close()
    }
  })
})
