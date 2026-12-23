/**
 * Direct access to the local D1 the e2e Worker serves from, for fixture state the API deliberately
 * refuses to expose: clearing rate-limit counters, resetting a fixture user's 2FA between runs,
 * planting a login code whose raw value the spec knows.
 *
 * The statements run inside the Worker's own process, through wrangler's local explorer. A second
 * process on the same file (`wrangler d1 execute --local`, or SQLite itself) took two seconds a
 * statement, and its lock failed whatever the Worker was writing at that moment: "database is
 * locked", a 500 in some other spec.
 */
import { expect } from '@playwright/test'
import { E2E_API_BASE } from './e2e-constants'

/** The database at the top of worker/wrangler.jsonc, `database_id: "local"`, in the explorer. */
const D1_URL = `${E2E_API_BASE}/cdn-cgi/local/explorer/api/d1/database/local/raw`

interface RawAnswer {
  success: boolean
  errors?: { message: string }[]
  result?: { results: { columns: string[]; rows: unknown[][] } }[]
}

async function run(command: string): Promise<RawAnswer> {
  const response = await fetch(D1_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql: command }),
  })
  const text = await response.text()
  let answer: RawAnswer | null = null
  try {
    answer = JSON.parse(text) as RawAnswer
  } catch {
    // Said below, with what came back instead.
  }
  if (!response.ok || !answer?.success) {
    throw new Error(`the local D1 answered ${String(response.status)}: ${text.slice(0, 400)}`)
  }
  return answer
}

/** Run one or more statements, separated by semicolons. */
export async function sql(command: string): Promise<void> {
  await run(command)
}

/** Run a SELECT and return its rows. */
export async function sqlRows<T>(command: string): Promise<T[]> {
  const { columns, rows } = (await run(command)).result?.[0]?.results ?? { columns: [], rows: [] }
  return rows.map((row) => Object.fromEntries(columns.map((name, at) => [name, row[at]])) as T)
}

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
