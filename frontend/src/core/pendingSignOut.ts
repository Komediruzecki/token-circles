/**
 * A sign-out this device asked for that has not reached Token Circles yet (review of #894, round 3).
 *
 * The session cookie is httpOnly: only the Worker's answer to POST /api/auth/logout clears it. Sign
 * out is offered when the Worker is not answering (the boot failure screen), and a logout that never
 * reached it left the session alive: the next start opened the account that signed out, on a shared
 * phone for the next person who picked it up. So a sign-out is written down before it is sent, sent
 * again until it lands, and sent first by every session check (api.sessionCheck), which trusts no
 * session while one is pending: the sign-in screen never reloads into the old account. A sign-in
 * settles it first, and its success clears it, so a late resend never ends a newer session.
 *
 * In the entry chunk: start-up asks before it trusts anything.
 */
import { apiFetch } from './apiFetch'

const KEY = 'tc:sign-out-pending'

/** How long a sign-in waits for a pending sign-out to land before it goes anyway. */
export const SIGN_IN_WAITS_FOR_SIGN_OUT_MS = 10_000

const FIRST_WAIT_MS = 5_000
const LONGEST_WAIT_MS = 60_000

let sending: Promise<boolean> | null = null
let retry: ReturnType<typeof setTimeout> | undefined
let wait = FIRST_WAIT_MS

/** Whether a sign-out this device asked for has not landed yet. */
export function signOutPending(): boolean {
  try {
    return localStorage.getItem(KEY) !== null
  } catch {
    return false
  }
}

/**
 * The sign-out is done with: it landed, or a new sign-in replaced the session. No resend follows.
 */
export function clearPendingSignOut(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // No storage: nothing was written down either.
  }
  clearTimeout(retry)
  retry = undefined
  wait = FIRST_WAIT_MS
}

/** The logout, once at a time: true when it landed (a 2xx, or a 401: no session is left). */
function sendOnce(): Promise<boolean> {
  sending ??= apiFetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
    .then(
      (answer) => answer.ok || answer.status === 401,
      () => false
    )
    .then((landed) => {
      sending = null
      if (landed) clearPendingSignOut()
      else if (signOutPending()) sendAgainLater()
      return landed
    })
  return sending
}

/** The next resend: 5 s, doubling to a minute, while the sign-out is still pending. */
function sendAgainLater(): void {
  if (retry !== undefined) return
  retry = setTimeout(() => {
    retry = undefined
    if (signOutPending()) void sendOnce()
  }, wait)
  wait = Math.min(wait * 2, LONGEST_WAIT_MS)
}

/**
 * Sign out: written down first, then sent until it lands. Resolves with whether the first send
 * landed; the resends carry on either way.
 */
export function signOut(): Promise<boolean> {
  try {
    localStorage.setItem(KEY, new Date().toISOString())
  } catch {
    // No storage: this send and its resends in this tab are all there is.
  }
  return sendOnce()
}

/**
 * The pending sign-out settled: sent now when one is pending, and true when none is left.
 * `waitAtMost` bounds how long the caller waits for it (a sign-in); the send carries on.
 */
export function endPendingSignOut(waitAtMost?: number): Promise<boolean> {
  if (!signOutPending()) return Promise.resolve(true)
  const send = sendOnce()
  if (waitAtMost === undefined) return send
  return Promise.race([
    send,
    new Promise<boolean>((done) => {
      setTimeout(() => {
        done(false)
      }, waitAtMost)
    }),
  ])
}
