/**
 * What a person may do with the active profile.
 *
 * A household member sees another member's profile shared as Totals only (`household_summary`) in
 * totals and charts: the Dashboard and Analytics. The Worker refuses its single records with 403
 * (worker/src/profile.ts). One shared as View only (`household_view`) shows every record and takes
 * no change: the Worker refuses each write with VIEW_ONLY_REFUSAL. The app reads the profile list
 * (`visibility`, `is_owner`) to know before it asks, so a records page can say why it is empty,
 * and no control offers a change the Worker would refuse (components/WriteGate.tsx). Local-only
 * profiles carry neither field: each is its person's own, so none of them is read-only.
 */
import {
  readOnlyLevel,
  TOTALS_ONLY_WRITE_REFUSAL,
  VIEW_ONLY_REFUSAL,
} from '../../../shared/householdAccess'
import { getCurrentProfile, getProfiles } from './appStore'
import type { Profile } from '../types/models'

/** Why a profile shared as View only shows everything and changes nothing. */
export const VIEW_ONLY_REASON =
  'The owner shares this profile with you as View only, so you can see everything and change nothing.'

/** Dispatched on window to make a profile the active one; App applies it. */
export const PROFILE_SELECT_EVENT = 'profile:select'

/** Whether `profile` is someone else's, shared with the household as totals only. */
export function isTotalsOnly(profile: Pick<Profile, 'visibility' | 'is_owner'> | null | undefined) {
  return readOnlyLevel(profile) === 'totals'
}

/** Whether the active profile is one the person sees only as totals. */
export function activeIsTotalsOnly(): boolean {
  return isTotalsOnly(getCurrentProfile())
}

/** Whether `profile` is someone else's, shared with the household as View only. */
export function isViewOnly(profile: Pick<Profile, 'visibility' | 'is_owner'> | null | undefined) {
  return readOnlyLevel(profile) === 'view'
}

/** Whether the active profile is one the person sees in full and may not change. */
export function activeIsViewOnly(): boolean {
  return isViewOnly(getCurrentProfile())
}

/** Whether the person may not change `profile`: it is shared with them as View only or Totals only. */
export function isReadOnly(profile: Pick<Profile, 'visibility' | 'is_owner'> | null | undefined) {
  return readOnlyLevel(profile) !== null
}

/** Whether the person may not change the active profile. */
export function activeIsReadOnly(): boolean {
  return isReadOnly(getCurrentProfile())
}

/**
 * Whether the person may not change a row of `profileId`, the profile that owns it.
 *
 * A household view lists the rows of every selected profile, and a change to one goes to its own
 * profile (core/apiProfileScope.ts, rowProfileId), so what counts is that profile's share, not the
 * active one's: a row from a profile shared as View only or Totals only takes no change, whichever
 * profile is active, and a row of the person's own profile takes one even while a read-only
 * profile is active. A profile missing from a loaded profile list was deleted or is no longer
 * shared, and takes none. A row without a profile id, or a list not loaded yet, is the active
 * profile's case.
 */
export function rowIsReadOnly(profileId: number | null | undefined): boolean {
  if (typeof profileId !== 'number' || !Number.isInteger(profileId) || profileId <= 0) {
    return activeIsReadOnly()
  }
  const profiles = getProfiles()
  const profile = profiles.find((p) => p.id === profileId)
  if (profile) return isReadOnly(profile)
  if (getCurrentProfile()?.id === profileId) return activeIsReadOnly()
  return profiles.length > 0
}

/** Why a change to the active profile is not offered, in the Worker's own words; null when it is. */
export function readOnlyReason(): string | null {
  if (activeIsViewOnly()) return VIEW_ONLY_REFUSAL
  if (activeIsTotalsOnly()) return TOTALS_ONLY_WRITE_REFUSAL
  return null
}

/** Whether `profile` is the person's own. The Worker sends `is_owner` as 1 or 0; local has none. */
export function isOwn(profile: { is_owner?: boolean | number }): boolean {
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
