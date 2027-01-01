/**
 * Another profile opens: what stood on the page goes with the last one.
 *
 * Pages stay open in the background, and each used to keep the last profile's rows and figures
 * under the new profile's name until its own reads were in, and for good when one of them failed:
 * 70 of the Dashboard's 76 lines, all 35 of Portfolio's. Now the pages are made anew
 * (core/openPages.ts). Here two profiles of one account hold rows of the same kinds under different
 * names. Each page is switched twice: once with every read held, once with every read failing.
 * Neither may leave a line that only the last profile's page has.
 *
 * What is not the last profile's stays: the page, its tab, a typed statement under a household
 * tick, and everything on a page when an entry is saved from the +.
 */
import { expect, test } from '@playwright/test'
import { onboardingDecided } from './onboarding-decided'
import { bootSignedIn, deleteAccount, signUpAndIn } from './own-account'
import { E2E_BASE, openQuickEntry } from './test-helpers'
import type { APIRequestContext, BrowserContext, Page, Route } from '@playwright/test'

const DAY = 24 * 60 * 60 * 1000
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10)

interface Household {
  id: number
  /** The first word of everything that is this profile's. */
  name: string
  /** Every amount is this many times the other profile's, so no figure is the same on both. */
  times: number
}

/** Rows of every kind the pages list, all named after the profile. */
async function fill(api: APIRequestContext, home: Household): Promise<{ loan: number }> {
  const post = async (path: string, data: unknown): Promise<number> => {
    const answer = await api.post(`${E2E_BASE}${path}`, {
      headers: { 'X-Profile-Id': String(home.id) },
      data,
    })
    expect(answer.ok(), `${path} -> ${answer.status()} ${await answer.text()}`).toBeTruthy()
    return Number(((await answer.json()) as { id?: number }).id)
  }
  const { name, times } = home
  const pay = await post('/api/categories', {
    name: `${name} pay`,
    type: 'income',
    color: '#22c55e',
  })
  const food = await post('/api/categories', {
    name: `${name} food`,
    type: 'expense',
    color: '#f59e0b',
  })
  const account = await post('/api/accounts', {
    name: `${name} checking`,
    type: 'giro',
    starting_balance: 1210 * times,
    starting_date: daysAgo(200),
  })
  // Entries enough for a month to count as a full one (shared/guidance/facts.ts windowMonths).
  const spent = (days: number) =>
    post('/api/transactions', {
      description: `${name} groceries`,
      beneficiary: `${name} market`,
      amount: 131 * times,
      type: 'expense',
      date: daysAgo(days),
      account_id: account,
      category_id: food,
    })
  const paid = (days: number) =>
    post('/api/transactions', {
      description: `${name} salary`,
      amount: 2110 * times,
      type: 'income',
      date: daysAgo(days),
      account_id: account,
      category_id: pay,
    })
  for (const month of [0, 30, 60, 90]) {
    await Promise.all([paid(month + 3), ...[2, 7, 12, 17, 22].map((day) => spent(month + day))])
  }
  // And one today: Transactions opens on this month, which has no other on its first two days.
  await spent(0)
  await post('/api/bills', {
    name: `${name} internet`,
    amount: 31 * times,
    frequency: 'monthly',
    dueDate: daysAgo(-3),
    account_id: account,
    category_id: food,
  })
  await post('/api/budgets', {
    category_id: food,
    amount: 410 * times,
    period: 'monthly',
    start_date: `${daysAgo(0).slice(0, 8)}01`,
  })
  await post('/api/savings-goals', {
    name: `${name} boat`,
    target_amount: 7100 * times,
    current_amount: 1700 * times,
    monthly_contribution: 170 * times,
    deadline: daysAgo(-400),
  })
  await post('/api/portfolio/holdings', {
    ticker: name.slice(0, 4).toUpperCase(),
    shares: 7 * times,
    purchase_price: 101,
    purchase_date: daysAgo(300),
  })
  await post('/api/accounts', {
    name: `${name} flat`,
    type: 'property',
    starting_balance: 90100 * times,
    starting_date: daysAgo(200),
  })
  await post('/api/housing', {
    property_name: `${name} rent`,
    type: 'rent',
    monthly_amount: 610 * times,
    due_day: 5,
    due_month: 5,
  })
  await post('/api/people', { name: `${name} Ana` })
  await post('/api/tags', { name: `${name} trip`, color: '#0ea5e9' })
  const loan = await post('/api/loans', {
    name: `${name} loan`,
    principal: 17000 * times,
    interest_rate: 4.1,
    start_date: daysAgo(400),
    term_months: 60,
  })
  return { loan }
}

/** The lines of the page on screen, and what stands in its fields. */
const lines = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const root = document.querySelector<HTMLElement>(
      '[data-page-container][data-page-active="true"]'
    )
    if (!root) return []
    const fields = [...root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')]
    return [
      ...root.innerText.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()),
      ...fields
        .filter((field) => field.checkVisibility() && field.value !== '')
        .map((field) => `${field.dataset.testId ?? field.id}: ${field.value}`),
    ].filter(Boolean)
  })

