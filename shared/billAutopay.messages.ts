/** Why an answer to one of autopay's questions isn't taken (billAutopay.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  badAnswer: 'Say which date, and whether to add its payment.',
  /** Answered already, on another device for one. */
  settled: 'That date is settled already.',
} as const;

export type AutopayMessages = typeof EN;
export const AUTOPAY_MESSAGES = /* @__PURE__ */ defineCopy('i18n:bill-autopay', EN);
