/**
 * Test helpers for Playwright tests
 */

import { expect } from '@playwright/test'
import { FAILURE } from '../src/core/failures.messages'
import { E2E_BASE, E2E_PROFILE } from './e2e-constants'
import type { Locator, Page } from '@playwright/test'

export { E2E_BASE }

/**
 * Whether a console line only says the network failed, which the CRUD specs leave out of the
 * errors they count. fetch's own words are "Failed to fetch"; the app says it in a sentence of
 * its own (core/failures.messages.ts), and a page's loader logs "Failed to load goals: ApiError:
 * Couldn't reach Token Circles. ...", which has "Error" in it. Read from the app, so a reworded
 * sentence cannot slip past the filter.
 */
export function isNetworkNoise(message: string): boolean {
  return ['Failed to fetch', FAILURE.unreachable, FAILURE.offline].some((words) =>
    message.includes(words)
  )
}

/**
 * Navigate to a hash route in serverless/demo mode and wait until the app shell is ready.
 *
 * Serverless mode auto-seeds a large demo dataset (transactions from 2000 → present) into
 * IndexedDB on first load. Until that resolves the app renders a full-screen "Loading…" gate
 * and no page — not even the unconditional page header — is mounted. A fixed `waitForTimeout`
 * races that seed: under parallel CI load the seed can take well over 10s, which is exactly why
 * the analytics/mobile specs flaked. Gate on a stable readiness `data-test-id` with a generous
 * timeout instead of a magic sleep, so the wait is exactly as long as the seed needs and no more.
 */
