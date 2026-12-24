/** Settings, Account: the devices the account is signed in on. */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  title: 'Signed in on',
  loading: 'Loading devices...',
  notLoaded: 'Could not load your devices.',
  none: 'No devices to show yet. This list fills in as you sign in.',
  thisDevice: 'This device',
  google: 'Google account',
  emailCode: 'Email code',
  passkey: 'Passkey',
  lastActive: 'last active {when}',
  justNow: 'just now',
  minutesAgo: plural({ one: '{n} minute ago', other: '{n} minutes ago' }),
  hoursAgo: plural({ one: '{n} hour ago', other: '{n} hours ago' }),
  daysAgo: plural({ one: '{n} day ago', other: '{n} days ago' }),
  unknown: 'unknown',
  endHere:
    'Sign out of this device? You will need to sign in again here. Your other devices stay signed in.',
  endThere: 'Sign out of {device}? That device will need to sign in again. Nothing else changes.',
  signOut: 'Sign out',
  signingOut: 'Signing out...',
  signedOut: 'Signed out of {device}',
  notSignedOut: 'Could not sign out that device',
  signOutAll: 'Sign out on all devices',
  signOutAllInfo: 'Use it if you have lost a device or think someone else has your password.',
  aboutSignOutAll: 'About Sign out on all devices',
  signOutAllNote: 'Ends every signed-in session, including this one.',
  signOutAllSure:
    'Sign out on all devices? Every phone, tablet and computer signed into this account will need to sign in again, including this one.',
  signOutEverywhere: 'Sign out everywhere',
  notSignedOutEverywhere: 'Could not sign out everywhere',
} as const

export type DevicesMessages = typeof EN
export const DEVICES = /* @__PURE__ */ defineCopy('i18n:signed-in-devices', EN)
