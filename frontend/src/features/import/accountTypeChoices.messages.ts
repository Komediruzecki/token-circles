/** The types an import can make a new account as (accountTypeChoices.ts). */
import { defineCopy, select } from '../../../../shared/i18n/copy'

const EN = {
  type: select({
    giro: 'Giro',
    savings: 'Savings',
    ib: 'Investment',
    cash: 'Cash',
    credit: 'Credit card',
  }),
} as const

export type AccountTypeChoicesMessages = typeof EN
export const TYPE_CHOICES = /* @__PURE__ */ defineCopy('i18n:account-type-choices', EN)
