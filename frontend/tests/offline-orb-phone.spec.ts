/**
 * The Guided Orbit on a phone (390x844) with the connection gone, against the dev server and the
 * local Worker. Seen on an iPhone against dev on 6.0.0:
 *
 * - The orb opened, 50 typed, the wifi turned off: the categories did not load ("Loading your
 *   categories…"), as their read hung rather than failing. They appeared the moment the wifi
 *   came back.
 * - Offline again, Add: the orb stayed open in "Adding…" with no word for more than 5 s, until
 *   the wifi came back. iOS can go on saying `navigator.onLine` after the wifi drops, so the add
 *   was sent and hung until its 15 s ran out.
 * - Back online, the orb closed and two notices showed at once: this entry waits, and right under
 *   it, the entries that were waiting are in.
 *
 * Now the categories and accounts kept on the device stand in while a read is on its way
 * (core/quickEntryLists.ts); Add keeps the entry on the device, says at once that it is saved (the
 * ring closes round a tick, and the orb goes with it), then
 * sends it from there, and an entry whose send hangs counts as waiting after 3 s (the outbox,
 * core/entryQueueWrites.ts sendFromOutbox); and the notice that it is in takes the place of the
 * one that it waits (ENTRY_QUEUE_TOAST_CHANNEL).
 */
import { expect, test } from '@playwright/test'
import { bootApp } from './boot'
import { E2E_BASE } from './e2e-constants'
import { deleteAccount, signUpAndIn } from './own-account'
import { openQuickEntry } from './test-helpers'
import type { BrowserContext, Locator, Page, Route } from '@playwright/test'

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }

const WAITS =
  "No connection, so this entry waits on this device. It's added to your account once you're back online."
const NO_ANSWER =
  "Token Circles hasn't answered yet, so this entry waits on this device. It's added to your account once it does."
const IN = 'The entry that was waiting is in your account now.'

/** The account's transactions, read past the page (no offline emulation): "groceries 50", ... */
async function entries(context: BrowserContext): Promise<string[]> {
  const answer = await context.request.get(`${E2E_BASE}/api/transactions?limit=100`)
  expect(answer.ok()).toBe(true)
  const { rows } = (await answer.json()) as { rows: Array<{ amount: number }> }
  return rows.map((row) => String(row.amount))
}

const notifications = (page: Page) => page.getByRole('region', { name: 'Notifications' })

/**
 * Watch the notifications for the whole test: each time "this entry waits" or "it is in" shows,
 * and whether both were ever on screen together.
 */
async function recordQueueNotices(context: BrowserContext): Promise<void> {
  await context.addInitScript(
    ([waits, noAnswer, landed]) => {
      const record = { shown: [] as string[], together: false }
      ;(window as unknown as { __queueNotices: typeof record }).__queueNotices = record
      let was = { waits: false, landed: false }
      const check = () => {
        const region = document.querySelector('[role="region"][aria-label="Notifications"]')
        const text = region?.textContent ?? ''
        const now = {
          waits: text.includes(waits) || text.includes(noAnswer),
          landed: text.includes(landed),
        }
        if (now.waits && !was.waits) record.shown.push('waits')
        if (now.landed && !was.landed) record.shown.push('in')
        if (now.waits && now.landed) record.together = true
        was = now
      }
      new MutationObserver(check).observe(document, {
        childList: true,
        subtree: true,
        characterData: true,
      })
    },
    [WAITS, NO_ANSWER, IN]
  )
}

async function queueNotices(page: Page): Promise<{ shown: string[]; together: boolean }> {
  return page.evaluate(
    () =>
      (window as unknown as { __queueNotices: { shown: string[]; together: boolean } })
        .__queueNotices
  )
}

/** The floating +, an amount on the keypad: the orb on its first step. */
async function orbWithAmount(page: Page, digits: string): Promise<Locator> {
  const orb = await openQuickEntry(page)
  for (const digit of digits) await orb.getByRole('button', { name: digit, exact: true }).tap()
  await orb.getByRole('button', { name: 'Expense', exact: true }).tap()
  return orb
}

