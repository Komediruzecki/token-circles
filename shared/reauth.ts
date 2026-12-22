/**
 * Asking again who someone is before their account changes: what a request that needs a fresh
 * proof is answered without one, and the words for a proof that did not hold. The Worker decides
 * (worker/src/reauth.ts); the app reads the code and opens its dialog (frontend core/reauth.ts).
 *
 * Local-first has no account and no session, so nothing there ever answers this.
 */

/** How long a proof counts, in minutes. A sign-in is one. */
export const REAUTH_MINUTES = 10;

/**
 * The answer, with 403, to a request that needs a proof this session has not made in the last
 * REAUTH_MINUTES. `code` is what the app reads; `error` is for an app from before it, which shows
 * the sentence. It is true there: signing in again is a proof.
 */
export const REAUTH_REQUIRED = {
  error: 'Sign in again to do this.',
  code: 'REAUTH_REQUIRED',
} as const;

/** The `code` of the answer, with 403, to a proof that did not hold. */
export const REAUTH_REFUSED = 'REAUTH_REFUSED';

/**
 * The words for a proof that did not hold. With two things to get right (a password and a code)
 * they name both and never say which one was wrong.
 */
export const REAUTH_WORDS = {
  password: "That password didn't match. Check it and try again.",
  passwordAndCode: "That password and code didn't match. Check both and try again.",
  bothCodes: "Those two codes didn't match. Check both and try again.",
  passkey: "That passkey didn't confirm it's you. Try again.",
} as const;

/** The ways to prove it, as `method` in the body of POST /api/auth/reauth. */
export type ReauthMethod = 'passkey' | 'password' | 'email';

/** What GET /api/auth/me says an account can prove itself with. */
export interface ReauthFacts {
  email?: string | null;
  has_password?: number | boolean;
  has_passkey?: number | boolean;
  has_two_factor?: number | boolean;
}

/**
 * The ways this account has, the one to offer first in front: a passkey, then the password. A code
 * by email is for an account with neither, and with an address to mail. Empty for an account with
 * none of them, which proves itself by signing in again.
 */
export function reauthMethods(facts: ReauthFacts): ReauthMethod[] {
  const methods: ReauthMethod[] = [];
  if (facts.has_passkey) methods.push('passkey');
  if (facts.has_password) methods.push('password');
  if (methods.length === 0 && facts.email) methods.push('email');
  return methods;
}
