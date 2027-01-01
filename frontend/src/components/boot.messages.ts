/** The boot screen: what start-up waits for, and why it did not finish. */
import { defineCopy, plural, select } from '../../../shared/i18n/copy'

const EN = {
  loading: 'Loading',
  preparing: 'Preparing your orbit…',
  stillLoading: 'Still loading. {waiting}',
  // What it waits for, after "Still loading." An upgrade is said at once, by itself.
  waiting: select({
    session: 'Checking your sign-in with Token Circles.',
    profiles: 'Loading your profiles from Token Circles.',
    device: 'Opening the data saved on this device.',
    // A device that had none: its database is made, and the example data put in.
    new: 'Setting up Token Circles on this device.',
    upgrading:
      'Updating the data on this device for the new version. Keep Token Circles open: it finishes by itself.',
    // A part of the app itself, once it is open.
    part: 'Loading part of Token Circles.',
    unknown: 'This is taking longer than usual.',
  }),
  part: 'Loading…',
  pageStill: 'Still loading this page.',

  title: select({
    timeout: 'Token Circles is taking too long',
    unreachable: "Can't reach Token Circles",
    server: 'Token Circles hit a problem',
    'rate-limited': 'Too many requests',
    storage: "Can't open your data on this device",
    other: "Token Circles didn't load",
  }),
  why: select({
    timeout: "No answer in time. That's usually a slow or patchy connection. Try again.",
    unreachable:
      "This device says it's online, but Token Circles isn't answering. Try again, or try another network.",
    server: 'Something failed on the server, not on this device. Try again in a minute.',
  }),
  tryingAgain: 'Trying again…',
  tryingAgainIn: plural({
    one: 'Token Circles asked to wait. Trying again in {n} second.',
    other: 'Token Circles asked to wait. Trying again in {n} seconds.',
  }),
  // The same for a screen reader, said once.
  triesAgainIn: plural({
    one: 'Token Circles asked to wait. It tries again by itself in {n} second.',
    other: 'Token Circles asked to wait. It tries again by itself in {n} seconds.',
  }),
  openAnyway: 'Open anyway',
  signOut: 'Sign out',

  // Another tab took this tab's data away.
  released: select({
    reset: 'Your data was reset in another tab',
    upgrade: 'A newer Token Circles is open in another tab',
  }),
  releasedWhat: 'Reload this tab to keep working with your data.',
} as const

export type BootMessages = typeof EN
export const BOOT = /* @__PURE__ */ defineCopy('i18n:boot', EN)
