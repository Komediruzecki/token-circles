/**
 * Data that lives only in this browser (local-first), at 320, 390 and 1280 px.
 *
 * 1. Settings, Data shows "Kept in this browser" and "Last backup". A full backup sets the date; a
 *    CSV of one kind does not.
 * 2. In a Safari tab on an iPhone, the Home Screen notice comes after the first entry of the
 *    person's own and as the import page opens on their own profile, never on the example data,
 *    and its button opens the steps in Settings, General: back up, add, restore. Closed, it is gone
 *    after a reload too.
 * 3. Made the way a person makes one, with the quick entry sheet, the entry brings "Entry added" and a
 *    badge's message where the notice sits on a phone: the notice waits until they are gone, and
 *    then nothing lies on its button.
 * 4. On a computer's browser the notice never comes.
 *
 * EVIDENCE_DIR, when set, receives a screenshot of each screen.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './e2e-constants'
import { onboardingDecided } from './onboarding-decided'
import { openQuickEntry } from './test-helpers'
import type { BrowserContext, Page } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

const EVIDENCE_DIR = process.env.EVIDENCE_DIR
const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'

async function startLocal(context: BrowserContext): Promise<void> {
  const decided = onboardingDecided(['local'])
  await context.addInitScript(
    ({ decided }) => {
      if (sessionStorage.getItem('keep-local-init') === '1') return
      sessionStorage.setItem('keep-local-init', '1')
      localStorage.setItem('finance-theme', 'light')
      localStorage.setItem('finance_storage_mode', 'serverless')
      for (const [k, v] of decided) localStorage.setItem(k, v)
    },
    { decided }
  )
}

/** Adds the person's own profile straight into the local database and opens it on the next load. */
async function openOwnProfile(page: Page): Promise<void> {
  const id = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('finance-manager')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['profiles'], 'readwrite')
          const add = tx.objectStore('profiles').add({
            name: 'Our flat',
            created_at: '2026-11-01T09:00:00.000Z',
          })
          tx.oncomplete = () => {
            db.close()
            resolve(add.result as number)
          }
          tx.onerror = () => reject(tx.error)
        }
      })
  )
  await page.evaluate((id) => {
    localStorage.setItem('currentProfileId', String(id))
    sessionStorage.removeItem('tc:tab-profile')
    localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
  }, id)
}

/** An entry made through the app's own client, as a form's save makes one. */
async function addAccount(page: Page): Promise<void> {
  const status = await page.evaluate(async () => {
    // The dev server's own module, the one the app imported: a path in a string, for the browser.
    const client = '/src/core/apiFetch.ts'
    const { apiFetch } = (await import(/* @vite-ignore */ client)) as {
      apiFetch: (path: string, init?: RequestInit) => Promise<Response>
    }
    const answer = await apiFetch('/api/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Invented checking', type: 'checking', balance: 120.5 }),
    })
    return answer.status
  })
  expect(status).toBeLessThan(300)
}

async function noSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(overflow, 'no sideways scroll').toBeLessThanOrEqual(0)
}

async function shoot(page: Page, name: string): Promise<void> {
  if (!EVIDENCE_DIR) return
  await page.screenshot({ path: `${EVIDENCE_DIR}/${name}.png` })
}

for (const vp of [
  { width: 320, height: 700, label: '320' },
  { width: 390, height: 844, label: '390' },
  { width: 1280, height: 800, label: '1280' },
]) {
  test.describe(`Settings, Data at ${vp.label}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    test('says whether the browser keeps the data and when the last backup was', async ({
      page,
      context,
    }) => {
      test.setTimeout(180_000)
      await startLocal(context)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('example-data-banner')).toBeVisible({ timeout: 60_000 })
      await page.goto(`${E2E_BASE}/#settings?tab=data`)
      const state = page.getByTestId('settings-kept-state')
      await expect(state).toHaveText(/^(Protected|The browser may clear it)$/, { timeout: 30_000 })
      const ask = page.getByTestId('settings-kept-ask')
      if ((await state.textContent()) === 'Protected') await expect(ask).toHaveCount(0)
      else {
        await expect(ask).toBeVisible()
        expect(Math.round((await ask.boundingBox())!.height)).toBeGreaterThanOrEqual(44)
      }
      await expect(page.getByTestId('settings-last-backup')).toHaveText('None yet')

      // A CSV of one kind is not a backup.
      const csv = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Transactions (CSV)' }).click()
      await csv
      await expect(page.getByTestId('settings-last-backup')).toHaveText('None yet')

      const full = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Export full backup (JSON)' }).click()
      await full
      const today = await page.evaluate(() => {
        const now = new Date()
        const months = [
          'Jan',
          'Feb',
          'Mar',
          'Apr',
          'May',
          'Jun',
          'Jul',
          'Aug',
          'Sep',
          'Oct',
          'Nov',
          'Dec',
        ]
        return `${now.getDate()}\u00a0${months[now.getMonth()]}`
      })
      await expect(page.getByTestId('settings-last-backup')).toHaveText(today)
      // The next visit: Settings takes the tab out of the address, so it is asked for again.
      await page.reload()
      await page.goto(`${E2E_BASE}/#dashboard`)
      await page.goto(`${E2E_BASE}/#settings?tab=data`)
      await expect(page.getByTestId('settings-last-backup')).toHaveText(today, { timeout: 30_000 })
      await page.getByTestId('settings-backup').scrollIntoViewIfNeeded()
      await noSidewaysScroll(page)
      await shoot(page, `data-${vp.label}`)
    })
  })
}

