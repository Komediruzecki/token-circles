/**
 * Words the Worker and the app share about household access.
 *
 * The Worker answers a single-record read on a profile its owner shares with the household as
 * totals only (`household_summary`) with a 403 carrying this message (worker/src/profile.ts). The
 * app recognises the refusal by it and shows its own words instead (frontend/src/core/loadFailure.ts),
 * so the two must not drift: both import it from here.
 */
export const SUMMARY_ONLY_REFUSAL =
  'Summary-only household profiles only expose aggregate totals and charts, not individual records';

/**
 * The Worker's answer to a write on a profile its owner shares with the household as View only
 * (`household_view`): the member sees every record and changes none (worker/src/profile.ts). The
 * app shows the same words where it keeps a change from being made (frontend/src/core/profileAccess.ts).
 */
export const VIEW_ONLY_REFUSAL =
  'This profile is shared with you as View only. Ask its owner for View and edit.';

/** The same for a write on a profile shared as totals only (`household_summary`). */
export const TOTALS_ONLY_WRITE_REFUSAL =
  'This profile is shared with you as Totals only. Ask its owner for View and edit.';

/**
 * The answer to a write that names a profile the person no longer reaches at all: it was deleted,
 * or its owner stopped sharing it, while a page still showed its rows. A household view lists the
 * rows of every selected profile, and a change to one goes to the profile that owns it, never to
 * the active one instead (worker/src/profile.ts, and local-first's handlers/helpers.ts).
 */
export const PROFILE_GONE_REFUSAL =
  'This profile was deleted or is no longer shared with you, so nothing was changed.';

/**
 * How a row of the profile list says the profile is shared with the person reading it. The Worker
 * sends `visibility`, and `is_owner` as 1 or 0. Local-first sends neither: each of its profiles is
 * its person's own.
 */
export interface ProfileSharing {
  visibility?: unknown;
  is_owner?: unknown;
}

/**
 * What keeps the person from changing `profile`: 'view' on someone else's profile shared with them
 * as View only, 'totals' on one shared as Totals only, and null where they may change it, which
 * covers every profile of their own and every local-first profile. The app's write gate reads it
 * (frontend/src/core/profileAccess.ts), and the contract holds both runtimes' profile lists to it.
 */
export function readOnlyLevel(
  profile: ProfileSharing | null | undefined
): 'view' | 'totals' | null {
  if (!profile || profile.is_owner) return null;
  if (profile.visibility === 'household_view') return 'view';
  if (profile.visibility === 'household_summary') return 'totals';
  return null;
}
