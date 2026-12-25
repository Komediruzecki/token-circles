/**
 * A list that could not be read says so, with Try again. It never reads as an empty one.
 *
 * Under a failed read an account's drawer said "No transactions recorded on this account yet.",
 * Transactions' filter "No tags created yet.", the Dashboard's search "No matches", Counterparties
 * and People offered to start a list that was there, and others said nothing at all. Each case
 * fails one read of the page, checks what stands in the list's place, then lets the read through
 * and presses Try again.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE, wordsOnScreen } from './test-helpers'
import type { Page } from '@playwright/test'

interface FailedList {
  name: string
  /** The address after `#`. */
  route: string
  /** Drawn on a phone only, or on a wide screen only. */
  only?: 'phone' | 'wide'
  /** The one read that fails: its path, and the test for its query when the path has others. */
  fails: string
  query?: RegExp
  /** What brings the list on screen, once the page is up. */
  open?: (page: Page) => Promise<void>
  /** Where the failure stands, and its Try again. */
  said: string
  retry: (page: Page) => Promise<void>
  words: RegExp
  /** Said only of a list that is empty, or of figures that were read. */
  never: RegExp
  /** There once Try again has brought the list. */
  landed: (page: Page) => Promise<void>
}

const landing = expect.configure({ timeout: 20_000 })

const press = (testId: string) => (page: Page) => page.getByTestId(testId).click()

