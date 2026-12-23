/**
 * A sign-out Token Circles did not hear, then another account's sign-in (follow-up to #894).
 *
 * Sign out on the boot failure screen happens when the Worker is not answering, so its logout may
 * never land. The app writes the session's id down first (core/pendingSignOut.ts) and ends that
 * session by id once the Worker answers (POST /api/auth/end-session, no cookie). Meanwhile another
 * account signs in by an emailed code: it stays signed in, the signed-out account never shows, and
 * the signed-out session is ended without touching the new one.
 *
 * Accounts of its own: the sign-out is real. Every value is invented.
 */
import { expect, request, test } from '@playwright/test'
import { createHash, randomBytes } from 'node:crypto'
import { bootApp, markSetupDecided } from './boot'
import { accountMade, sql, sqlRows } from './db'
import { E2E_BASE } from './e2e-constants'
import { deleteAccount, signIn, signUpAndIn } from './own-account'
import { expectSignedIn } from './signed-in'
import { getByTestId } from './test-helpers'
import type { Route } from '@playwright/test'

// eslint-disable-next-line sonarjs/no-hardcoded-passwords -- local throwaway fixture account
const PASSWORD = 'sign-out-by-session-1'
const KNOWN_CODE = '135791'

const sha256Hex = (s: string) => createHash('sha256').update(s).digest('hex')
const PROFILES = (url: URL) => url.pathname === '/api/profiles'
const SERVER_FAILS = (route: Route) =>
  route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'Service unavailable' }),
  })

async function plantKnownCode(email: string): Promise<void> {
  const unused = async () =>
    (
      await sqlRows<{ n: number }>(
        `SELECT COUNT(*) AS n FROM login_codes WHERE email = '${email}' AND used_at IS NULL`
      )
    )[0]?.n ?? 0
  await expect.poll(unused, { timeout: 15_000 }).toBeGreaterThan(0)
  await sql(
    `UPDATE login_codes SET code_hash = '${sha256Hex(KNOWN_CODE)}'
     WHERE id = (SELECT MAX(id) FROM login_codes WHERE email = '${email}')`
  )
}

const sessionsOf = async (email: string) =>
  (
    await sqlRows<{ n: number }>(
      `SELECT COUNT(*) AS n FROM auth_sessions WHERE user_id = (SELECT id FROM users WHERE email = '${email}')`
    )
  )[0]?.n ?? 0

test.use({ storageState: { cookies: [], origins: [] } })

test('a sign-out Token Circles did not hear, then another account by code: the new one stays, the old one never shows', async ({
  browser,
}) => {
  test.setTimeout(180_000)
  // A desktop window: Logout, which says who is signed in, is in its sidebar.
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  const page = await context.newPage()
  const { email: first } = await signUpAndIn(context)
  const second = `e2e-signout-${randomBytes(6).toString('hex')}@tokencircles.test`
  try {
    await sql('DELETE FROM rate_limits')
    const api = await request.newContext({ baseURL: E2E_BASE })
    await api.post('/api/auth/register', { data: { email: second, password: PASSWORD } })
    await api.dispose()
    await accountMade(second)

    // Signed in as the first account: its start reads /api/auth/me, and keeps its session's id.
    // No profile is pinned: each account opens on its own.
    await bootApp(context, 'server')
    await markSetupDecided(context, first)
    await markSetupDecided(context, second)
    await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
    await expectSignedIn(page, 30_000)

    // Token Circles stops answering: the profile read, the logout and end-session all fail.
    await page.route(PROFILES, SERVER_FAILS)
    await page.route(
      (url) => url.pathname === '/api/auth/logout' || url.pathname === '/api/auth/end-session',
      (route) => route.abort('failed')
    )
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('boot-failure')).toHaveAttribute('data-kind', 'server', {
      timeout: 30_000,
    })
    await page.getByTestId('boot-failure-sign-out').click()
    await expect(page.getByTestId('sign-in-screen')).toBeVisible({ timeout: 10_000 })
    // Nothing reached the Worker: the first account's session still holds there.
    expect(await sessionsOf(first)).toBe(1)

    // Token Circles answers again, all but end-session. The cookie still holds the first account's
    // session, which /api/auth/me answers: a start shows the sign-in screen, never that account.
    await page.unroute(PROFILES)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('sign-in-screen')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('app-shell')).toHaveCount(0)
    expect(await sessionsOf(first)).toBe(1)

    // The second account signs in there with an emailed code.
    await getByTestId(page, 'emailcode-open').click()
    await getByTestId(page, 'emailcode-email').fill(second)
    await getByTestId(page, 'emailcode-send').click()
    await expect(getByTestId(page, 'emailcode-code')).toBeVisible()
    await plantKnownCode(second)
    await getByTestId(page, 'emailcode-code').fill(KNOWN_CODE)
    await getByTestId(page, 'emailcode-verify').click()
    await expectSignedIn(page, 30_000)
    const me = (await (await context.request.get(`${E2E_BASE}/api/auth/me`)).json()) as {
      email?: string
    }
    expect(me.email, 'the second account is the one signed in').toBe(second)

    // Token Circles answers end-session again: the next start ends the first account's session by
    // its id, and the second account stays signed in.
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expectSignedIn(page, 30_000)
    await expect.poll(async () => await sessionsOf(first), { timeout: 20_000 }).toBe(0)
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('tc:sign-out-pending')))
      .toBeNull()
    const still = (await (await context.request.get(`${E2E_BASE}/api/auth/me`)).json()) as {
      email?: string
    }
    expect(still.email).toBe(second)
  } finally {
    await deleteAccount(context, second)
    await signIn(context, first).catch(() => undefined)
    await deleteAccount(context, first)
    await context.close()
  }
})
