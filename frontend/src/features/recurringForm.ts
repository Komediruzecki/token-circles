/**
 * The form a recurring transaction is added and changed in (transactionsRedesign/RecurringDialog.tsx),
 * written down once: its values, the check it runs before sending, the calls, and the toast that says it
 * worked.
 *
 * The check is the one both runtimes run (shared/recurringSchema.ts), so a blank description, an
 * amount of zero or a transfer without its accounts is said under its field, in the same words, before
 * anything is sent. A refused save used to say what
 * the transaction rules or zod said, in a toast ("Transaction amount must be a positive number",
 * "Validation failed"), with nothing in the dialog marked, and a description or a next date left
 * blank was saved on the Worker.
 *
 * The amount is read as every amount is (core/typedNumber.ts: "1.150" is 1150). An edit opens with
 * the amount to the cent, so a rule stored with a sum's float error (0.30000000000000004) opens as 0.3
 * and saves, and one of 123.456 opens as 123.46, not as a text that reads back as 123456.
 *
 * The day of the month is not asked: it is the next date's. It is saved with a monthly one, so that one
 * due on the 31st goes back to the 31st after a short month (shared/calendarMonths.ts), and left as it is
 * stored until its next date is changed. The last day of a month of 30 or fewer can mean two things, its
 * 30th or the month's end, so there the form asks (`last_day`); "Last day" in the calendar says it.
 *
 * An edit checks only what it changes, as the runtimes do: a rule an older version stored (no
 * description, a type or a frequency the form does not offer, another profile's account) opens
 * with that select blank and can still have its amount changed.
 */
import { createSignal } from 'solid-js'
import { daysInMonth } from '../../../shared/calendarMonths'
import { calendarDay } from '../../../shared/dateFormat'
import { checkRecurringCreate, checkRecurringEdit } from '../../../shared/recurringSchema'
import { fieldErrorsOf } from '../../../shared/refusal'
import { createForm } from '../components/form'
import { api, showToast } from '../core/api'
import { sentAmount, writeAmount } from '../core/typedNumber'
import { localToday } from '../utils/period'
import { RECURRING_FORM } from './recurringForm.messages'
import type { Form } from '../components/form'
import type { RecurringTransaction } from '../types/models'

export interface RecurringFormValues {
  description: string
  amount: string
  /** expense, income or transfer. */
  type: string
  /** daily, weekly, monthly or yearly. */
  frequency: string
  next_date: string
  /** It keeps to every month's last day. Asked, and sent, only while the next date `endsShortMonth`. */
  last_day: boolean
  /** An account's id, or '' for none. */
  account_id: string
  /** A transfer's destination account's id, or ''. */
  transfer_account_id: string
  /** A category's id, or '' for none. */
  category_id: string
  notes: string
}

/** A rule as the section lists it, to open it for editing. */
export type ListedRule = Pick<
  RecurringTransaction,
  | 'id'
  | 'description'
  | 'amount'
  | 'type'
  | 'frequency'
  | 'day_of_month'
  | 'next_date'
  | 'category_id'
  | 'account_id'
  | 'transfer_account_id'
  | 'notes'
>

export type RecurringForm = Form<RecurringFormValues> & {
  /** The rule being edited, or null while the form is closed or adding one. */
  editing: () => ListedRule | null
  /** Whether the dialog is open, for a new rule or an edit. */
  isOpen: () => boolean
  /** Open the dialog for a new rule, due today. */
  openNew: () => void
  /** Open the dialog on `rule`, with its values. */
  openEdit: (rule: ListedRule) => void
  /** Close it, sending nothing. */
  close: () => void
}

const blank = (): RecurringFormValues => ({
  description: '',
  amount: '',
  type: 'expense',
  frequency: 'monthly',
  next_date: localToday(),
  last_day: false,
  account_id: '',
  transfer_account_id: '',
  category_id: '',
  notes: '',
})

