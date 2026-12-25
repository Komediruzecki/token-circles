/**
 * The Accounts dialog's form, written down once: its values, the check it runs before sending,
 * the create or update call, and the toast that says it worked.
 *
 * The check is the one both runtimes run (shared/accountSchema.ts), so a blank name is caught here,
 * in the same words, before anything is sent. A balance and a limit are read as every amount is
 * (core/typedNumber.ts: "1.150" is 1150), the rate as a quantity, and an edit opens them to the cent.
 *
 * The base currency is not a field: the dialog shows it and sends it. When the profile's is
 * another one, the runtimes answer 409 with a sentence that says where to change it, and the kit
 * puts that sentence in the dialog's notice.
 *
 * An edit checks only what it changes, as the runtimes do: an account saved under older rules (a
 * name over 100 characters) can still have its bank changed.
 *
 * A credit card and a Giro account also show a limit and a yearly interest rate (an overdraft's,
 * on a Giro account). Another type sends neither, and the runtimes clear both when an edit gives
 * the account that type.
 */
import {
  ACCOUNT_MESSAGES,
  checkAccountCreate,
  checkAccountEdit,
  storedAccountType,
  takesCreditLine,
} from '../../../shared/accountSchema'
import { fieldErrorsOf } from '../../../shared/refusal'
import { createForm } from '../components/form'
import { apiPost, apiPut, getLocalCurrency, showToast } from '../core/api'
import {
  readAmount,
  readQuantity,
  sentAmount,
  writeAmount,
  writeQuantity,
} from '../core/typedNumber'
import { ACCOUNT_FORM } from './accountForm.messages'
import type { FieldErrors } from '../../../shared/refusal'
import type { Form } from '../components/form'

export interface AccountFormValues {
  name: string
  type: string
  bank_name: string
  /**
   * What a new property is worth. Any other new account's is its balance, asked once: there are no
   * transactions between the two yet, and both runtimes store the one amount as both.
   */
  starting_balance: string
  starting_date: string
  /** The current balance, as typed. */
  balance: string
  /** A credit card's limit, or a Giro account's overdraft limit, as typed. */
  credit_limit: string
  /** The yearly interest rate on money owed, in percent, as typed. */
  credit_rate: string
  /** A property's switch: whether it, and the loans that name it, count in net worth. */
  in_net_worth: boolean
}

/** An account as the page holds one, to open it for editing. */
export interface EditableAccount {
  id: number
  name: string
  type: string
  bank_name?: string | null
  balance: number
  starting_balance?: number | null
  starting_date?: string | null
  credit_limit?: number | null
  credit_rate?: number | null
  in_net_worth?: number | null
}

export interface AccountFormOptions {
  /** After a save: close the dialog. The form itself is reset by `open`. */
  onSaved: () => void
}

export type AccountForm = Form<AccountFormValues> & {
  /**
   * Fill the form for a new account, or with `account` to edit it. `preset` fills a new one's
   * fields ("Add your home's value" opens it on Property).
   */
  open: (account?: EditableAccount | null, preset?: Partial<AccountFormValues>) => void
  /** The id the last new account was given; null before one, or when the answer had none. */
  createdId: () => number | null
}

const BLANK: AccountFormValues = {
  name: '',
  type: 'giro',
  bank_name: '',
  starting_balance: '',
  starting_date: '',
  balance: '',
  credit_limit: '',
  credit_rate: '',
  in_net_worth: true,
}

/** Whether the form holds a property: a home or a car, worth its balance (migration 0075). */
export const isPropertyForm = (values: Pick<AccountFormValues, 'type'>): boolean =>
  values.type === 'property'

const cents = (amount: number) => Math.round(amount * 100) / 100

/** A request body, and what is wrong with a balance it could not read. */
interface Built {
  body: Record<string, unknown>
  fields: FieldErrors
}

/**
 * The limit and the rate, for a type that takes them: the limit is money, read as the balances are,
 * and the rate a quantity ("18,5"). A blank one is none. Another type sends neither. An edit's
 * limit goes back as stored while its field shows it as it opened.
 */
function creditLine(
  values: AccountFormValues,
  fields: FieldErrors,
  stored: EditableAccount | null = null
): Record<string, unknown> {
  if (!takesCreditLine(values.type)) return {}
  const limitOf = (text: string) => {
    const sent = sentAmount(text, stored?.credit_limit)
    return typeof sent === 'number' ? sent : null
  }
  const read = (text: string, field: 'credit_limit' | 'credit_rate', message: string) => {
    if (!text.trim()) return null
    const number = field === 'credit_limit' ? limitOf(text) : readQuantity(text)
    if (number === null) fields[field] = message
    return number ?? undefined
  }
  return {
    credit_limit: read(values.credit_limit, 'credit_limit', ACCOUNT_MESSAGES.creditLimit),
    credit_rate: read(values.credit_rate, 'credit_rate', ACCOUNT_MESSAGES.creditRate),
  }
}

/**
 * A new account's body. A blank current balance is 0, and a blank starting balance is the current
 * one: a new account has no transactions, so the two are the same, and the runtimes store the
 * starting balance as both.
 */
