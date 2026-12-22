/**
 * Creates that count once, however often they are sent.
 *
 * When an answer is lost (the line dropped, or the wait passed its limit), nobody knows whether the
 * create landed, and a second press would add it again: money put into a goal, an extra payment on
 * a loan, a transfer between two profiles. The app puts a key of its own on each of the creates
 * below (frontend/src/core/onceKeys.ts) and sends the same one again on a second press after an
 * answer that never came. The Worker answers that press with what the first one saved
 * (worker/src/once.ts).
 *
 * The header is the IETF draft's (draft-ietf-httpapi-idempotency-key-header), as at Stripe. A
 * transaction and a recurring entry carry a key in their body, which is kept with the row and
 * holds over a reload and a day offline (clientKey.ts), so they are not here.
 */

export const ONCE_HEADER = 'Idempotency-Key';

/** What a key may be: letters, digits, `-` and `_`, 8 to 64 of them. The app's are random UUIDs. */
const ONCE_KEY = /^[A-Za-z0-9_-]{8,64}$/;

export function isOnceKey(key: string | undefined): key is string {
  return key !== undefined && ONCE_KEY.test(key);
}

/** On an answer that repeats an earlier one: this send changed nothing. */
export const REPLAYED_HEADER = 'Idempotency-Replayed';

/** The `code` of a 409 for a key whose first send is still being handled: the key stays good. */
export const STILL_SAVING_CODE = 'STILL_SAVING';

/** The `code` of a 409 for a key whose first send ended without a word: it may be saved or not. */
export const END_UNKNOWN_CODE = 'END_UNKNOWN';

/**
 * The creates that take a key: the ones a second send adds again. The others refuse one by
 * themselves (a person, a household, a budget, a bill's payment) or may be repeated.
 *
 * A list, not every POST: an answer is kept for a day to be given again, and some answers must never
 * be kept (a new API token, the secret of two-step sign-in).
 */
const COUNTED_ONCE: readonly RegExp[] = [
  /^\/api\/savings-goals(?:\/\d+\/contribute)?$/,
  /^\/api\/retirement-goals$/,
  /^\/api\/loans(?:\/\d+\/(?:rates|prepayments|insurances|fees))?$/,
  /^\/api\/transfers\/cross-profile$/,
  /^\/api\/portfolio\/holdings$/,
  /^\/api\/housing$/,
  /^\/api\/bills$/,
  /^\/api\/people\/\d+\/forgive$/,
  /^\/api\/accounts(?:\/\d+\/history)?$/,
  /^\/api\/categories$/,
  /^\/api\/tags(?:\/rules)?$/,
  /^\/api\/reports\/(?:custom|save)$/,
];

/** Whether `method` on `path` (with or without a query) is a create that takes a key. */
export function countsOnce(method: string, path: string): boolean {
  if (method.toUpperCase() !== 'POST') return false;
  const bare = path.split('?')[0]!;
  return COUNTED_ONCE.some((pattern) => pattern.test(bare));
}
