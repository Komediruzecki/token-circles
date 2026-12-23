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

/** The ids of the row this spec looks for, in `profile` of the account. */
async function rowsOf(ctx: BrowserContext, profile: number): Promise<number[]> {
  const answer = await ctx.request.get(`${E2E_BASE}/api/transactions?search=LANTERN`, {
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
    await openData(page)
    await moveTo(page, 'serverless')
    expect(await page.evaluate(() => localStorage.getItem('finance_storage_mode'))).toBe(
      'serverless'
    )
    await showsTheRow(page)

    await openData(page)
    await moveTo(page, 'self-hosted')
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

    const moves: string[] = []
    page.on('request', (r) => {
      if (/\/api\/(import|export)$/.test(new URL(r.url()).pathname)) moves.push(r.url())
    })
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

    moves.length = 0
    await openData(page)
    const toBrowser = await askToMove(page, 'serverless')
    await expect(toBrowser).toContainText("deleted, and your account's data takes its place")
    await toBrowser.getByTestId('confirm-cancel').click()
    await expect(toBrowser).toBeHidden()
    expect(await modeOf(page)).toBe('self-hosted')
    expect(moves).toEqual([])
  })
})
