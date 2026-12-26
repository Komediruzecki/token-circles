/**
 * The form that adds an extra payment to a loan, or changes a saved one (ExtraPaymentDialog.tsx): its
 * values, the body it sends, the check it runs before sending, and the toast that says it worked.
 *
 * The check is the one both runtimes run (shared/loanSchema.ts), so an amount of zero, one it
 * cannot read or one with a third decimal is caught here, in the same words, and a field the
 * runtime refuses is marked the same way. A refused save used to be a toast, the runtime's first
 * sentence or "Couldn't save the extra payment. Try again.", with nothing in the form marked.
 *
 * A change checks only what it changes, as the runtimes do: an extra payment that goes with a
 * payment a since-shortened term has passed keeps its month while its amount changes.
 *
 * It asks for the day it is paid, and sends the payment that day goes with. The day itself (`paid_on`)
 * goes too only where it counts: on a loan that follows its bank's plan, for a day that is no due date,
 * because then it owes interest for the days since. A due date and no day are the same plan there. On any
 * other loan a day would change how the rest is worked out, so one goes only where it was saved with one.
 * A loan whose first payment date cannot be read is asked for the payment instead.
 */
import { createSignal } from 'solid-js'
import { daysBetween } from '../../../../shared/calendarMonths'
import { calendarDay } from '../../../../shared/dateFormat'
import { addCalendarMonths, paymentsDueBy } from '../../../../shared/loanSchedule'
import { checkExtraPaymentCreate, checkExtraPaymentEdit } from '../../../../shared/loanSchema'
import { fieldErrorsOf } from '../../../../shared/refusal'
import { createForm } from '../../components/form'
import { apiPost, apiPut, formatDate, showToast } from '../../core/api'
import { sentAmount, typedQuantity, writeAmount } from '../../core/typedNumber'
import { LOAN_EXTRAS } from './loanExtras.messages'
import type { Form } from '../../components/form'
import type { SavedExtra } from './loanData'

export interface ExtraPaymentValues {
  /** The payment it goes with, counting the first as 1: asked where the loan has no dates. */
  month: string
  amount: string
  note: string
  /** YYYY-MM-DD it is paid: a due date, or a day of its own. */
  paid_on: string
}

/** The loan the form writes to, as the page has it now. */
export interface ExtraPaymentLoan {
  id: number
  name: string
  term_months: number
  /** The first payment's due date: a day is counted from it. */
  start_date?: string
  /** Its last payment as it stands, with the extra payments it has. */
  last_month?: number
  /** It follows its bank's plan: a day that is no due date owes interest of its own. */
  follows_bank?: boolean
}

/**
 * What the form sends. The runtimes trim the note. The day goes when there is one, and as none
 * when `hadDay` and it was taken off.
 */
export function extraPaymentBody(
  values: Omit<ExtraPaymentValues, 'paid_on'> & { paid_on?: string },
  hadDay = false,
  stored: { amount: number } | null = null
): Record<string, unknown> {
  return {
    month: typedQuantity(values.month),
    amount: sentAmount(values.amount, stored?.amount),
    note: values.note,
    ...(values.paid_on ? { paid_on: values.paid_on } : hadDay ? { paid_on: null } : {}),
  }
}

export type ExtraPaymentForm = Form<ExtraPaymentValues> & {
  isOpen: () => boolean
  /** Opens on a new one: with payment `month`, on its due date, unless the day is known. */
  start: (month: number, known?: { amount?: string; paid_on?: string }) => void
  /** Opens on `extra`, to change it. */
  open: (extra: SavedExtra) => void
  close: () => void
  /** The saved one being changed, or null while adding. */
  editing: () => SavedExtra | null
  /** Whether it asks for a day, or for a payment by its number. */
  dated: () => boolean
  /** Whether the day itself counts, and not only the payment it goes with. */
  dayCounts: () => boolean
  /** The payment the day goes with, its due date, and how many days later it is; null for none. */
  goesWith: () => { month: number; due: string; days: number } | null
}

export interface ExtraPaymentFormOptions {
  loan: () => ExtraPaymentLoan
  /** An amount as the page shows money. */
  money: (amount: number) => string
}

