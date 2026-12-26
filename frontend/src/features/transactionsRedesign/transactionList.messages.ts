/** The list of Transactions: its days, where an entry's money went, and the entries that wait on this device. */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  // Over the entries of a day.
  undated: 'Undated',
  today: 'Today · {date}',
  yesterday: 'Yesterday · {date}',
  /** Beside a day that has transfers alone, where the others have their net. */
  transfers: plural({ one: '{n} transfer', other: '{n} transfers' }),

  // Where an entry's money came from and went, by the accounts' names.
  fromTo: '{from} to {to}',
  from: '{from} transfer',
  to: 'To {to}',
  transfer: 'Transfer',
  /** An entry on no account. */
  noAccount: 'Unassigned',
  /** One that forgives the rest of a loan: no account can take it. */
  forgiven: 'Forgiven loan',
  noCategory: 'Uncategorized',
  untitled: 'Untitled entry',

  /** Over the entries that wait, all of them refused. What the others wait for: waitingEntries.messages.ts. */
  notSaved: 'Not saved',
  /** One of them, to a screen reader: `{state}` is what it waits for or why it was refused. */
  waiting: '{what}, {amount}, {state}',
} as const

export type TransactionListMessages = typeof EN
export const LIST = /* @__PURE__ */ defineCopy('i18n:transaction-list', EN)
