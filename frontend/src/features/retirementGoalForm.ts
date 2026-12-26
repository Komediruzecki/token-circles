/**
 * The Retirement page's goal dialog, written down once: its values, the body it sends, the check
 * it runs before sending, and the toast that says it worked.
 *
 * The check is the one both runtimes run (shared/retirementGoalSchema.ts), so a missing name, an
 * age outside 18 to 100 or a return over 20 % is caught here, in the same words, before anything
 * is sent, and a field the runtime refuses is marked the same way. Every refused save used to say
 * "Failed to save retirement goal" in a toast, whatever was wrong, with nothing in the dialog
 * marked.
 *
 * The date field is the goal's `deadline`, the name the runtimes refuse it under, so their words
 * land under it. The body sends it as `target_date`, as the page always has.
 *
 * An edit checks only what it changes, as the runtimes do: a goal an older version stored under no
 * rules can still be renamed. The dialog opens on the values as stored, so what it sends back
 * unchanged is the same value.
 */
import { createSignal } from 'solid-js'
import { fieldErrorsOf } from '../../../shared/refusal'
import {
  checkRetirementGoalCreate,
  checkRetirementGoalEdit,
  RETIREMENT_AGE_MAX,
  RETIREMENT_AGE_MIN,
} from '../../../shared/retirementGoalSchema'
import { createForm } from '../components/form'
import { apiPost, apiPut, showToast } from '../core/api'
import { sentAmount, typedQuantity, writeAmount, writeQuantity } from '../core/typedNumber'
import { RETIREMENT } from './retirementRedesign/retirement.messages'
import type { Form } from '../components/form'

export interface RetirementGoalValues {
  name: string
  target_amount: string
  current_amount: string
  /** The target date, YYYY-MM-DD, or blank for none. Sent as `target_date`. */
  deadline: string
  monthly_contribution: string
  expected_return_rate: string
  current_age: string
  retirement_age: string
}

/** A goal as the page holds one, to open it for editing: its values as stored. */
export interface EditableRetirementGoal {
  id: number
  name: string
  target_amount: number | null
  current_amount: number | null
  deadline: string | null
  monthly_contribution: number | null
  expected_return_rate: number | null
  current_age: number | null
  retirement_age: number | null
}

export type RetirementGoalForm = Form<RetirementGoalValues> & {
  /** The goal an edit opened, or null for a new one. */
  editing: () => EditableRetirementGoal | null
  /** Fill the form for a new goal, whose `age` the plan may know, or with `goal` to edit it. */
  open: (goal?: EditableRetirementGoal | null, age?: number | null) => void
}

const BLANK: RetirementGoalValues = {
  name: '',
  target_amount: '',
  current_amount: '',
  deadline: '',
  monthly_contribution: '',
  expected_return_rate: '',
  current_age: '',
  retirement_age: '',
}

/** A stored amount as the dialog shows it: blank for none, to the cent. */
const shownAmount = (value: number | null | undefined): string =>
  value === null || value === undefined ? '' : writeAmount(value)

/** A stored rate or age as the dialog shows it: blank for none, every decimal it has. */
const shown = (value: number | null | undefined): string =>
  value === null || value === undefined ? '' : writeQuantity(value)

/** What the dialog sends: every field it shows, the date as `target_date`. */
export function retirementGoalBody(
  values: RetirementGoalValues,
  stored: Partial<
    Record<'target_amount' | 'current_amount' | 'monthly_contribution', number | null>
  > | null = null
): Record<string, unknown> {
  return {
    name: values.name,
    target_amount: sentAmount(values.target_amount, stored?.target_amount),
    current_amount: sentAmount(values.current_amount, stored?.current_amount),
    target_date: values.deadline,
    monthly_contribution: sentAmount(values.monthly_contribution, stored?.monthly_contribution),
    expected_return_rate: typedQuantity(values.expected_return_rate),
    current_age: typedQuantity(values.current_age),
    retirement_age: typedQuantity(values.retirement_age),
  }
}

export interface RetirementGoalFormOptions {
  /** After a save: close the dialog. The form itself is reset by `open`. */
  onSaved: () => void
}

export function createRetirementGoalForm(options: RetirementGoalFormOptions): RetirementGoalForm {
  /** The goal an edit opened, which its check compares against. Null for a new one. */
  const [editing, setEditing] = createSignal<EditableRetirementGoal | null>(null)

  const form = createForm<RetirementGoalValues>({
    initial: BLANK,
    check: (values) => {
      const goal = editing()
      const body = retirementGoalBody(values, goal)
      return fieldErrorsOf(
        goal ? checkRetirementGoalEdit(body, goal) : checkRetirementGoalCreate(body)
      )
    },
    send: async (values) => {
      const goal = editing()
      const body = retirementGoalBody(values, goal)
      const name = values.name.trim()
      if (goal) {
        await apiPut(`/api/retirement-goals/${goal.id}`, body)
        showToast(RETIREMENT.goalSaved({ goal: name }), 'success')
        return
      }
      await apiPost('/api/retirement-goals', body)
      showToast(RETIREMENT.goalAdded({ goal: name }), 'success')
    },
    saved: () => {
      options.onSaved()
    },
    failure: () => RETIREMENT.goalNotSaved,
  })

  const open = (goal?: EditableRetirementGoal | null, age?: number | null) => {
    setEditing(goal ?? null)
    const known = typeof age === 'number' && age >= RETIREMENT_AGE_MIN && age <= RETIREMENT_AGE_MAX
    form.reset(
      goal
        ? {
            name: goal.name,
            target_amount: shownAmount(goal.target_amount),
            current_amount: shownAmount(goal.current_amount),
            // A date input shows a day, and older rows can carry a time after it.
            deadline: (goal.deadline ?? '').slice(0, 10),
            monthly_contribution: shownAmount(goal.monthly_contribution),
            expected_return_rate: shown(goal.expected_return_rate),
            current_age: shown(goal.current_age),
            retirement_age: shown(goal.retirement_age),
          }
        : { ...BLANK, current_age: known ? String(age) : '' }
    )
  }

  return Object.assign(form, { open, editing })
}
