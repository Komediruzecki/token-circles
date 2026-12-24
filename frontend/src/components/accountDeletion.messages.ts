/** Settings, Account: deleting the account. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Delete account',
  heading: 'Delete your account',
  means:
    "Permanently deletes your account and every profile's data: transactions, accounts, budgets, bills, goals, receipts, everything. It cancels your subscription too. This cannot be undone.",
  sure: 'Are you absolutely sure?',
  typeToConfirm: 'Type your account email (or the word {word}) to confirm.',
  deleteForever: 'Delete forever',
  deleting: 'Deleting…',
  deleted: 'Your account has been deleted',
  notDeleted: 'Could not delete your account',
} as const

export type AccountDeletionMessages = typeof EN
export const ACCOUNT_DELETION = /* @__PURE__ */ defineCopy('i18n:account-deletion', EN)
