/** Why a profile was not made, renamed or deleted (profileSchema.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  name: 'Give the profile a name.',
  // PROFILE_NAME_MAX.
  nameLength: 'Keep the name to 100 characters or fewer.',
  taken: 'You already have a profile called "{name}". Choose another name.',
  onlyProfile: 'This is your only profile. Create another one before you delete this one.',
  notFound: 'Profile not found',
} as const;

export type ProfileMessages = typeof EN;

/** A form shows each under the field; a summary joins them. */
export const PROFILE_MESSAGES = /* @__PURE__ */ defineCopy('i18n:profile-checks', EN);
