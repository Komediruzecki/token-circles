/** Signing in: the screen, its form, and the steps after it. */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  // The line under the name, for each form and step.
  subtitle: select({
    login: 'Sign in to access your finances.',
    register: 'Create your account.',
    forgot: 'Reset your password.',
    confirm: 'Send the confirm link again.',
    inbox: 'Check your inbox.',
    finish: 'Finish signing up.',
    twofa: 'Two-factor authentication',
    'email-code': 'Sign in by email',
  }),

  google: 'Continue with Google',
  orEmail: 'or use email',
  email: 'Email address',
  password: 'Password',
  forgotPassword: 'Forgot password?',
  signIn: 'Sign in',
  signingIn: 'Signing in…',
  createAccount: 'Create account',
  creatingAccount: 'Creating your account…',
  sendResetLink: 'Send reset link',
  sendLinkAgain: 'Send the link again',
  sending: 'Sending…',
  checking: 'Checking…',
  emailMeACode: 'Email me a code',
  usePasskey: 'Use a passkey',
  backToSignIn: 'Back to sign in',
  // Under the form, the way to the other one: {link} is its button.
  otherForm: select({
    login: "Don't have an account? {link}",
    register: 'Already have an account? {link}',
  }),
  createOne: 'Create one',
  withoutAccount: 'Continue with no account',

  // What the form says.
  resetLinkSent:
    'If an account exists for that email, a reset link is on its way. Check your inbox.',
  confirmBySigningIn: 'Sign in to confirm your address.',
  changeBySigningIn: 'Sign in to finish changing your address.',
  // {where} says where the link signs in (shared/confirmLinkSignIn.ts).
  refused:
    "That email and password don't match, or the email isn't confirmed yet. Just signed up? {where}",

  // Check your inbox. {where} as above. The full stop is part of {email} (CheckInbox.tsx), so that no
  // line begins with it: the address ends its sentence in every language.
  linkSent: 'We sent a link to {email} {where}',
  linkSentAgain:
    'If {email} still needs confirming, a fresh link is on its way. Only the newest link works.',
  noMail: 'No mail after a few minutes? Check spam, or send the link again.',

  // A code by email.
  emailCodeLead: "No password needed. We'll email you a 6-digit code that signs you in.",
  // LOGIN_CODE_TTL_MINUTES (worker/src/login-codes.ts).
  emailCodeSent:
    'If {email} has an account, a 6-digit code is on its way. Enter it below. It expires in 10 minutes.',
  codeFromEmail: 'Code from the email',
  nothingArrived: 'Nothing arrived? {again}',
  sendAnother: 'Send another',

  // The second factor.
  appCodeLead: 'Enter the 6-digit code from your authenticator app.',
  recoveryCodeLead:
    'Enter one of the recovery codes you saved when enabling two-factor authentication. Each works once.',
  appCode: 'Authentication code',
  recoveryCode: 'Recovery code',
  verify: 'Verify',
  useAppCode: 'Use an authenticator code instead',
  useRecoveryCode: 'Lost your device? Use a recovery code',

  // Finishing a sign-up whose confirm link was opened here.
  checkingLink: 'Checking the link…',
  finishLead:
    'This link is for {email}. Enter that address and its password to confirm it and sign in.',
  confirmAndSignIn: 'Confirm and sign in',
  finishRefused: "That email and password don't match. Try again, or reset your password.",
  finishGone:
    "This link can't finish here anymore. Open the newest link in your email, or send a fresh one.",
  forgotYourPassword: 'Forgot your password?',
  notYourSignUp: 'Not your sign-up? Close this page and nothing changes.',
} as const

export type SignInMessages = typeof EN
export const SIGN_IN = /* @__PURE__ */ defineCopy('i18n:sign-in', EN)
