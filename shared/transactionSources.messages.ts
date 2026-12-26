/** What the Import page calls the records of deleted rows, and why one is not restored (transactionSources.ts). */
import { defineCopy, plural } from './i18n/copy';

const EN = {
  // The heading of the list, where Import again lets a row back in. Every message that points to it
  // uses this name.
  list: 'Deleted rows your imports skip',

  // A restore that is refused. The app sends only what it lists, so these are for an API client.
  howMany: plural({ other: 'Name between 1 and {n} sources to restore.' }),
  id: 'A source id is a positive whole number.',
  body: 'Send { "ids": [...] } to restore some deleted sources, or { "all": true } to restore every one.',
  notFound: 'This profile has no source {id}.',
  notDeleted: 'Source {id} still has its transaction, so there is nothing to restore.',
} as const;

export type DeletedRowsMessages = typeof EN;
export const DELETED_ROWS = /* @__PURE__ */ defineCopy('i18n:deleted-rows', EN);
