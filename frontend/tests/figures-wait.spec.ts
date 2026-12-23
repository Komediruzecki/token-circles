/**
 * Figures wait for their data.
 *
 * Until a page's first answer arrived it stated zeros and absences as facts: Transactions said
 * Income +€0.00 and "0 active", Accounts €0 four times, Categories "Expenses (0)", Import "No saved
 * sheets yet", Plan & billing "You're on the Free plan". On a phone with a slow connection that
 * stood for a second or more. Here every read but the session, the profiles and the settings is
 * held (the app needs those three to draw its shell): each page says no amount, no "0 something",
 * no "No ... yet" and no plan while it waits, shows its bars as busy, and has its figures once
 * the reads are let go.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE, wordsOnScreen } from './test-helpers'
import type { Page, Route } from '@playwright/test'

/** The reads the shell needs to draw a page at all. Every other /api read is held. */
const BOOT_READS = new Set(['/api/auth/me', '/api/profiles', '/api/settings'])

interface PageCase {
  name: string
  /** The address after `#`. */
  route: string
  /** The page container's name (App.tsx `data-page-container`). */
  container: string
  /** Drawn while the reads are held: the page is up. */
  header: string
  /** A view of the page to open first, once it is up. */
  open?: (page: Page) => Promise<void>
  /** Strips that wait, each `aria-busy` until its figures are in. */
  busy?: string[]
  /** Said while held only by a page that would be wrong to say it. */
  never?: RegExp[]
  /** Once the reads are let go: what proves the figures are there. */
  landed: (page: Page) => Promise<void>
}

const CURRENCY = /[€$£]\s?\d|\d\s?[€$£]/

/**
 * Once let go, the held reads all answer at once from one local Worker: Accounts' net worth read
 * took up to ten seconds of that queue with three workers running.
 */
const landing = expect.configure({ timeout: 20_000 })

