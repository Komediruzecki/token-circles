/**
 * What the API answers about signing in, an email address, passkeys, the second step and the account
 * itself (worker/src/routes/). What is wrong in a field of those forms is in signInSchema.messages.ts,
 * and what a proof that did not hold says in reauth.messages.ts.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  // Signing in. Both a wrong address and a wrong password: which one it was is not said.
  wrongPassword: 'Invalid email or password',
  captcha: 'Captcha verification failed. Please try again.',
  signInExpired: 'Sign-in expired. Try again.',
  signInExpiredPassword: 'Sign-in expired. Enter your password again.',
  resetLink: 'This reset link is invalid or has expired',
  // The account's address, and a change of it.
  confirmEmail: 'Confirm your email address to use this account. Open the link we emailed you.',
  emailInUse: 'That email is already in use',
  emailNeeded: 'A valid email is required',
  linkNotSent: "We couldn't send the link. Try again in a moment.",
  noEmail: 'This account has no email address',
  noChangeWaiting: 'No email change is waiting to be confirmed',
  // Passkeys.
  passkeyLimit: 'Passkey limit reached. Remove one you no longer use first.',
  passkeyExpired: 'Registration expired. Try again.',
  passkeyNotVerified: 'That passkey could not be verified',
  passkeyKnown: 'That passkey is already registered',
  passkeyUnknown: 'That passkey is not registered here',
  // The question before something large.
  noPasskey: 'This account has no passkey.',
  noEmailCode: 'Use your password or your passkey for this account.',
  // The second step.
  twoStepsOn: 'Two-factor authentication is already enabled',
  twoStepsOff: 'Two-factor authentication is not enabled',
  noTwoStepSetup: 'No 2FA setup in progress',
  // Deleting the account, and what is kept with it.
  deleteWord: 'Confirmation does not match. Type your account email or "delete".',
  // A write that found the account changed since the check (signed out everywhere, or an address
  // confirmed), or that could not be made.
  tryAgain: 'Please try again.',
} as const;

export type AccountAnswers = typeof EN;
export const ACCOUNT_ANSWERS = /* @__PURE__ */ defineCopy('i18n:account-answers', EN);
