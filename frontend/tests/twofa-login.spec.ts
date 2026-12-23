/**
 * TOTP 2FA, the whole loop through the real UI: enroll in Settings (reading the shared secret
 * off the screen and computing codes the way an authenticator app would), hit the challenge on
 * the next password sign-in, get rejected with a wrong code, get in with a right one, sign in
 * again with a recovery code, and finally disable.
 *
 * Runs as its own user with no shared storage state — enabling 2FA on the fixture account would
 * break every other spec's sign-in.
 *
 * Runs booted both ways (boot.ts), each as its own user: as dev does, signed in through the API,
 * and as a fresh browser on production, which starts local-first and signs in through Manage
 * Account.
 */
import { expect, request, test } from '@playwright/test'
import { createHmac } from 'node:crypto'
import { BOOTS, bootApp, openSignIn, signInWithPassword } from './boot'
import { E2E_BASE } from './e2e-constants'
import { confirmAccount, sql } from './db'
import { getByTestId } from './test-helpers'
import { SIGN_IN_MESSAGES } from '../../shared/signInSchema'
import { expectSignedIn } from './signed-in'

/** One account per boot, so the two runs never share a second factor. */
const emailFor = (boot: string) =>
  boot === 'server' ? 'e2e-twofa@tokencircles.test' : `e2e-twofa-${boot}@tokencircles.test`
// eslint-disable-next-line sonarjs/no-hardcoded-passwords -- local throwaway fixture account
const PASSWORD = 'twofa-spec-password-1'

test.use({ storageState: { cookies: [], origins: [] } })

// ── A minimal authenticator app: RFC 6238 TOTP over the base32 secret shown on screen ────────
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function base32ToBuf(s: string): Buffer {
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of s.replace(/=+$/, '').toUpperCase()) {
    const idx = B32.indexOf(ch)
    if (idx < 0) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

function totp(secretB32: string, step: number): string {
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', base32ToBuf(secretB32)).update(msg).digest()
  const off = h[h.length - 1] & 0xf
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3]
  return String(bin % 1_000_000).padStart(6, '0')
}

/**
 * A code for the step AFTER the current one. Enrollment consumes the current step (anti-replay
 * high-water mark), so a sign-in inside the same 30s window must present a later step — which
 * the server's ±1 drift window accepts.
 */
const nextStepCode = (secret: string) => totp(secret, Math.floor(Date.now() / 1000 / 30) + 1)

async function uiLogin(page: import('@playwright/test').Page, email: string, password = PASSWORD) {
  await page.goto(`${E2E_BASE}/`)
  await page.locator('#login-email').fill(email)
  await page.locator('#login-password').fill(password)
  await page.locator('button[type="submit"]').click()
}

