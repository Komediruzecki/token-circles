/**
 * The account's profiles, `GET /api/profiles`, read once per change for every reader that follows
 * them: App's household list (it follows `households`, and reads on start-up and after a profile
 * write) and Accounts' owner names (it follows `profiles`). A reconnect or a resume bumps both
 * counters in one update, and each asking for itself sent the request twice (release case s02b
 * 2.15). `sharedRead` (core/dataVersions.ts) hands the second the first one's answer while
 * neither counter has moved.
 *
 * The list is the signed-in account's, whatever profile is active; the scope still names the
 * storage mode, whether anyone is signed in and the profile switch, and sign-out bumps
 * `profiles`, so no answer outlives the session or the mode it was asked in.
 */
import { untrack } from 'solid-js'
import { api } from './api'
import { getIsAuthenticated, getProfileVersion } from './appStore'
import { forgetSharedRead, sharedRead } from './dataVersions'
import { getStorageMode } from './storage/storageFactory'
import type { Profile } from '../types/models'

export const PROFILES_PATH = '/api/profiles'

export function sharedProfileList(): Promise<Profile[]> {
  const scope = untrack(() =>
    JSON.stringify([getStorageMode(), getIsAuthenticated(), getProfileVersion()])
  )
  return sharedRead(PROFILES_PATH, scope, ['profiles', 'households'], () => api.getProfiles())
}

/**
 * The list read afresh, and shared with the readers after it: for the start of a session (App's
 * start-up, a sign-out in local-first), where an earlier App's answer must not stand in.
 */
export function freshProfileList(): Promise<Profile[]> {
  forgetSharedRead(PROFILES_PATH)
  return sharedProfileList()
}
