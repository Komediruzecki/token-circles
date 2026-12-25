/** What the Import page calls the records of deleted rows (transactionSources.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  // The heading of the list, where Import again lets a row back in. Every message that points to it
  // uses this name.
  list: 'Deleted rows your imports skip',
} as const;

export type DeletedRowsMessages = typeof EN;
export const DELETED_ROWS = /* @__PURE__ */ defineCopy('i18n:deleted-rows', EN);
