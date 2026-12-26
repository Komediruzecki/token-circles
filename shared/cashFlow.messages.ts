/** The rows the cash flow chart adds to the categories themselves (cashFlow.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  uncategorised: 'Uncategorized',
  fromSavings: 'From savings',
  kept: 'Kept',
  /** The small sources or categories, folded into one row. */
  more: '{n} more',
} as const;

export type CashFlowMessages = typeof EN;
export const CASH_FLOW = /* @__PURE__ */ defineCopy('i18n:cashFlow', EN);
