/**
 * What is said about entries that wait on this device: when one starts to wait, when they are in,
 * refused or taken back, and before a sign-out (entryQueueWrites.ts, entrySender.ts).
 */
import { defineCopy, plural, select } from '../../../shared/i18n/copy'

const EN = {
  /**
   * An add that waits, by why: the device is offline; it got no answer while the device says it is
   * online ("No connection" would not be true on one that is only slow); or Token Circles answered
   * with an error of its own ("isn't answering" would not be true of a 500).
   */
  waits: select({
    connection:
      "No connection, so this entry waits on this device. It's added to your account once you're back online.",
    'no-answer':
      "Token Circles hasn't answered yet, so this entry waits on this device. It's added to your account once it does.",
    server:
      "Token Circles can't take this entry right now, so it waits on this device. It's added to your account once it can.",
  }),
  undo: 'Undo',
  /** What Undo says once the entry is gone, and when it could not be taken out. */
  undone: 'Entry removed.',
  notUndone: "Couldn't remove the entry. Find it on Transactions.",

  sent: plural({
    one: 'The entry that was waiting is in your account now.',
    other: 'The {n} entries that were waiting are in your account now.',
  }),
  refused: plural({
    one: "An entry that was waiting wasn't saved. Review it to fix it or drop it.",
    other: "{n} entries that were waiting weren't saved. Review them to fix them or drop them.",
  }),
  /** One refused right after Add was pressed. */
  refusedAtOnce: "That entry wasn't saved. Review it to fix it or drop it.",
  review: 'Review',
  /** The reason kept for a refusal that gave none. */
  noReason: "Token Circles didn't take this entry.",
  deleted: plural({
    one: "An entry that was waiting had already been saved, then deleted, maybe on another device. It won't be added again.",
    other:
      "{n} entries that were waiting had already been saved, then deleted, maybe on another device. They won't be added again.",
  }),

  // Asked before a sign-out with entries here.
  signOutTitle: 'Sign out with entries waiting?',
  notThereYet: plural({
    one: "{n} entry hasn't reached your account yet.",
    other: "{n} entries haven't reached your account yet.",
  }),
  theyStay: 'Signed out, they stay on this device and go the next time you sign in here.',
  signOut: 'Sign out',
  dropAndSignOut: plural({ one: 'Drop it and sign out', other: 'Drop them and sign out' }),
  staySignedIn: 'Stay signed in',
} as const

export type EntryQueueMessages = typeof EN
export const ENTRY_QUEUE = /* @__PURE__ */ defineCopy('i18n:entryQueue', EN)
