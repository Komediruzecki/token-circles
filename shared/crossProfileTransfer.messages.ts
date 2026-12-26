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
} as const;

export type CrossProfileTransferMessages = typeof EN;
export const CROSS_PROFILE_TRANSFER = /* @__PURE__ */ defineCopy('i18n:cross-profile-transfer', EN);
