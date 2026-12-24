/** Why a request failed or a part of the app did not load, and what to do about it. */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  // A request that was refused or failed, where the answer brought no words of its own.
  signedOut: 'Your session has ended. Sign in again to carry on.',
  noAccess: "You don't have access to that.",
  gone: "That isn't there anymore. It may have been deleted.",
  changed: 'That changed somewhere else. Reload to see the latest, then try again.',
  tooLarge: "That's too large to send.",
  tooMany: "That's a lot of requests in a row. Wait a moment and try again.",
  notAnswering: "Token Circles isn't answering right now. Try again in a moment.",
  // The same words as the server's own for a failure nobody foresaw (shared/genericError.ts).
  onOurSide: 'Something went wrong on our side. Try again in a moment.',
  didNotWork: "That didn't work. Try again.",

  // A request that got no answer.
  offline: "You're offline. Reconnect and try again.",
  unreachable: "Couldn't reach Token Circles. Check your connection and try again.",
  tooLong: 'Token Circles took too long to answer. Try again.',
  unconfirmed:
    "Token Circles hasn't confirmed this change. It may still go through, so check before you try it again.",
  unconfirmedOnce:
    "Token Circles hasn't confirmed this. Try again without changing anything: it counts only once.",

  // A change whose answer came after the app had stopped waiting for it.
  lateSaved: "A change Token Circles hadn't confirmed went through.",
  lateSavedMaybeTwice:
    "A change Token Circles hadn't confirmed went through. If you made it again, check for a copy.",
  lateRefused:
    "A change Token Circles hadn't confirmed didn't save. Make it again if you still want it.",
  countedOnce: 'The first one had already been saved, so this counted once.',
  answersAgain: 'Token Circles is answering again. Reload to load your account.',

  // In the place of a page or a card that did not load.
  loadTooLong: 'This took too long to load. Try again.',
  loadTooManySeconds: plural({
    one: 'Too many requests just now. Try again in {n} second.',
    other: 'Too many requests just now. Try again in {n} seconds.',
  }),
  // From a minute and a half on, so never one.
  loadTooManyMinutes: plural({
    other: 'Too many requests just now. Try again in about {n} minutes.',
  }),
  loadSignedOut: 'Your session has ended. Sign in again to see this.',
  loadNoAccess: "You don't have access to this.",
  loadNotFound: "This isn't available.",
  loadFailed: "This didn't load. Try again in a moment.",
  loadUnreadable: "The answer for this couldn't be read. Try again.",
  loadBroke: 'Something went wrong showing this. Try again.',

  // After a line that says what did not load: "Your budgets for March didn't load."
  thenInAMoment: 'Try again in a moment.',
  thenTooLong: 'It took too long. Try again.',
  thenUnreadable: "The answer couldn't be read. Try again.",
  thenAgain: 'Try again.',

  // A card's own line, for a reason that says nothing a person can act on.
  card: "Couldn't load this. Try again.",

  pageTitle: "This page didn't load",
  openDashboard: 'Open the Dashboard',
  details: 'Details',
  hideDetails: 'Hide details',
} as const

export type FailureMessages = typeof EN
export const FAILURE = /* @__PURE__ */ defineCopy('i18n:failures', EN)