const PAGES: PageCase[] = [
  {
    name: 'Dashboard',
    route: 'dashboard',
    container: 'dashboard',
    header: 'dashboard-header',
    // The badge strip: no streak of 0, no "first badge" sentence, no count in See all.
    never: [/first badge lands/, /\(0\/\d+\)/, /(^|\s)0\s+months/],
    landed: async (page) => {
      await landing(page.getByTestId('dashboard-charts')).toContainText(CURRENCY)
      await landing(page.getByTestId('badge-rail-waiting')).toHaveCount(0)
      await expect(page.getByTestId('badges-see-all')).toContainText(/\(\d+\/\d+\)/)
    },
  },
  {
    name: 'Dashboard, Wealth',
    route: 'dashboard',
    container: 'dashboard',
    header: 'dashboard-header',
    open: async (page) => {
      await page.getByTestId('dashboard-focus-wealth').first().click()
      await expect(page.getByTestId('wealth-networth-card')).toBeVisible()
    },
    landed: async (page) => {
      await landing(page.getByTestId('wealth-networth-card')).toContainText(CURRENCY)
    },
  },
  {
    name: 'Transactions',
    route: 'transactions',
    container: 'transactions',
    header: 'transactions-summary',
    busy: ['transactions-summary'],
    landed: async (page) => {
      await landing(page.getByTestId('tx-kpi-income')).toContainText(CURRENCY)
      await landing(page.getByTestId('tx-kpi-entries')).toContainText(/\d/)
    },
  },
  {
    name: 'Accounts',
    route: 'accounts',
    container: 'accounts',
    header: 'accounts-summary',
    busy: ['accounts-summary'],
    landed: async (page) => {
      await landing(page.getByTestId('accounts-summary')).toContainText(CURRENCY)
    },
  },
  {
    name: 'Portfolio',
    route: 'portfolio',
    container: 'portfolio',
    header: 'portfolio-header',
    busy: ['portfolio-summary'],
    landed: async (page) => {
      await landing(page.getByTestId('kpi-portfolio-value')).toContainText(CURRENCY)
    },
  },
  {
    name: 'Housing',
    route: 'housing',
    container: 'housing',
    header: 'housing-header',
    busy: ['housing-summary'],
    landed: async (page) => {
      await landing(page.getByTestId('housing-summary-total-value')).toContainText(CURRENCY)
    },
  },
  {
    name: 'Categories',
    route: 'categories',
    container: 'categories',
    header: 'categories-header',
    landed: async (page) => {
      await landing(page.getByTestId('tab-expense')).toContainText(/\(\d+\)/)
    },
  },
  {
    name: 'Emergency Fund',
    route: 'emergency',
    container: 'emergency',
    header: 'emergency-header',
    never: [/No full month yet/],
    landed: async (page) => {
      await landing(page.getByTestId('emergency-source-badge')).toContainText(/From profile · \S/)
      await landing(page.getByTestId('emergency-kpi-spend')).toContainText(CURRENCY)
    },
  },
  {
    name: 'Bills & Subscriptions',
    route: 'bills',
    container: 'bills',
    header: 'bills-header',
    busy: ['bills-kpi-strip'],
    never: [/All paid/, /Nothing due/, /Loading\.\.\./],
    landed: async (page) => {
      await landing(page.getByTestId('kpi-monthly-pace')).toContainText(CURRENCY)
      await landing(page.getByTestId('recurring-row').first()).toBeVisible()
    },
  },
  {
    name: 'Budgets',
    route: 'budgets',
    container: 'budgets',
    header: 'budgets-header',
    never: [/No budgets/, /Loading\.\.\./],
    landed: async (page) => {
      await landing(page.getByTestId('budget-summary')).toContainText(CURRENCY)
    },
  },
  {
    name: 'Analytics',
    route: 'analytics',
    container: 'analytics',
    header: 'analytics-header',
    never: [/No analytics data/, /Loading\.\.\./],
    landed: async (page) => {
      await landing(page.getByTestId('analytics-kpi-strip')).toContainText(CURRENCY)
    },
  },
  {
    name: 'Tags',
    route: 'tags',
    container: 'tags',
    header: 'tags-summary',
    busy: ['tags-summary'],
    never: [/Loading\.\.\.\s*$/],
    landed: async (page) => {
      await landing(page.getByTestId('tags-summary')).toContainText(CURRENCY)
    },
  },
  {
    name: 'Import',
    route: 'import',
    container: 'import',
    header: 'connected-sources',
    never: [/No saved sheets/],
    landed: async (page) => {
      await landing(page.getByTestId('connected-sources')).toContainText(/No saved sheets yet|Sync/)
    },
  },
  {
    name: 'Settings, Plan & billing',
    route: 'settings?view=billing',
    container: 'settings',
    header: 'settings-header',
    never: [/Free plan/, /isn't configured/],
    landed: async (page) => {
      await landing(page.getByTestId('settings-billing-status')).toContainText(/plan/)
    },
  },
  {
    name: 'Settings, Household',
    route: 'settings?tab=household',
    container: 'settings',
    header: 'who-owes-whom-card',
    never: [/All settled/, /second profile/],
    landed: async (page) => {
      await landing(page.getByTestId('who-owes-whom-card')).toContainText(
        /All settled|second profile|owes/
      )
    },
  },
]

/** Holds every read but the shell's until `release()`, which lets the held ones and the rest go. */
async function holdReads(page: Page): Promise<() => Promise<void>> {
  let holding = true
  const held: Route[] = []
  await page.route(
    (url) => url.pathname.startsWith('/api/') && !BOOT_READS.has(url.pathname),
    async (route) => {
      if (holding && route.request().method() === 'GET') held.push(route)
      else await route.continue()
    }
  )
  return async () => {
    holding = false
    await Promise.all(held.splice(0).map((route) => route.continue().catch(() => {})))
  }
}

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
] as const

