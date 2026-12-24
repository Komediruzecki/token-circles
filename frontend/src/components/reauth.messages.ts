/** "Is it you?": what the app asks before an account changes. */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  title: 'Is it you?',
  // REAUTH_MINUTES (shared/reauth.ts).
  why: 'Token Circles asks before your account changes. One answer lasts 10 minutes.',
  aboutWhy: 'About Is it you?',

  usePasskey: 'Use your passkey',
  waitingForDevice: 'Waiting for your device…',
  // What else this account can do.
  passkeyNotUsed: select({
    password: 'No passkey was used. Try again, or use your password.',
    none: 'No passkey was used. Try again, or sign out and in again.',
  }),
  usePassword: 'Use your password',

  password: 'Password',
  secondFactor: 'Authenticator or recovery code',
  confirm: 'Confirm',
  checking: 'Checking…',

  emailMeACode: 'Email me a code',
  sending: 'Sending…',
  codeSent: 'We sent a code to {email}.',
  newCodeSent: 'We sent a new code to {email}.',
  codeFromEmail: 'Code from the email',
  sendNewCode: 'Send a new code',
} as const

export type ReauthMessages = typeof EN
export const REAUTH = /* @__PURE__ */ defineCopy('i18n:reauth', EN)