const LISTS: FailedList[] = [
  {
    name: "an account's transactions",
    route: 'accounts',
    fails: '/api/transactions',
    open: async (page) => {
      await landing(page.getByTestId('account-name').first()).toBeVisible()
      await page.getByTestId('account-name').first().click()
      await expect(page.getByTestId('account-detail-drawer')).toBeVisible()
    },
    said: 'drawer-transactions-failed',
    retry: press('drawer-transactions-retry'),
    words: /didn't load/,
    never: /No transactions recorded/,
    landed: async (page) => {
      await landing(page.getByTestId('drawer-transactions-failed')).toHaveCount(0)
    },
  },
  {
    name: "the filter's tags on Transactions",
    route: 'transactions',
    only: 'phone',
    fails: '/api/tags',
    open: async (page) => {
      await page.getByTestId('transactions-filter-toggle').click()
      await expect(page.getByTestId('tx-filter-sheet')).toBeVisible()
    },
    said: 'filter-sheet-tags-failed',
    retry: press('filter-sheet-tags-retry'),
    words: /Your tags didn't load\./,
    never: /No tags created/,
    landed: async (page) => {
      await landing(page.getByTestId('filter-sheet-tags-failed')).toHaveCount(0)
    },
  },
  ...(['category', 'account', 'tag'] as const).map((list): FailedList => ({
    name: `the ${list} filter on Transactions`,
    route: 'transactions',
    only: 'wide',
    fails: { category: '/api/categories', account: '/api/accounts', tag: '/api/tags' }[list],
    open: press(`filter-${list}`),
    said: `filter-${list}-failed`,
    retry: press(`filter-${list}-retry`),
    words: /Your (categories|accounts|tags) didn't load\./,
    never: /No options available/,
    landed: async (page) => {
      await landing(page.getByTestId(`filter-${list}-failed`)).toHaveCount(0)
    },
  })),
  {
    name: 'the recurring transactions on Transactions',
    route: 'transactions',
    fails: '/api/recurring',
    open: press('recurring-strip-toggle'),
    said: 'recurring-failed',
    retry: press('recurring-retry'),
    words: /Your recurring transactions didn't load\./,
    never: /No recurring transactions/,
    landed: async (page) => {
      await landing(page.getByTestId('recurring-strip')).toContainText(
        /No recurring transactions yet|Monthly|Weekly|Yearly/i
      )
    },
  },
  {
    name: 'the housing expenses',
    route: 'housing',
    fails: '/api/housing',
    said: 'housing-failed',
    retry: press('housing-retry'),
    words: /Your housing expenses didn't load\./,
    never: /No housing/,
    landed: async (page) => {
      await landing(page.getByTestId('housing-failed')).toHaveCount(0)
      await landing(page.getByTestId('housing-empty')).toBeVisible()
    },
  },
  {
    name: 'the saved sheets on Import',
    route: 'import',
    fails: '/api/import-sources',
    said: 'connected-sources-failed',
    retry: press('connected-sources-retry'),
    words: /Your saved sheets didn't load\./,
    never: /No saved sheets/,
    landed: async (page) => {
      await landing(page.getByTestId('connected-sources')).toContainText(/No saved sheets yet|Sync/)
    },
  },
  {
    name: 'who owes whom in Settings',
    route: 'settings?tab=household',
    fails: '/api/transfers/balances',
    said: 'who-owes-whom-failed',
    retry: press('who-owes-whom-retry'),
    words: /Who owes whom didn't load\./,
    never: /All settled|second profile/,
    landed: async (page) => {
      await landing(page.getByTestId('who-owes-whom-failed')).toHaveCount(0)
      await expect(page.getByTestId('who-owes-whom-card')).toContainText(
        /All settled|second profile|owes /
      )
    },
  },
  {
    name: 'the plan in Settings',
    route: 'settings?view=billing',
    fails: '/api/billing/status',
    said: 'settings-billing-failed',
    retry: press('settings-billing-retry'),
    words: /Your plan didn't load\./,
    never: /Free plan|isn't configured/,
    landed: async (page) => {
      await landing(page.getByTestId('settings-billing-status')).toContainText(/plan/)
    },
  },
  {
    name: 'the tags',
    route: 'tags',
    fails: '/api/tags/summary',
    said: 'tags-load-error',
    retry: async (page) => {
      await page.getByTestId('tags-load-error').getByRole('button').click()
    },
    words: /load/,
    never: /No tags yet|\b0 tags\b/,
    landed: async (page) => {
      await landing(page.getByTestId('tags-load-error')).toHaveCount(0)
      await landing(page.locator('[data-figure="failed"]')).toHaveCount(0)
    },
  },
  {
    name: 'the bills',
    route: 'bills',
    fails: '/api/bills',
    said: 'bills-load-error',
    retry: async (page) => {
      await page.getByTestId('bills-load-error').getByRole('button').click()
    },
    words: /Your bills and subscriptions didn't load\./,
    never: /No bills or subscriptions yet|All paid|Nothing due|[€$£]\s?0/,
    landed: async (page) => {
      await landing(page.getByTestId('recurring-row').first()).toBeVisible()
      await expect(shown(page).locator('[data-figure="failed"]')).toHaveCount(0)
    },
  },
  {
    name: 'the counterparties',
    route: 'counterparties',
    fails: '/api/transactions',
    said: 'cp-load-error',
    retry: press('cp-retry-btn'),
    words: /Service unavailable/,
    never: /No counterparties/,
    landed: async (page) => {
      await landing(page.getByTestId('cp-load-error')).toHaveCount(0)
    },
  },
  {
    name: 'the people',
    route: 'people',
    fails: '/api/people',
    said: 'people-load-error',
    retry: async (page) => {
      await page.getByTestId('people-load-error').getByRole('button').click()
    },
    words: /Service unavailable/,
    never: /Add someone|No one here/,
    landed: async (page) => {
      await landing(page.getByTestId('people-load-error')).toHaveCount(0)
    },
  },
]

/** Fails every read of `path` (with a matching query) until `mend()`. */
async function failRead(page: Page, path: string, query?: RegExp): Promise<() => void> {
  let failing = true
  await page.route(
    (url) => url.pathname === path && (query?.test(url.search) ?? true),
    async (route) => {
      if (!failing || route.request().method() !== 'GET') {
        await route.continue()
        return
      }
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Service unavailable' }),
      })
    }
  )
  return () => {
    failing = false
  }
}

