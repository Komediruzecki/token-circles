/**
 * Which profiles a person sees only as totals.
 *
 * A household member sees another member's profile shared as Totals only (`household_summary`) in
 * totals and charts: the Dashboard and Analytics. The Worker refuses its single records with 403
 * (worker/src/profile.ts). The app reads the profile list (`visibility`, `is_owner`) to know before
 * it asks, so a records page can say why it is empty and offer the person's own profile instead of
 * failing. Local-only profiles carry neither field, so none of them is totals only.
 */
import { getCurrentProfile, getProfiles } from './appStore'
import type { Profile } from '../types/models'

/** Dispatched on window to make a profile the active one; App applies it. */
export const PROFILE_SELECT_EVENT = 'profile:select'

/** Whether `profile` is someone else's, shared with the household as totals only. */
export function isTotalsOnly(profile: Pick<Profile, 'visibility' | 'is_owner'> | null | undefined) {
  return Boolean(profile) && profile!.visibility === 'household_summary' && !profile!.is_owner
}

/** Whether the active profile is one the person sees only as totals. */
export function activeIsTotalsOnly(): boolean {
  return isTotalsOnly(getCurrentProfile())
}

/** Whether `profile` is the person's own. The Worker sends `is_owner` as 1 or 0; local has none. */
function isOwn(profile: Pick<Profile, 'is_owner'>): boolean {
  const owner: unknown = profile.is_owner
  return owner === undefined || owner === true || owner === 1
}

/** The person's own first profile: where "Switch to" takes them. */
export function firstOwnProfile(): Profile | null {
  return getProfiles().find(isOwn) ?? null
}

/** Ask App to make `profileId` the active profile, as picking it in the profile menu does. */
export function requestProfileSwitch(profileId: number): void {
  window.dispatchEvent(new CustomEvent(PROFILE_SELECT_EVENT, { detail: { profileId } }))
}
