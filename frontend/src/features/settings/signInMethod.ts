/**
 * How the account signs in, as Settings, Account says it, from what /api/auth/me answers.
 *
 * `auth_provider` alone is not enough: linking Google to an account that has a password sets it to
 * 'google' and keeps the password, and the password sign-in reads only the password. So the Worker
 * also answers `has_password`. A Worker from before it sends none: then a Google account counts as
 * having none, as it did.
 */
import { ACCOUNT } from './account.messages'

export interface SignInFacts {
  auth_provider?: string
  has_password?: number | boolean
}

export interface SignInMethod {
  /** "Email and password", "Google", or "Google or password". */
  words: string
  /** Whether a password signs in: what the reset link sets, a new one or a first one. */
  hasPassword: boolean
}

/** The method, or null until /api/auth/me has answered. */
export function signInMethod(facts: SignInFacts | null | undefined): SignInMethod | null {
  if (facts === null || facts === undefined) return null
  const google = facts.auth_provider === 'google'
  const hasPassword = facts.has_password === undefined ? !google : Boolean(facts.has_password)
  const words = google
    ? hasPassword
      ? ACCOUNT.googleOrPassword
      : 'Google'
    : ACCOUNT.emailAndPassword
  return { words, hasPassword }
}
