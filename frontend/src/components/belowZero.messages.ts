/** The button under a balance that puts it below zero (BelowZero.tsx). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  // What the button says: of a card, and of any other account.
  owed: 'Owed',
  overdrawn: 'Overdrawn',
  // Under a card's balance that is above zero. {button} is what the button under it says: "Owed".
  cardAhead: 'That is money the bank owes you. If you owe it, press "{button}".',
} as const

export type BelowZeroMessages = typeof EN
export const BELOW_ZERO = /* @__PURE__ */ defineCopy('i18n:below-zero', EN)
