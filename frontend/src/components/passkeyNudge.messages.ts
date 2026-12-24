/** The offer of a passkey after signing in without one. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Sign in faster next time',
  offer: 'This device supports passkeys. Add one and your screen lock signs you in, no password.',
  add: 'Add passkey',
  waiting: 'Waiting…',
  notNow: 'Not now',
  added: 'Passkey added. Your next sign-in is one tap.',
  thisDevice: 'This device',
  notLoaded: "Couldn't load passkeys. Reload Token Circles, then try again.",
  needsConnection: "Adding a passkey needs a connection. Try again once you're back online.",
} as const

export type PasskeyNudgeMessages = typeof EN
export const PASSKEY_NUDGE = /* @__PURE__ */ defineCopy('i18n:passkey-nudge', EN)
