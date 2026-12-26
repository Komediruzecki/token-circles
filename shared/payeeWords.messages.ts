/** Why words can't tell a bill's payments apart, at the bill's payee words (payeeWords.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  holder: "These words are on too many of this profile's entries to tell this bill apart.",
  transfers: 'These words are on transfers between accounts, not on payments to a payee.',
  transfer: 'Payee words are never taken from a transfer between accounts.',
} as const;

export type PayeeWordsMessages = typeof EN;
export const PAYEE_WORDS_MESSAGES = /* @__PURE__ */ defineCopy('i18n:payee-words', EN);