/** Waits until the page has had no request in flight for a while. */
function watchReads(page: Page): () => Promise<void> {
  const open = new Set<unknown>()
  page.on('request', (request) => {
    if (request.url().includes('/api/')) open.add(request)
  })
  page.on('requestfinished', (request) => open.delete(request))
  page.on('requestfailed', (request) => open.delete(request))
  return async () => {
    let quietSince = Date.now()
    await expect
      .poll(
        () => {
          if (open.size > 0) quietSince = Date.now()
          return Date.now() - quietSince
        },
        { timeout: 30_000, intervals: [100] }
      )
      .toBeGreaterThan(700)
  }
}

/** Reads the shell needs at a switch. */
const SHELL = new Set(['/api/auth/me', '/api/profiles'])

/** Every read of the app waits, or fails, until let go. */
async function stopReads(page: Page, how: 'held' | 'failing'): Promise<() => Promise<void>> {
  const waiting: Route[] = []
  const stop = async (route: Route) => {
    const request = route.request()
    if (request.method() !== 'GET' || SHELL.has(new URL(request.url()).pathname)) {
      await route.continue()
    } else if (how === 'held') {
      waiting.push(route)
    } else {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Something went wrong on our side. Try again in a moment.' }),
      })
    }
  }
  const api = (url: URL) => url.pathname.startsWith('/api/')
  await page.route(api, stop)
  return async () => {
    await page.unroute(api, stop)
    // A read of a page that went is over already.
    await Promise.all(waiting.map((route) => route.continue().catch(() => undefined)))
  }
}

const chip = (page: Page) => page.getByTestId('profile-dropdown-btn')

/** Picks the profile from the rail's menu, as a person does. */
async function switchTo(page: Page, home: Household): Promise<void> {
  await chip(page).click()
  await page
    .locator(`[data-profile-id="${home.id}"] button[title="Set as primary profile"]`)
    .click()
  await expect(chip(page)).toHaveAccessibleName(new RegExp(home.name))
}

/** Goes to `route` inside the open app, the way the rail does. */
async function goTo(page: Page, route: string): Promise<void> {
  await page.evaluate((hash) => {
    window.location.hash = hash
  }, route)
  await expect(
    page.locator(`[data-page-container="${route.split(/[/?]/)[0]}"][data-page-active="true"]`)
  ).toBeVisible()
}

let ctx: BrowserContext
let email: string
let harbour: Household
let cabin: Household
let harbourLoan: number

// One account for the file's tests, made once.
test.describe.configure({ mode: 'default' })

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const account = await signUpAndIn(ctx)
  email = account.email
  await bootSignedIn(ctx)
  const flags = onboardingDecided([account.id])
  await ctx.addInitScript((entries) => {
    for (const [key, value] of entries) localStorage.setItem(key, value)
  }, flags)
  const [first] = (await (await ctx.request.get(`${E2E_BASE}/api/profiles`)).json()) as Array<{
    id: number
  }>
  await ctx.request.put(`${E2E_BASE}/api/profiles/${first.id}`, { data: { name: 'Harbour' } })
  const second = await ctx.request.post(`${E2E_BASE}/api/profiles`, { data: { name: 'Cabin' } })
  harbour = { id: first.id, name: 'Harbour', times: 1 }
  cabin = { id: ((await second.json()) as { id: number }).id, name: 'Cabin', times: 3 }
  harbourLoan = (await fill(ctx.request, harbour)).loan
  await fill(ctx.request, cabin)
})

test.afterAll(async () => {
  await deleteAccount(ctx, email)
  await ctx.close()
})

/** The app, open on Harbour's `route`. */
async function openApp(route: string): Promise<{ page: Page; settled: () => Promise<void> }> {
  const page = await ctx.newPage()
  const settled = watchReads(page)
  await page.goto(`${E2E_BASE}/#${route}`, { waitUntil: 'domcontentloaded' })
  await expect(chip(page)).toBeVisible({ timeout: 30_000 })
  await settled()
  if (!(await chip(page).getAttribute('aria-label'))?.includes(harbour.name)) {
    await switchTo(page, harbour)
    await settled()
  }
  return { page, settled }
}

/** A step of a chart's axis: the same for any amounts of that size, the ones a page starts on too. */
const AXIS_STEP = /^€\d+(\.\d+)?k$/

const PAGES = [
  ['dashboard', 'transactions', 'accounts', 'bills', 'budgets', 'categories'],
  ['analytics', 'goals', 'loans', 'portfolio', 'people', 'counterparties'],
  ['tags', 'housing', 'retirement', 'emergency', 'grossNet', 'progress'],
]