for (const viewport of VIEWPORTS) {
  test.describe(`figures wait at ${viewport.width} px`, () => {
    test.use({ viewport })

    for (const c of PAGES) {
      test(`${c.name} states nothing before its reads answer`, async ({ page }) => {
        test.setTimeout(60_000)
        const release = await holdReads(page)
        await page.goto(`${E2E_BASE}/#${c.route}`, { waitUntil: 'domcontentloaded' })
        await expect(page.getByTestId(c.header)).toBeVisible({ timeout: 20_000 })
        await c.open?.(page)
        // The page has drawn what it draws without its reads.
        // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- nothing to wait on: the reads never answer
        await page.waitForTimeout(1_000)

        const container = page.locator(`[data-page-container="${c.container}"]`)
        const text = await wordsOnScreen(container)
        expect(text, 'an amount').not.toMatch(CURRENCY)
        expect(text, 'a zero count').not.toMatch(/(^|[^\d.,:])0 [a-z]/im)
        expect(text, 'a count of nothing').not.toMatch(/\(0\)/)
        expect(text, 'an empty state').not.toMatch(/\bNo [^.\n|]* yet\b/)
        expect(text, 'a plan').not.toMatch(/Free plan|isn't configured/)
        for (const said of c.never ?? []) expect(text).not.toMatch(said)
        for (const strip of c.busy ?? []) {
          await expect(page.getByTestId(strip)).toHaveAttribute('aria-busy', 'true')
        }

        await release()
        await c.landed(page)
        for (const strip of c.busy ?? []) {
          await landing(page.getByTestId(strip)).not.toHaveAttribute('aria-busy', 'true')
        }
        await landing(container.locator('[data-figure="waiting"]')).toHaveCount(0)
      })
    }
  })
}

/**
 * The Dashboard's first card: its chart and its sentence ("You kept €… of €… in December 2026")
 * are two reads, /api/dashboard/charts and /api/dashboard. Each is held alone: the sentence waits
 * for its own read, never "€0 of €0", whichever lands first, and a failed read says what the
 * cards say.
 */
test.describe('the Dashboard sentence waits for its own read', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  /** Holds GET `path` alone until the returned function is called. */
  async function holdOne(page: Page, path: string): Promise<() => Promise<void>> {
    let holding = true
    const held: Route[] = []
    await page.route(
      (url) => url.pathname === path,
      async (route) => {
        if (holding) held.push(route)
        else await route.continue()
      }
    )
    return async () => {
      holding = false
      await Promise.all(held.splice(0).map((route) => route.continue().catch(() => {})))
    }
  }

  const sentence = (page: Page) => page.getByTestId('dashboard-charts').locator('header p')

  test('the chart lands first: the sentence is a bar until the summary answers', async ({
    page,
  }) => {
    test.setTimeout(60_000)
    const release = await holdOne(page, '/api/dashboard')
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    const card = page.getByTestId('dashboard-charts')
    await landing(card.getByTestId('overview-hero-bars')).toBeVisible()
    await expect(card.locator('header')).not.toContainText(CURRENCY)
    await expect(sentence(page).locator('[data-figure="waiting"]')).toHaveCount(1)

    await release()
    await landing(sentence(page)).toContainText(CURRENCY)
    await expect(sentence(page)).not.toContainText(/€0 of €0/)
    await expect(card.locator('[data-figure]')).toHaveCount(0)
  })

  test('the summary lands first: the sentence says its figures while the chart waits', async ({
    page,
  }) => {
    test.setTimeout(60_000)
    const release = await holdOne(page, '/api/dashboard/charts')
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    const card = page.getByTestId('dashboard-charts')
    await landing(sentence(page)).toContainText(CURRENCY)
    await expect(card).toHaveAttribute('data-loading', 'true')

    await release()
    await landing(card.getByTestId('overview-hero-bars')).toBeVisible()
    await expect(sentence(page)).toContainText(CURRENCY)
  })

  test('a failed summary read says so in the sentence, never a zero', async ({ page }) => {
    test.setTimeout(60_000)
    await page.route(
      (url) => url.pathname === '/api/dashboard',
      (route) =>
        route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Service unavailable' }),
        })
    )
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await landing(sentence(page)).toHaveText("Couldn't load this. Try again.")
    await expect(page.getByTestId('dashboard-charts').locator('header')).not.toContainText(CURRENCY)
  })
})
