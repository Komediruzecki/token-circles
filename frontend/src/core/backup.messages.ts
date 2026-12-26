/**
 * A backup, its restore, and a move between this browser and the account: what each says when it is
 * done, and why one did not go through.
 */
import { defineCopy, plural, select } from '../../../shared/i18n/copy'

const EN = {
  none: 'None yet',
  madePrivate: plural({
    one: '{names} came back private. You can share it again under Multi-user households & sharing.',
    other:
      '{names} came back private. You can share them again under Multi-user households & sharing.',
  }),
  withoutFile: plural({
    one: '{n} receipt came back without its file.',
    other: '{n} receipts came back without their file.',
  }),
  /** An account and the profile it is in. */
  accountOf: '{name} ({profile})',
  /** The rest of a list of accounts: "Till, Trip, Cash and 5 more". */
  moreAccounts: '{n} more',
  otherCurrency: plural({
    one: '{names} was in {from} and now counts in {to}. Its balance is still the same number, so check it.',
    other:
      '{names} were in {from} and now count in {to}. Their balances are still the same numbers, so check them.',
  }),
  noRoom:
    'This browser has no room left for your data. Free up some space on this device, then try again.',
  tryAgain: 'Try again.',
  copying: select({
    'self-hosted': 'Copying your data to your account...',
    serverless: 'Copying your data to this browser...',
  }),
  checking: 'Checking the copy...',
  thereAlready: 'Nothing was moved. Your data is there already.',
  notMoved: 'Nothing was moved. {why}',
  notConfirmed:
    "Token Circles hasn't confirmed the copy, so the app stays here. Your account may have it already. You can try again: it replaces everything there once more.",
  notChecked:
    "Your data was copied, but Token Circles couldn't check that nothing is missing, so the app stays here.",
  behind:
    "Something was saved while your data was being copied, and the copy doesn't have it, so the app stays here.",
  closeOthers: 'Close Token Circles in your other tabs and on your other devices, then try again.',
  earlierCopy: select({
    'self-hosted':
      'The app stays here, and your account may have an earlier copy of your data. {why}',
    serverless: 'The app stays here, and this browser may have an earlier copy of your data. {why}',
  }),
} as const

export type BackupMessages = typeof EN
export const BACKUP = /* @__PURE__ */ defineCopy('i18n:backup', EN)
