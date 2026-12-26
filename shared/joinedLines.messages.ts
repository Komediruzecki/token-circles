/** Why the lines of a joined transaction can't be separated (joinedLines.ts). {id} is its number. */
import { defineCopy } from './i18n/copy';

const EN = {
  notFound: 'Transaction {id} not found.',
  notJoined: 'Transaction {id} holds no line to separate.',
  unreadable:
    'The line on transaction {id} no longer reads as a row with the rules of today, so it cannot be separated.',
} as const;

export type SeparateMessages = typeof EN;
export const SEPARATE_MESSAGES = /* @__PURE__ */ defineCopy('i18n:joined-lines', EN);
