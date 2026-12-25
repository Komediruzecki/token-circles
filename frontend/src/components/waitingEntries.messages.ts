/** Entries added without a connection, or refused, that wait on this device (WaitingEntriesDialog.tsx, waitingEntryStatus.ts). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Entries waiting',
  none: 'Nothing is waiting. Every entry is in your account.',
  lead: 'They go to your account once Token Circles answers, oldest first.',
  leadRefused:
    "Fix or drop the ones Token Circles didn't take. The rest go to your account once it answers, oldest first.",
  fix: 'Fix',
  drop: 'Drop',

  // What the line under an entry says. {why} is a sentence of its own.
  notThere: "Can't save it there: {why}",
  notSaved: 'Not saved: {why}',
  toBeSent: 'Waiting to be sent',
  forConnection: 'Waiting for a connection',
  // In the place of a profile's name.
  profileGone: 'A profile you no longer have',

  // Asked before one is dropped.
  dropTitle: 'Drop this entry?',
  dropQuestion: 'It never reached your account, so dropping it deletes it for good.',
  dropIt: 'Drop entry',
  keepIt: 'Keep it',

  // Its profile can't take it any more. {profile} is that one's name, {here} the open one's.
  cannotTake: "{profile} can't take this entry any more.",
  cannotTakeUnknown: "The profile it was made in can't take this entry any more.",
  saveHere: 'Save it in {here} instead? You pick its category and account there.',
  saveElsewhere: 'Save it in another profile?',
  fixIn: 'Fix it in {here}',
  keepWaiting: 'Keep it waiting',
  openAnother: 'Open a profile you can add entries to, then fix this one there.',
} as const

export type WaitingEntriesMessages = typeof EN
export const WAITING = /* @__PURE__ */ defineCopy('i18n:waiting-entries', EN)
