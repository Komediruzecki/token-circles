/**
 * What is answered to somebody who sends too often, and to a save that was sent already (once.ts).
 */
import { defineCopy, plural } from './i18n/copy';

const EN = {
  tooManySeconds: plural({
    one: 'Too many attempts. Please try again in {n} second.',
    other: 'Too many attempts. Please try again in {n} seconds.',
  }),
  // More than a minute and a half, so two of them or more.
  tooManyMinutes: plural({
    other: 'Too many attempts. Please try again in about {n} minutes.',
  }),

  saving: 'Token Circles is still saving this. Try again in a moment: it counts only once.',
  cannotTell:
    "Token Circles can't tell whether this was saved. Check whether it's there before you try again.",
  otherUse: 'This key was already used for something else.',
} as const;

export type SendingMessages = typeof EN;
export const SENDING = /* @__PURE__ */ defineCopy('i18n:sending', EN);
