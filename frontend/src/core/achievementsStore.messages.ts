/** What the badges' screens say when the numbers behind them could not be read. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  notRead: "Couldn't load your numbers.",
} as const

export type BadgeNumbersMessages = typeof EN
export const BADGE_NUMBERS = /* @__PURE__ */ defineCopy('i18n:badge-numbers', EN)
