/**
 * Setting a category's budget for a month: how much, and whether what is left of it is carried over. Budgets
 * opens it for a new one (Add allocation) and, on a phone, from a category's row.
 *
 * The amount is the month's one budget for the category (POST /api/budgets/allocate, which changes the
 * month's budget when it has one), and rollover is a setting of that budget, so it is sent after it. What was
 * not changed is not sent: a View only member's page, a second try after rollover alone failed.
 *
 * The budget goes to the profile that owns the category (`profileOf`): with several profiles
 * selected, the Budgets page lists every selected profile's categories, and a budget for another
 * profile's category sent as the active one was refused at the category.
 *
 * The check is the one both runtimes run (shared/budgetSchema.ts): an amount of zero or more, to
 * the cent, read as every amount is (core/typedNumber.ts: "1.150" is 1150).
 */
import { checkAllocation } from '../../../shared/budgetSchema'
import { formatDate } from '../../../shared/dateFormat'
import { fieldErrorsOf } from '../../../shared/refusal'
import { createForm } from '../components/form'
import { createdRow } from '../core/afterLostAnswer'
import { apiGet, apiPost, apiPut, formatCurrency, showToast } from '../core/api'
import { asOneWrite } from '../core/dataVersions'
import { sentAmount, writeAmount } from '../core/typedNumber'
import { BUDGET_FORM } from './budgetForm.messages'
import type { Form } from '../components/form'

export interface BudgetFormValues {
  /** The category's id. */
  category_id: string
  amount: string
  /** What is left of it at the month's end is carried over to the next. */
  rollover_enabled: boolean
}

/** A category's budget for the month as it is stored; one it has none of yet has no `id`. */
export interface StoredBudget {
  category_id: number
  id: number | null
  amount: number | null
  rollover_enabled: boolean
}

export type BudgetForm = Form<BudgetFormValues> & {
  /** Fills the form for a category, or for none: then it asks for which. */
  open: (budget: StoredBudget | null) => void
  /** Another category, with the budget it has: an amount typed already stays. */
  choose: (budget: StoredBudget) => void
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
  values: Pick<BudgetFormValues, 'category_id' | 'amount'>,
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
  /** The budget the dialog opened on: what its category has for the month. */
  let opened: StoredBudget | null = null
  /** The same, while the dialog is still on that category. */
  const stored = (values: BudgetFormValues) =>
    opened !== null && String(opened.category_id) === values.category_id ? opened : null
  /**
   * The amount as it opened: nothing to check or write. A budget stored with a sum's float error
   * (0.6000000000000001) is one the cents rule refuses, and it was not changed.
   */
  const sameAmount = (values: BudgetFormValues) => {
    const amount = stored(values)?.amount ?? null
    return amount !== null && budgetBody(values, amount).amount === amount
  }
  const form = createForm<BudgetFormValues>({
    initial: { category_id: '', amount: '', rollover_enabled: false },
    check: (values) =>
      sameAmount(values)
        ? {}
        : fieldErrorsOf(checkAllocation(budgetBody(values, stored(values)?.amount ?? null))),
    send: (values) =>
      asOneWrite(async () => {
        const category_id = Number(values.category_id)
        const owner = options.profileOf?.(category_id)
        const to = owner === undefined || owner === null ? undefined : { profileId: owner }
        const month = options.month()
        const before = stored(values)
        const name = options.nameOf(category_id)
        let id = before?.id ?? null
        const amountMoved = !sameAmount(values)
        if (amountMoved) {
          const body = budgetBody(values, before?.amount ?? null)
          const answer = await apiPost<{ id: number }>(
            `/api/budgets/allocate?month=${encodeURIComponent(month)}`,
            body,
            to
          )
          const amount = Number(body.amount)
          // Its id is what rollover is turned on by. An answer that was lost is read again.
          if (id === null && values.rollover_enabled) {
            const row = await createdRow(
              answer,
              () =>
                apiGet<{ id: number; category_id: number; start_date: string }[]>(
                  '/api/budgets',
                  'active',
                  to
                ),
              (budget) => budget.category_id === category_id && budget.start_date.startsWith(month)
            )
            id = row?.id ?? null
          }
          // Saved: a second try, after rollover alone failed, does not send it again.
          opened = { category_id, id, amount, rollover_enabled: before?.rollover_enabled ?? false }
          const set = { month: monthName(month), amount: formatCurrency(amount) }
          showToast(
            name === undefined ? BUDGET_FORM.setUnnamed(set) : BUDGET_FORM.set({ ...set, name }),
            'success'
          )
        }
        if (values.rollover_enabled === (before?.rollover_enabled ?? false)) return
        if (id === null) throw new Error('The budget has no id to turn rollover on by')
        await apiPut(
          `/api/budgets/${String(id)}/rollover`,
          { rollover_enabled: values.rollover_enabled },
          to
        )
        if (amountMoved) return
        const turned = values.rollover_enabled ? BUDGET_FORM.rolls : BUDGET_FORM.rollsNot
        showToast(turned({ name: name ?? '' }), 'success')
      }),
    saved: () => {
      options.onSaved()
    },
    failure: () => BUDGET_FORM.failure,
  })

  // The amount to the cent: a budget stored as 0.6000000000000001 (a sum with a float error, from
  // an older row or an API client) opened as that text, and the cents rule refused to save it.
  const written = (budget: StoredBudget | null) =>
    budget === null || budget.amount === null ? '' : writeAmount(budget.amount)
  const open = (budget: StoredBudget | null) => {
    opened = budget
    form.reset({
      category_id: budget ? String(budget.category_id) : '',
      amount: written(budget),
      rollover_enabled: budget?.rollover_enabled ?? false,
    })
  }
  const choose = (budget: StoredBudget) => {
    const typed = form.values.amount !== written(opened)
    opened = budget
    form.set('category_id', String(budget.category_id))
    form.set('rollover_enabled', budget.rollover_enabled)
    if (!typed) form.set('amount', written(budget))
  }

  return Object.assign(form, { open, choose })
}
