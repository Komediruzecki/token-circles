import { expect, test } from '@playwright/test'
import { bootSignedIn, deleteAccount, signIn, signUpAndIn } from './own-account'
import { E2E_BASE } from './test-helpers'
import type { Browser, BrowserContext, Page } from '@playwright/test'

/**
 * A profile's base currency belongs to the profile, not to the browser it was picked in: every
 * device shows the profile's amounts in it. It used to be read from the browser alone, so an
 * account in dollars read in euros on the next phone, and what was added there was filed in euros.
 */

/** A device of its own: nothing kept in it from before, the fixture's session included. */
const newDevice = (browser: Browser): Promise<BrowserContext> =>
  browser.newContext({ storageState: { cookies: [], origins: [] } })

async function profileIds(ctx: BrowserContext): Promise<number[]> {
  const res = await ctx.request.get(`${E2E_BASE}/api/profiles`)
  return ((await res.json()) as { id: number }[]).map((p) => p.id)
}

const settingsOf = async (ctx: BrowserContext, profile: number) =>
  (await (
    await ctx.request.get(`${E2E_BASE}/api/settings`, {
      headers: { 'X-Profile-Id': String(profile) },
    })
  ).json()) as { currency: string }

/** `profile` set up in `currency`, with one account in it unless told otherwise. */
async function setUp(ctx: BrowserContext, profile: number, currency: string, balance?: number) {
  const headers = { 'X-Profile-Id': String(profile) }
  const saved = await ctx.request.put(`${E2E_BASE}/api/settings`, {
    headers,
    data: { currency, onboarding: 'completed' },
  })
  expect(saved.ok(), await saved.text()).toBeTruthy()
  if (balance === undefined) return
  const account = await ctx.request.post(`${E2E_BASE}/api/accounts`, {
    headers,
    data: { name: 'Checking', type: 'giro', currency, balance },
  })
  expect(account.ok(), await account.text()).toBeTruthy()
}

const openPage = async (page: Page, route: 'accounts' | 'dashboard') => {
  await page.goto(`${E2E_BASE}/#${route}`)
  await expect(page.getByTestId(`${route}-header`)).toBeVisible({ timeout: 20_000 })
}

test('another device shows a dollar profile in dollars', async ({ browser }) => {
  const first = await newDevice(browser)
  const { email } = await signUpAndIn(first)
  const second = await newDevice(browser)
  try {
    const [profile] = await profileIds(first)
    await setUp(first, profile, 'USD', 1234.5)

    await signIn(second, email)
    await bootSignedIn(second)
    const page = await second.newPage()
    // Every page opened stays in the document, so this looks at both once both are open.
    const pages = page.locator('main')
    await openPage(page, 'accounts')
    await expect(pages).toContainText('$1,235')
    await openPage(page, 'dashboard')
    await expect(pages).toContainText('$1,234.50')
    await expect(pages).not.toContainText('€')
  } finally {
    await deleteAccount(first, email)
    await second.close()
    await first.close()
  }
})

test('Settings on another device leaves an empty profile in its own currency', async ({
  browser,
}) => {
  const first = await newDevice(browser)
  const { email } = await signUpAndIn(first)
  const second = await newDevice(browser)
  try {
    const [profile] = await profileIds(first)
    await setUp(first, profile, 'GBP')

    await signIn(second, email)
    await bootSignedIn(second)
    const page = await second.newPage()
    await page.goto(`${E2E_BASE}/#settings`)
    await expect(page.getByTestId('settings-currency-select')).toHaveValue('GBP')
    // Long enough for a write the page would send as it opens.
    await page.waitForLoadState('networkidle')
    expect((await settingsOf(second, profile)).currency).toBe('GBP')
  } finally {
    await deleteAccount(first, email)
    await second.close()
    await first.close()
  }
})

test('switching profiles writes the open page in the other currency', async ({ browser }) => {
  const ctx = await newDevice(browser)
  const { email } = await signUpAndIn(ctx)
  try {
    const [home] = await profileIds(ctx)
    const made = await ctx.request.post(`${E2E_BASE}/api/profiles`, { data: { name: 'Work' } })
    const work = ((await made.json()) as { id: number }).id
    await setUp(ctx, home, 'EUR', 100)
    await setUp(ctx, work, 'USD', 250)

    await bootSignedIn(ctx)
    const page = await ctx.newPage()
    await openPage(page, 'accounts')
    const pages = page.locator('main')
    await expect(pages).toContainText('€100')

    await page.getByTestId('profile-dropdown-btn').click()
    await page.getByRole('button', { name: 'Work', exact: true }).click()
    await expect(pages).toContainText('$250')
    await expect(pages).not.toContainText('€')
  } finally {
    await deleteAccount(ctx, email)
    await ctx.close()
  }
})
