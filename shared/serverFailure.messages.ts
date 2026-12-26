/**
 * What a request says that failed on the server's side: the Worker's answer (worker/src/error-response.ts),
 * the local-first router's, and the page's own for an answer that brought no words.
 *
 * The error itself goes to the Worker's logs or the browser's console: its text names tables, columns
 * and code, and the person reading it in a toast cannot act on any of it.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  // A request that failed in a way nobody wrote words for.
  onOurSide: 'Something went wrong on our side. Try again in a moment.',
  // The database was briefly locked, by a backup for one.
  busy: 'Service temporarily unavailable, please retry shortly.',
} as const;

export type ServerFailureMessages = typeof EN;
export const SERVER_FAILURE = /* @__PURE__ */ defineCopy('i18n:server-failure', EN);
