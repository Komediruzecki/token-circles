/**
 * The Transactions form, written down once: its values, the check it runs before it sends, the
 * body it sends, and the words it says. The page (transactionsRedesign/TransactionsRedesign.tsx)
 * builds the form from these with the kit and owns what is only the page's: the tags, the
 * receipt, the drawer.
 *
 * The check is the one both runtimes run (shared/transactionSchema.ts), so an amount of zero or a
 * transfer to the account the money comes from is caught here, in the words either runtime would
 * answer with, before anything is sent. The form asks for more than the runtimes do, as it always
 * has: a description and a date, and for income and expenses a category and an account. Imports,
 * the MCP tools and API clients send rows without them, so the runtimes take them; a person
 * adding one by hand is asked. "Uncategorized" is an answer to that, and what a row saved without a
 * category opens with.
 *
 * An edit checks only what it changes, against the row it opened (decision 2), as the runtimes do:
 * a row an import stored with an amount of three decimals can still have its description changed.
 */
import { FORGIVE_MESSAGES } from '../../../shared/peopleForgive'
import { fieldErrorsOf } from '../../../shared/refusal'
import {
  checkTransactionCreate,
  checkTransactionEdit,
  editedLocalAmount,
} from '../../../shared/transactionSchema'
import { getLocalCurrency } from '../core/api'
import {
  readAmount,
  sentAmount,
  typedQuantity,
  writeAmount,
  writeQuantity,
} from '../core/typedNumber'
import { localToday } from '../utils/period'
import { TRANSACTION_FORM } from './transactionForm.messages'
import type { LoanRole } from '../../../shared/peopleLedger'
import type { FieldErrors } from '../../../shared/refusal'
import type { TransactionDefaults } from '../../../shared/transactionSchema'
import type { TransactionDraft } from '../core/transactionDraft'
import type { Category, Transaction, TransactionType } from '../types/models'

/** The answer "Uncategorized". A category that was not asked for yet is null. */
export const UNCATEGORIZED = 'none'

/** What the form holds, under the names the body and a refusal's `fields` use. */
export interface TransactionFormValues {
  type: TransactionType
  description: string
  /** As typed: a refusal of it quotes no number the person did not write. */
  amount: string
  currency: string
  date: string
  category_id: number | typeof UNCATEGORIZED | null
  transfer_account_id: number | null
  account_id: number | null
  beneficiary: string
  payor: string
  amount_local: string
  exchange_rate: string
  notes: string
  /** Loan ledger person (only when category has holds_loans). */
  person_id: number | null
  /** New person name typed inline when adding a person from the transaction drawer. */
  person_name: string
  /** Loan role (only when category has holds_loans). */
  loan_role: LoanRole | null
  /** Not shown: kept from the row an edit or a copy opened with, and sent back as it came. */
  means_of_payment: string
}

/** What a blank date or currency means in the browser: today here, and the base currency. */
export function transactionDefaults(): TransactionDefaults {
  return { today: localToday(), currency: getLocalCurrency() }
}

/** A new entry: an expense, today, in the base currency, from `account_id`. */
export function blankTransaction(account_id: number | null): TransactionFormValues {
  return {
    type: 'expense',
    description: '',
    amount: '',
    currency: getLocalCurrency(),
    date: localToday(),
    category_id: null,
    transfer_account_id: null,
    account_id,
    beneficiary: '',
    payor: '',
    amount_local: '',
    exchange_rate: '1',
    notes: '',
    person_id: null,
    person_name: '',
    loan_role: null,
    means_of_payment: '',
  }
}

/**
 * A stored row's values, to edit it or to copy it. The exchange rate is the row's own: the form
 * sends it back, and '1' overwrote a foreign row's rate on every save. The local amount starts
 * blank and is left out of the body while it is: an edit of the amount moves it at the row's rate.
 */
export function transactionValues(row: Transaction): TransactionFormValues {
  return {
    type: row.type,
    description: row.description,
    amount: writeAmount(row.amount),
    currency: row.currency || getLocalCurrency(),
    date: row.date,
    category_id: row.category_id || (row.type === 'transfer' ? null : UNCATEGORIZED),
    transfer_account_id: row.transfer_account_id || null,
    account_id: row.account_id || null,
    beneficiary: row.beneficiary || '',
    payor: row.payor || '',
    amount_local: '',
    exchange_rate: writeQuantity(row.exchange_rate ?? 1),
    notes: row.notes || '',
    person_id: row.person_id ?? null,
    person_name: '',
    loan_role: (row.loan_role ?? null) as LoanRole | null,
    means_of_payment: row.means_of_payment || '',
  }
}

