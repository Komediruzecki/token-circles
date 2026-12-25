/** What Map columns calls each column a transaction can be made of (importMapping.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  date: 'Date',
  description: 'Description',
  amount: 'Amount',
  category: 'Category',
  currency: 'Currency',
  beneficiary: 'Beneficiary',
  payor: 'Payor',
  means_of_payment: 'Means of Payment',
  exchange_rate: 'Exchange Rate',
  notes: 'Notes',
  type: 'Type',
  amount_local: 'Amount Local',
} as const;

export type ImportFieldMessages = typeof EN;
export const IMPORT_FIELDS = /* @__PURE__ */ defineCopy('i18n:import-fields', EN);
