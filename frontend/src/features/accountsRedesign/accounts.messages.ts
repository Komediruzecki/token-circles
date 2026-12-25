/** Accounts: its section line, and the menu of one account's sheet (AccountDetailDrawer.tsx). */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  balances: 'Balances',

  /** The three dots, for a screen reader. */
  more: 'More actions for {name}',
  deleteThis: 'Delete this account?',
} as const

export type AccountsMessages = typeof EN
export const ACCOUNTS = /* @__PURE__ */ defineCopy('i18n:accounts', EN)