/** A new entry like a stored one: in another currency it counts as much as that does. */
export function copiedValues(row: Transaction): TransactionFormValues {
  const values = transactionValues(row)
  const local = row.amount_local
  const foreign = values.currency !== getLocalCurrency()
  return foreign && typeof local === 'number' && local !== countsAs(values, null)?.amount
    ? { ...values, amount_local: writeAmount(local) }
    : values
}

/**
 * A new entry from what the quick entry had when the person asked for more fields
 * (core/transactionDraft.ts), over `blank`, the values a new entry opens with. The note is the
 * description, as the quick entry would have saved it. An amount the keypad left unfinished
 * ("12.") or at nothing ("0") goes in as it would be read. When the draft is another profile's
 * (the profile changed between the two), its category and account are not this profile's: the
 * form's own ones stand.
 */
export function draftValues(
  draft: TransactionDraft,
  blank: TransactionFormValues,
  profileId: number
): TransactionFormValues {
  const sameProfile = draft.profileId === profileId
  const amount = draft.amount.replace(/\.$/, '')
  return {
    ...blank,
    type: draft.type,
    amount: (readAmount(amount) ?? 0) > 0 ? amount : '',
    date: draft.date || blank.date,
    description: draft.note,
    category_id: sameProfile ? draft.categoryId : blank.category_id,
    account_id: sameProfile && draft.accountId !== null ? draft.accountId : blank.account_id,
  }
}

/**
 * A number as typed, or undefined for a blank one: the amounts read as every amount is
 * (core/typedNumber.ts), the exchange rate as a quantity, and a text that is no number goes as it
 * is, for the runtimes' check to refuse.
 */
const amountOf = (text: string, stored?: number | null) => sentAmount(text, stored) ?? undefined
const rateOf = (text: string) => typedQuantity(text) ?? undefined

/** What the amount comes to at the rate typed, to the cent, or null while one of the two is missing. */
function atItsRate(values: TransactionFormValues, opened: Transaction | null): number | null {
  const amount = amountOf(values.amount, opened?.amount)
  const rate = rateOf(values.exchange_rate)
  if (typeof amount !== 'number' || typeof rate !== 'number' || rate <= 0) return null
  return Math.round(amount * rate * 100) / 100
}

/** The rate to send. Left blank it is worked out from both amounts, once what it came to is typed. */
function rateToSend(values: TransactionFormValues, opened: Transaction | null) {
  const typed = rateOf(values.exchange_rate)
  if (typed !== undefined) return typed
  const amount = amountOf(values.amount, opened?.amount)
  const local = amountOf(values.amount_local)
  if (typeof amount === 'number' && typeof local === 'number' && amount > 0 && local > 0) {
    return Number((local / amount).toPrecision(8))
  }
  // Left out, an edit keeps the row's rate, and that is another currency's now.
  return opened !== null && currencyOf(values) !== currencyOf(opened) ? 1 : undefined
}

const currencyOf = (of: { currency?: string | null }) => of.currency || getLocalCurrency()

/** Whether the rate is the one an edit opened with, as the form wrote it. */
function keepsItsRate(values: TransactionFormValues, opened: Transaction): boolean {
  return values.exchange_rate === writeQuantity(opened.exchange_rate ?? 1)
}

/**
 * The amount in the person's own currency, which is what moves the balance: the one typed, or while
 * that is blank what another currency or rate makes of it. An entry put into the person's own
 * currency comes to its amount, one in another to its amount at the rate, or to its amount again while
 * nobody knows the rate. Undefined leaves it to the runtimes, which move a stored one along with the
 * amount (shared/transactionSchema.ts, editedLocalAmount).
 */
function localOf(values: TransactionFormValues, opened: Transaction | null) {
  const typed = amountOf(values.amount_local)
  if (typed !== undefined) return typed
  const base = getLocalCurrency()
  const currency = currencyOf(values)
  const was = opened ? currencyOf(opened) : base
  const amount = amountOf(values.amount, opened?.amount)
  if (currency === base) return was === base ? undefined : amount
  if (opened && currency === was && keepsItsRate(values, opened)) return undefined
  return atItsRate(values, opened) ?? (currency !== was ? amount : undefined)
}

export interface CountsAs {
  /** In the person's own currency. */
  amount: number
  /** It is saved so, its rate makes it so, or nobody knows its rate and it counts as it stands. */
  as: 'saved' | 'rated' | 'itself'
}