/** On to the category step; the first category offered, and on to the confirm step. */
async function pickFirstCategory(orb: Locator, within = 2_000): Promise<void> {
  await orb.getByRole('button', { name: 'Next', exact: true }).tap()
  const first = orb.getByTestId('orbit-category').first()
  await expect(first).toBeVisible({ timeout: within })
  await first.tap()
}

/**
 * Tap Add; how long until the orb said it was saved, and until it closed, measured in the page: from the
 * tap's pointerdown on Add to the tick in the ring, and to the moment the dialog stops being modal, so
 * Playwright's own polling adds nothing.
 */
async function addAndTimeClose(
  page: Page,
  orb: Locator
): Promise<{ saidIn: number; closedIn: number }> {
  const add = orb.getByRole('button', { name: /^Add / })
  await expect(add).toBeEnabled()
  const closed = page.evaluate(
    () =>
      new Promise<{ saidIn: number; closedIn: number }>((done) => {
        const dialog = () =>
          document.querySelector('[role="dialog"][aria-label="Add transaction"][aria-modal="true"]')
        let pressedAt = 0
        let saidIn = Infinity
        document.addEventListener(
          'pointerdown',
          () => {
            pressedAt = performance.now()
            const watch = new MutationObserver(() => {
              const now = performance.now() - pressedAt
              if (saidIn === Infinity && document.querySelector('[data-test-id="orbit-saved"]'))
                saidIn = now
              if (dialog() !== null) return
              watch.disconnect()
              done({ saidIn, closedIn: now })
            })
            watch.observe(document.body, { subtree: true, attributes: true, childList: true })
          },
          { once: true, capture: true }
        )
      })
  )
  await add.tap()
  return closed
}

/** Online once: the orb reads its lists, and keeps them on the device. Then closed. */
async function readListsOnce(page: Page): Promise<void> {
  const orb = await orbWithAmount(page, '1')
  await orb.getByRole('button', { name: 'Next', exact: true }).tap()
  await expect(orb.getByTestId('orbit-category').first()).toBeVisible({ timeout: 15_000 })
  await expect
    .poll(() =>
      page.evaluate(
        () => Object.keys(localStorage).filter((key) => key.startsWith('tc-quick-lists:')).length
      )
    )
    .toBe(2)
  await orb.getByRole('button', { name: 'Close' }).tap()
  await expect(
    page.locator('[role="dialog"][aria-label="Add transaction"][aria-modal="true"]')
  ).toHaveCount(0)
}

