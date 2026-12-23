/**
 * Shared between `playwright.config.ts`, the setup project and the helpers, so the port, the
 * credentials and the storage-state path cannot drift apart.
 *
 * (globalThis dance: the frontend tsconfig has no node types — vite/client only.)
 */
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env

/**
 * The app is on one address and its API on another, as on the live sites, and both are `localhost`,
 * so the session cookie goes to both (a cookie knows no port) and passkeys work, which refuse an
 * address in numbers.
 *
 * Override when another dev server already holds 3800; every consumer reads the same variable.
 */
export const E2E_PORT = Number(env?.E2E_PORT || 3800)
export const E2E_BASE = `http://localhost:${E2E_PORT}`

/**
 * The API as the app and the links in mails reach it (VITE_API_URL): the dev server's second
 * address, in front of the Worker (src/devApiAddress.ts). A page's /api request to the app's own
 * address is answered 404, as on the live sites. A spec's own requests may go to either.
 */
export const E2E_APP_API_PORT = Number(env?.E2E_APP_API_PORT || E2E_PORT + 1000)
export const E2E_APP_API_BASE = `http://localhost:${E2E_APP_API_PORT}`

/**
 * The Worker itself, which the dev server's /api proxy forwards to. `localhost` as well: a confirm
 * mail names the address its sign-up reached the Worker at, and the link finishes by a cookie.
 */
export const E2E_API_PORT = Number(env?.E2E_API_PORT || 8787)
export const E2E_API_BASE = `http://localhost:${E2E_API_PORT}`

/**
 * The mailbox the Worker's mails go to instead of Resend (scripts/mailbox.mjs, DEV_MAIL_SINK in
 * worker/src/email.ts), and the folder it keeps a copy of each mail in.
 */
export const E2E_MAIL_PORT = Number(env?.E2E_MAIL_PORT || 8797)
export const E2E_MAIL_BASE = `http://127.0.0.1:${E2E_MAIL_PORT}`
export const E2E_MAILBOX_DIR = env?.E2E_MAILBOX_DIR || 'test-results/mailbox'

// A real account on a throwaway local database. Not a secret; nothing outside this suite can
// reach the database it exists in.
export const E2E_EMAIL = 'e2e@tokencircles.test'
// eslint-disable-next-line sonarjs/no-hardcoded-passwords -- local throwaway fixture account
export const E2E_PASSWORD = 'something-like-this'

/** The profile the shared dataset lives in. Specs needing isolation create their own. */
export const E2E_PROFILE = 'E2E Fixture'

export const STORAGE_STATE = 'tests/.auth/state.json'
