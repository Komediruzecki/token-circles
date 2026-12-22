/**
 * "Is it you?" against the real Worker: an account whose session last proved who it is more than
 * ten minutes ago asks for another address, answers in the dialog, and the change goes on by itself.
 * Once with its password, once with a passkey (Chromium's virtual authenticator), once with a code
 * by email, which this run's mailbox receives (E2E_MAIL_BASE).
 *
 * worker/test/ask-again.test.ts covers every request that asks, and every way a proof is refused.
 *
 * At http://localhost, not 127.0.0.1: the passkey's site is CORS_ORIGIN's (see passkeys.spec.ts).
 * Each case signs up an account of its own and deletes it after.
 */
import { expect, test } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { bootApp } from './boot'
import { confirmAccount, sql, sqlRows } from './db'
import { E2E_BASE, E2E_MAIL_BASE } from './e2e-constants'
import { getByTestId } from './test-helpers'
import type { BrowserContext, Locator, Page } from '@playwright/test'

const BASE = E2E_BASE.replace('127.0.0.1', 'localhost')
// eslint-disable-next-line sonarjs/no-hardcoded-passwords -- local throwaway fixture account
const PASSWORD = 'ask-again-spec-password-1'

test.use({ storageState: { cookies: [], origins: [] } })
test.describe.configure({ timeout: 120_000 })

interface Account {
  email: string
  next: string
  mine: string
}

/** A new account, signed in, on Settings > Account. */
async function openAccount(page: Page, context: BrowserContext): Promise<Account> {
  const run = randomBytes(6).toString('hex')
  const email = `e2e-ask-${run}@tokencircles.test`
  sql("DELETE FROM rate_limits WHERE bucket LIKE 'register:%'")
  await page.request.post(`${BASE}/api/auth/register`, { data: { email, password: PASSWORD } })
  await confirmAccount(email)
  const login = await page.request.post(`${BASE}/api/auth/login`, {
    data: { email, password: PASSWORD },
  })
  expect(login.ok(), `sign-in failed: ${login.status()}`).toBeTruthy()
  await bootApp(context, 'server', email)
  await page.goto(`${BASE}/#settings?tab=account`)
  await expect(getByTestId(page, 'settings-email-input')).toHaveValue(email, { timeout: 30_000 })
  return {
    email,
    next: `e2e-ask-${run}-new@tokencircles.test`,
    mine: `user_id = (SELECT id FROM users WHERE email = '${email}')`,
  }
}

/** The proof the session's sign-in made is ten minutes and a second old. */
const makeStale = ({ mine }: Account) => {
  sql(`UPDATE auth_sessions SET proved_at = datetime('now', '-601 seconds') WHERE ${mine}`)
}

const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Is it you?' })

/** Ask for the new address, and answer with the dialog that comes up. */
async function askForNewAddress(page: Page, account: Account): Promise<Locator> {
  await getByTestId(page, 'settings-email-input').fill(account.next)
  await getByTestId(page, 'settings-email-save').click()
  await expect(dialogOf(page)).toBeVisible()
  return dialogOf(page)
}

const waiting = ({ mine }: Account) =>
  sqlRows<{ email: string }>(
    `SELECT email FROM email_verifications WHERE purpose = 'change' AND used_at IS NULL AND ${mine}`
  ).map((row) => row.email)

/** The change went on by itself: it waits for the new address, and the dialog is gone. */
async function expectAsked(page: Page, account: Account): Promise<void> {
  await expect(getByTestId(page, 'settings-email-pending')).toContainText(account.next)
  await expect(dialogOf(page)).toHaveCount(0)
  expect(waiting(account)).toEqual([account.next])
}

/**
 * Delete the account, whose proof is fresh by now. Again when the local database was busy: another
 * spec's statement (./db) can hold the one file they share.
 */
