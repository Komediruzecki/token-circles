/**
 * The review of a loan's payments in local-first, on a 390 px phone with touch: the same steps as
 * against the Worker (tests/loan-review-flow.ts), the data put in through the app's own local API
 * in a profile of its own. Invented names and amounts.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './e2e-constants'
import { linkLater, seedReview, walkReview } from './loan-review-flow'
import { onboardingDecided } from './onboarding-decided'

/** The app's API module as the dev server serves it. */
const API = '/src/core/api.ts'

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
})

test("a loan's payments reviewed, press by press, in local-first", async ({ page }) => {
  const decided = onboardingDecided(['local'])
  await page.addInitScript(
    ({ decided }) => {
      localStorage.setItem('darkMode', 'false')
      localStorage.setItem('finance_storage_mode', 'serverless')
      for (const [k, v] of decided) localStorage.setItem(k, v)
    },
    { decided }
  )
  await page.goto(`${E2E_BASE}/#loans`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('loans-header')).toBeVisible({ timeout: 60_000 })
  // The app's own API module, as the page loaded it: its requests go to local-first.
  const post = (path: string, body: unknown, pid: number) =>
    page.evaluate(
      async ({ path, body, pid, url }) => {
        const api = (await import(url)) as {
          apiPost: (u: string, b: unknown, o: { profileId: number }) => Promise<{ id: number }>
        }
        return api.apiPost(path, body, { profileId: pid })
      },
      { path, body, pid, url: API }
    )
  const profile = await page.evaluate(async (url) => {
    const api = (await import(url)) as {
      apiPost: (u: string, b: unknown) => Promise<{ id: number }>
    }
    return (await api.apiPost('/api/profiles', { name: 'Loan Review' })).id
  }, API)
  const loanId = await seedReview(post, profile)
  await page.evaluate((pid) => {
    localStorage.setItem('currentProfileId', String(pid))
    sessionStorage.removeItem('tc:tab-profile')
    localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
  }, profile)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('loans-header')).toBeVisible({ timeout: 60_000 })
  await walkReview(page, loanId, E2E_BASE)
  await linkLater(page)
})
