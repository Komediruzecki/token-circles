/**
 * A quick entry that waits for a connection shows in the Transactions list at once, marked as
 * waiting (features/transactionsRedesign/QueuedRows.tsx), against the dev server and the local
 * Worker. Seen on an iPhone in airplane mode: the entry was kept and sent later, but the list did
 * not show it until it was sent.
 *
 * - On a phone and on a desktop, with the list open: offline, "coffee 4.50" is in the list at
 *   once, saying it waits; the totals stay as they were. Back online it is in the list once, the
 *   waiting row gone, and at no frame in between was it in neither or in both.
 * - Transactions opened with the connection gone already (its reads fail): the entry shows there
 *   too, with the category and account kept on the device, the same names its real row shows.
 */
import { expect, test } from '@playwright/test'
import { bootApp } from './boot'
import { E2E_BASE } from './e2e-constants'
import { deleteAccount, signUpAndIn } from './own-account'
import type { Browser, BrowserContext, Page } from '@playwright/test'

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const DESKTOP = { viewport: { width: 1280, height: 800 } }
const SHAPES = [
  { name: 'a phone', options: PHONE },
  { name: 'a desktop', options: DESKTOP },
] as const

/** Type an entry into the command bar, file it under Groceries, and add it. */
async function addFromCommandBar(page: Page, text: string): Promise<void> {
  await page.keyboard.press('Control+k')
  const quick = page.getByLabel('Quick entry', { exact: true })
  await expect(quick).toBeVisible({ timeout: 10_000 })
  await quick.fill(text)
  const bar = page.locator('[aria-label="Quick entry command bar"]')
  await bar
    .locator('select:has(option:text-is("Groceries"))')
    .selectOption({ label: 'Groceries' }, { timeout: 15_000 })
  const add = page.getByRole('button', { name: 'Add entry' })
  await expect(add).toBeEnabled({ timeout: 15_000 })
  await add.click()
  await expect(
    page.locator('[aria-label="Quick entry command bar"][aria-modal="true"]')
  ).toHaveCount(0, { timeout: 10_000 })
}

/** The command bar opened once online, so its categories and accounts are kept on the device. */
async function readListsOnce(page: Page): Promise<void> {
  await page.keyboard.press('Control+k')
  const quick = page.getByLabel('Quick entry', { exact: true })
  await expect(quick).toBeVisible({ timeout: 10_000 })
  await quick.fill('coffee 1')
  const bar = page.locator('[aria-label="Quick entry command bar"]')
  await expect(bar.locator('option:text-is("Groceries")')).toBeAttached({ timeout: 15_000 })
  await quick.fill('')
  await page.keyboard.press('Escape')
}

const queued = (page: Page) => page.getByTestId('queued-row')
const listRows = (page: Page, text: RegExp) =>
  page.getByTestId('transactions-row').filter({ hasText: text })

/**
 * Count, at every frame from now, the rows of `text` the page shows: waiting ones and the list's
 * own. Read back with `framesSeen`.
 */
