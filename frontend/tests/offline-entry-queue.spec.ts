/**
 * Quick entries made with no connection wait on the device and go once it is back
 * (core/entryQueue.ts, core/entrySender.ts), against the dev server and the local Worker.
 *
 * - Offline, two entries from the command bar: each says it waits, the connection notice counts
 *   them, and once back online both are in the account, each once.
 * - Online, an answer lost on the way (the Worker saved the entry, the page never heard): the
 *   entry waits, goes again with the same key, and the Worker answers with the row it saved, so
 *   it is in the account once (worker migration 0059).
 * - Lie-fi: the add reaches the Worker and its answer never comes, nor any failure. The bar
 *   closes at once (the outbox, core/entryQueueWrites.ts sendFromOutbox), the entry counts as
 *   waiting after 3 s (core/requestTimeout.ts), then goes again with its key and is in the
 *   account once.
 */
import { expect, test } from '@playwright/test'
import { bootApp } from './boot'
import { E2E_BASE } from './e2e-constants'
import { deleteAccount, signUpAndIn } from './own-account'
import type { BrowserContext, Page, Route } from '@playwright/test'

const WAITS =
  "No connection, so this entry waits on this device. It's added to your account once you're back online."
const NO_ANSWER =
  "Token Circles hasn't answered yet, so this entry waits on this device. It's added to your account once it does."

/** The account's transactions, read past the page (no offline emulation): "coffee 4.5", ... */
async function entries(context: BrowserContext): Promise<string[]> {
  const answer = await context.request.get(`${E2E_BASE}/api/transactions?limit=100`)
  expect(answer.ok()).toBe(true)
  const { rows } = (await answer.json()) as {
    rows: Array<{ description: string; amount: number }>
  }
  return rows.map((row) => `${row.description.toLowerCase()} ${row.amount}`).sort()
}

const notifications = (page: Page) => page.getByRole('region', { name: 'Notifications' })

/** Type an entry into the command bar and add it, once its lists let it. */
async function addFromCommandBar(page: Page, text: string): Promise<void> {
  await page.keyboard.press('Control+k')
  const quick = page.getByLabel('Quick entry', { exact: true })
  await expect(quick).toBeVisible({ timeout: 10_000 })
  await quick.fill(text)
  await expect(page.getByRole('button', { name: 'Add entry' })).toBeEnabled({ timeout: 15_000 })
  await quick.press('Enter')
  // Kept, it closes as after a save. Closed, the bar stays in the page, inert and not modal.
  await expect(
    page.locator('[aria-label="Quick entry command bar"][aria-modal="true"]')
  ).toHaveCount(0, { timeout: 10_000 })
}