const shown = (page: Page) => page.locator('[data-page-container][data-page-active="true"]')

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test.describe(`lists that failed at ${viewport.width} px`, () => {
    test.use({ viewport })

    const wide = viewport.width > 768
    for (const list of LISTS.filter((l) => !l.only || (l.only === 'wide') === wide)) {
      test(`${list.name}: said, never shown as empty, and read again`, async ({ page }) => {
        test.setTimeout(60_000)
        const mend = await failRead(page, list.fails, list.query)
        await page.goto(`${E2E_BASE}/#${list.route}`, { waitUntil: 'domcontentloaded' })
        await list.open?.(page)

        const said = page.getByTestId(list.said)
        await landing(said).toBeVisible()
        await expect(said).toContainText(list.words)
        const text = `${await wordsOnScreen(shown(page))}\n${await said.innerText()}`
        expect(text).not.toMatch(list.never)

        mend()
        await list.retry(page)
        await list.landed(page)
        await expect(said).toHaveCount(0)
      })
    }

    test("the Dashboard's search says some records didn't load, not that nothing matches", async ({
      page,
    }) => {
      test.setTimeout(60_000)
      const mend = await failRead(page, '/api/transactions')
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await landing(page.getByTestId('dashboard-search')).toBeVisible()
      await page.getByTestId('dashboard-search').click()
      await page.getByTestId('dashboard-search-input').fill('zzz nothing is called this')

      await landing(page.getByTestId('dashboard-search-failed')).toContainText(
        "Some of your records didn't load."
      )
      await expect(page.getByText(/No matches/)).toHaveCount(0)

      mend()
      await page.getByTestId('dashboard-search-retry').click()
      await landing(page.getByTestId('dashboard-search-empty')).toContainText(/No matches/)
    })

    // The plan is one record, saved whole: the starting figures with a Save beside them were one
    // press from replacing it.
    test('Retirement shows no plan to save until the stored one is read', async ({ page }) => {
      test.setTimeout(60_000)
      const mend = await failRead(page, '/api/retirement/settings')
      await page.goto(`${E2E_BASE}/#retirement`, { waitUntil: 'domcontentloaded' })
      const banner = page.getByTestId('retirement-settings-error')
      await landing(banner).toContainText("Your retirement assumptions didn't load.")
      await expect(page.getByTestId('retirement-assumptions')).toBeHidden()
      await expect(page.getByTestId('retirement-results')).toBeHidden()
      await expect(page.getByTestId('retirement-goals')).toBeVisible()

      mend()
      await banner.getByRole('button', { name: 'Retry' }).click()
      await landing(page.getByTestId('retirement-assumptions')).toBeVisible()
      await expect(page.getByTestId('retirement-results')).toBeVisible()
      await expect(banner).toHaveCount(0)
    })

    test('a card on the Dashboard says its failure once', async ({ page }) => {
      test.setTimeout(60_000)
      await failRead(page, '/api/dashboard/charts')
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      const card = page.getByTestId('dashboard-charts')
      await landing(card).toContainText("Couldn't load this.")
      const words = await card.innerText()
      expect(words.match(/load this/g)).toHaveLength(1)
      await expect(card.getByRole('button', { name: 'Try again' })).toBeVisible()
    })

    test('no share or count is said of a read that failed', async ({ page }) => {
      test.setTimeout(60_000)
      const mend = await failRead(page, '/api/budgets/zero-based')
      await page.goto(`${E2E_BASE}/#categories`, { waitUntil: 'domcontentloaded' })
      await landing(page.getByTestId('tab-expense')).toContainText(/\(\d+\)/)
      await expect(shown(page)).not.toContainText('with monthly limits')
      mend()
      await page.reload({ waitUntil: 'domcontentloaded' })
      await landing(shown(page)).toContainText(/\d+ with monthly limits/)
    })
  })
}
