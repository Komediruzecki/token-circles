/**
 * Settings, Data, signed in: a backup restored into the account, and data moved between this
 * browser and the account, by the buttons a person presses.
 *
 * Until 6.1.0 both asked the page's own address for the API, which answers 404 on a deployed site,
 * so neither ever worked there. The browser tests serve both on one address, so the wrong one
 * worked here too: every request the page makes for the API is therefore held against the address
 * the rest of the app asks (src/__tests__/apiAddress.test.ts guards the code itself). A run with
 * VITE_API_URL set has the two apart, as a deployed site does (vite.config.ts).
 *
 * An account of its own: a restore replaces every profile of the account it runs on. Every name
 * and amount is invented.
 */
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { onboardingDecided } from './onboarding-decided'
import { deleteAccount, signUpAndIn } from './own-account'
import { E2E_BASE } from './test-helpers'
import type { BrowserContext, Page } from '@playwright/test'

const ROW = 'LANTERN HARDWARE 0042'

interface Profile {
  id: number
  name: string
  visibility?: string
  household_id?: number | null
}

/** Boots the app on this account's own profile, in `mode` until the app changes it itself. */
async function boot(ctx: BrowserContext, account: number, mode: 'serverless' | 'self-hosted') {
  await ctx.addInitScript(
    ({ mode, decided }) => {
      if (localStorage.getItem('restore_spec_booted')) return
      localStorage.clear()
      localStorage.setItem('restore_spec_booted', '1')
      localStorage.setItem('finance_storage_mode', mode)
      localStorage.setItem('darkMode', 'false')
      for (const [key, value] of decided) localStorage.setItem(key, value)
    },
    { mode, decided: onboardingDecided(['local', account]) }
  )
}

async function openData(page: Page): Promise<void> {
  await page.goto(`${E2E_BASE}/#settings?tab=data`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Restore backup' })).toBeVisible({
    timeout: 30_000,
  })
}

const profilesOf = async (ctx: BrowserContext) =>
  (await (await ctx.request.get(`${E2E_BASE}/api/profiles`)).json()) as Profile[]

/** The ids of the entries called `name` in `profile` of the account: of its one row, without a name. */
async function rowsOf(ctx: BrowserContext, profile: number, name = 'LANTERN'): Promise<number[]> {
  const answer = await ctx.request.get(`${E2E_BASE}/api/transactions?search=${name}`, {
    headers: { 'X-Profile-Id': String(profile) },
  })
  expect(answer.ok(), await answer.text()).toBeTruthy()
  return ((await answer.json()) as { rows: { id: number }[] }).rows.map((row) => row.id)
}

/** The profile this browser has open. */
const opened = (page: Page) =>
  page.evaluate(() => Number(localStorage.getItem('currentProfileId') ?? 'NaN'))

const showsTheRow = async (page: Page) => {
  await page.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByText(ROW).first()).toBeVisible({ timeout: 30_000 })
}

/** Picks where the data goes, takes it along and presses the button: the app asks before it moves. */
async function askToMove(page: Page, where: 'serverless' | 'self-hosted') {
  const card = page.locator('[data-tour="settings-storage"]')
  await card.locator('select').selectOption(where)
  await card.getByRole('switch').click()
  await card.getByRole('button', { name: 'Migrate & Switch' }).click()
  const question = page
    .getByRole('alertdialog')
    .or(page.getByRole('dialog'))
    .filter({
      hasText:
        where === 'self-hosted'
          ? 'Replace everything in your account?'
          : 'Replace everything in this browser?',
    })
  await expect(question).toBeVisible()
  return question
}

/** Switches where the data is, taking it along, and waits for the app to come back. */
async function moveTo(page: Page, where: 'serverless' | 'self-hosted'): Promise<void> {
  const question = await askToMove(page, where)
  const back = page.waitForEvent('load')
  await question.getByTestId('confirm-accept').click()
  await back
}

const modeOf = (page: Page) => page.evaluate(() => localStorage.getItem('finance_storage_mode'))

/** The backups and restores the page asks the account for, in order. */
function askedOf(page: Page): string[] {
  const asked: string[] = []
  page.on('request', (r) => {
    const { pathname } = new URL(r.url())
    if (/\/api\/(import|export)$/.test(pathname)) asked.push(`${r.method()} ${pathname}`)
  })
  return asked
}

