/**
 * What a change to a whole profile is refused with: making one past the plan, resetting it, and saving or
 * restoring a backup. What is wrong inside a backup's file names its fields and stays in English.
 */
import { defineCopy, plural } from './i18n/copy';

const EN = {
  // A plan holds {n} profiles. On the way to one more, there is a way to a bigger plan beside it.
  planFull: plural({
    one: 'Your plan allows up to {n} profile. Upgrade for more.',
    other: 'Your plan allows up to {n} profiles. Upgrade for more.',
  }),
  planHolds: plural({
    one: 'Your plan allows up to {n} profile',
    other: 'Your plan allows up to {n} profiles',
  }),
  ownerResets: 'Only the profile owner can reset all data for this profile',
  examples:
    'The example profiles are part of browser-only mode. To start this profile over, clear its data in Settings.',
  exampleScope: 'Choose the example profile, or all of them.',
  notExample: 'That profile is yours, not an example profile, so it stays as it is.',

  // Backups.
  nothingToSave: 'There is nothing to back up yet',
  backupTooLarge: 'Backup is too large (maximum request size is 128 MB)',
  cutOff:
    'The restore was cut off, and it may have gone through all the same. Look at your data before you try again.',
  noReceiptStorage: 'Receipt storage is unavailable; restore aborted',
  notABackup: 'Invalid import data',
} as const;

export type ProfileAnswersMessages = typeof EN;
export const PROFILE_ANSWERS = /* @__PURE__ */ defineCopy('i18n:profile-answers', EN);
