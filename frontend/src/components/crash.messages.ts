/** The screen that takes the app's place when a part of it did not load or broke. */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  title: select({
    checking: "Part of Token Circles didn't load",
    offline: "You're offline",
    unreachable: "Can't reach Token Circles",
    update: 'Update available',
    hiccup: "Part of Token Circles didn't load",
    broken: 'Something went wrong',
  }),
  body: select({
    checking: 'Checking your connection…',
    offline:
      "Part of Token Circles isn't on this device yet and needs a connection to load. It loads by itself once you're back online.",
    unreachable:
      'Part of the app needs a connection to load, and Token Circles is not answering. Check your connection: it loads by itself once the connection works again.',
    update:
      'A new version came out and part of the app failed to load. Reload to get it. If that does not help, clear the app cache: your data stays.',
    hiccup: 'Reload to try again. If that does not help, clear the app cache: your data stays.',
  }),
  // `what` is the sentence that says what went wrong, or the next one.
  brokenBody:
    '{what} Reload to carry on. If that does not help, clear the app cache: your data stays. Clearing stored data is the last resort, since it erases local accounts and transactions on this device.',
  // The same start, when what went wrong is the connection: clearing anything is no answer to that.
  noConnectionBody: '{what} Reload to carry on.',
  onThisScreen: 'The app hit a problem on this screen.',

  reloadApp: 'Reload app',
  reloading: 'Reloading…',
  waiting: 'Waiting for a connection…',
  waitingNote: "It reloads by itself once you're back online.",
  stuckNote: "Token Circles didn't reload. Close it and open it again.",
  copy: 'Copy details',
  copied: 'Copied',
  notCopied: "Couldn't copy. Select the details below.",
  version: 'Version: {version}',
  report: 'Report on GitHub',
  clearCache: 'Clear cache & reload',
  clearing: 'Clearing…',
  stillStuck: 'Still stuck? These erase local accounts & transactions on this device:',
  clearLocalStorage: 'Clear local storage & reload',
  clearDatabase: 'Clear IndexedDB & reload',
  dismiss: 'Dismiss & continue',

  // The menu's column, when the menu is the part that did not load.
  menu: 'The menu did not load.',
  menuOffline: "You're offline. The menu loads once you're back online.",
} as const

export type CrashMessages = typeof EN
export const CRASH = /* @__PURE__ */ defineCopy('i18n:crash', EN)
