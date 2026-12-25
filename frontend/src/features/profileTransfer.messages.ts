/** Money moved from an account of one profile to an account of another (ProfileTransferDialog.tsx, profileTransferForm.ts). */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  title: 'Record transfer',
  close: 'Close transfer dialog',
  amount: 'Amount',
  from: 'From',
  to: 'To',
  // Where it can go: an account of another profile, in the currency of the one it leaves.
  nowhere: 'No other profile has an account in {currency} yet.',
  oneCurrency: "Only accounts in {currency} are here: a transfer doesn't change the currency.",
  happened: 'What happened',
  // {from} and {to} are profiles.
  kind: select({
    borrowed: '{to} borrowed it',
    reimbursement: '{from} paid {to} back',
    standard: 'Moved, nobody owes',
  }),
  date: 'Date',
  description: 'Description',

  amountNeeded: 'Enter an amount greater than 0.',
  fromNeeded: 'Choose the account it came from.',
  toNeeded: 'Choose the account it went to.',
  // {day} is a day as people write one: "5 Dec".
  dateNeeded: 'Enter a real date, like {day}.',

  notRecorded: "Couldn't record the transfer. Try again.",
  // Which transfer it was: the form it was sent from may be closed, or hold another by then. Why it wasn't
  // recorded follows as a sentence of its own.
  thatRecorded: 'The transfer of {amount} from {from} to {to} was recorded.',
  thatNotRecorded: "The transfer of {amount} from {from} to {to} wasn't recorded.",
  thatUnconfirmed:
    "The transfer of {amount} from {from} to {to} isn't confirmed. It may still go through, so check before you make it again.",
} as const

export type ProfileTransferMessages = typeof EN
export const PROFILE_TRANSFER = /* @__PURE__ */ defineCopy('i18n:profileTransfer', EN)
