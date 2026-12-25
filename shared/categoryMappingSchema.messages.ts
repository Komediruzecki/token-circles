/**
 * Why a mapping of a text to a category is refused, in both runtimes (categoryMappingSchema.ts).
 */
import { defineCopy } from './i18n/copy';

const EN = {
  pattern: 'Give the text to match, like "netflix".',
  category: 'Choose a category from the list.',
  confidence: 'Use a confidence above 0 and up to 1, like 0.9.',
  mappings:
    'Send the transactions to file as a list, like [{"transaction_id": 12, "category_id": 3}].',
  transaction: 'Name the transaction by its id, like 12.',
  patternText: 'Send the pattern as text, like "netflix", or leave it out.',
  transactionIds: 'Send the transactions as a list of ids, like [12, 13], or leave it out.',
  description: 'Send the description as text, or leave it out.',
} as const;

export type CategoryMappingMessages = typeof EN;
export const CATEGORY_MAPPING_MESSAGES = /* @__PURE__ */ defineCopy('i18n:category-mapping', EN);
