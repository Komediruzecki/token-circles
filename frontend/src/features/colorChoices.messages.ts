/** The colors a category and a tag can have (colorChoices.ts). */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  none: 'No color',
  color: select({
    Rose: 'Rose',
    Amber: 'Amber',
    Sage: 'Sage',
    Blue: 'Blue',
    Violet: 'Violet',
  }),
  // One picked from an older palette, which is not offered any more.
  itHas: 'The one it has',
} as const

export type ColorChoicesMessages = typeof EN
export const COLORS = /* @__PURE__ */ defineCopy('i18n:colorChoices', EN)
