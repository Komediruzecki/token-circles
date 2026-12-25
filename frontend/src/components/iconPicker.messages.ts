/** The gallery of icons for a category (IconPicker.tsx). An icon's name is its key, and stays. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Choose an icon',
  close: 'Close icon gallery',
  filter: 'Filter icons',
  // {n} is how many icons there are.
  none: 'No icon matches that. Clear the filter to see all {n}.',
} as const

export type IconPickerMessages = typeof EN
export const ICONS = /* @__PURE__ */ defineCopy('i18n:icon-picker', EN)
