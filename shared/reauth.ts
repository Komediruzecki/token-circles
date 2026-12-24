/**
 * Asking again who someone is before their account changes: what a request that needs a fresh
 * proof is answered without one, and the code for a proof that did not hold. The Worker decides
 * (worker/src/reauth.ts); the app reads the code and opens its dialog (frontend core/reauth.ts).
 *
 * Local-first has no account and no session, so nothing there ever answers this.
 */
import { REAUTH_WORDS } from './reauth.messages';

export { REAUTH_WORDS };

/** How long a proof counts, in minutes. A sign-in is one. */
export const REAUTH_MINUTES = 10;

/** What the app reads in REAUTH_REQUIRED. */
export const REAUTH_REQUIRED_CODE = 'REAUTH_REQUIRED';

/**
 * The answer, with 403, to a request that needs a proof this session has not made in the last
 * REAUTH_MINUTES. `error` is for an app from before the code, which shows the sentence. It is true
 * there: signing in again is a proof.
 */
export const REAUTH_REQUIRED = {
  get error() {
    return REAUTH_WORDS.required;
  },
  code: REAUTH_REQUIRED_CODE,
} as const;

/** The `code` of the answer, with 403, to a proof that did not hold. */
export const REAUTH_REFUSED = 'REAUTH_REFUSED';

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