async function watchFrames(page: Page, text: string): Promise<void> {
  await page.evaluate((needle) => {
    const seen: number[] = []
    ;(window as unknown as { __framesSeen: number[] }).__framesSeen = seen
    const count = (selector: string) =>
      [...document.querySelectorAll(selector)].filter((el) =>
        (el.textContent ?? '').toLowerCase().includes(needle)
      ).length
    const tick = () => {
      seen.push(count('[data-test-id="queued-row"]') + count('[data-test-id="transactions-row"]'))
      if (seen.length < 100_000) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }, text)
}

async function framesSeen(page: Page): Promise<number[]> {
  return page.evaluate(() => (window as unknown as { __framesSeen: number[] }).__framesSeen)
}

async function ownContext(
  browser: Browser,
  options: (typeof SHAPES)[number]['options']
): Promise<{ context: BrowserContext; page: Page; email: string }> {
  const context = await browser.newContext({
    ...options,
    storageState: { cookies: [], origins: [] },
  })
  const page = await context.newPage()
  const { email } = await signUpAndIn(context)
  await bootApp(context, 'server', email)
  return { context, page, email }
}

test.describe('a quick entry waiting for a connection, in the Transactions list', () => {
  test.setTimeout(150_000)

  for (const shape of SHAPES) {
    test(`on ${shape.name}: shows at once, says it waits, and is in the list once when sent`, async ({
      browser,
    }) => {
      const { context, page, email } = await ownContext(browser, shape.options)
      try {
        await page.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
        await expect(page.getByTestId('page-transactions')).toBeVisible({ timeout: 30_000 })
        // One entry saved while online, so the totals have something to say.
        await addFromCommandBar(page, 'bread 2.10')
        await expect(listRows(page, /bread/i)).toHaveCount(1, { timeout: 15_000 })
        const summary = page.getByTestId('transactions-summary')
        await expect(summary).toContainText('2.10')
        const totals = await summary.innerText()

        // Review's code is on the device, as the worker's install keeps it in a build
        // (src/shellChunks.ts); the dev server has no worker, so it is fetched here first.
        await page.evaluate(async () => {
          await import('/src/components/WaitingEntriesDialog.tsx' as string)
        })
        await context.setOffline(true)
        await expect(page.getByTestId('connection-notice')).toContainText("You're offline.", {
          timeout: 15_000,
        })
        await addFromCommandBar(page, 'coffee 4.50')

        await expect(page.getByRole('heading', { name: 'Waiting for a connection' })).toBeVisible()
        const row = page.getByRole('button', {
          name: /^coffee, €4\.50, waiting for a connection$/i,
        })
        await expect(row).toBeVisible()
        await expect(row).toContainText('-€4.50')
        const box = await row.boundingBox()
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
        // Not counted: the totals are the list's, as they were.
        expect(await summary.innerText()).toBe(totals)
        await expect(listRows(page, /coffee/i)).toHaveCount(0)

        // A press opens the review list of what waits.
        await row.click()
        await expect(page.getByTestId('waiting-entries')).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(page.getByTestId('waiting-entries')).toHaveCount(0)

        await watchFrames(page, 'coffee')
        await context.setOffline(false)
        await expect(listRows(page, /coffee/i)).toHaveCount(1, { timeout: 30_000 })
        await expect(page.getByTestId('queued-rows')).toHaveCount(0)
        await page.waitForTimeout(500)
        await expect(listRows(page, /coffee/i)).toHaveCount(1)

        // At every frame it was there once: never in neither, never in both.
        const frames = await framesSeen(page)
        expect(frames.length).toBeGreaterThan(10)
        expect(Math.min(...frames)).toBe(1)
        expect(Math.max(...frames)).toBe(1)
        // Sent, it counts now: 2.10 and 4.50.
        await expect(summary).toContainText('6.60')
      } finally {
        await context.setOffline(false)
        await deleteAccount(context, email)
        await context.close()
      }
    })
  }

  test('opened offline already: the entry shows with the names kept on the device', async ({
    browser,
  }) => {
    const { context, page, email } = await ownContext(browser, PHONE)
    try {
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })
      await readListsOnce(page)

      // The page's code is on the device, as the worker's install keeps it in a build
      // (src/shellChunks.ts); the dev server has no worker, so it is fetched here first.
      await page.evaluate(async () => {
        await import('/src/features/transactionsRedesign/TransactionsRedesign.tsx' as string)
      })
      await context.setOffline(true)
      await expect(page.getByTestId('connection-notice')).toContainText("You're offline.", {
        timeout: 15_000,
      })
      await page.evaluate(() => {
        window.location.hash = 'transactions'
      })
      await expect(page.getByTestId('page-transactions')).toBeVisible({ timeout: 30_000 })
      await addFromCommandBar(page, 'coffee 4.50')

      await expect(page.getByRole('heading', { name: 'Waiting for a connection' })).toBeVisible()
      const row = queued(page)
      await expect(row).toHaveCount(1)
      const waitingText = await row.innerText()

      await context.setOffline(false)
      const real = listRows(page, /coffee/i)
      await expect(real).toHaveCount(1, { timeout: 30_000 })
      await expect(queued(page)).toHaveCount(0)
      // The category and account the waiting row named are the ones its real row names.
      const realLine = (await real.locator('span').filter({ hasText: '·' }).last().innerText())
        .trim()
        .split('\n')[0]
      expect(realLine).toContain(' · ')
      expect(waitingText).toContain(realLine)
    } finally {
      await context.setOffline(false)
      await deleteAccount(context, email)
      await context.close()
    }
  })
})
