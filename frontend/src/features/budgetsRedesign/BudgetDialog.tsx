/**
 * A category's budget for the month on the page, a form on a line (components/lineForm): from "Add allocation",
 * which asks for which category, and on a phone from a category's row, which stands as its title then. The form,
 * what it checks and what it sends are in budgetForm.ts.
 */
import { Show } from 'solid-js'
import { shortSymbol } from '../../../../shared/i18n/format'
import {
  AmountMark,
  CategoryMark,
  ChoiceLine,
  FactLine,
  FormDialog,
  LineForm,
  LineIcon,
  SwitchLine,
  TextLine,
} from '../../components/lineForm'
import ProfileOwnerBadge from '../../components/ProfileOwnerBadge'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { WORDS } from '../../core/words.messages'
import { BUDGET_DIALOG } from './budgetDialog.messages'
import { wholeMoney } from './budgetsMath'
import type { JSX } from 'solid-js'
import type { Choice } from '../../components/lineForm'
import type { BudgetForm } from '../budgetForm'
import type { CategoryAllocation } from './budgetsMath'

/** What one press under the limit adds or takes. */
const NUDGE = 50

export default function BudgetDialog(props: {
  form: BudgetForm
  /** The month it is for, in words: "December 2026". */
  month: string
  /** The category it was opened from. Left out, the form asks. */
  row?: CategoryAllocation
  /** Whose the category is, where several profiles' stand on the page. */
  owner?: number | null
  /** The categories it can be set for. */
  categories: readonly CategoryAllocation[]
  /** A category's name, with whose it is where names could repeat. */
  labelOf: (category: CategoryAllocation) => string
  /** View only: it shows what is set. */
  locked?: boolean
  onChoose: (category: CategoryAllocation) => void
  onClose: () => void
}): JSX.Element {
  const values = () => props.form.values
  const choices = (): Choice[] =>
    props.categories.map((category) => ({
      value: String(category.category_id),
      label: props.labelOf(category),
      icon: () => <CategoryMark name={category.category_name} icon={category.category_icon} />,
    }))
  const chosen = () =>
    props.row ?? props.categories.find((one) => String(one.category_id) === values().category_id)
  const nudgeBy = () => wholeMoney(NUDGE, formatCurrency)
  return (
    <FormDialog
      form={props.form}
      title={props.row?.category_name ?? BUDGET_DIALOG.title}
      titleId="budgets-allocate-title"
      testId="budgets-allocate-modal"
      noticeTestId="budgets-allocate-notice"
      closeLabel={BUDGET_DIALOG.close}
      locked={props.locked}
      beside={
        <Show when={props.owner !== undefined}>
          <ProfileOwnerBadge profileId={props.owner ?? null} testId="budgets-allocate-owner" />
        </Show>
      }
      onClose={props.onClose}
      submit={WORDS.save}
      submitTestId="budget-form-submit"
    >
      <LineForm
        start={props.row || values().category_id !== '' ? props.locked !== true : 'category_id'}
      >
        <Show when={!props.row}>
          <ChoiceLine
            form={props.form}
            name="category_id"
            label={BUDGET_DIALOG.category}
            icon={<LineIcon name="category" />}
            look="rounds"
            testId="budget-form-category"
            choices={choices()}
            value={values().category_id}
            onInput={(id) => {
              const category = props.categories.find((one) => String(one.category_id) === id)
              if (category) props.onChoose(category)
            }}
          />
        </Show>
        <FactLine
          name="spent"
          icon={<LineIcon name={chosen() ? 'receipt' : 'date'} />}
          label={chosen() ? props.month : BUDGET_DIALOG.month}
          testId="budget-form-spent"
        >
          <Show when={chosen()} fallback={props.month}>
            {(category) => BUDGET_DIALOG.spent({ amount: formatCurrency(category().spent) })}
          </Show>
        </FactLine>
        <TextLine
          form={props.form}
          name="amount"
          label={BUDGET_DIALOG.limit}
          icon={<AmountMark currency={getLocalCurrency()} />}
          look="amount"
          sign={shortSymbol(getLocalCurrency())}
          testId="budget-form-amount"
          disabled={props.locked}
          nudge={{
            by: NUDGE,
            less: BUDGET_DIALOG.less({ amount: nudgeBy() }),
            more: BUDGET_DIALOG.more({ amount: nudgeBy() }),
          }}
          value={values().amount}
          onInput={(amount) => props.form.set('amount', amount)}
        />
        <SwitchLine
          name="rollover_enabled"
          label={BUDGET_DIALOG.rollover}
          icon={<LineIcon name="carry" />}
          testId="budget-form-rollover"
          disabled={props.locked}
          on={values().rollover_enabled}
          onChange={(on) => props.form.set('rollover_enabled', on)}
        />
      </LineForm>
    </FormDialog>
  )
}
