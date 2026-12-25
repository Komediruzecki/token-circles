/** Accounts: its section line. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  balances: 'Balances',
} as const

export type AccountsMessages = typeof EN
export const ACCOUNTS = /* @__PURE__ */ defineCopy('i18n:accounts', EN)