test.describe('the orb with no connection, on a phone', () => {
  test.setTimeout(150_000)

  test('offline mid-entry: categories from the device, Add closes at once, one notice, then the one that it is in', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      ...PHONE,
      storageState: { cookies: [], origins: [] },
    })
    await recordQueueNotices(context)
    const page = await context.newPage()
    const { email } = await signUpAndIn(context)
    try {
      await bootApp(context, 'server', email)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })
      await readListsOnce(page)

      // 50 typed, then the connection goes.
      const orb = await orbWithAmount(page, '50')
      await context.setOffline(true)
      await pickFirstCategory(orb)
      const { saidIn, closedIn } = await addAndTimeClose(page, orb)
      test.info().annotations.push({ type: 'orb closed after Add', description: `${closedIn} ms` })
      expect(saidIn, 'says it is saved').toBeLessThan(500)
      // The ring takes 750 ms to close.
      expect(closedIn - saidIn, 'and closes').toBeLessThan(1000)

      await expect(notifications(page).getByText(WAITS)).toBeVisible()
      await expect(page.getByTestId('entries-waiting')).toHaveText('1 entry waiting')
      expect(await entries(context)).toEqual([])

      // Back while "this entry waits" is still up: the notice that it is in takes its place.
      await context.setOffline(false)
      await expect(notifications(page).getByText(IN)).toBeVisible({ timeout: 20_000 })
      await expect(notifications(page).getByText(WAITS)).toHaveCount(0)
      await expect(page.getByTestId('entries-waiting')).toHaveCount(0)
      expect(await entries(context)).toEqual(['50'])
      expect(await queueNotices(page)).toEqual({ shown: ['waits', 'in'], together: false })
    } finally {
      await context.setOffline(false)
      await deleteAccount(context, email)
      await context.close()
    }
  })

  for (const tabs of [1, 2] as const) {
    test(`the network drops with requests on their way, ${tabs === 1 ? 'one tab' : 'two tabs'}: they hang, the device’s lists stand in, Add closes at once, and the entry waits after 3 s and lands once`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        ...PHONE,
        storageState: { cookies: [], origins: [] },
      })
      await recordQueueNotices(context)
      const page = await context.newPage()
      const { email } = await signUpAndIn(context)
      // What the dropped network holds: every API request and the origin probe, never answered.
      const held: Route[] = []
      const keys: string[] = []
      let dropped = false
      try {
        await bootApp(context, 'server', email)
        await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
        await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })
        await readListsOnce(page)
        // A fresh start, online: nothing held in memory, the copies on the device.
        await page.reload({ waitUntil: 'domcontentloaded' })
        await expect(page.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })

        // The wifi drops, and the browser still says online: requests neither answer nor fail.
        // A second tab of the same app, which hears of the entry through storage.
        const other = tabs === 2 ? await context.newPage() : null
        if (other) {
          await other.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
          await expect(other.getByTestId('dashboard-header')).toBeVisible({ timeout: 30_000 })
        }
        await context.route('**/*', async (route) => {
          const request = route.request()
          const url = new URL(request.url())
          const probe = request.method() === 'HEAD' && url.pathname === '/'
          const api = url.pathname.startsWith('/api/')
          if (api && request.method() === 'POST' && url.pathname === '/api/transactions') {
            const sent = JSON.parse(request.postData() ?? '{}') as { client_key?: string }
            keys.push(sent.client_key ?? '')
          }
          if (dropped && (probe || api)) {
            held.push(route)
            return
          }
          await route.fallback()
        })
        dropped = true
        expect(await page.evaluate(() => navigator.onLine)).toBe(true)

        // The orb opens: its read hangs, and the copy on the device is offered meanwhile.
        const orb = await orbWithAmount(page, '50')
        await pickFirstCategory(orb, 3_000)
        await expect(orb.getByTestId('orbit-categories-loading')).toHaveCount(0)

        const { saidIn, closedIn } = await addAndTimeClose(page, orb)
        test
          .info()
          .annotations.push({ type: 'orb closed after Add', description: `${closedIn} ms` })
        expect(saidIn, 'says it is saved').toBeLessThan(500)
        // The ring takes 750 ms to close.
        expect(closedIn - saidIn, 'and closes').toBeLessThan(1000)
        // Its send hangs: after 3 s it counts as waiting, in words true of a slow connection too.
        await expect(page.getByTestId('entries-waiting')).toHaveText('1 entry waiting', {
          timeout: 6_000,
        })
        await expect(notifications(page).getByText(NO_ANSWER)).toBeVisible()
        await expect(notifications(page).getByText(WAITS)).toHaveCount(0)
        expect(keys).toHaveLength(1)
        expect(await entries(context)).toEqual([])

        // The wifi is back: what hung fails, as iOS fails it on a change of network, and the next
        // probe finds the origin. The entry goes again with its key and lands once.
        dropped = false
        for (const route of held.splice(0)) await route.abort('internetdisconnected')
        await expect(notifications(page).getByText(IN)).toBeVisible({ timeout: 45_000 })
        await expect(page.getByTestId('entries-waiting')).toHaveCount(0)
        expect(await entries(context)).toEqual(['50'])
        expect(keys.length).toBeGreaterThanOrEqual(2)
        expect(new Set(keys).size).toBe(1)
        // In the tab it was added in: one "waits", then one "it is in", whichever tab sent it,
        // never both on screen. The other tab says it is in at most once, if it sent it.
        const notices = await queueNotices(page)
        const others = other ? await queueNotices(other) : { shown: [], together: false }
        expect(notices).toEqual({ shown: ['waits', 'in'], together: false })
        expect(others.together).toBe(false)
        expect(others.shown.filter((n) => n === 'waits')).toHaveLength(0)
        expect(others.shown.filter((n) => n === 'in').length).toBeLessThanOrEqual(1)
        if (other) await expect(other.getByTestId('entries-waiting')).toHaveCount(0)
      } finally {
        dropped = false
        for (const route of held.splice(0)) await route.abort().catch(() => undefined)
        await deleteAccount(context, email)
        await context.close()
      }
    })
  }
})
