/**
 * What a transfer between two profiles is refused with, and who owes whom (crossProfileTransfer.ts). What a
 * transfer without a description is stored under stays in English, and so do the names of its two categories.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  // A profile whose name nobody here can read, by its number.
  profileNumber: 'Profile #{id}',

  payload: 'Invalid transfer payload',
  from: 'Source profile and account are required',
  to: 'Destination profile and account are required',
  same: 'Cross-profile transfers must move between two different profiles',
  amount: 'Amount must be a positive number',
  date: 'Date must be in YYYY-MM-DD format',
  role: 'Role must be "standard", "borrowed", or "reimbursement"',

  // What the routes add, once they've looked at the profiles and the accounts. A currency is its code.
  bothSides: 'Write access to both source and destination profiles is required',
  fromElsewhere: 'Source account does not belong to the source profile',
  toElsewhere: 'Destination account does not belong to the destination profile',
  allSides: 'Write access to all profiles in this transfer is required',
  reversedElsewhere:
    'This transfer was changed or reversed on another device. Reload and try again.',
  currencies: 'Source account ({from}) and destination account ({to}) must use the same currency',
  currency: 'Transfer currency ({currency}) must match the account currency ({account})',
} as const;

export type CrossProfileTransferMessages = typeof EN;
export const CROSS_PROFILE_TRANSFER = /* @__PURE__ */ defineCopy('i18n:cross-profile-transfer', EN);
