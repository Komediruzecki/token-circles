/**
 * The summary of a refusal that names no field at all (refusal.ts).
 */
import { defineCopy } from './i18n/copy';

const EN = {
  details: 'Some details need another look. Check them and try again.',
} as const;

export type RefusalMessages = typeof EN;
export const REFUSAL = /* @__PURE__ */ defineCopy('i18n:refusal', EN);
