/** Where and when the emailed confirm link signs in (confirmLinkSignIn.ts). */
import { defineCopy, plural } from './i18n/copy.ts';

const EN = {
  // How long the link signs in by itself, in "within {time}" below.
  hours: plural({ one: 'an hour', other: '{n} hours' }),
  minutes: plural({ one: 'a minute', other: '{n} minutes' }),

  // After a sentence that has named the link.
  openIt:
    "Open it within {time} in the browser you signed up in and you're signed in. Later, or anywhere else, it asks you to sign in first.",
  openItAnywhere: 'Open it, then sign in where it opens.',

  // On a screen that has not named it yet.
  openTheLink:
    "Open the link we emailed you within {time} in the browser you signed up in and you're signed in. Later, or anywhere else, it asks you to sign in first.",
  openTheLinkAnywhere: 'Open the link we emailed you, then sign in where it opens.',

  // To someone who never signed up: the link signs its browser in, or it does nothing by itself.
  notYours: "Didn't sign up for {brand}? Don't open the link.",
  notYoursIgnore: "Didn't sign up for {brand}? Ignore this mail.",
} as const;

export type ConfirmLinkMessages = typeof EN;
export const CONFIRM_LINK = /* @__PURE__ */ defineCopy('i18n:confirm-link', EN);