for (const vp of [
  { width: 320, height: 700, label: '320' },
  { width: 390, height: 844, label: '390' },
]) {
  test.describe(`An iPhone's Safari tab at ${vp.label}`, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      userAgent: IPHONE_SAFARI,
      isMobile: true,
      hasTouch: true,
    })

    test('the notice comes after an own entry, not with the examples, and opens the steps', async ({
      page,
      context,
    }) => {
      test.setTimeout(180_000)
      await startLocal(context)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('example-data-banner').first()).toBeVisible({ timeout: 60_000 })
      const notice = page.getByTestId('home-screen-notice')

      // The example data: an entry there, and its import page, bring nothing.
      await addAccount(page)
      await page.goto(`${E2E_BASE}/#import`)
      await page.waitForTimeout(1500)
      await expect(notice).toHaveCount(0)

      await openOwnProfile(page)
      await page.goto(`${E2E_BASE}/#dashboard`)
      await page.reload()
      await page.waitForTimeout(1500)
      // A page load alone, even of an own profile, brings nothing.
      await expect(notice).toHaveCount(0)
      await addAccount(page)
      await expect(notice).toBeVisible()
      await expect(notice).toContainText('seven days')
      await noSidewaysScroll(page)
      const box = (await notice.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width)
      for (const id of ['home-screen-notice-close', 'home-screen-notice-steps']) {
        const target = (await page.getByTestId(id).boundingBox())!
        expect(Math.round(target.height), `${id} is a 44 px target`).toBeGreaterThanOrEqual(44)
      }
      await shoot(page, `ios-notice-${vp.label}`)

      await page.getByTestId('home-screen-notice-steps').click()
      await expect(page).toHaveURL(/#settings\?tab=general/)
      // The install row's own test ids are data-testid (InstallAppButton.tsx).
      const steps = page.locator('[data-testid="install-app-ios-steps"]')
      await expect(steps).toBeVisible()
      await expect(steps.locator('li')).toHaveCount(3)
      await expect(notice).toHaveCount(0)
      await noSidewaysScroll(page)
      await shoot(page, `ios-steps-${vp.label}`)

      // Gone for good: another entry and the import page, after a reload, bring nothing.
      await page.reload()
      await addAccount(page)
      await page.goto(`${E2E_BASE}/#import`)
      await page.waitForTimeout(1500)
      await expect(notice).toHaveCount(0)
    })

    test('closed, it stays closed', async ({ page, context }) => {
      test.setTimeout(180_000)
      await startLocal(context)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => indexedDB !== undefined)
      await page.waitForTimeout(2000)
      await openOwnProfile(page)
      await page.reload()
      await page.goto(`${E2E_BASE}/#import`)
      const notice = page.getByTestId('home-screen-notice')
      await expect(notice).toBeVisible({ timeout: 30_000 })
      await page.getByTestId('home-screen-notice-close').click()
      await expect(notice).toHaveCount(0)
      await page.reload()
      await page.goto(`${E2E_BASE}/#import`)
      await page.waitForTimeout(1500)
      await expect(notice).toHaveCount(0)
    })
  })
}

test.describe("An iPhone's Safari tab, an entry through the quick entry sheet, at 390", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    userAgent: IPHONE_SAFARI,
    isMobile: true,
    hasTouch: true,
  })

  test('the notice waits for the messages, then nothing lies on its button', async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000)
    await startLocal(context)
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('example-data-banner').first()).toBeVisible({ timeout: 60_000 })
    // A profile of their own, made as the app makes one: with its default categories.
    const id = await page.evaluate(async () => {
      const client = '/src/core/apiFetch.ts'
      const { apiFetch } = (await import(/* @vite-ignore */ client)) as {
        apiFetch: (path: string, init?: RequestInit) => Promise<Response>
      }
      const answer = await apiFetch('/api/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Our flat' }),
      })
      return ((await answer.json()) as { id: number }).id
    })
    await page.evaluate((id) => {
      localStorage.setItem('currentProfileId', String(id))
      sessionStorage.removeItem('tc:tab-profile')
      localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
    }, id)
    await page.reload()
    await expect(page.getByTestId('example-data-banner')).toHaveCount(0, { timeout: 60_000 })

    // +, an amount, a category, Add.
    const orb = await openQuickEntry(page)
    for (const digit of '25') await orb.getByRole('button', { name: digit, exact: true }).tap()
    await orb.getByRole('button', { name: 'Expense', exact: true }).tap()
    await orb.getByRole('button', { name: 'Next', exact: true }).tap()
    await orb.getByRole('button', { name: 'Housing', exact: true }).tap()
    await orb.getByRole('button', { name: /^Add / }).tap()
    const messages = page.locator('[data-toast-container] > *')
    await expect(
      page.getByRole('region', { name: 'Notifications' }).getByText('Entry added')
    ).toBeVisible({ timeout: 15_000 })

    const notice = page.getByTestId('home-screen-notice')
    await expect(notice).toHaveCount(0)
    await expect(notice).toBeVisible({ timeout: 60_000 })
    expect(await messages.count(), 'no message is up as the notice appears').toBe(0)
    for (const id of ['home-screen-notice-steps', 'home-screen-notice-close']) {
      const onTop = await page.getByTestId(id).evaluate((button) => {
        const box = button.getBoundingClientRect()
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        return top !== null && button.contains(top)
      })
      expect(onTop, `nothing lies on ${id}`).toBe(true)
    }
    await shoot(page, 'ios-notice-after-quick-entry-390')
  })
})

test.describe("A computer's browser", () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('never shows the notice', async ({ page, context }) => {
    test.setTimeout(180_000)
    await startLocal(context)
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(2000)
    await openOwnProfile(page)
    await page.reload()
    await page.waitForTimeout(1500)
    await addAccount(page)
    await page.goto(`${E2E_BASE}/#import`)
    await page.waitForTimeout(1500)
    await expect(page.getByTestId('home-screen-notice')).toHaveCount(0)
  })
})
