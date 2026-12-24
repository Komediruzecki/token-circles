/** What the sign-in, password and support forms say about a field (signInSchema.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  email: 'Enter your email address.',
  emailFormat: 'Enter an email address like name@example.com.',
  password: 'Enter your password.',
  // PASSWORD_MIN_LENGTH.
  newPassword: 'Use at least 8 characters for your password.',
  confirmPassword: 'Type the same password in both fields.',
  emailCode: 'Enter the 6-digit code from the email.',
  emailCodeRefused: "That code didn't work. Check the newest email, or send a new code.",
  appCode: 'Enter the 6-digit code from your authenticator app.',
  appCodeRefused: "That code didn't match. Check your authenticator app and try again.",
  recoveryCode: 'Enter one of your recovery codes.',
  secondFactor: 'Enter a code from your authenticator app, or a recovery code.',
  secondFactorRefused: "That code didn't match. Check it and try again.",
  // SUPPORT_MESSAGE_MIN_LENGTH and SUPPORT_MESSAGE_MAX_LENGTH.
  supportMessage: 'Tell us what you need, in at least 5 characters.',
  supportMessageLength: 'Keep the message to 5,000 characters or fewer.',
} as const;

export type SignInSchemaMessages = typeof EN;

/** A form shows each under its field; a summary joins them. */
export const SIGN_IN_MESSAGES = /* @__PURE__ */ defineCopy('i18n:sign-in-checks', EN);