for (const routes of PAGES) {
  test(`no line of the last profile stays on ${routes.join(', ')}`, async () => {
    test.setTimeout(180_000)
    const { page, settled } = await openApp(routes[0])
    const left: string[] = []
    for (const route of routes) {
      await goTo(page, route)
      await settled()
      const harbours = await lines(page)

      let letGo = await stopReads(page, 'held')
      await switchTo(page, cabin)
      await page.waitForTimeout(400)
      const held = await lines(page)
      await letGo()
      await settled()
      const cabins = await lines(page)

      letGo = await stopReads(page, 'failing')
      await switchTo(page, harbour)
      await settled()
      const failed = await lines(page)
      await letGo()

      const only = (these: string[], others: string[]) =>
        these.filter((line) => !others.includes(line) && !AXIS_STEP.test(line))
      const harboursOwn = only(harbours, cabins)
      const cabinsOwn = only(cabins, harbours)
      left.push(
        ...held.filter((line) => harboursOwn.includes(line)).map((x) => `${route}, held: ${x}`),
        ...failed.filter((line) => cabinsOwn.includes(line)).map((x) => `${route}, failed: ${x}`)
      )
      // The page has rows of its own to leave behind, or this proves nothing.
      expect(harboursOwn.length, `${route}: lines of its own`).toBeGreaterThan(0)
    }
    expect(left).toEqual([])
    await page.close()
  })
}

/** The page on screen. */
const shown = (page: Page) => page.locator('[data-page-container][data-page-active="true"]')

test("a loan's own page goes back to the loans", async () => {
  const { page } = await openApp(`loans/${harbourLoan}`)
  await expect(shown(page)).toContainText('Harbour loan', { timeout: 20_000 })

  await switchTo(page, cabin)
  await expect(shown(page)).toContainText('Cabin loan', { timeout: 20_000 })
  await expect(page.getByTestId('loans-detail-not-found')).toHaveCount(0)
  expect(await page.evaluate(() => window.location.hash)).toMatch(/^#loans(\?|$)/)
  await page.close()
})

test('the tab a page shows stays', async () => {
  const { page } = await openApp('bills')
  await page.getByTestId('bills-tab-calendar').click()
  await expect(shown(page)).toContainText('Harbour internet', { timeout: 20_000 })

  await switchTo(page, cabin)
  await expect(shown(page)).toContainText('Cabin internet', { timeout: 20_000 })
  await expect(page.getByTestId('bills-tab-calendar')).toHaveAttribute('aria-selected', 'true')
  await expect(shown(page)).not.toContainText('Harbour')

  // Import too, with the bank rules it had open, now the other profile's.
  await goTo(page, 'import')
  await page.getByTestId('import-tab-bank-imports').click()
  await page.getByTestId('bank-rules-toggle').click()
  await expect(page.getByTestId('bank-rules-toggle')).toHaveText(/^Hide/)
  await switchTo(page, harbour)
  await expect(page.getByTestId('import-tab-bank-imports')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('bank-rules-toggle')).toHaveText(/^Hide/)
  await page.close()
})

// A tick reads one more profile beside the open one: the import still goes to the same place.
test('a pasted statement stays through a household tick, and goes with its profile', async () => {
  const { page, settled } = await openApp('import')
  const pasted = `date,description,amount\n${daysAgo(2)},Harbour bakery,-12.40`
  await page.getByTestId('import-tab-paste-csv').click()
  await page.getByTestId('import-paste-textarea').fill(pasted)

  await chip(page).click()
  await page.getByLabel(`Include ${cabin.name}`).check({ force: true })
  await page.keyboard.press('Escape')
  await settled()
  await expect(page.getByTestId('import-paste-textarea')).toHaveValue(pasted)

  await switchTo(page, cabin)
  await settled()
  await expect(shown(page)).toBeVisible()
  await expect(page.getByText('Harbour bakery')).toHaveCount(0)
  await expect(page.getByTestId('import-paste-textarea')).toHaveValue('')
  await page.close()
})

test('an entry saved from the + leaves what was typed on the page', async () => {
  const { page, settled } = await openApp('emergency')
  const cash = page.getByTestId('emergency-cash-input')
  await cash.fill('4321')
  await expect(page.getByTestId('emergency-kpi-cash')).toContainText('4,321')

  const orb = await openQuickEntry(page)
  for (const digit of '25') await orb.getByRole('button', { name: digit, exact: true }).click()
  await orb.getByRole('button', { name: 'Expense', exact: true }).click()
  await orb.getByRole('button', { name: 'Next', exact: true }).click()
  await orb.getByRole('button', { name: `${harbour.name} food`, exact: true }).click()
  await orb.getByRole('button', { name: /^Add / }).click()
  await expect(
    page.getByRole('region', { name: 'Notifications' }).getByText('Entry added')
  ).toBeVisible({ timeout: 15_000 })
  await settled()
  await expect(page.getByTestId('emergency-kpi-cash')).toContainText('4,321')
  await page.close()
})
