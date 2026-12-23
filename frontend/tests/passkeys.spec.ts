/**
 * Passkeys through the real UI, with Chromium's virtual authenticator (CDP WebAuthn domain)
 * standing in for the platform's screen lock: add a passkey in Settings, sign out, sign back in
 * with the passkey button.
 *
 * The Worker binds a passkey to CORS_ORIGIN's hostname, which is this run's app
 * (playwright.config.ts): WebAuthn refuses one that is not the page's own.
 *
 * Runs booted both ways (boot.ts), each as its own user: as dev does, signed in through the API,
 * and as a fresh browser on production, which starts local-first and signs in through Manage
 * Account.
 */
import { expect, request, test } from '@playwright/test'
import { BOOTS, bootApp, openSignIn, signInWithPassword } from './boot'
import { E2E_BASE } from './e2e-constants'
import { confirmAccount, sql } from './db'
import { getByTestId } from './test-helpers'
import { expectSignedIn } from './signed-in'

/** One account per boot, so the two runs never share a passkey. */
const emailFor = (boot: string) =>
  boot === 'server' ? 'e2e-passkey@tokencircles.test' : `e2e-passkey-${boot}@tokencircles.test`
// eslint-disable-next-line sonarjs/no-hardcoded-passwords -- local throwaway fixture account
const PASSWORD = 'passkey-spec-password-1'

test.use({ storageState: { cookies: [], origins: [] } })

for (const boot of BOOTS) {
  test(`add a passkey in Settings, sign out, sign in with it (${boot}) @smoke`, async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000)
    const EMAIL = emailFor(boot)

    const api = await request.newContext({ baseURL: E2E_BASE })
    await sql('DELETE FROM rate_limits')
    await sql(
      `DELETE FROM webauthn_credentials WHERE user_id IN (SELECT id FROM users WHERE email = '${EMAIL}')`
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
    await context.addInitScript(() => {
      // The virtual authenticator auto-fulfills conditional-mediation (autofill) requests, which
      // signs the page in and reloads it out from under the explicit button click this spec is
      // about. Turn the autofill path off so the button path is deterministic; conditional UI has
      // its own unit coverage in src/core/__tests__/webauthn.test.ts.
      Object.defineProperty(window.PublicKeyCredential, 'isConditionalMediationAvailable', {
        configurable: true,
        value: () => Promise.resolve(false),
      })
    })

    // A CTAP2 platform authenticator that auto-confirms user verification — the "screen lock".
    const cdp = await context.newCDPSession(page)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    })

    if (boot === 'prod') {
      await openSignIn(page, boot, E2E_BASE)
      await signInWithPassword(page, EMAIL, PASSWORD)
    }

    // ── Add a passkey from Settings (fresh session: no re-auth prompt expected) ────────────────
    await page.goto(`${E2E_BASE}/#settings`)
    await getByTestId(page, 'settings-tab-account').click()
    await getByTestId(page, 'passkey-add').click()
    await expect(getByTestId(page, 'passkey-row')).toBeVisible({ timeout: 15_000 })

    // ── Sign out, then one tap back in ─────────────────────────────────────────────────────────
    await context.clearCookies()
    await page.goto(`${E2E_BASE}/`)
    await expect(page.locator('#login-email')).toBeVisible()
    await getByTestId(page, 'passkey-signin').click()
    // Positive signed-in proof — hidden-ness of #login-email also holds mid-ceremony.
    await expectSignedIn(page, 15_000)
  })
}
