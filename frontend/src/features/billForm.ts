/**
 * The Bills dialog's form, written down once: its values, the check it runs before sending, the
 * create or update call, and the toast that says it worked. A subscription card's Edit opens it
 * too.
 *
 * The check is the one both runtimes run (shared/billSchema.ts), so a blank name or an amount of
 * zero is caught here, in the same words, before anything is sent. A refused save used to say
 * "Failed to save bill" in a toast, with nothing in the dialog marked.
 *
 * The category is chosen by its id. The dialog's options used to carry the category's name, which
 * the save read as a number: no bill the dialog saved ever had a category, and an edit opened on
 * "No category" whatever the bill had.
 *
 * The due date is sent as `dueDate`, the name the Worker's API has always read. An amount is read
 * with a comma or a dot for the cents, as the Accounts dialog reads it.
 *
 * An edit checks only what it changes, as the runtimes do: a bill saved under older rules (an
 * amount of 0, a frequency no screen offers) can still be renamed.
 *
 * An edit also sends only what it changes, compared with the values the dialog opened with. The
 * dialog fills from the page's list as that tab loaded it, so sending every field let a second,
 * older tab write its old due date back over a newer one when only the amount was changed there.
 *
 * An edit goes to the profile that owns the bill (`profile_id`), not the active one: with several
 * profiles selected, the Bills list and the Dashboard's Upcoming show every selected profile's
 * bills, and saving one of another profile answered 404. A new bill goes to the active profile.
 */
import { checkBillCreate, checkBillEdit } from '../../../shared/billSchema'
import { fieldErrorsOf } from '../../../shared/refusal'
import { createForm } from '../components/form'
import { apiPost, apiPut, showToast } from '../core/api'
import { changedFields } from '../core/changedFields'
import { parseDecimalInput } from '../core/decimalInput'
import type { Form } from '../components/form'

export type BillKind = 'bill' | 'subscription'

export interface BillFormValues {
  name: string
  amount: string
  /** The first date the bill falls due, YYYY-MM-DD. */
  due_date: string
  /** The category's id, or blank for none. */
  category_id: string
  frequency: string
  type: BillKind
  autopay: boolean
}

/** A bill as the page holds one, to open it for editing. */
export interface EditableBill {
  id: number
  /** The profile that owns the bill, where an edit goes. */
  profile_id?: number | null
  name: string
  amount: number
  due_date: string
  category_id?: number | null
  frequency: string
  type?: BillKind
  autopay: boolean | number
}

export type BillForm = Form<BillFormValues> & {
  /** Fill the form for a new bill of `kind`, or with `bill` to edit it. */
  open: (bill?: EditableBill | null, kind?: BillKind) => void
}

const blank = (kind: BillKind): BillFormValues => ({
  name: '',
  amount: '',
  due_date: '',
  category_id: '',
  frequency: 'monthly',
  type: kind,
  autopay: false,
})

/**
 * The amount as typed: a number when it reads as one, the text when it does not, so the rules say
 * what is wrong with it, and null when it is blank.
 */
function amountOf(text: string): number | string | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  return parseDecimalInput(trimmed) ?? trimmed
}

/** The body the dialog sends, for a new bill and an edit alike. */
export function billBody(values: BillFormValues): Record<string, unknown> {
  return {
    name: values.name,
    amount: amountOf(values.amount),
    dueDate: values.due_date,
    category_id: values.category_id ? Number(values.category_id) : null,
    frequency: values.frequency,
    autopay: values.autopay,
    type: values.type,
  }
}

/**
 * The body an edit sends: only the fields whose value differs from what the dialog opened with,
 * each compared as `billBody` would send it (so 12.5 typed as "12,50" is no change). Empty when
 * nothing changed.
 */
export function billEditBody(
  opened: BillFormValues,
  values: BillFormValues
): Record<string, unknown> {
  return changedFields(billBody(opened), billBody(values))
}

export interface BillFormOptions {
  /** After a save: close the dialog. The form itself is reset by `open`. */
  onSaved: () => void
}

export function createBillForm(options: BillFormOptions): BillForm {
  /** The bill an edit opened, which its check compares against. Null for a new one. */
  let editing: EditableBill | null = null
  /** The values an edit opened with, which its body is compared against. */
  let opened: BillFormValues = blank('bill')

  const form = createForm<BillFormValues>({
    initial: blank('bill'),
    check: (values) => {
      const body = billBody(values)
      return fieldErrorsOf(editing ? checkBillEdit(body, editing) : checkBillCreate(body))
    },
    send: async (values) => {
      const name = values.name.trim()
      if (editing) {
        const changed = billEditBody(opened, values)
        if (Object.keys(changed).length > 0) {
          await apiPut(`/api/bills/${editing.id}`, changed, { profileId: editing.profile_id })
        }
        showToast(`Saved your changes to "${name}".`, 'success')
        return
      }
      await apiPost('/api/bills', billBody(values))
      const list = values.type === 'subscription' ? 'subscriptions' : 'bills'
      showToast(`Added "${name}" to your ${list}.`, 'success')
    },
    saved: () => {
      options.onSaved()
    },
    failure: "Couldn't save the bill. Try again.",
  })

  const open = (bill?: EditableBill | null, kind: BillKind = 'bill') => {
    editing = bill ?? null
    opened = bill
      ? {
          name: bill.name,
          amount: String(bill.amount),
          due_date: bill.due_date ?? '',
          category_id: bill.category_id ? String(bill.category_id) : '',
          frequency: bill.frequency || 'monthly',
          type: bill.type === 'subscription' ? 'subscription' : 'bill',
          autopay: Boolean(bill.autopay),
        }
      : blank(kind)
    form.reset({ ...opened })
  }

  return Object.assign(form, { open })
}
