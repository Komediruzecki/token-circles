/**
 * What a write of the account's state is refused with (accountState.ts). The app never sends a refused
 * value, so these are for an API client: the JSON in them stays as it is in every language.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  body: 'Send the fields as an object, like {"step": "import"}.',
  onboarding: 'Send a step, an outcome, or both.',
  step: 'Use one of the setup steps: {steps}.',
  outcome: 'Use {completed} or {skipped}.',
  seen: 'Send the tours seen as a list of tour ids, like ["dashboard", "import"].',
  reset: 'Send reset as true to replace the list, or leave it out to add to it.',
  hidden: 'Send hidden as true or false.',
  theme: 'Use one of the themes: {themes}.',
  view: 'Use one of the badge views: {views}.',
  value: 'Keep the value under {size} bytes.',
  unreadable:
    'What is stored here was written by another version of the app and cannot be read by this one, so it is left as it is.',
} as const;

export type AccountStateMessages = typeof EN;
export const USER_STATE_MESSAGES = /* @__PURE__ */ defineCopy('i18n:account-state', EN);
