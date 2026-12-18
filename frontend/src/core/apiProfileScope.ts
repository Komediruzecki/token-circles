export type ApiProfileScope = 'none' | 'active' | 'household'

const CURRENT_PROFILE_ID_KEY = 'currentProfileId'
const SELECTED_PROFILE_IDS_KEY = 'selectedProfileIds'

function positiveInteger(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

export function activeProfileId(storage: Pick<Storage, 'getItem'> = localStorage): number {
  return positiveInteger(storage.getItem(CURRENT_PROFILE_ID_KEY)) ?? 1
}

/**
 * The profiles a household-scoped read should cover.
 *
 * **The active profile is always included, whatever the stored selection says.** These two values
 * decide two different things — `currentProfileId` is where a write lands (`X-Profile-Id`), the
 * selection is what a read returns (`X-Profile-Ids`) — and about ten places across the app write
 * one or the other. When they diverged, everything the user created went to a profile no read
 * asked for: the row existed (a duplicate name was still rejected) but appeared nowhere, and a
 * browser reload could not help because both values are persisted. Unchecking your own profile in
 * Settings > Household was enough to cause it.
 *
 * Enforcing it here rather than at each writer means a future writer that forgets cannot bring
 * the bug back. The user's own selection is preserved in full; the active profile is added to it.
 */
export function householdProfileIds(storage: Pick<Storage, 'getItem'> = localStorage): number[] {
  const active = activeProfileId(storage)
  const ids = storedProfileSelection(storage)
  if (ids.length === 0) return [active]
  return ids.includes(active) ? ids : [active, ...ids]
}

/**
 * The selection exactly as stored, without the active profile added: for code that rewrites the
 * stored value, such as the example profiles coming back under new ids. A read is scoped with
 * `householdProfileIds`, never with this.
 */
export function storedProfileSelection(storage: Pick<Storage, 'getItem'> = localStorage): number[] {
  const raw = storage.getItem(SELECTED_PROFILE_IDS_KEY)
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return [...new Set(parsed.map(positiveInteger).filter((id): id is number => id !== null))]
  } catch {
    return []
  }
}

export function profileRequestHeaders(
  scope: ApiProfileScope,
  storage: Pick<Storage, 'getItem'> = localStorage
): Record<string, string> {
  if (scope === 'none') return {}

  const headers: Record<string, string> = {
    'X-Profile-Id': String(activeProfileId(storage)),
  }
  if (scope === 'household') {
    headers['X-Profile-Ids'] = JSON.stringify(householdProfileIds(storage))
  }
  return headers
}

/**
 * The profile a request about one row names: the row's own (`profile_id`), whatever profile is
 * active.
 *
 * A household view lists the rows of every selected profile, so a row on screen need not be the
 * active profile's. A change to it belongs to the profile that owns it: sent as the active profile
 * it answered 404 "Bill not found", and it must never land on the active profile instead. Both
 * runtimes check the person may change the profile named (worker/src/profile.ts getProfileId,
 * local-first's rowWriteProfileId) and refuse View only, Totals only and a profile that is gone.
 *
 * A row without a profile id (an older fixture, a list that never carried one) names the active
 * profile, as every request did before. Both runtimes look a row up by its id and that profile
 * together, so such a request finds no other profile's row.
 */
export function rowProfileId(
  profileId: number | null | undefined,
  storage: Pick<Storage, 'getItem'> = localStorage
): number {
  return positiveInteger(profileId) ?? activeProfileId(storage)
}

/** The headers of a request about a row of `profileId`: X-Profile-Id names that row's profile. */
export function rowProfileHeaders(
  profileId: number | null | undefined,
  storage: Pick<Storage, 'getItem'> = localStorage
): Record<string, string> {
  return { 'X-Profile-Id': String(rowProfileId(profileId, storage)) }
}

/**
 * The profiles a household read is asked for (X-Profile-Id and X-Profile-Ids), as one comparable
 * key. A page that reloads a list on every write, switch and resume keeps it beside the list on
 * screen, to tell an answer for the profiles asked for now from one for those asked for before.
 */
export function profileReadScope(storage: Pick<Storage, 'getItem'> = localStorage): string {
  return JSON.stringify(profileRequestHeaders('household', storage))
}
