/** What a proof of who someone is says when it is missing or did not hold (reauth.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  // For an app from before the question, and for an account with nothing to prove itself with.
  required: 'Sign in again to do this.',
  // With two things to get right (a password and a code) they name both and never say which one was
  // wrong.
  password: "That password didn't match. Check it and try again.",
  passwordAndCode: "That password and code didn't match. Check both and try again.",
  bothCodes: "Those two codes didn't match. Check both and try again.",
  passkey: "That passkey didn't confirm it's you. Try again.",
} as const;

export type ReauthWords = typeof EN;
export const REAUTH_WORDS = /* @__PURE__ */ defineCopy('i18n:reauth-refusals', EN);
