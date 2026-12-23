/**
 * A sign-out this device asked for that Token Circles has not heard yet, ended by its session's key.
 *
 * The session cookie is httpOnly: only the Worker's answer to POST /api/auth/logout clears it, and
 * Sign out is offered exactly when the Worker is not answering (the boot failure screen). So a
 * sign-out is written down first, with the id and the end key of the session it ends, then sent.
 * The Worker names both to their own session only, in /api/auth/me and in a sign-in's answer
 * (`session_id`, `end_key`), and they are kept here across starts. The id says which session is the
 * one signed out; the key ends it. The id alone is no authority: the devices list names every
 * session's id to every session of the account (migration 0062).
 *
 * - The cookie logout goes once, as before, and the sign-out is done when it lands. It is never
 *   sent again on a timer: a resend carries whatever cookie the browser holds by then, a newer
 *   session's included. It is aborted at the read deadline, at a sign-in in this tab
 *   (beforeSignIn), and when another tab names a new session: an answer that came after that sign-in
 *   would clear the new session's cookie with its Set-Cookie.
 * - Every session check (api.sessionCheck) sends POST /api/auth/end-session with the key in the
 *   background, never waited on: no cookie, so it ends that session and no other, from any tab at
 *   any time. Each attempt is a fresh request that aborts one still on its way, 5 s apart doubling
 *   to a minute, until one lands.
 * - The session with the id signed out counts as signed out at once and is never shown. Any other
 *   session is trusted. No sign-in touches the sign-out: a newer session simply has another id.
 *
 * With no id (a device that has not read /api/auth/me since the Worker began naming sessions, or a
 * sign-out written by an older build, a bare date), the only session this device can trust is one a
 * sign-in named after the sign-out. Every other session is the one signed out (the browser holds a
 * single session cookie) and is never shown, and the cookie logout goes again at that check, within
 * its deadline, right after /api/auth/me showed the cookie still holds it. One case costs a second
 * sign-in: Google and the confirm link name their session only through /api/auth/me, so the first
 * check after them ends that session too.
 *
 * In the entry chunk: start-up asks before it trusts anything.
 */
import { apiFetch, READ_DEADLINE_MS } from './apiFetch'

const MARKER = 'tc:sign-out-pending'
const SESSION = 'tc:session'
/** The item that names this browser's session, for a tab to hear another tab change it (App.tsx). */
export const SESSION_ITEM = SESSION

const FIRST_WAIT_MS = 5_000
const LONGEST_WAIT_MS = 60_000

/** A session as its own answers name it: its id, and the key that ends it. */
export interface NamedSession {
  readonly sessionId: string
  /** Null from a Worker that names no key: such a session is ended by its cookie only. */
  readonly endKey: string | null
}

/** A sign-out written down: the session it ends, with nulls when this device never knew them. */
export interface PendingSignOut {
  readonly sessionId: string | null
  readonly endKey: string | null
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // No storage: this tab's own sends are all there is.
  }
}

const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null

/** The session an answer names (`session_id`, `end_key`), or null when it names none. */
export function sessionNamedBy(answer: unknown): NamedSession | null {
  const named = answer as { session_id?: unknown; end_key?: unknown } | null
  const sessionId = textOf(named?.session_id)
  return sessionId === null ? null : { sessionId, endKey: textOf(named?.end_key) }
}

function parsed(raw: string | null): { session_id?: unknown; end_key?: unknown } | null {
  if (raw === null) return null
  try {
    return JSON.parse(raw) as { session_id?: unknown; end_key?: unknown } | null
  } catch {
    return null
  }
}

/** The session this device last saw named and trusted. Forgotten at a sign-out. */
function rememberedSession(): NamedSession | null {
  return sessionNamedBy(parsed(read(SESSION)))
}

/** A session was named: by a sign-in's answer, or by /api/auth/me for a session trusted. */
export function rememberSession(session: NamedSession | null): void {
  if (session === null) return
  write(SESSION, JSON.stringify({ session_id: session.sessionId, end_key: session.endKey }))
}

/** No session to name: signed out, a 401, or a session /api/auth/me named no id for. */
export function forgetSession(): void {
  write(SESSION, null)
}

/** The sign-out written down, or null. An older build's marker (a bare date) names no session. */
export function pendingSignOut(): PendingSignOut | null {
  const raw = read(MARKER)
  if (raw === null) return null
  const marker = parsed(raw)
  return { sessionId: textOf(marker?.session_id), endKey: textOf(marker?.end_key) }
}

/** Whether a sign-out this device asked for has not landed yet. */
export function signOutPending(): boolean {
  return pendingSignOut() !== null
}

