/**
 * Direct access to the local D1 the e2e Worker serves from, for fixture state the API deliberately
 * refuses to expose: clearing rate-limit counters, resetting a fixture user's 2FA between runs,
 * planting a login code whose raw value the spec knows.
 *
 * The statements run inside the Worker's own process (local-d1.ts says why).
 */
import { expect } from '@playwright/test'
import { E2E_API_BASE } from './e2e-constants'
import { localD1 } from './local-d1'

export const { sql, sqlRows } = localD1(E2E_API_BASE)

/**
 * Wait until signing up `email` has made its account and its profile. The Worker answers a
 * sign-up before it makes the account, so a spec that reads or changes the account waits here.
 */
export async function accountMade(email: string): Promise<void> {
  const made = async () =>
    (
      await sqlRows<{ n: number }>(
        `SELECT COUNT(*) AS n FROM profiles JOIN users ON users.id = profiles.user_id
       WHERE users.email = '${email}'`
      )
    )[0]?.n ?? 0
  await expect
    .poll(made, { timeout: 15_000, message: `the account for ${email}` })
    .toBeGreaterThan(0)
}

/**
 * Confirm the address `email` signed up with, as opening its confirm link does. A password account
 * signs in only once its address is confirmed, and no spec can read the mail with the link.
 */
export async function confirmAccount(email: string): Promise<void> {
  await accountMade(email)
  await sql(`UPDATE users SET email_verified = 1 WHERE email = '${email}'`)
}
