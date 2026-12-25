/**
 * The Goals dialog's form (GoalDialog.tsx) and the "Add funds" one (AddFundsDialog.tsx), written down
 * once: their values, the check each runs before sending, the call, and the toast that says it worked.
 *
 * The checks are the ones both runtimes run (shared/goalSchema.ts), so a blank name or a target of
 * zero is caught here, in the same words, before anything is sent. Every refused save used to say
 * "Failed to save goal" or "Failed to add contribution" in a toast, with nothing in the dialog
 * marked.
 *
 * The date field is the goal's `deadline`, which is the name the runtimes refuse it under, so their
 * words land under it. The body still sends it as `target_date`, as the page always has: an older
 * Worker reads only that name.
 *
 * An edit checks only what it changes, as the runtimes do: a goal saved under older rules (a target
 * of zero, a name over 100 characters) can still be renamed.
 *
 * An edit and "Add funds" go to the profile that owns the goal (`profile_id`), not the active one:
 * with several profiles selected, the Goals page lists every selected profile's goals, and a change
 * to another profile's goal sent as the active one answered 404. A new goal goes to the active
 * profile.
 */
import { createSignal } from 'solid-js'
import { checkContribution, checkGoalCreate, checkGoalEdit } from '../../../shared/goalSchema'
import { fieldErrorsOf } from '../../../shared/refusal'
import { createForm } from '../components/form'
import { apiPost, apiPut, formatCurrency, showToast } from '../core/api'
import { changedFields } from '../core/changedFields'
import { sentAmount, typedAmount, writeAmount } from '../core/typedNumber'
import { localToday } from '../utils/period'
import { GOAL_FORM } from './goalForm.messages'
import type { Form } from '../components/form'

export interface GoalFormValues {
  name: string
  target_amount: string
  /** The target date, YYYY-MM-DD, or blank for none. Sent as `target_date`. */
  deadline: string
  monthly_contribution: string
  /** The linked category's id, or blank for a goal tracked by hand. */
  category_id: string
  tracking_start_date: string
}

/** A goal as the page holds one, to open it for editing. */
export interface EditableGoal {
  id: number
  /** The profile that owns the goal, where an edit goes. */
  profile_id?: number | null
  name: string
  target_amount: number
  /** What is saved so far, for the pace the dialog works out. */
  current_amount?: number
  monthly_contribution: number
  target_date: string | null
  category_id?: number | null
  tracking_start_date?: string | null
}

export type GoalForm = Form<GoalFormValues> & {
  /** The goal an edit opened, or null for a new one. */
  editing: () => EditableGoal | null
  /** Fill the form for a new goal, or with `goal` to edit it. */
  open: (goal?: EditableGoal | null) => void
}

const BLANK: GoalFormValues = {
  name: '',
  target_amount: '',
  deadline: '',
  monthly_contribution: '',
  category_id: '',
  tracking_start_date: '',
}

/** The body the page has always sent: the date as `target_date`, a category's start date. */
export function goalBody(
  values: GoalFormValues,
  stored: { target_amount: number; monthly_contribution?: number | null } | null = null
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: values.name,
    target_amount: sentAmount(values.target_amount, stored?.target_amount),
    target_date: values.deadline,
    monthly_contribution: sentAmount(values.monthly_contribution, stored?.monthly_contribution),
    category_id: values.category_id ? Number(values.category_id) : null,
  }
  // A category goal counts that category's transactions from this date on: today unless set.
  if (values.category_id) body.tracking_start_date = values.tracking_start_date || localToday()
  return body
}

export interface GoalFormOptions {
  /** After a save: close the dialog. The form itself is reset by `open`. */
  onSaved: () => void
}

export function createGoalForm(options: GoalFormOptions): GoalForm {
  /** The goal an edit opened, which its check compares against. Null for a new one. */
  const [editing, setEditing] = createSignal<EditableGoal | null>(null)
  /** The values an edit opened with: an edit sends only the fields that differ from them. */
  let opened: GoalFormValues = BLANK

  const form = createForm<GoalFormValues>({
    initial: BLANK,
    check: (values) => {
      const goal = editing()
      const body = goalBody(values, goal)
      return fieldErrorsOf(
        goal ? checkGoalEdit(body, goal) : checkGoalCreate(body, { today: localToday() })
      )
    },
    send: async (values) => {
      const name = values.name.trim()
      const goal = editing()
      if (goal) {
        // Only what changed, so an older tab cannot write its old values back (core/changedFields).
        const changed = changedFields(goalBody(opened, goal), goalBody(values, goal))
        if (Object.keys(changed).length > 0) {
          await apiPut(`/api/savings-goals/${goal.id}`, changed, {
            profileId: goal.profile_id,
          })
        }
        showToast(GOAL_FORM.saved({ name }), 'success')
        return
      }
      await apiPost('/api/savings-goals', goalBody(values))
      showToast(GOAL_FORM.added({ name }), 'success')
    },
    saved: () => {
      options.onSaved()
    },
    failure: () => GOAL_FORM.failure,
  })

  const open = (goal?: EditableGoal | null) => {
    setEditing(goal ?? null)
    opened = goal
      ? {
          name: goal.name,
          target_amount: writeAmount(goal.target_amount),
          deadline: goal.target_date ?? '',
          monthly_contribution: goal.monthly_contribution
            ? writeAmount(goal.monthly_contribution)
            : '',
          category_id: goal.category_id ? String(goal.category_id) : '',
          tracking_start_date: goal.tracking_start_date || '',
        }
      : BLANK
    form.reset({ ...opened })
  }

  return Object.assign(form, { open, editing })
}

export interface ContributionFormValues {
  amount: string
}

/** The goal "Add Funds" is open on. */
export interface ContributionTarget {
  id: number
  name: string
  /** The profile that owns the goal, where the money goes. */
  profile_id?: number | null
}

export type ContributionForm = Form<ContributionFormValues> & {
  /** Open the form on `goal`'s card, empty. */
  open: (goal: ContributionTarget) => void
}

export interface ContributionFormOptions {
  /** After the money is added: close the form. */
  onSaved: () => void
}

export function createContributionForm(options: ContributionFormOptions): ContributionForm {
  let goal: ContributionTarget | null = null

  const form = createForm<ContributionFormValues>({
    initial: { amount: '' },
    check: (values) => fieldErrorsOf(checkContribution({ amount: typedAmount(values.amount) })),
    send: async (values) => {
      if (!goal) return
      const amount = typedAmount(values.amount)
      await apiPost(
        `/api/savings-goals/${goal.id}/contribute`,
        { amount },
        { profileId: goal.profile_id }
      )
      showToast(
        GOAL_FORM.funded({ amount: formatCurrency(Number(amount)), name: goal.name }),
        'success'
      )
    },
    saved: () => {
      options.onSaved()
    },
    failure: () => GOAL_FORM.fundsFailure,
  })

  const open = (target: ContributionTarget) => {
    goal = target
    form.reset({ amount: '' })
  }

  return Object.assign(form, { open })
}
