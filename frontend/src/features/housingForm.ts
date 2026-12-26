/**
 * The form that adds a housing expense on the Housing page, written down once: its values, the check it
 * runs before sending, the call, and the toast that says it worked. HousingDialog.tsx draws it.
 *
 * The check is the one both runtimes run (shared/housingSchema.ts), so a blank name or an amount of
 * zero is said at its question, in the same words, before anything is sent.
 *
 * The amount is read as every amount is (core/typedNumber.ts: "1.150" is 1150). When it falls due is one
 * question here, a day, and two fields of the body, its month and its day: what either is refused for is
 * said at that question.
 */
import { shiftMonth } from '../../../shared/calendarMonths'
import { calendarDay, formatDate } from '../../../shared/dateFormat'
import { checkHousingCreate } from '../../../shared/housingSchema'
import { fieldErrorsOf } from '../../../shared/refusal'
import { createForm } from '../components/form'
import { apiPost, showToast } from '../core/api'
import { ApiError } from '../core/apiError'
import { typedAmount } from '../core/typedNumber'
import { localMonth, localToday } from '../utils/period'
import { HOUSING_DIALOG } from './housingDialog.messages'
import type { FieldErrors } from '../../../shared/refusal'
import type { Form } from '../components/form'

export interface HousingFormValues {
  type: string
  property_name: string
  monthly_amount: string
  /** The day it falls due, YYYY-MM-DD: its month and its day are stored, for every year. */
  due: string
  autopay: boolean
  notes: string
}

export type HousingForm = Form<HousingFormValues> & {
  /** Fill the form for a new expense: rent, due on the next 1st. */
  open: () => void
}

/** This month on the person's calendar, 1 to 12. */
const thisMonth = (): number => Number(localMonth().slice(5, 7))

/** The next 1st there is: today, or next month's. */
function nextFirst(): string {
  const today = localToday()
  return today.endsWith('-01') ? today : `${shiftMonth(today.slice(0, 7), 1)}-01`
}

const blank = (): HousingFormValues => ({
  type: 'rent',
  property_name: '',
  monthly_amount: '',
  due: nextFirst(),
  autopay: false,
  notes: '',
})

/** The body the dialog sends. With no day it falls due on the 1st of this month (shared/housingSchema.ts). */
export function housingBody(values: HousingFormValues): Record<string, unknown> {
  const due = calendarDay(values.due)
  return {
    type: values.type,
    property_name: values.property_name,
    monthly_amount: typedAmount(values.monthly_amount),
    due_month: due?.month ?? null,
    due_day: due?.day ?? null,
    autopay: values.autopay,
    notes: values.notes,
  }
}

/** Why the body was refused, by the form's questions. */
function byQuestion({ due_month, due_day, ...rest }: Readonly<FieldErrors>): FieldErrors {
  const due = due_month ?? due_day
  return due === undefined ? rest : { ...rest, due }
}

export interface HousingFormOptions {
  /** After a save: close the dialog. The form itself is reset by `open`. */
  onSaved: () => void
}

export function createHousingForm(options: HousingFormOptions): HousingForm {
  const form = createForm<HousingFormValues>({
    initial: blank(),
    check: (values) => {
      const wrong = byQuestion(
        fieldErrorsOf(checkHousingCreate(housingBody(values), { month: thisMonth() }))
      )
      if (values.due.trim() !== '' && calendarDay(values.due) === null) {
        wrong.due = HOUSING_DIALOG.dueUnread({ day: formatDate(localToday(), 'dayMonth') })
      }
      return wrong
    },
    send: async (values) => {
      try {
        await apiPost('/api/housing', housingBody(values))
      } catch (error) {
        if (!(error instanceof ApiError)) throw error
        throw new ApiError(error.status, error.message, byQuestion(error.fields))
      }
      showToast(HOUSING_DIALOG.added({ name: values.property_name.trim() }), 'success')
    },
    saved: () => {
      options.onSaved()
    },
    failure: () => HOUSING_DIALOG.failure,
  })

  const open = () => {
    form.reset(blank())
  }

  return Object.assign(form, { open })
}
