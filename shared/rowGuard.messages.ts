/** Why a write planned from stored rows was not done (rowGuard.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  changed: 'These rows were changed on another device. Reload and try again.',
} as const;

export type RowGuardMessages = typeof EN;
export const ROW_GUARD_MESSAGES = /* @__PURE__ */ defineCopy('i18n:row-guard', EN);
