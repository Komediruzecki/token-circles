/** The bar with the period, and the picker it opens (PeriodBar.tsx, PeriodOrbit.tsx). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  name: 'Choose period',
  title: 'Jump to period',
  quick: 'Quick periods',
  // The two months to pick a range in.
  pickStart: 'Pick a start day',
  apply: 'Apply range',
  // The button that turns between the ring of months and the range.
  toMonths: '← Month ring',
  toRange: 'Custom range →',
  keys: '←/→ month · ↑/↓ year · Enter apply · Esc close',
} as const

export type PeriodPickerMessages = typeof EN
export const PERIOD_PICKER = /* @__PURE__ */ defineCopy('i18n:periodPicker', EN)
