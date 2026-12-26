/**
 * What a profile that is shared, or no longer is, keeps somebody from (householdAccess.ts). The Worker
 * refuses with these, and the app says the same where it keeps a change from being made. "View only",
 * "View and edit" and "Totals only" are the three ways to share a profile, as its card names them.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  summaryOnly:
    'Summary-only household profiles only expose aggregate totals and charts, not individual records',
  viewOnly: 'This profile is shared with you as View only. Ask its owner for View and edit.',
  totalsOnly: 'This profile is shared with you as Totals only. Ask its owner for View and edit.',
  profileGone: 'This profile was deleted or is no longer shared with you, so nothing was changed.',
} as const;

export type HouseholdAccessMessages = typeof EN;
export const HOUSEHOLD_ACCESS = /* @__PURE__ */ defineCopy('i18n:household-access', EN);
