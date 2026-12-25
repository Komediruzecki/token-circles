/** What the account form says after a save (accountForm.ts). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  // {name} is what the person called the account.
  added: 'Added "{name}" to your accounts.',
  saved: 'Saved your changes to "{name}".',
  failure: "Couldn't save the account. Try again.",
} as const

export type AccountFormMessages = typeof EN
export const ACCOUNT_FORM = /* @__PURE__ */ defineCopy('i18n:accountForm', EN)