test.describe('quick entries with no connection', () => {
  test.setTimeout(150_000)

  test('two entries made offline wait, are counted, and land once each when back', async ({
    browser,
  }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const page = await context.newPage()
    const { email } = await signUpAndIn(context)
    try {
      await bootApp(context, 'server', email)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })

      // The command bar opened once while online, so its categories and accounts are in.
      await page.keyboard.press('Control+k')
      const quick = page.getByLabel('Quick entry', { exact: true })
      await expect(quick).toBeVisible()
      await quick.fill('coffee 1')
      await expect(page.getByRole('button', { name: 'Add entry' })).toBeEnabled({ timeout: 15_000 })
      await quick.fill('')
      await page.keyboard.press('Escape')

      await context.setOffline(true)
      const notice = page.getByTestId('connection-notice')
      await expect(notice).toContainText("You're offline.")

      await addFromCommandBar(page, 'coffee 4.50')
      await expect(notifications(page).getByText(WAITS)).toBeVisible()
      await expect(page.getByTestId('entries-waiting')).toHaveText('1 entry waiting')

      // The first entry's save marked the lists out of date; offline, the ones read before stand.
      await addFromCommandBar(page, 'coffee 3.20')
      await expect(page.getByTestId('entries-waiting')).toHaveText('2 entries waiting')
      expect(await entries(context)).toEqual([])

      await context.setOffline(false)
      await expect(
        notifications(page).getByText('The 2 entries that were waiting are in your account now.')
      ).toBeVisible({ timeout: 20_000 })
      await expect(page.getByTestId('entries-waiting')).toHaveCount(0)
      expect(await entries(context)).toEqual(['coffee 3.2', 'coffee 4.5'])
    } finally {
      await context.setOffline(false)
      await deleteAccount(context, email)
      await context.close()
    }
  })

  test('an answer lost on the way: the entry goes again and lands once', async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const page = await context.newPage()
    const { email } = await signUpAndIn(context)
    try {
      await bootApp(context, 'server', email)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })

      // The first add reaches the Worker, which saves it; its answer never reaches the page.
      const keys: string[] = []
      let dropped = false
      await page.route('**/api/transactions', async (route) => {
        const request = route.request()
        if (request.method() !== 'POST') return route.fallback()
        const sent = JSON.parse(request.postData() ?? '{}') as { client_key?: string }
        keys.push(sent.client_key ?? '')
        if (dropped) return route.fallback()
        dropped = true
        await route.fetch()
        await route.abort('connectionreset')
      })

      await addFromCommandBar(page, 'coffee 2.80')
      // The sender has it again in a moment; its notice takes the place of "this entry waits".
      await expect(
        notifications(page).getByText('The entry that was waiting is in your account now.')
      ).toBeVisible({ timeout: 20_000 })
      await expect(notifications(page).getByText(NO_ANSWER)).toHaveCount(0)

      // Sent twice, with one key, and in the account once.
      expect(keys).toHaveLength(2)
      expect(keys[1]).toBe(keys[0])
      expect(await entries(context)).toEqual(['coffee 2.8'])
      await expect(page.getByTestId('entries-waiting')).toHaveCount(0)
    } finally {
      await deleteAccount(context, email)
      await context.close()
    }
  })

  test('an add that never answers closes at once, waits after 3 s, and lands once', async ({
    browser,
  }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const page = await context.newPage()
    const { email } = await signUpAndIn(context)
    let held: Route | null = null
    try {
      await bootApp(context, 'server', email)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })

      // The first add reaches the Worker, which saves it. Its answer never comes, and nothing
      // fails either: the request just hangs, as on lie-fi or behind a captive portal.
      const keys: string[] = []
      await page.route('**/api/transactions', async (route) => {
        const request = route.request()
        if (request.method() !== 'POST') return route.fallback()
        const sent = JSON.parse(request.postData() ?? '{}') as { client_key?: string }
        keys.push(sent.client_key ?? '')
        if (keys.length > 1) return route.fallback()
        await route.fetch()
        held = route
      })

      await page.keyboard.press('Control+k')
      const quick = page.getByLabel('Quick entry', { exact: true })
      await expect(quick).toBeVisible({ timeout: 10_000 })
      await quick.fill('coffee 2.80')
      await expect(page.getByRole('button', { name: 'Add entry' })).toBeEnabled({ timeout: 15_000 })
      const sentAt = Date.now()
      await quick.press('Enter')

      // Closed at once, rather than held in submitting while the send hangs.
      await expect(
        page.locator('[aria-label="Quick entry command bar"][aria-modal="true"]')
      ).toHaveCount(0, { timeout: 1_500 })
      // After 3 s it is the sender's, which here finds the origin at once: its notice that the
      // entry is in may take the place of "hasn't answered yet" within a moment.
      await expect(
        notifications(page).getByText('The entry that was waiting is in your account now.')
      ).toBeVisible({ timeout: 30_000 })
      const waited = Date.now() - sentAt
      expect(waited).toBeGreaterThanOrEqual(2_900)
      test.info().annotations.push({ type: 'in the account after', description: `${waited} ms` })
      // Sent twice, with one key, and in the account once.
      expect(keys).toHaveLength(2)
      expect(keys[1]).toBe(keys[0])
      expect(await entries(context)).toEqual(['coffee 2.8'])
      await expect(page.getByTestId('entries-waiting')).toHaveCount(0)
    } finally {
      await (held as Route | null)?.abort().catch(() => undefined)
      await deleteAccount(context, email)
      await context.close()
    }
  })
})
