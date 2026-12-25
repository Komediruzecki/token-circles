/** The kinds of account in a short list: setup, and a new account in the import (components/AccountSelect.tsx). */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  short: select({
    giro: 'Giro / checking',
    savings: 'Savings',
    ib: 'Investment',
    cash: 'Cash',
    credit: 'Credit card',
  }),
} as const

export type AccountTypesMessages = typeof EN
export const ACCOUNT_TYPE_NAMES = /* @__PURE__ */ defineCopy('i18n:account-types', EN)