async function deleteAccount(page: Page): Promise<void> {
  const remove = () =>
    page.request
      .delete(`${BASE}/api/account`, { data: { confirm: 'delete' } })
      .then((r) => r.status())
  await expect.poll(remove, { timeout: 15_000 }).toBe(200)
}

test('a new address, proved with the password @smoke', async ({ page, context }) => {
  const account = await openAccount(page, context)
  makeStale(account)
  const field = getByTestId(page, 'settings-email-input')

  // Cancelled: nothing asked for, nothing said, and the address is still in the field.
  const dialog = await askForNewAddress(page, account)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(field).toHaveValue(account.next)
  await expect(field).not.toHaveAttribute('aria-invalid', 'true')
  await expect(getByTestId(page, 'settings-email-save')).toBeFocused()
  expect(waiting(account)).toEqual([])

  // A password manager finds the account's address and its password.
  await getByTestId(page, 'settings-email-save').click()
  const password = dialog.getByLabel('Password', { exact: true })
  await expect(password).toBeFocused()
  await expect(password).toHaveAttribute('autocomplete', 'current-password')
  await expect(dialog.locator('input[autocomplete="username"]')).toHaveValue(account.email)

  await password.fill('not-the-password')
  await page.keyboard.press('Enter')
  await expect(password).toHaveAttribute('aria-invalid', 'true')
  expect(waiting(account)).toEqual([])

  await password.fill(PASSWORD)
  await dialog.getByRole('button', { name: 'Confirm' }).click()
  await expectAsked(page, account)

  // One answer is enough for the next change too.
  await getByTestId(page, 'twofa-enable-btn').click()
  await expect(getByTestId(page, 'twofa-secret')).toBeVisible()
  await expect(dialogOf(page)).toHaveCount(0)
  await deleteAccount(page)
})

test('a new address, proved with a passkey', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  const account = await openAccount(page, context)
  // The sign-in is the proof: adding a passkey right after it asks nothing.
  await getByTestId(page, 'passkey-add').click()
  await expect(getByTestId(page, 'passkey-row')).toBeVisible({ timeout: 15_000 })
  makeStale(account)

  const dialog = await askForNewAddress(page, account)
  const usePasskey = dialog.getByRole('button', { name: 'Use your passkey' })
  await expect(usePasskey).toBeFocused()

  // The device does not recognise its person: said in the dialog, which stays.
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false })
  await usePasskey.click()
  await expect(dialog.getByRole('alert').first()).toContainText('No passkey was used.', {
    timeout: 30_000,
  })
  expect(waiting(account)).toEqual([])

  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true })
  await usePasskey.click()
  await expectAsked(page, account)
  await deleteAccount(page)
})

test('a new address, proved with a code by email', async ({ page, context }) => {
  const account = await openAccount(page, context)
  // An account that signs in with Google, or with a code: no password and no passkey.
  sql(`UPDATE users SET password_hash = NULL WHERE email = '${account.email}'`)
  sql(`DELETE FROM rate_limits WHERE bucket LIKE 'logincode-%'`)
  makeStale(account)

  const dialog = await askForNewAddress(page, account)
  await expect(dialog).toContainText(account.email)
  await dialog.getByRole('button', { name: 'Email me a code' }).click()
  const field = dialog.getByLabel('Code from the email')
  await expect(field).toBeFocused()

  const mailedCode = async () => {
    const to = encodeURIComponent(account.email)
    const answer = await page.request.get(`${E2E_MAIL_BASE}/mails?to=${to}`)
    const mails = (await answer.json()) as { subject: string }[]
    return mails
      .map((mail) => /^(\d{6}) is your .*confirm it's you$/.exec(mail.subject)?.[1])
      .find(Boolean)
  }
  await expect.poll(mailedCode, { timeout: 15_000 }).toBeTruthy()
  await field.fill((await mailedCode())!)
  await dialog.getByRole('button', { name: 'Confirm' }).click()
  await expectAsked(page, account)
  await deleteAccount(page)
})