function createBody(values: AccountFormValues): Built {
  // A property is its name, its worth and the day it is worth that: no bank, no limit.
  if (isPropertyForm(values)) {
    const fields: FieldErrors = {}
    // What a home is worth is the point of it: none, or one that is not a number, is refused.
    const worth = values.starting_balance.trim() ? readAmount(values.starting_balance) : null
    if (worth === null) fields.starting_balance = ACCOUNT_MESSAGES.worth
    return {
      body: {
        name: values.name,
        type: values.type,
        currency: getLocalCurrency(),
        starting_balance: worth ?? undefined,
        starting_date: values.starting_date || null,
        in_net_worth: values.in_net_worth ? 1 : 0,
      },
      fields,
    }
  }
  const fields: FieldErrors = {}
  const balance = values.balance.trim() ? readAmount(values.balance) : 0
  const starting = values.starting_balance.trim() ? readAmount(values.starting_balance) : balance
  if (balance === null) fields.balance = ACCOUNT_MESSAGES.balance
  if (values.starting_balance.trim() && starting === null) {
    fields.starting_balance = ACCOUNT_MESSAGES.startingBalance
  }
  return {
    body: {
      name: values.name,
      type: values.type,
      bank_name: values.bank_name,
      balance: balance ?? undefined,
      currency: getLocalCurrency(),
      starting_balance: starting ?? undefined,
      starting_date: values.starting_date || null,
      ...creditLine(values, fields),
    },
    fields,
  }
}

/**
 * An edit's body. The current balance is derived (the starting balance and the ledger), so a
 * correction to it shifts the starting balance by the same amount and sends the two together:
 * the fix survives a recompute, and later transactions apply on top of it.
 */
function editBody(values: AccountFormValues, account: EditableAccount): Built {
  // A property's value changes by "Update value" (a balance check on its day), not here.
  if (isPropertyForm(values)) {
    return {
      body: {
        name: values.name,
        type: values.type,
        currency: getLocalCurrency(),
        in_net_worth: values.in_net_worth ? 1 : 0,
      },
      fields: {},
    }
  }
  const fields: FieldErrors = {}
  const body: Record<string, unknown> = {
    name: values.name,
    type: values.type,
    bank_name: values.bank_name,
    currency: getLocalCurrency(),
    starting_date: values.starting_date || null,
    ...creditLine(values, fields, account),
  }
  const sent = sentAmount(values.balance, account.balance)
  const current = typeof sent === 'number' ? sent : null
  if (current === null) {
    fields.balance = ACCOUNT_MESSAGES.balance
  } else {
    const desired = cents(current)
    const held = account.balance ?? 0
    // The balance as it opened is the one held, whatever its decimals: nothing to correct.
    if (current !== held && Math.abs(desired - held) > 0.005) {
      const ledger = held - (account.starting_balance ?? 0)
      body.starting_balance = cents(desired - ledger)
      body.balance = desired
    }
  }
  return { body, fields }
}

/** A stored amount as its field shows it: blank for none, to the cent. */
const amountText = (value: number | null | undefined): string =>
  value === null || value === undefined ? '' : writeAmount(value)

export function createAccountForm(options: AccountFormOptions): AccountForm {
  /** The account an edit opened, which its check compares against. Null for a new one. */
  let editing: EditableAccount | null = null
  /** The id the last new account was given, for what follows a save (a home's loans). */
  let created: number | null = null

  const build = (values: AccountFormValues): Built =>
    editing ? editBody(values, editing) : createBody(values)

  const form = createForm<AccountFormValues>({
    initial: BLANK,
    check: (values) => {
      const { body, fields } = build(values)
      const rules = fieldErrorsOf(
        editing ? checkAccountEdit(body, editing) : checkAccountCreate(body)
      )
      // A balance the dialog could not read is said in its words, not as the blank it became.
      return { ...rules, ...fields }
    },
    send: async (values) => {
      const { body } = build(values)
      const name = values.name.trim()
      if (editing) {
        await apiPut(`/api/accounts/${editing.id}`, body)
        showToast(ACCOUNT_FORM.saved({ name }), 'success')
        return
      }
      const answer = await apiPost<{ id?: unknown }>('/api/accounts', body)
      created = typeof answer?.id === 'number' ? answer.id : null
      showToast(ACCOUNT_FORM.added({ name }), 'success')
    },
    // The toast above says the save happened even when it lands after the dialog was closed and
    // opened again. Closing waits for `saved`, which runs only while this is still the dialog that
    // sent.
    saved: () => {
      options.onSaved()
    },
    failure: () => ACCOUNT_FORM.failure,
  })

  const open = (account?: EditableAccount | null, preset?: Partial<AccountFormValues>) => {
    editing = account ?? null
    form.reset(
      account
        ? {
            name: account.name,
            // A type v4 renamed opens as the one that replaced it, which the edit's check reads as
            // the same type; any other is kept as it is (the dialog shows it as a plain account).
            type: storedAccountType(account.type),
            bank_name: account.bank_name || '',
            starting_balance: amountText(account.starting_balance),
            starting_date: account.starting_date || '',
            // The current balance: correcting it adjusts the starting balance (editBody).
            balance: amountText(account.balance),
            credit_limit: amountText(account.credit_limit),
            credit_rate:
              account.credit_rate === null || account.credit_rate === undefined
                ? ''
                : writeQuantity(account.credit_rate),
            in_net_worth: account.in_net_worth !== 0,
          }
        : { ...BLANK, ...preset }
    )
  }

  return Object.assign(form, { open, createdId: () => created })
}
