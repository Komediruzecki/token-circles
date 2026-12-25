/**
 * Why a remembered word or payee is refused, or what an import was taught, in both runtimes
 * (rememberedSchema.ts).
 */
import { defineCopy } from './i18n/copy';

const EN = {
  word: 'Type a word from the payee’s name, like “bakery”.',
  payee: 'Name the payee, as its rows write it.',
  match: 'Say whether to remember a word or a payee.',
  category: 'Choose a category from the list.',
  direction: 'Choose money out or money in.',
  action: 'Choose a category, or Ask me for a payee.',
  askWord: 'Ask me is for a payee. A word always names a category.',
  edit: 'Send a category, Ask me or Use again.',
  stopped: 'Send the stop as it was listed, or leave it out.',
  teach: 'Send what the import answered, as it answered it.',
} as const;

export type RememberedSchemaMessages = typeof EN;
export const REMEMBERED_MESSAGES = /* @__PURE__ */ defineCopy('i18n:remembered-schema', EN);
