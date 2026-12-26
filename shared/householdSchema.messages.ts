/**
 * What a household's name, an invitation and the way a profile is shared are refused with
 * (householdSchema.ts). The words in quotes are what the API takes.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  name: 'Household name is required',
  nameLong: 'Household name must be 80 characters or fewer',
  invite: 'Invalid invite payload',
  email: 'A valid email address is required',
  role: 'Role must be "member" or "admin"',
  sharing: 'Invalid visibility payload',
  visibility:
    'Visibility must be "private", "household_summary", "household_view" or "household_shared"',
  householdId: 'household_id must be a positive integer or null',
  household: 'Select a household to share this profile with',
} as const;

export type HouseholdMessages = typeof EN;
export const HOUSEHOLD_MESSAGES = /* @__PURE__ */ defineCopy('i18n:household-schema', EN);
