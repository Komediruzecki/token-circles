/**
 * What the choice of a color says beside the five themselves (colorChoices.ts), which are named in
 * shared/categoryColors.messages.ts.
 */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  none: 'No color',
  // One picked from an older palette, which is not offered any more.
  itHas: 'The one it has',
} as const

export type ColorChoicesMessages = typeof EN
export const COLORS = /* @__PURE__ */ defineCopy('i18n:colorChoices', EN)
