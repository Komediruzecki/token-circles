/**
 * The connection drops while a signed-in account is in use (the dev server and the local Worker):
 * one notice says so for the whole app, and the data reloads by itself once the connection is
 * back. A quick entry made meanwhile waits on the device: offline-entry-queue.spec.ts.
 */
import { expect, test } from '@playwright/test'
import { bootApp } from './boot'
import { E2E_BASE } from './e2e-constants'
import { deleteAccount, signUpAndIn } from './own-account'

test.describe('offline mid-use, signed in', () => {
  test.setTimeout(120_000)

  test('one notice for the whole app, and data reloads once back', async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const page = await context.newPage()
    const { email } = await signUpAndIn(context)
    try {
      await bootApp(context, 'server', email)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })
      const notice = page.getByTestId('connection-notice')
      await expect(notice).toHaveCount(0)

      await context.setOffline(true)
      await expect(notice).toHaveText(
        "You're offline. Connect to the internet to reach your account."
      )
      // One indicator for the whole app: the page has none of its own.
      await expect(notice).toHaveCount(1)
      await expect(page.getByTestId('dashboard-offline-note')).toHaveCount(0)

      // Back online: the notice says so, and the data on screen is read again without a tap.
      const refetch = page.waitForRequest((request) => /\/api\/dashboard/.test(request.url()), {
        timeout: 15_000,
      })
      await context.setOffline(false)
      await expect(notice).toHaveText("You're back online.")
      await refetch
      await expect(notice).toHaveCount(0, { timeout: 10_000 })
    } finally {
      await context.setOffline(false)
      await deleteAccount(context, email)
      await context.close()
    }
  })
})
