/**
 * What the answers about an entry's key say (clientKey.ts, clientKeyDeleted.ts), where no screen has its
 * own words for them. The entry chunk carries clientKey.ts, and not these: whoever says them reads them here.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  notOne: "This entry's key isn't one Token Circles can use.",
  reused:
    'This entry is in your account already, with other details. Check it there, then drop this one.',
  deleted: "This entry was saved once and deleted since, so it won't be added again.",
} as const;

export type ClientKeyMessages = typeof EN;
export const CLIENT_KEY = /* @__PURE__ */ defineCopy('i18n:client-key', EN);
