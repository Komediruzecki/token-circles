/**
 * What the Worker and the app share about household access.
 *
 * The Worker answers a single-record read on a profile its owner shares with the household as totals
 * only (`household_summary`) with a 403 (worker/src/profile.ts). The app knows that refusal by its code
 * and shows its own words instead (frontend/src/core/loadFailure.ts).
 *
 * A write on a profile shared as View only (`household_view`), where the member sees every record and
 * changes none, and on one shared as totals only, is refused with words the app shows itself where it
 * keeps a change from being made (frontend/src/core/profileAccess.ts).
 */
import { HOUSEHOLD_ACCESS } from './householdAccess.messages';

export { HOUSEHOLD_ACCESS };

/** The code of the 403 for a record of a profile shared as totals only (`summaryOnly`). */
export const SUMMARY_ONLY = 'summary_only';

/**
 * The code of the answer to a write that names a profile the person no longer reaches at all
 * (`profileGone`): it was deleted, or its owner stopped sharing it, while a page still showed its rows. A
 * household view lists the rows of every selected profile, and a change to one goes to the profile that
 * owns it, never to the active one instead (worker/src/profile.ts, and local-first's handlers/helpers.ts).
 */
export const PROFILE_GONE = 'profile_gone';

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