export function createExtraPaymentForm(options: ExtraPaymentFormOptions): ExtraPaymentForm {
  const [editing, setEditing] = createSignal<SavedExtra | null>(null)
  const [isOpen, setOpen] = createSignal(false)

  /** The due date of payment `month`, '' for a loan whose first one cannot be read. */
  const dueOf = (month: number) => addCalendarMonths(options.loan().start_date ?? '', month - 1)
  const dated = () => dueOf(1) !== ''
  const dayOf = (extra: SavedExtra) => extra.paidOn ?? dueOf(extra.month)
  const dayCounts = () => options.loan().follows_bank === true || Boolean(editing()?.paidOn)
  /** Whether a saved one's day is left as it is: then nothing about it is checked again or sent. */
  const dayKept = (values: ExtraPaymentValues) => {
    const saved = editing()
    return saved !== null && values.paid_on === dayOf(saved)
  }
  const paymentOf = (day: string) => paymentsDueBy(options.loan().start_date ?? '', day)

  /** The values as they go: the payment the day goes with, and the day where it counts. */
  const sent = (values: ExtraPaymentValues): ExtraPaymentValues => {
    const saved = editing()
    if (!dated()) return values
    if (saved && dayKept(values))
      return { ...values, month: String(saved.month), paid_on: saved.paidOn ?? '' }
    const month = paymentOf(values.paid_on) ?? 0
    const own = dayCounts() && dueOf(month) !== values.paid_on
    return { ...values, month: String(month), paid_on: own ? values.paid_on : '' }
  }

  const form = createForm<ExtraPaymentValues>({
    initial: { month: '1', amount: '', note: '', paid_on: '' },
    check: (values) => {
      const saved = editing()
      const { term_months: term, start_date: start, last_month: last = term } = options.loan()
      // The day is what was asked, so the rules read it, also where only its payment goes.
      const read = dated() && !dayKept(values) ? values : sent(values)
      const body = extraPaymentBody(read, Boolean(saved?.paidOn), saved)
      const errors = fieldErrorsOf(
        saved
          ? // The saved one as the check compares against it: its day as the runtimes store it.
            checkExtraPaymentEdit(body, { ...saved, paid_on: saved.paidOn ?? null }, term, start)
          : checkExtraPaymentCreate(body, Math.min(term, last), start)
      )
      return dated() && !calendarDay(values.paid_on)
        ? { ...errors, paid_on: LOAN_EXTRAS.dayMissing }
        : errors
    },
    send: async (values) => {
      const loan = options.loan()
      const saved = editing()
      const { month, paid_on: day } = sent(values)
      const body = extraPaymentBody(
        { ...values, month, paid_on: day },
        Boolean(saved?.paidOn),
        saved
      )
      const paidOn = day && formatDate(day)
      if (saved) {
        await apiPut(`/api/loans/${loan.id}/prepayments/${saved.ref}`, body)
        showToast(
          paidOn ? LOAN_EXTRAS.changedOn({ day: paidOn }) : LOAN_EXTRAS.changedWith({ n: month }),
          'success'
        )
        return
      }
      await apiPost(`/api/loans/${loan.id}/prepayments`, body)
      const added = { amount: options.money(Number(body.amount)), loan: loan.name }
      showToast(
        paidOn
          ? LOAN_EXTRAS.addedOn({ ...added, day: paidOn })
          : LOAN_EXTRAS.addedWith({ ...added, n: month }),
        'success'
      )
    },
    saved: () => {
      close()
    },
    failure: () => (editing() ? LOAN_EXTRAS.notChanged : LOAN_EXTRAS.notAdded),
  })
  const close = () => {
    setOpen(false)
    setEditing(null)
    form.reset()
  }

  return Object.assign(form, {
    isOpen,
    start: (month: number, known: { amount?: string; paid_on?: string } = {}) => {
      setEditing(null)
      form.reset({ month: String(month), amount: '', note: '', paid_on: dueOf(month), ...known })
      setOpen(true)
    },
    open: (extra: SavedExtra) => {
      setEditing(() => extra)
      form.reset({
        month: String(extra.month),
        amount: writeAmount(extra.amount),
        note: extra.note,
        paid_on: dayOf(extra),
      })
      setOpen(true)
    },
    close,
    editing,
    dated,
    dayCounts,
    goesWith: () => {
      const { term_months: term, last_month: last = term } = options.loan()
      const day = form.values.paid_on
      const month = paymentOf(day) ?? 0
      if (month < 1 || month > (editing() ? Math.max(term, editing()!.month) : last)) return null
      const due = dueOf(month)
      return { month, due, days: daysBetween(due, day) }
    },
  })
}