/** The sign-out is done: it landed, the session is gone (401), or a newer one is in its place. */
export function clearPendingSignOut(): void {
  write(MARKER, null)
  stopCookieLogout()
  stopEndingByKey()
}

// ── The cookie logout: one request, aborted at its deadline or at a newer session ──────────────

let cookieLogout: AbortController | null = null

function stopCookieLogout(): void {
  cookieLogout?.abort()
  cookieLogout = null
}

function sendCookieLogout(): Promise<boolean> {
  stopCookieLogout()
  const mine = new AbortController()
  cookieLogout = mine
  const deadline = setTimeout(() => {
    mine.abort()
  }, READ_DEADLINE_MS)
  return apiFetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
    signal: mine.signal,
  })
    .then(
      (answer) => {
        // Stopped meanwhile: whatever came back is not heard.
        if (cookieLogout !== mine) return false
        // 2xx, or 401: the session it carried is gone.
        if (!answer.ok && answer.status !== 401) return false
        forgetSession()
        clearPendingSignOut()
        return true
      },
      () => false
    )
    .finally(() => {
      clearTimeout(deadline)
      if (cookieLogout === mine) cookieLogout = null
    })
}

// Another tab named a new session: a cookie logout still on its way from this one would clear its
// cookie when it landed.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === SESSION && event.newValue !== null) stopCookieLogout()
  })
}

// ── End-session by key: no cookie, so it ends that session and no other ───────────────────────

let endingByKey: AbortController | null = null
let nextByKey: ReturnType<typeof setTimeout> | undefined

function stopEndingByKey(): void {
  clearTimeout(nextByKey)
  nextByKey = undefined
  endingByKey?.abort()
  endingByKey = null
}

function endByKey(key: string, wait: number): void {
  stopEndingByKey()
  const mine = new AbortController()
  endingByKey = mine
  nextByKey = setTimeout(() => {
    if (pendingSignOut()?.endKey === key) endByKey(key, Math.min(wait * 2, LONGEST_WAIT_MS))
  }, wait)
  apiFetch('/api/auth/end-session', {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ end_key: key }),
    signal: mine.signal,
  }).then(
    (answer) => {
      if (endingByKey !== mine || !answer.ok) return
      if (pendingSignOut()?.endKey === key) clearPendingSignOut()
      else stopEndingByKey()
    },
    () => undefined
  )
}

// ── What sign-out, sign-in and the session check do ─────────────────────────────────────────────

/**
 * Sign out: written down first, with this session's id and key, then the cookie logout. Resolves
 * with whether it landed. A sign-out already pending, with no session named since, stays as it is:
 * the cookie still holds that session, or none.
 */
export function signOut(): Promise<boolean> {
  const session = rememberedSession()
  if (session !== null || !signOutPending()) {
    write(
      MARKER,
      JSON.stringify({
        session_id: session?.sessionId ?? null,
        end_key: session?.endKey ?? null,
        at: new Date().toISOString(),
      })
    )
  }
  forgetSession()
  return sendCookieLogout()
}

/**
 * A sign-in is starting: a cookie logout still on its way is aborted, so its Set-Cookie can't clear
 * the session this sign-in makes. The sign-out stays; the next session check ends it by its key.
 */
export function beforeSignIn(): void {
  stopCookieLogout()
}

/**
 * The start of a session check with a sign-out pending: the session is ended by its key in the
 * background, never waited on. Returns the sign-out as it stood, which decides what the check's
 * answer shows (signedOutSession), even when ending it lands first.
 */
export function endSignedOutSession(): PendingSignOut | null {
  const pending = pendingSignOut()
  if (pending !== null && pending.endKey !== null) endByKey(pending.endKey, FIRST_WAIT_MS)
  return pending
}

/**
 * Whether the session /api/auth/me answered, with `pending` written down before it, is the one
 * signed out, never to be shown.
 */
export function signedOutSession(pending: PendingSignOut, sessionId: string | null): boolean {
  if (pending.sessionId !== null) {
    if (sessionId !== pending.sessionId) return false
    // No key to end it by: the cookie holds it right now, so its logout goes, within its deadline.
    if (pending.endKey === null) void sendCookieLogout()
    return true
  }
  // No id written down: trusted only when a sign-in named it after the sign-out.
  if (sessionId !== null && sessionId === rememberedSession()?.sessionId) {
    clearPendingSignOut()
    return false
  }
  void sendCookieLogout()
  return true
}

/**
 * No answer from /api/auth/me, with a sign-out pending: whether the account last trusted can open as
 * usual. Only when a session was trusted after the sign-out: otherwise the cookie may still hold the
 * one signed out.
 */
export function trustedSinceSignOut(): boolean {
  return rememberedSession() !== null
}