export async function gotoServerless(page: any, route: string, readyTestId: string) {
  await page.addInitScript(() => {
    localStorage.setItem('finance_storage_mode', 'serverless')
  })
  await page.goto(`${E2E_BASE}/#${route}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  })
  await expect(page.getByTestId(readyTestId)).toBeVisible({ timeout: 30000 })
}

/**
 * Navigate in serverless mode with a genuinely EMPTY workspace: setting
 * `finance_had_profiles` suppresses the first-run demo seed, so the app boots
 * with zero profiles, accounts, and transactions — the state a brand-new
 * signup sees, and the one that auto-opens the onboarding wizard. Gate on a
 * test-id that exists in that empty state (e.g. `onboarding-wizard`).
 */
export async function gotoServerlessZeroState(page: any, route: string, readyTestId: string) {
  await page.addInitScript(() => {
    localStorage.setItem('finance_storage_mode', 'serverless')
    localStorage.setItem('finance_had_profiles', '1')
  })
  await page.goto(`${E2E_BASE}/#${route}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  })
  await expect(page.getByTestId(readyTestId)).toBeVisible({ timeout: 30000 })
}

/**
 * Open the app already signed in.
 *
 * There is no request here any more. `global.setup.ts` signs in once and Playwright hands every
 * context that session — cookie and the localStorage keys that put the app in server mode — via
 * `storageState`. Each context signing in for itself is what spent the login rate limit on a
 * machine with enough cores to run a context per CPU.
 */
export async function login(page: any) {
  await page.goto(`${E2E_BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await settleOnShell(page)
}

/**
 * Navigate to a hash route and wait for content to load
 */
export async function navigateToRoute(page: any, route: string) {
  await page.goto(`${E2E_BASE}/#${route}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  })
  // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- a short pause before settleOnShell, which does the real wait
  await page.waitForTimeout(500)
  await settleOnShell(page)
}

/**
 * Best-effort wait for the app shell to be up, for the two navigation helpers above.
 *
 * This replaces a `waitForLoadState('networkidle')` in each. `networkidle` is the wrong signal
 * twice over: it resolves on *network* quiet, which this app reaches before the shell has
 * rendered (the same mistake `gotoServerless` above documents), and it never resolves at all on a
 * page that polls. `sonarjs/no-networkidle-wait` flags it for exactly that reason.
 *
 * `profile-dropdown-btn` (App.tsx) is the header control that exists on every signed-in page, so
 * its visibility is the shell being mounted — the condition the old wait was approximating.
 *
 * Deliberately best-effort, like the wait it replaces: every caller asserts its own page-specific
 * readiness immediately afterwards, and those assertions are what should report a failure. A throw
 * here would relabel 30 specs' real failures as a helper timeout.
 */
async function settleOnShell(page: any) {
  await page
    .getByTestId('profile-dropdown-btn')
    .waitFor({ state: 'visible', timeout: 10000 })
    .catch(() => {})
}

/**
 * Helper to find elements by data-test-id
 * Uses data-test-id attribute (matches source code)
 */
export function getByTestId(page: any, testId: string, options: any = {}) {
  return page.locator(`[data-test-id="${testId}"]`, options)
}

/**
 * Helper to find multiple elements by data-test-id
 */
export function getByTestIdMulti(page: any, testId: string, options: any = {}) {
  return page.locator(`[data-test-id="${testId}"]`, options)
}

/**
 * Wait until OrbitAdd's open fan finishes its 240 ms unroll so chip clicks never hit a moving
 * target or a clipped label.
 */
export async function waitOrbitFanSettled(page: Page): Promise<void> {
  await page.getByTestId('orbit-add-fan').evaluate(async (fan: HTMLElement) => {
    for (;;) {
      const moving = fan
        .getAnimations({ subtree: true })
        .filter((a) => a.playState === 'running' || a.pending)
      if (moving.length === 0) return
      await Promise.allSettled(moving.map((a) => a.finished))
    }
  })
}

/**
 * Open the GuidedOrbit quick-entry dialog through OrbitAdd: direct click on pages without adds
 * of their own, or fan -> `orbit-add-transaction` on pages with adds.
 */
export async function openQuickEntry(page: Page): Promise<Locator> {
  const btn = page.getByTestId('orbit-add-btn')
  await expect(btn).toBeVisible({ timeout: 30000 })
  const hasFan = (await btn.getAttribute('aria-haspopup')) === 'menu'
  await btn.click()
  if (hasFan) {
    await expect(page.getByTestId('orbit-add-menu')).toBeVisible({ timeout: 10000 })
    await waitOrbitFanSettled(page)
    await page.getByTestId('orbit-add-menu').getByTestId('orbit-add-transaction').click()
  }
  const dialog = page.locator('[role="dialog"][aria-label="Add transaction"][aria-modal="true"]')
  await expect(dialog).toBeVisible({ timeout: 15000 })
  return dialog
}

/**
 * Open the full transaction form (`tx-modal`): via header fallback button if visible, otherwise
 * through OrbitAdd -> GuidedOrbit -> "Transfer or more fields".
 */
export async function openFullTransactionForm(page: Page): Promise<Locator> {
  const fallback = page.locator('main [data-test-id="add-transaction-btn"]')
  if (await fallback.isVisible().catch(() => false)) {
    await fallback.click()
  } else {
    const dialog = await openQuickEntry(page)
    await dialog.getByTestId('orbit-more-fields').click()
  }
  const modal = page.getByTestId('tx-modal')
  await expect(modal).toBeVisible({ timeout: 15000 })
  return modal
}

/** One of the tools of Transactions, by its test id: the page's three dots, then the item. */
export async function pickTool(page: Page, testId: string): Promise<void> {
  await page.getByTestId('tx-tools').click()
  await page.getByTestId(testId).click()
}

/**
 * Opens a three-dots menu (a sheet's, a row's, the selection's) and presses one of its items. The menu is
 * drawn on the body, so the item is not found inside what holds the button.
 */
export async function pressInMenu(menu: Locator, item: string): Promise<void> {
  await menu.click()
  await menu.page().getByTestId(item).click()
}

/**
 * Trigger a page's add action by its test id (e.g. `add-account-btn`, `add-bill-btn`). Uses the
 * header fallback button if visible, routes `add-transaction-btn` through the full transaction
 * form, and otherwise opens the OrbitAdd fan and clicks the chip matching `testId`.
 */
export async function openPageAdd(page: Page, testId: string): Promise<void> {
  if (testId === 'add-transaction-btn') {
    await openFullTransactionForm(page)
    return
  }
  const fallback = page.locator(`main [data-test-id="${testId}"]`)
  if (await fallback.isVisible().catch(() => false)) {
    await fallback.click()
    return
  }
  const btn = page.getByTestId('orbit-add-btn')
  await expect(btn).toBeVisible({ timeout: 30000 })
  await expect(btn).toHaveAttribute('aria-haspopup', 'menu', { timeout: 15000 })
  await btn.click()
  const menu = page.getByTestId('orbit-add-menu')
  await expect(menu).toBeVisible({ timeout: 10000 })
  await waitOrbitFanSettled(page)
  await menu.getByTestId(testId).click()
}

/**
 * The id of the seeded fixture profile.
 *
 * Specs used to hardcode `X-Profile-Id: '1'`, which held only because the Express server's seeded
 * database always produced it. The profile is created through the API now, so its id is whatever
 * the database hands out — and specs that create their own leave others behind it in the list.
 */
export async function firstProfileId(ctx: any): Promise<number> {
  const res = await ctx.request.get(`${E2E_BASE}/api/profiles`)
  expect(res.ok(), `could not read profiles: ${res.status()}`).toBeTruthy()
  const body = await res.json()
  const profiles = Array.isArray(body) ? body : body.profiles
  const fixture = profiles?.find((p: { name: string }) => p.name === E2E_PROFILE)
  expect(fixture, `no "${E2E_PROFILE}" profile — did the setup project run?`).toBeTruthy()
  return fixture.id as number
}

/**
 * Load `url` with `active` as the open profile and `selection` as the household (that profile alone
 * when left out).
 *
 * The keys are written from a page of the site that runs no app. The app writes its tab's own
 * profile back whenever the profile list comes in, which a profile just made sets off: written in
 * its own page, a hand-made choice is sometimes gone by the time the page loads again.
 */
export async function openOnProfile(
  page: Page,
  url: string,
  active: number,
  selection: number[] = [active]
): Promise<void> {
  await page.goto(`${E2E_BASE}/robots.txt`)
  await page.evaluate(
    ({ active, selection }) => {
      localStorage.setItem('currentProfileId', String(active))
      sessionStorage.removeItem('tc:tab-profile')
      localStorage.setItem('selectedProfileIds', JSON.stringify(selection))
    },
    { active, selection }
  )
  await page.goto(url, { waitUntil: 'domcontentloaded' })
}

/**
 * The words on screen in `part`. `innerText` alone also has those of a dialog that is shut but
 * stays on the page, faded out and inert: Bills' catalog, with a price in every row.
 */
export async function wordsOnScreen(part: Locator): Promise<string> {
  return part.evaluate((el) => {
    const shut = [...el.querySelectorAll<HTMLElement>('[inert]')]
    const was = shut.map((dialog) => dialog.style.display)
    for (const dialog of shut) dialog.style.display = 'none'
    const words = (el as HTMLElement).innerText
    shut.forEach((dialog, i) => {
      dialog.style.display = was[i] ?? ''
    })
    return words
  })
}

/**
 * Wait until what moves into its place stands there: a dialog grows out of the tap that opened it and
 * a card rises as its page opens, so a size or a colour read before that is not the one a person gets.
 * A mark that turns while something loads never stops, and is not waited for.
 */
export async function atRest(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(
              (a) =>
                (a.playState === 'running' || a.pending) &&
                Number.isFinite(Number(a.effect?.getComputedTiming().endTime))
            ).length
      )
    )
    .toBe(0)
}
