/**
 * The connection drops while a signed-in account is in use (the dev server and the local Worker):
 * one notice says so for the whole app, a change saved meanwhile fails in words that say why and
 * keeps what was typed, and the data reloads by itself once the connection is back.
 *
 * There is no offline write queue: a change made offline is not kept for later. It fails, the
 * quick entry stays open with it, and sending it again once back online saves it.
 */
import { expect, test } from '@playwright/test'
import { bootApp } from './boot'
import { E2E_BASE } from './e2e-constants'
import { deleteAccount, signUpAndIn } from './own-account'

test.describe('offline mid-use, signed in', () => {
  test.setTimeout(120_000)

  test('one notice, a save that fails says offline and keeps the entry, and data reloads once back', async ({
    browser,
  }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const page = await context.newPage()
    const { email } = await signUpAndIn(context)
    try {
      await bootApp(context, 'server', email)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })
      const notice = page.getByTestId('connection-notice')
      await expect(notice).toHaveCount(0)

      // The quick entry opened while online, so its lists are in.
      await page.keyboard.press('Control+k')
      const quick = page.getByLabel('Quick entry', { exact: true })
      await expect(quick).toBeVisible({ timeout: 10_000 })
      await quick.fill('coffee 4.50')
      // Ready to save: an amount and a category, the lists read while online.
      await expect(page.getByRole('button', { name: 'Add entry' })).toBeEnabled({ timeout: 15_000 })

      await context.setOffline(true)
      await expect(notice).toHaveText(
        "You're offline. Connect to the internet to reach your account."
      )
      // One indicator for the whole app: the page has none of its own.
      await expect(notice).toHaveCount(1)
      await expect(page.getByTestId('dashboard-offline-note')).toHaveCount(0)

      await quick.press('Enter')
      await expect(
        page
          .getByRole('region', { name: 'Notifications' })
          .getByText("You're offline. Reconnect and try again.")
      ).toBeVisible({ timeout: 10_000 })
      // Nothing pretends it was saved: the entry is still there, as typed.
      await expect(quick).toHaveValue('coffee 4.50')

      // Back online: the notice says so, and the data on screen is read again without a tap.
      const refetch = page.waitForRequest((request) => /\/api\/dashboard/.test(request.url()), {
        timeout: 15_000,
      })
      await context.setOffline(false)
      await expect(notice).toHaveText("You're back online.")
      await refetch
      await expect(notice).toHaveCount(0, { timeout: 10_000 })

      // The change made offline was not kept anywhere: it is not in the account.
      const before = (await (
        await context.request.get(`${E2E_BASE}/api/transactions?limit=5`)
      ).json()) as { rows: Array<{ description: string }> }
      expect(before.rows.some((t) => t.description.toLowerCase() === 'coffee')).toBe(false)

      // Sent again, it lands.
      await quick.press('Enter')
      await expect(
        page.getByRole('region', { name: 'Notifications' }).getByText('Entry added')
      ).toBeVisible({ timeout: 15_000 })
    } finally {
      await context.setOffline(false)
      await deleteAccount(context, email)
      await context.close()
    }
  })
})
