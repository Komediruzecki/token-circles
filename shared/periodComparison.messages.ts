/** What a change is compared with, beside its arrow (periodComparison.ts): "1–14 Oct", "Oct 2026". */
import { defineCopy } from './i18n/copy';

const EN = {
  monthOf: '{month} {year}',
  // The first days of a month, by their numbers, and the first one alone.
  days: '{from}–{to} {month}',
  daysOf: '{from}–{to} {month} {year}',
  day: '{day} {month}',
  dayOf: '{day} {month} {year}',
  // From the start of a year to a day in it.
  yearSoFar: '{from} {fromMonth}–{to} {toMonth} {year}',
} as const;

export type ComparedMessages = typeof EN;
export const COMPARED = /* @__PURE__ */ defineCopy('i18n:compared', EN);
