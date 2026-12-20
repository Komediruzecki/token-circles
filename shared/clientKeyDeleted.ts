/**
 * The refusal of a key whose transaction was deleted since it was saved (shared/clientKey.ts):
 * worker migration 0064 and the local `clientKeyTombstones` store keep a tombstone of each deleted
 * key, and a send under one stores nothing.
 *
 * A module of its own, apart from shared/clientKey.ts, which the entry chunk carries: only the
 * Worker, the local-first runtime and core/entrySender.ts read these, and each is a chunk of its
 * own in the app (scripts/check-entry-size.mjs).
 */

/**
 * The code of the 410 a key gets when the profile stored a row under it and deleted that row since:
 * the entry was saved once, its answer was lost, and the row was deleted, often on another device,
 * before this send. Nothing is stored. A waiting entry that gets it leaves the list
 * (core/entrySender.ts), with a notice.
 */
export const CLIENT_KEY_DELETED = 'client_key_deleted';

/** The status of that refusal: what the key named is gone, and stays gone. */
export const CLIENT_KEY_DELETED_STATUS = 410;

/** What that refusal says, where no screen handles it. */
export const CLIENT_KEY_DELETED_MESSAGE =
  "This entry was saved once and deleted since, so it won't be added again.";
