/**
 * Why a holding is refused, in both runtimes (holdingSchema.ts): a form shows it under the field, a
 * summary joins several.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  ticker: 'Enter the ticker symbol.',
  // HOLDING_TICKER_MAX.
  tickerLength: 'Keep the ticker to 20 characters or fewer.',
  shares: 'Enter the number of shares.',
  sharesNumber: 'Enter the shares as a number, like 10 or 2.5.',
  sharesPositive: 'Enter more than zero shares.',
  sharesMax: 'Enter fewer than one trillion shares.',
  price: 'Enter the price you paid per share.',
  priceNumber: 'Enter the price as a number, like 101.25.',
  pricePositive: 'Enter a price more than zero.',
  priceMax: 'Enter a price below one trillion.',
  date: 'Choose the date you bought the shares.',
  dateReal: 'Enter a real date, written like 2026-02-10.',
  notes: 'Write the notes as text.',
  notFound: 'Holding not found',
} as const;

export type HoldingSchemaMessages = typeof EN;
export const HOLDING_MESSAGES = /* @__PURE__ */ defineCopy('i18n:holding-schema', EN);