/** The ids of the profiles this browser keeps itself, read from its own database. */
const keptHere = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number[]>((resolve, reject) => {
        const opening = indexedDB.open('finance-manager')
        opening.onerror = () => {
          reject(new Error('the browser database did not open'))
        }
        opening.onsuccess = () => {
          const db = opening.result
          const reading = db.transaction('profiles').objectStore('profiles').getAllKeys()
          reading.onsuccess = () => {
            db.close()
            resolve(reading.result as number[])
          }
        }
      })
  )

test.describe('the account in Settings, Data', () => {
  let account: { email: string; id: number }

  test.beforeEach(async ({ context }) => {
    test.setTimeout(120_000)
    account = await signUpAndIn(context)
    const [profile] = await profilesOf(context)
    const made = await context.request.post(`${E2E_BASE}/api/transactions`, {
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(profile.id) },
      data: {
        description: ROW,
        amount: 18.4,
        type: 'expense',
        date: new Date().toISOString().slice(0, 10),
      },
    })
    expect(made.ok(), await made.text()).toBeTruthy()
  })

  test.afterEach(async ({ context }) => {
    await deleteAccount(context, account.email)
  })

  test('a backup brings back what was deleted, and the profile that was open', async ({
    page,
    context,
  }) => {
    await boot(context, account.id, 'self-hosted')
    await openData(page)
    const [before] = await profilesOf(context)

    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export full backup (JSON)' }).click()
    const file = await readFile((await (await downloading).path())!)
    expect(file.toString()).toContain(ROW)

    const [row] = await rowsOf(context, before.id)
    const gone = await context.request.delete(`${E2E_BASE}/api/transactions/${row}`, {
      headers: { 'X-Profile-Id': String(before.id) },
    })
    expect(gone.ok(), await gone.text()).toBeTruthy()
    expect(await rowsOf(context, before.id)).toEqual([])

    // Where the app asks for the API: its other requests went there, and so must this one.
    const api = page.waitForRequest((r) => r.url().includes('/api/import') && r.method() === 'POST')
    const back = page.waitForEvent('load')
    await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: file,
    })
    await page.getByTestId('confirm-accept').click()
    const asked = new URL((await api).url()).origin
    await back

    const after = await profilesOf(context)
    expect(after.map((p) => p.name)).toEqual([before.name])
    expect(await rowsOf(context, after[0].id)).toHaveLength(1)
    await showsTheRow(page)
    expect(await opened(page)).toBe(after[0].id)
    expect(asked).toBe(
      new URL(
        (
          await Promise.all([
            page.waitForRequest((r) => r.url().includes('/api/profiles')),
            page.reload(),
          ])
        )[0].url()
      ).origin
    )
  })

  test('data moves to this browser and back to the account, with nothing lost or doubled', async ({
    page,
    context,
  }) => {
    await boot(context, account.id, 'self-hosted')
    const asked = askedOf(page)
    await openData(page)
    // The app stores a new account's currency itself, and a setting stored meanwhile is copied too.
    await expect
      .poll(async () => {
        const settings = await context.request.get(`${E2E_BASE}/api/settings`)
        return ((await settings.json()) as { currency?: string }).currency
      })
      .toBeTruthy()
    await moveTo(page, 'serverless')
    expect(await modeOf(page)).toBe('serverless')
    // Copied once, and read once more to see that nothing had changed since.
    expect(asked.splice(0)).toEqual(['GET /api/export', 'GET /api/export'])
    await showsTheRow(page)

    await openData(page)
    await moveTo(page, 'self-hosted')
    expect(asked.splice(0)).toEqual(['POST /api/import'])
    const after = await profilesOf(context)
    expect(after).toHaveLength(1)
    expect(await rowsOf(context, after[0].id)).toHaveLength(1)
    await showsTheRow(page)
    expect(await opened(page)).toBe(after[0].id)
  })

  test('the move asks first in both directions: No changes nothing, Yes replaces what is there', async ({
    page,
    context,
  }) => {
    await boot(context, account.id, 'self-hosted')
    await openData(page)
    await moveTo(page, 'serverless')

    // A row this browser's copy does not have, as another device adds one meanwhile.
    const [before] = await profilesOf(context)
    const later = await context.request.post(`${E2E_BASE}/api/transactions`, {
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(before.id) },
      data: {
        description: 'LANTERN REPAIRS 0043',
        amount: 7.6,
        type: 'expense',
        date: new Date().toISOString().slice(0, 10),
      },
    })
    expect(later.ok(), await later.text()).toBeTruthy()

    const moves = askedOf(page)
    await openData(page)
    const toAccount = await askToMove(page, 'self-hosted')
    await expect(toAccount).toContainText("deleted, and this browser's data takes its place")
    await toAccount.getByTestId('confirm-cancel').click()
    await expect(toAccount).toBeHidden()
    expect(await modeOf(page)).toBe('serverless')
    expect(moves).toEqual([])
    expect((await profilesOf(context)).map((p) => p.id)).toEqual([before.id])
    expect(await rowsOf(context, before.id)).toHaveLength(2)

    await page.reload()
    await openData(page)
    await moveTo(page, 'self-hosted')
    const after = await profilesOf(context)
    expect(after).toHaveLength(1)
    expect(await rowsOf(context, after[0].id)).toHaveLength(1)

    // This browser still keeps the copy it had. Neither No nor Escape touches it; Yes replaces it.
    moves.length = 0
    await openData(page)
    const kept = await keptHere(page)
    expect(kept).toHaveLength(1)
    const toBrowser = await askToMove(page, 'serverless')
    await expect(toBrowser).toContainText("deleted, and your account's data takes its place")
    await toBrowser.getByTestId('confirm-cancel').click()
    await expect(toBrowser).toBeHidden()
    await page
      .locator('[data-tour="settings-storage"]')
      .getByRole('button', { name: 'Migrate & Switch' })
      .click()
    await expect(toBrowser).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(toBrowser).toBeHidden()
    expect(await modeOf(page)).toBe('self-hosted')
    expect(moves).toEqual([])
    expect(await keptHere(page)).toEqual(kept)

    await page.reload()
    await openData(page)
    await moveTo(page, 'serverless')
    const now = await keptHere(page)
    expect(now).toHaveLength(1)
    expect(now).not.toEqual(kept)
    await showsTheRow(page)
  })

  // A phone closes a tab whenever it likes. The app switched first and copied after until 6.1.0, so
  // it opened next on the other side, on data that was not the person's or not their latest.
  test('a tab closed halfway through the move opens on the side the data is on', async ({
    page: first,
    context,
  }) => {
    let page = first
    await boot(context, account.id, 'self-hosted')
    const [before] = await profilesOf(context)

    /** Starts the move, and closes the tab while the account has not answered `path` yet. */
    const closedDuring = async (where: 'serverless' | 'self-hosted', path: string) => {
      await openData(page)
      await page.route(`**${path}`, () => undefined)
      const question = await askToMove(page, where)
      const asked = page.waitForRequest((r) => new URL(r.url()).pathname === path)
      await question.getByTestId('confirm-accept').click()
      await asked
      await page.close()
      page = await context.newPage()
    }

    await closedDuring('serverless', '/api/export')
    await showsTheRow(page)
    expect(await modeOf(page)).toBe('self-hosted')
    expect(await opened(page)).toBe(before.id)

    await openData(page)
    await moveTo(page, 'serverless')
    const [here] = await keptHere(page)
    await closedDuring('self-hosted', '/api/import')
    // Whether the account still finishes what it was sent is its own business.
    await showsTheRow(page)
    expect(await modeOf(page)).toBe('serverless')
    expect(await opened(page)).toBe(here)
  })

  test("a move whose answer is lost says it can't tell, and keeps this browser's data", async ({
    page,
    context,
  }) => {
    await boot(context, account.id, 'self-hosted')
    await openData(page)
    await moveTo(page, 'serverless')
    const kept = await keptHere(page)
    const [before] = await profilesOf(context)

    // The account finishes the restore, and the connection drops before it can say so.
    await page.route('**/api/import', async (route) => {
      await route.fetch()
      await route.abort('connectionreset')
    })
    await openData(page)
    const question = await askToMove(page, 'self-hosted')
    await question.getByTestId('confirm-accept').click()
    await expect(question.getByTestId('confirm-error')).toContainText(
      'Your account may have it already',
      { timeout: 30_000 }
    )
    await question.getByTestId('confirm-cancel').click()
    await expect(question).toBeHidden()
    expect(await modeOf(page)).toBe('serverless')
    expect(await keptHere(page)).toEqual(kept)
    const after = await profilesOf(context)
    expect(after).toHaveLength(1)
    expect(after[0].id).not.toBe(before.id)
    expect(await rowsOf(context, after[0].id)).toHaveLength(1)
  })

  // The app could be used while the account worked, and what was entered then stayed behind on the
  // side the app was leaving, where the next move back deletes it.
  test('an entry saved while the data is copied goes along', async ({ page, context }) => {
    await boot(context, account.id, 'self-hosted')
    await openData(page)
    await moveTo(page, 'serverless')

    const other = await context.newPage()
    await other.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
    await expect(other.getByText(ROW).first()).toBeVisible({ timeout: 30_000 })

    await openData(page)
    const asked = askedOf(page)
    let answerNow = () => {}
    const answered = new Promise<void>((resolve) => (answerNow = resolve))
    await page.route(
      '**/api/import',
      async (route) => {
        const response = await route.fetch()
        await answered
        await route.fulfill({ response })
      },
      { times: 1 }
    )
    const question = await askToMove(page, 'self-hosted')
    const sent = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/import')
    await question.getByTestId('confirm-accept').click()
    await sent

    // In this tab the question stays, whatever is pressed.
    await expect(question.getByTestId('confirm-progress')).toBeVisible()
    await expect(question.getByTestId('confirm-cancel')).toBeDisabled()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+k')
    await expect(
      page.locator('[aria-label="Quick entry command bar"][aria-modal="true"]')
    ).toHaveCount(0)
    await expect(question).toBeVisible()

    // In another one an entry is saved.
    await other.bringToFront()
    await other.keyboard.press('Control+k')
    const entry = other.getByLabel('Quick entry', { exact: true })
    await expect(entry).toBeVisible()
    await entry.fill('coffee 4.20')
    await expect(other.getByRole('button', { name: 'Add entry' })).toBeEnabled({ timeout: 15_000 })
    await entry.press('Enter')
    await expect(other.getByTestId('transactions-row').filter({ hasText: /coffee/i })).toHaveCount(
      1
    )

    await page.bringToFront()
    const back = page.waitForEvent('load')
    answerNow()
    await back
    expect(asked).toEqual(['POST /api/import', 'POST /api/import'])
    const after = await profilesOf(context)
    expect(after).toHaveLength(1)
    expect(await rowsOf(context, after[0].id)).toHaveLength(1)
    expect(await rowsOf(context, after[0].id, 'coffee')).toHaveLength(1)
    expect(await opened(page)).toBe(after[0].id)

    // The other tab still shows the side the app left: it starts again once somebody is back on it.
    const again = other.waitForEvent('load')
    await other.evaluate(() => window.dispatchEvent(new Event('focus')))
    await again
    await expect(other.getByText(/coffee/i).first()).toBeVisible({ timeout: 30_000 })
  })

  test("a restore whose answer is lost starts again on the account's data", async ({
    page,
    context,
  }) => {
    await boot(context, account.id, 'self-hosted')
    await openData(page)
    const [before] = await profilesOf(context)
    const backup = await (await context.request.get(`${E2E_BASE}/api/export`)).body()

    await page.route('**/api/import', async (route) => {
      await route.fetch()
      await route.fulfill({ status: 502, contentType: 'text/html', body: '<title>Error</title>' })
    })
    await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: backup,
    })
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('confirm-error')).toContainText('It may still go through', {
      timeout: 30_000,
    })
    // It did: every profile has a new id, and the page starts again on them.
    const back = page.waitForEvent('load')
    await page.getByTestId('confirm-cancel').click()
    await back
    const [after] = await profilesOf(context)
    expect(after.id).not.toBe(before.id)
    await showsTheRow(page)
    await expect.poll(() => opened(page)).toBe(after.id)
  })

  test('a profile shared with a household is still shared after a stay in the browser', async ({
    page,
    context,
  }) => {
    const made = await context.request.post(`${E2E_BASE}/api/households`, {
      data: { name: 'Lantern house' },
    })
    expect(made.ok(), await made.text()).toBeTruthy()
    const { id: household } = (await made.json()) as { id: number }
    const [profile] = await profilesOf(context)
    const shared = await context.request.put(`${E2E_BASE}/api/profiles/${profile.id}/visibility`, {
      data: { visibility: 'household_shared', household_id: household },
    })
    expect(shared.ok(), await shared.text()).toBeTruthy()

    await boot(context, account.id, 'self-hosted')
    await openData(page)
    await moveTo(page, 'serverless')
    await openData(page)
    await moveTo(page, 'self-hosted')

    const [back] = await profilesOf(context)
    expect(back.id).not.toBe(profile.id)
    expect([back.visibility, back.household_id]).toEqual(['household_shared', household])

    // Made private meanwhile, on another device: it stays private.
    await openData(page)
    await moveTo(page, 'serverless')
    const hidden = await context.request.put(`${E2E_BASE}/api/profiles/${back.id}/visibility`, {
      data: { visibility: 'private', household_id: null },
    })
    expect(hidden.ok(), await hidden.text()).toBeTruthy()
    await openData(page)
    await moveTo(page, 'self-hosted')
    const [now] = await profilesOf(context)
    expect(now.id).not.toBe(back.id)
    expect([now.visibility, now.household_id]).toEqual(['private', null])
  })
})
