/**
 * What a receipt's file is refused with (receiptFiles.ts and the routes that take one).
 */
import { defineCopy } from './i18n/copy';

const EN = {
  noStorage: 'Receipt storage is not configured (R2 bucket missing)',
  noFile: 'No receipt file uploaded',
  noFileHere: 'No file uploaded',
  // {type} is the file's own, "image/heic".
  type: 'Unsupported file type: {type}',
  typeUnknown: 'Unsupported file type: unknown',
  size: 'File too large (max {n}MB)',
  most: 'Receipt limit reached ({n} per profile)',
} as const;

export type ReceiptAnswersMessages = typeof EN;
export const RECEIPT_ANSWERS = /* @__PURE__ */ defineCopy('i18n:receipt-answers', EN);