for (const boot of BOOTS) {
  test(`enroll, challenge on sign-in, recovery code, disable (${boot}) @smoke`, async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000)
    const EMAIL = emailFor(boot)

    // ── Arrange: a dedicated user with a clean 2FA slate, signed in via the API ────────────────
    const api = await request.newContext({ baseURL: E2E_BASE })
    await sql('DELETE FROM rate_limits')
    await sql(
      `DELETE FROM recovery_codes WHERE user_id IN (SELECT id FROM users WHERE email = '${EMAIL}')`
    )
    await sql(
      `DELETE FROM totp_credentials WHERE user_id IN (SELECT id FROM users WHERE email = '${EMAIL}')`
    )
    await api.post('/api/auth/register', { data: { email: EMAIL, password: PASSWORD } })
    await confirmAccount(EMAIL)
    if (boot === 'server') {
      const login = await api.post('/api/auth/login', {
        data: { email: EMAIL, password: PASSWORD },
      })
      expect(login.ok(), `API login failed: ${login.status()}`).toBeTruthy()
      await context.addCookies((await api.storageState()).cookies)
    }
    await api.dispose()
    await bootApp(context, boot, EMAIL)
    if (boot === 'prod') {
      await openSignIn(page, boot, E2E_BASE)
      await signInWithPassword(page, EMAIL, PASSWORD)
    }

    // ── Enroll through Settings -> About ───────────────────────────────────────────────────────
    await page.goto(`${E2E_BASE}/#settings`)
    await getByTestId(page, 'settings-tab-account').click()
    await getByTestId(page, 'twofa-enable-btn').click()

    const secret = (await getByTestId(page, 'twofa-secret').textContent())?.trim() ?? ''
    expect(secret).toMatch(/^[A-Z2-7]{32}$/)
    await expect(getByTestId(page, 'twofa-qr').locator('svg')).toBeVisible()

    await getByTestId(page, 'twofa-enroll-code').fill(
      totp(secret, Math.floor(Date.now() / 1000 / 30))
    )
    await getByTestId(page, 'twofa-enroll-confirm').click()

    const codesText = (await getByTestId(page, 'twofa-recovery-codes').textContent()) ?? ''
    const recoveryCodes = codesText.match(/[A-Z2-7]{5}-[A-Z2-7]{5}/g) ?? []
    expect(recoveryCodes).toHaveLength(10)
    await getByTestId(page, 'twofa-codes-done').click()
    await expect(getByTestId(page, 'twofa-enabled-badge')).toBeVisible()

    // ── Password sign-in now hits the challenge; wrong code stays out, TOTP gets in ────────────
    await context.clearCookies()
    await uiLogin(page, EMAIL)
    await expect(getByTestId(page, 'twofa-code')).toBeVisible()

    await getByTestId(page, 'twofa-code').fill('000000')
    await getByTestId(page, 'twofa-submit').click()
    await expect(getByTestId(page, 'twofa-code')).toHaveAttribute('aria-invalid', 'true')
    await expect(getByTestId(page, 'twofa-code')).toHaveAccessibleDescription(
      SIGN_IN_MESSAGES.secondFactorRefused
    )

    await getByTestId(page, 'twofa-code').fill(nextStepCode(secret))
    await getByTestId(page, 'twofa-submit').click()
    // Success reloads into the signed-in app. The proof must be POSITIVE (the Logout button):
    // #login-email is already hidden while the challenge is showing, so asserting hidden-ness
    // passes instantly and the next clearCookies races the verify response's Set-Cookie —
    // which then re-authenticates the browser (exactly what CI's slower runners hit).
    await expectSignedIn(page, 15_000)

    // ── "Create account" with this existing 2FA-protected email signs in to nothing: it says to
    // check the inbox, as it does for a new address ───────────────────────────────────────────
    await context.clearCookies()
    await page.goto(`${E2E_BASE}/`)
    await page.getByText('Create one').click()
    await page.locator('#login-email').fill(EMAIL)
    await page.locator('#login-password').fill(PASSWORD)
    await page.locator('button[type="submit"]').click()
    await expect(getByTestId(page, 'check-inbox-address')).toHaveText(EMAIL)
    await expect(getByTestId(page, 'twofa-code')).toHaveCount(0)
    await getByTestId(page, 'check-inbox-back').click()
    await expect(page.locator('#login-email')).toBeVisible()

    // ── A recovery code also gets in — once ────────────────────────────────────────────────────
    await context.clearCookies()
    await uiLogin(page, EMAIL)
    await expect(getByTestId(page, 'twofa-code')).toBeVisible()
    await getByTestId(page, 'twofa-use-recovery').click()
    await getByTestId(page, 'twofa-code').fill(recoveryCodes[0])
    await getByTestId(page, 'twofa-submit').click()
    await expectSignedIn(page, 15_000)

    // ── Turning it off, eleven minutes later, asks who it is: the password and a second factor. A
    // recovery code counts (a fresh TOTP step may not exist yet: the challenge sign-in above just
    // consumed one inside the same 30s window) ──────────────────────────────────────────────────
    await sql(
      `UPDATE auth_sessions SET proved_at = datetime('now', '-11 minutes')
       WHERE user_id = (SELECT id FROM users WHERE email = '${EMAIL}')`
    )
    await page.goto(`${E2E_BASE}/#settings`)
    await getByTestId(page, 'settings-tab-account').click()
    await getByTestId(page, 'twofa-disable-btn').click()
    await getByTestId(page, 'confirm-accept').click()
    await getByTestId(page, 'reauth-password').fill(PASSWORD)
    await getByTestId(page, 'reauth-code').fill(recoveryCodes[1])
    await getByTestId(page, 'reauth-confirm').click()
    await expect(getByTestId(page, 'twofa-enable-btn')).toBeVisible()

    // Password sign-in is challenge-free again.
    await context.clearCookies()
    await uiLogin(page, EMAIL)
    await expectSignedIn(page, 15_000)
  })
}