/** An id, or null for none. */
const idOf = (value: string): number | null => (value ? Number(value) : null)

/** What a stored one decides about the body: its amount to the cent, and its day while the date stays. */
type Stored = Pick<ListedRule, 'amount'> &
  Partial<Pick<ListedRule, 'day_of_month' | 'next_date' | 'frequency'>>

/** The day a rule keeps to that falls on every month's last. */
const LAST = 31

/** Whether a monthly one's next date is the last day of a month that has no 31st. */
export function endsShortMonth(values: { frequency: string; next_date: string }): boolean {
  const date = calendarDay(values.next_date)
  if (values.frequency !== 'monthly' || date === null) return false
  return date.day < LAST && date.day === daysInMonth(date.year, date.month)
}

/** The day of the month a monthly one keeps to. */
function dayOf(values: RecurringFormValues, stored: Stored | null): number | null {
  const asked = endsShortMonth(values)
  if (asked && values.last_day) return LAST
  const untouched =
    stored !== null &&
    values.next_date === stored.next_date &&
    values.frequency === stored.frequency
  // One that kept to every month's last day, turned off, keeps to this day.
  if (untouched && !(asked && stored.day_of_month === LAST)) return stored.day_of_month ?? null
  return values.frequency === 'monthly' ? (calendarDay(values.next_date)?.day ?? null) : null
}

/** The body the dialog sends. Only a transfer goes to a second account. */
export function recurringBody(
  values: RecurringFormValues,
  stored: Stored | null = null
): Record<string, unknown> {
  return {
    description: values.description,
    amount: sentAmount(values.amount, stored?.amount),
    type: values.type,
    frequency: values.frequency,
    day_of_month: dayOf(values, stored),
    next_date: values.next_date,
    category_id: idOf(values.category_id),
    account_id: idOf(values.account_id),
    transfer_account_id: values.type === 'transfer' ? idOf(values.transfer_account_id) : null,
    notes: values.notes.trim() || null,
  }
}

const text = (value: number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value)

export function createRecurringForm(): RecurringForm {
  const [editing, setEditing] = createSignal<ListedRule | null>(null)
  const [isOpen, setOpen] = createSignal(false)

  const form = createForm<RecurringFormValues>({
    initial: blank(),
    check: (values) => {
      const stored = editing()
      const body = recurringBody(values, stored)
      return fieldErrorsOf(stored ? checkRecurringEdit(body, stored) : checkRecurringCreate(body))
    },
    send: async (values) => {
      const stored = editing()
      const body = recurringBody(values, stored) as Partial<RecurringTransaction>
      const name = values.description.trim()
      if (stored) {
        await api.updateRecurring(stored.id, body)
        showToast(name ? RECURRING_FORM.saved({ name }) : RECURRING_FORM.savedUnnamed, 'success')
        return
      }
      await api.createRecurring(body as Parameters<typeof api.createRecurring>[0])
      showToast(RECURRING_FORM.added({ name }), 'success')
    },
    saved: () => {
      close()
    },
    failure: () => RECURRING_FORM.failure,
  })

  const openNew = () => {
    setEditing(null)
    form.reset(blank())
    setOpen(true)
  }
  const openEdit = (rule: ListedRule) => {
    setEditing({ ...rule })
    form.reset({
      description: rule.description || '',
      // To the cent: a rule stored as 0.30000000000000004 (a sum with a float error) would open
      // as that text, and one of 123.456 would read back as 123456.
      amount: writeAmount(rule.amount),
      type: rule.type,
      frequency: rule.frequency,
      next_date: rule.next_date || localToday(),
      last_day: rule.day_of_month === LAST,
      account_id: text(rule.account_id),
      transfer_account_id: text(rule.transfer_account_id),
      category_id: text(rule.category_id),
      notes: rule.notes || '',
    })
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    setEditing(null)
    form.reset(blank())
  }

  return Object.assign(form, { editing, isOpen, openNew, openEdit, close })
}