/** What these values count as once they are saved, by the steps the runtimes take. Null with no amount. */
export function countsAs(
  values: TransactionFormValues,
  opened: Transaction | null
): CountsAs | null {
  const body = transactionBody(values, opened)
  const { amount } = body
  if (typeof amount !== 'number') return null
  let local = body.amount_local
  if (local === undefined && opened !== null) {
    if (amount === opened.amount && typeof opened.amount_local === 'number') {
      return { amount: opened.amount_local, as: 'saved' }
    }
    local = editedLocalAmount(opened, { amount, exchange_rate: body.exchange_rate })
  }
  if (typeof local !== 'number') return { amount, as: 'itself' }
  return { amount: local, as: local === atItsRate(values, opened) ? 'rated' : 'itself' }
}

/**
 * The body for these values: every field the form shows, so an edit can clear one. A blank exchange
 * rate that nothing follows from (`rateToSend`) is left out rather than sent blank, and so is a blank
 * local amount (`localOf`): the edit form opens with none, and sent blank it would clear the row's. A category goes
 * only with income and expenses, a destination only with a transfer. `opened` is the row an edit
 * opened: its amount goes back as stored while the field still shows it as it opened.
 */
export function transactionBody(
  values: TransactionFormValues,
  opened: Transaction | null = null
): Record<string, unknown> {
  const transfer = values.type === 'transfer'
  const local = localOf(values, opened)
  return {
    type: values.type,
    description: values.description.trim(),
    amount: amountOf(values.amount, opened?.amount),
    currency: values.currency || getLocalCurrency(),
    date: values.date,
    category_id: transfer || values.category_id === UNCATEGORIZED ? null : values.category_id,
    transfer_account_id: transfer ? (values.transfer_account_id ?? undefined) : undefined,
    account_id: values.account_id ?? undefined,
    beneficiary: values.beneficiary,
    payor: values.payor,
    amount_local: local,
    // Also when it is the one the row has: a new amount would take that along.
    keepsLocalAmount: opened !== null && local !== undefined ? true : undefined,
    exchange_rate: rateToSend(values, opened),
    notes: values.notes,
    person_id: transfer ? null : values.person_id,
    loan_role: transfer ? null : values.loan_role,
    means_of_payment: values.means_of_payment || undefined,
  }
}

/**
 * What goes along with the body when the row may not be the one the form goes by: an earlier Save got no
 * answer, and may have been stored with another sum and another rate. What the form says these values
 * count as is named, and their rate.
 */
export function namedInFull(
  values: TransactionFormValues,
  opened: Transaction | null
): Record<string, unknown> {
  return {
    amount_local: countsAs(values, opened)?.amount,
    keepsLocalAmount: true,
    exchange_rate: rateToSend(values, opened) ?? opened?.exchange_rate ?? 1,
  }
}

/**
 * Whether these values go to a loan category, where an entry keeps its person and its loan role.
 * The row's own category is told from the row (`opened`, the one edited or copied): the categories
 * may not be read, and a row that stays in its category moves out of nothing.
 */
export function inLoanCategory(
  values: Pick<TransactionFormValues, 'type' | 'category_id'>,
  categories: readonly Pick<Category, 'id' | 'holds_loans'>[],
  opened: Transaction | null
): boolean {
  if (values.type === 'transfer' || typeof values.category_id !== 'number') return false
  const chosen = categories.find((category) => category.id === values.category_id)
  if (chosen) return Boolean(chosen.holds_loans)
  return values.category_id === opened?.category_id && Boolean(opened.category_holds_loans)
}

/**
 * What is wrong with these values, field by field: the runtimes' rules on the body they would get,
 * and the form's own. `opened` is the row an edit opened, or null for a new entry.
 */
export function checkTransactionForm(
  values: TransactionFormValues,
  opened: Transaction | null
): FieldErrors {
  const body = transactionBody(values, opened)
  const defaults = transactionDefaults()
  const fields: FieldErrors = {
    ...fieldErrorsOf(
      opened ? checkTransactionEdit(body, opened, defaults) : checkTransactionCreate(body, defaults)
    ),
  }
  const M = TRANSACTION_FORM
  if (!values.description.trim()) fields.description = M.description
  if (!values.date.trim()) fields.date = M.date
  const forgives = (opened?.forgives_person_id ?? null) !== null
  if (forgives && values.type !== 'expense') {
    // The runtimes keep it an expense, on no account: what another type needs is not asked for.
    delete fields.account_id
    delete fields.transfer_account_id
    fields.type = FORGIVE_MESSAGES.rowForgives
    return fields
  }
  if (values.type !== 'transfer') {
    if (values.category_id === null) fields.category_id = M.category
    if (values.account_id === null && !forgives) {
      fields.account_id = values.type === 'income' ? M.accountIncome : M.accountExpense
    }
  }
  return fields
}

/** The toast after a save, naming the transaction as it was saved. */
export function savedMessage(description: string, editing: boolean): string {
  const name = description.trim()
  return editing ? TRANSACTION_FORM.saved({ name }) : TRANSACTION_FORM.added({ name })
}
