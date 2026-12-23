/**
 * The Dashboard always renders: with any one of its API routes down, and on a profile another
 * household member shares as totals only.
 *
 * One read used to take the whole page with it. /api/dashboard failing left "Failed to load data"
 * where every card should be, and on a profile shared as totals only the page was replaced by
 * "Page Error" over the raw API sentence. Each widget now sits in its own boundary: here the real
 * app runs against the real Worker, with each route the Dashboard reads blocked in turn.
 */
import { expect, test } from '@playwright/test'
import { seedProfile } from './e2e-seed'
import { onboardingDecided } from './onboarding-decided'
import { deleteAccount, signUpAndIn } from './own-account'
import { E2E_BASE, login, navigateToRoute } from './test-helpers'
import type { Browser, BrowserContext, Page } from '@playwright/test'

/** Each route group the Dashboard reads, and the card test id that must isolate its failure. */
const ROUTES: Array<{ paths: string[]; card: string | null }> = [
  { paths: ['/api/dashboard'], card: 'dashboard-metrics' },
  { paths: ['/api/dashboard/charts', '/api/dashboard/net-worth'], card: 'dashboard-charts' },
  { paths: ['/api/analytics/daily-heatmap'], card: 'dashboard-year-grid' },
  // The tag filter fails quietly: the page must still render with it down.
  { paths: ['/api/tags'], card: null },
]

/** The page itself rendered: its header and deck, and no page-wide failure in their place. */
async function expectDashboardRendered(page: Page) {
  await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('dashboard-overview-deck')).toBeVisible()
  await expect(page.getByTestId('page-failure')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('Failed to load data')
  await expect(page.locator('body')).not.toContainText('Page Error')
}

test.describe('the Dashboard with an API route down @smoke', () => {
  test('renders with each of its routes blocked in turn, the failure kept to its widget', async ({
    page,
  }) => {
    test.setTimeout(180_000)
    await login(page)
    for (const { paths, card } of ROUTES) {
      const matcher = (url: URL) => paths.includes(url.pathname)
      await page.route(matcher, (route) => route.abort('failed'))
      await navigateToRoute(page, 'dashboard')
      await page.reload({ waitUntil: 'domcontentloaded' })

      await expectDashboardRendered(page)
      if (card !== null) {
        const failure = page.getByTestId(card).locator('[role="alert"]')
        await expect(failure, `${paths.join(', ')} shows in ${card}`).toBeVisible({
          timeout: 15_000,
        })
        await expect(
          page.getByTestId(card).getByRole('button', { name: 'Try again' })
        ).toBeVisible()
      }
      // Something built from another read still shows its data.
      if (card === 'dashboard-metrics') {
        await expect(page.getByTestId('dashboard-year-grid').locator('[role="alert"]')).toHaveCount(
          0
        )
      } else {
        await expect(page.getByTestId('dashboard-metrics')).toBeVisible({ timeout: 15_000 })
        await expect(page.getByTestId('dashboard-metrics').locator('[role="alert"]')).toHaveCount(0)
      }
      await page.unroute(matcher)
    }
  })
})

async function freshContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: E2E_BASE, storageState: { cookies: [], origins: [] } })
}

test.describe('a profile shared as totals only @smoke', () => {
  test('shows its totals with a note in place of single records, and a way to the person own profile', async ({
    browser,
  }) => {
    test.setTimeout(150_000)
    const ownerCtx = await freshContext(browser)
    const memberCtx = await freshContext(browser)
    const owner = await signUpAndIn(ownerCtx)
    const member = await signUpAndIn(memberCtx)
    try {
      const ownerProfile = (
        (await (await ownerCtx.request.get('/api/profiles')).json()) as { id: number }[]
      )[0].id
      await seedProfile(ownerCtx.request, ownerProfile)
      const memberProfile = (
        (await (await memberCtx.request.get('/api/profiles')).json()) as {
          id: number
          name: string
        }[]
      )[0]

      const created = await ownerCtx.request.post('/api/households', {
        data: { name: 'Elm Sample House' },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const householdId = ((await created.json()) as { id: number }).id
      const invite = await ownerCtx.request.post(`/api/households/${householdId}/invites`, {
        data: { email: member.email, role: 'member' },
      })
      expect(invite.ok(), await invite.text()).toBeTruthy()
      const { id: inviteId } = (await invite.json()) as { id: number }
      const accepted = await memberCtx.request.post(`/api/households/invites/${inviteId}/accept`)
      expect(accepted.ok(), await accepted.text()).toBeTruthy()
      const shared = await ownerCtx.request.put(`/api/profiles/${ownerProfile}/visibility`, {
        data: { visibility: 'household_summary', household_id: householdId },
      })
      expect(shared.ok(), await shared.text()).toBeTruthy()

      // The member, on the owner's profile.
      const flags = onboardingDecided([member.id])
      await memberCtx.addInitScript(
        ({ id, flags }) => {
          localStorage.setItem('finance_storage_mode', 'self-hosted')
          localStorage.setItem('darkMode', 'false')
          localStorage.setItem('currentProfileId', String(id))
          sessionStorage.removeItem('tc:tab-profile')
          localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
          for (const [key, value] of flags) localStorage.setItem(key, value)
        },
        { id: ownerProfile, flags }
      )
      const page = await memberCtx.newPage()
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })

      await expectDashboardRendered(page)
      await expect(page.getByTestId('dashboard-metrics')).toBeVisible({ timeout: 15_000 })
      await expect(page.locator('[data-widget-note="totals-only"]').first()).toBeVisible()
      await expect(
        page.getByTestId('dashboard-transactions').locator('[data-widget-note="totals-only"]')
      ).toBeVisible()
      await expect(page.locator('[data-test-id="dashboard-container"] [role="alert"]')).toHaveCount(
        0
      )
      await expect(page.locator('body')).not.toContainText('Summary-only')

      await page.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
      const totalsOnly = page.getByTestId('totals-only-page')
      await expect(totalsOnly).toBeVisible({ timeout: 15_000 })
      const switchButton = page.getByTestId('totals-only-switch')
      await expect(switchButton).toHaveText(`Switch to ${memberProfile.name}`)

      await switchButton.click()
      await expect(totalsOnly).toHaveCount(0)
      await expect(page.getByTestId('transactions-header')).toBeVisible({ timeout: 15_000 })
      expect(await page.evaluate(() => localStorage.getItem('currentProfileId'))).toBe(
        String(memberProfile.id)
      )
    } finally {
      await deleteAccount(memberCtx, member.email)
      await deleteAccount(ownerCtx, owner.email)
      await memberCtx.close()
      await ownerCtx.close()
    }
  })
})
