/**
 * Setting a category's budget for a month, written down once: the Budgets page's Allocate dialog,
 * its Set Budget dialog on a category card, and the Set Budget dialog on the Categories page.
 *
 * Each sets the month's one budget for the category (POST /api/budgets/allocate, which changes the
 * month's budget when it has one). The two Set Budget dialogs used to add a budget on every save
 * (POST /api/budgets), so a category set twice had two budgets that month, and the Budgets page's
 * Allocate sent no month, so a budget allocated while another month was on screen landed on this
 * one.
 *
 * The budget goes to the profile that owns the category (`profileOf`): with several profiles
 * selected, the Budgets page lists every selected profile's categories, and a budget for another
 * profile's category sent as the active one was refused at the category.
 *
 * The check is the one both runtimes run (shared/budgetSchema.ts): an amount of zero or more, to
 * the cent, read as every amount is (core/typedNumber.ts: "1.150" is 1150). A refused save is said under the field;
 * "Failed to allocate budget" and "Failed to set budget" in a toast said nothing about which.
 */
import { checkAllocation } from '../../../shared/budgetSchema'
import { formatDate } from '../../../shared/dateFormat'
import { fieldErrorsOf } from '../../../shared/refusal'
import { createForm } from '../components/form'
import { apiPost, formatCurrency, showToast } from '../core/api'
import { sentAmount, writeAmount } from '../core/typedNumber'
import type { Form } from '../components/form'

export interface BudgetFormValues {
  /** The category's id. */
  category_id: string
  amount: string
}

export type BudgetForm = Form<BudgetFormValues> & {
  /** Fill the form for `categoryId`, with the month's budget for it when there is one. */
  open: (categoryId: number, amount?: number | null) => void
}

export interface BudgetFormOptions {
  /** The month the budget is for, YYYY-MM. */
  month: () => string
  /** The category's name, for the toast that says what was set. */
  nameOf: (categoryId: number) => string | undefined
  /** After a save: close the dialog. */
  onSaved: () => void
  /**
   * The profile that owns the category, where its budget goes. Left out, or answering nothing,
   * the active profile.
   */
  profileOf?: (categoryId: number) => number | null | undefined
}

/** The body the dialogs send: a monthly budget, for one category. */
export function budgetBody(
  values: BudgetFormValues,
  stored: number | null = null
): Record<string, unknown> {
  return {
    category_id: values.category_id ? Number(values.category_id) : null,
    amount: sentAmount(values.amount, stored),
    period: 'monthly',
  }
}

/** "October 2026", from "2026-10". */
export function monthName(month: string): string {
  return formatDate(month, 'monthLong')
}

export function createBudgetForm(options: BudgetFormOptions): BudgetForm {
  /** The budget the dialog opened on: its category's, and the amount stored for it. */
  let opened: { category_id: string; amount: number } | null = null
  /** The stored amount, while the dialog is still on its category. */
  const stored = (values: BudgetFormValues) =>
    opened && opened.category_id === values.category_id ? opened.amount : null
  /**
   * The budget as it opened: nothing to check or write. A budget stored with a sum's float error
   * (0.6000000000000001) is one the cents rule refuses, and it was not changed.
   */
  const unchanged = (values: BudgetFormValues) => {
    const amount = stored(values)
    return amount !== null && budgetBody(values, amount).amount === amount
  }
  const form = createForm<BudgetFormValues>({
    initial: { category_id: '', amount: '' },
    check: (values) =>
      unchanged(values) ? {} : fieldErrorsOf(checkAllocation(budgetBody(values, stored(values)))),
    send: async (values) => {
      const body = budgetBody(values, stored(values))
      const month = options.month()
      const profileId = options.profileOf?.(Number(values.category_id))
      if (!unchanged(values)) {
        await apiPost(
          `/api/budgets/allocate?month=${encodeURIComponent(month)}`,
          body,
          profileId === undefined || profileId === null ? undefined : { profileId }
        )
      }
      const name = options.nameOf(Number(values.category_id)) ?? 'the category'
      showToast(
        `Set the ${name} budget for ${monthName(month)} to ${formatCurrency(Number(body.amount))}.`,
        'success'
      )
    },
    saved: () => {
      options.onSaved()
    },
    failure: "Couldn't save the budget. Try again.",
  })

  // The amount to the cent: a budget stored as 0.6000000000000001 (a sum with a float error, from
  // an older row or an API client) opened as that text, and the cents rule refused to save it.
  const open = (categoryId: number, amount?: number | null) => {
    opened = amount ? { category_id: String(categoryId), amount } : null
    form.reset({
      category_id: String(categoryId),
      amount: amount ? writeAmount(amount) : '',
    })
  }

  return Object.assign(form, { open })
}
