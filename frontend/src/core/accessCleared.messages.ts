/**
 * What signing in or a reset removed when it confirmed the account's address (accessClearedNotice.ts):
 * for each step one sentence per kind of thing that went, then what to do next.
 */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  // {names} is a list of these: "passkeys and API tokens".
  names: select({
    password: 'password',
    passkeys: 'passkeys',
    'api-tokens': 'API tokens',
  }),

  google: select({
    password: 'Signing in with Google confirmed your email, so your password no longer works.',
    names: 'Signing in with Google confirmed your email, so your {names} no longer work.',
    twoFactor: 'Signing in with Google confirmed your email, so two-factor authentication is off.',
    passwordAndTwoFactor:
      'Signing in with Google confirmed your email, so your password no longer works, and two-factor authentication is off.',
    namesAndTwoFactor:
      'Signing in with Google confirmed your email, so your {names} no longer work, and two-factor authentication is off.',
  }),
  'email-code': select({
    password:
      'Signing in with an emailed code confirmed your email, so your password no longer works.',
    names: 'Signing in with an emailed code confirmed your email, so your {names} no longer work.',
    twoFactor:
      'Signing in with an emailed code confirmed your email, so two-factor authentication is off.',
    passwordAndTwoFactor:
      'Signing in with an emailed code confirmed your email, so your password no longer works, and two-factor authentication is off.',
    namesAndTwoFactor:
      'Signing in with an emailed code confirmed your email, so your {names} no longer work, and two-factor authentication is off.',
  }),
  // It has just set the password, so it never names one.
  reset: select({
    names: 'Resetting your password confirmed your email, so your {names} no longer work.',
    twoFactor: 'Resetting your password confirmed your email, so two-factor authentication is off.',
    namesAndTwoFactor:
      'Resetting your password confirmed your email, so your {names} no longer work, and two-factor authentication is off.',
  }),

  // "it" is two-factor authentication, alone; "them" anything else.
  next: select({
    it: 'Set it up again in Settings.',
    them: 'Set them up again in Settings.',
    // On the sign-in screen.
    signInIt: 'Sign in, then set it up again in Settings.',
    signInThem: 'Sign in, then set them up again in Settings.',
    // The password alone, or among others.
    password: 'To set a new one, sign out and choose Forgot password.',
    passwordToo: 'To set a new password, sign out and choose Forgot password.',
  }),
} as const

export type AccessClearedMessages = typeof EN
export const CLEARED = /* @__PURE__ */ defineCopy('i18n:access-cleared', EN)
