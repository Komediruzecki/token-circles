/** The menu of a person's accounts, with a new one made in it (AccountSelect.tsx). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  choose: 'Choose account…',
  another: 'New account…',
  // Beside the menu, when none is chosen and one has to be.
  chooseOne: 'Choose an account',

  name: 'Account name',
  opening: 'Opening balance (optional)',
  create: 'Create account',
  creating: 'Creating…',
  nameNeeded: 'Account name is required',
  nameTaken: 'An account with this name already exists. Pick it from the list.',
  nameTakenOther: 'An account with this name already exists. Choose another name.',
  created: 'Account "{name}" created',
  notCreated: 'Failed to create the account',
} as const

export type AccountSelectMessages = typeof EN
export const ACCOUNT_SELECT = /* @__PURE__ */ defineCopy('i18n:account-select', EN)
