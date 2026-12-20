/**
 * The key a quick entry is sent with (frontend/src/core/entryQueue.ts), read the same way by the
 * Worker (routes/transactions.ts) and the local-first runtime (storage/handlers/transactions.ts).
 *
 * An entry that got no answer waits on the device and goes again once there is a connection,
 * with the key it was first sent with. A profile keeps one transaction per key (worker migration
 * 0059, the local `by_client_key` index), so a resend after a lost answer finds the row the first
 * send stored and is answered with it: the entry lands once.
 *
 * A row deleted since leaves a tombstone of its key (worker migration 0064, the local
 * `clientKeyTombstones` store): a resend after it is refused (shared/clientKeyDeleted.ts), so an
 * entry deleted on another device never comes back from this one.
 *
 * The app's keys are random UUIDs. Anything that could not be one is refused at its field.
 */

/** What a key may be: letters, digits, `-` and `_`, 8 to 64 of them. */
const CLIENT_KEY = /^[A-Za-z0-9_-]{8,64}$/;

/** The answer to a key that is not one, under its field. */
export const CLIENT_KEY_MESSAGE = "This entry's key isn't one Token Circles can use.";

export type ClientKeyRead =
  { readonly ok: true; readonly key: string | null } | { readonly ok: false };

/** The body's `client_key`: null with none (or null), a refusal for one that is not a key. */
export function readClientKey(body: unknown): ClientKeyRead {
  if (typeof body !== 'object' || body === null) return { ok: true, key: null };
  const key = (body as { client_key?: unknown }).client_key;
  if (key === undefined || key === null) return { ok: true, key: null };
  return typeof key === 'string' && CLIENT_KEY.test(key) ? { ok: true, key } : { ok: false };
}

/**
 * The code of the 422 a key gets when it comes again with another body (shared/bodyFingerprint.ts):
 * its first send was stored with other details. The answer carries that row's `id`. The
 * Transactions form puts the values on screen on that row; a waiting entry stays in the list for
 * the person to look at (core/entrySender.ts refuses it like any other refusal).
 */
export const CLIENT_KEY_REUSED = 'client_key_reused';

/** What that refusal says, where no screen handles it: the waiting entries list. */
export const CLIENT_KEY_REUSED_MESSAGE =
  'This entry is in your account already, with other details. Check it there, then drop this one.';
