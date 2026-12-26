/** The kinds of account: by their names, and in the short list of setup and of a new account in the import (components/AccountSelect.tsx). */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  name: select({
    giro: 'Giro / checking',
    savings: 'Savings',
    ib: 'Investment / brokerage',
    cash: 'Cash',
    credit: 'Credit card',
    property: 'Property',
  }),
  /** One of a kind this version of the app doesn't know. */
  other: 'Other account',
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
