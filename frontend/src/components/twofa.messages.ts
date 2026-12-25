/** Settings, Account: the second step of signing in, turning it on and off, and its recovery codes. */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  title: 'Two-factor authentication',
  info: 'Sign-in asks for a 6-digit code from an authenticator app (Aegis, Google Authenticator, 1Password) on top of your password.',
  about: 'About Two-factor authentication',
  on: 'Enabled',
  enable: 'Enable two-factor authentication',
  notStarted: 'Could not start 2FA setup',
  notStartedTryAgain: "Couldn't start 2FA setup. Try again.",
  networkProblem: 'Network problem. Try again.',
  scan: '1. Scan this with your authenticator app:',
  orEnterKey: 'On this device, {link}, or enter this key manually:',
  openDirectly: 'open it directly',
  enterCode: '2. Enter the 6-digit code the app shows:',
  turnOn: 'Turn on',
  turningOn: 'Turning on…',
  saveCodes:
    'Two-factor authentication is on. Save these recovery codes somewhere safe. Each signs you in once if you lose the authenticator, and {warning}.',
  notShownAgain: 'they will not be shown again',
  // On, but its answer, and so its recovery codes, never arrived whole.
  codesLost:
    "Two-factor sign-in is on, but Token Circles didn't send your recovery codes back. Turn it off and on again to get a new set.",
  copyCodes: 'Copy codes',
  codesCopied: 'Recovery codes copied',
  codesNotCopied: "Couldn't copy them. Select and copy them by hand.",
  downloadCodes: 'Download codes',
  // The head of the file they are saved in, over the codes.
  codesFile: 'Token Circles recovery codes\nEach code signs you in once.',
  savedThem: 'I saved them',
  codesLeft: plural({
    one: 'Signing in asks for an authenticator code. {n} recovery code remains.',
    other: 'Signing in asks for an authenticator code. {n} recovery codes remain.',
  }),
  noCodesLeft:
    'No recovery codes left. If you lose the authenticator now, this account cannot be recovered. Turn two-factor off and on again to get a fresh set while you still can.',
  codesLow:
    'Recovery codes are running low. Disable and re-enable two-factor to get a fresh set before they run out.',
  disable: 'Disable…',
  turnOffSure: 'Turn off two-factor authentication?',
  turnOffMeans: 'Signing in will no longer ask for a code, and your recovery codes stop working.',
  turnOff: 'Turn off',
  turnedOff: 'Two-factor authentication disabled',
  notTurnedOff: "Couldn't turn two-factor authentication off. Try again.",
} as const

export type TwofaMessages = typeof EN
export const TWOFA = /* @__PURE__ */ defineCopy('i18n:twofa', EN)
