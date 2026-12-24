/**
 * The notice that the step a person took confirmed their address and removed what was set up on
 * the account before it (worker: clearUnconfirmedAccess, clearedWorthSaying).
 *
 * The route names what went (shared/accessCleared.ts): Google sign-in adds `?cleared=password` to
 * its redirect, and an emailed code and a reset answer `cleared: ['password']`. Each ends in a
 * reload, so the step and the names cross it in sessionStorage, the way the passkey nudge does,
 * and the notice (accessClearedNotice.ts) is shown once. A sign-in lands in the app, which shows it
 * in a banner (VerifyEmailBanner); a reset lands on the sign-in screen.
 */
import { readClearedKinds } from '../../../shared/accessCleared'
import type { ClearedKind } from '../../../shared/accessCleared'

export type { ClearedKind } from '../../../shared/accessCleared'

const KEY = 'tc:access-cleared'

/** The step that confirmed the address. */
export type ClearedBy = 'google' | 'email-code' | 'reset'

/** Where a notice is shown: the app after a sign-in, the sign-in screen after a reset. */
export type ClearedScreen = 'app' | 'sign-in-screen'

const SCREEN_OF: Record<ClearedBy, ClearedScreen> = {
  google: 'app',
  'email-code': 'app',
  reset: 'sign-in-screen',
}

/** What a step removed when it confirmed the address. */
export interface AccessCleared {
  by: ClearedBy
  kinds: ClearedKind[]
}

/** Keep what `by` removed for the screen after the reload. Nothing removed, nothing kept. */
export function markAccessCleared(by: ClearedBy, reported: ClearedKind[]): void {
  const kinds = readClearedKinds(reported)
  if (kinds.length === 0) return
  try {
    sessionStorage.setItem(KEY, `${by}:${kinds.join(',')}`)
  } catch {
    // No storage, no notice: the sign-in itself must never notice.
  }
}

const isStep = (raw: string): raw is ClearedBy => Object.hasOwn(SCREEN_OF, raw)

/**
 * The step and what it removed, once, when a notice is waiting for `screen`; otherwise null. A
 * notice for the other screen stays; a kept value that names no step or no kind is removed.
 */
export function takeAccessCleared(screen: ClearedScreen): AccessCleared | null {
  try {
    const kept = sessionStorage.getItem(KEY)
    if (kept === null) return null
    const [by = '', names = ''] = kept.split(':')
    const kinds = readClearedKinds(names)
    if (!isStep(by) || kinds.length === 0) {
      sessionStorage.removeItem(KEY)
      return null
    }
    if (SCREEN_OF[by] !== screen) return null
    sessionStorage.removeItem(KEY)
    return { by, kinds }
  } catch {
    return null
  }
}

/**
 * Read the `?cleared=` Google sign-in adds to its redirect, and strip it, so a reload does not
 * announce it again. Called from index.tsx before render.
 */
export function consumeAccessClearedRedirect(): void {
  const params = new URLSearchParams(window.location.search)
  const reported = params.get('cleared')
  if (reported === null) return
  markAccessCleared('google', readClearedKinds(reported))
  params.delete('cleared')
  const query = params.toString()
  history.replaceState(
    null,
    '',
    window.location.pathname + (query ? `?${query}` : '') + window.location.hash
  )
}
