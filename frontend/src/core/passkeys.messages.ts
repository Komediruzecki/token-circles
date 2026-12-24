/** Passkeys: adding one, signing in with one, and what can go wrong with either. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Passkeys',
  info: "Sign in with your device's screen lock: no password, nothing to phish, and it counts as two-factor on its own.",
  about: 'About Passkeys',
  add: 'Add a passkey',
  waiting: 'Waiting for the device…',
  added: 'Passkey added. You can sign in with it now.',
  thisDevice: 'This device',
  unnamed: 'Unnamed passkey',
  synced: 'synced',
  onlyHere: 'this device only',
  remove: 'Remove',
  removeSure: 'Remove "{name}"? It will no longer sign you in on that device.',
  notRemoved: 'Could not remove the passkey',
  serverNotReached: 'Could not reach the server',
  // The answer that starts either broke on the way: nothing was made yet.
  notAnswered: "Token Circles didn't finish answering. Try again.",
  setupNotStarted: 'Could not start passkey setup',
  setupCancelled: 'Passkey setup was cancelled',
  notCreated: 'This device could not create a passkey',
  signInNotStarted: 'Could not start passkey sign-in',
  notAsked: "Couldn't ask for your passkey. Try again.",
  promptClosed: 'The passkey prompt was closed',
  noneUsed:
    "No passkey was used. If yours is saved for a different site or device, it can't be used here. Try another way to sign in.",
  noneReturned: 'The browser returned no passkey',
  notUsable: 'This device could not use a passkey',
  notVerified: 'That passkey could not be verified',
} as const

export type PasskeysMessages = typeof EN
export const PASSKEYS = /* @__PURE__ */ defineCopy('i18n:passkeys', EN)
