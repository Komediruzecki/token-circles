/**
 * Adding money to a savings goal, from its card: one question on a line (components/lineForm). Under it stand
 * what the goal gets every month, or a few round amounts where it has none, and all that is still missing.
 * A goal that is reached can take more, but nothing is offered for it.
 */
import { shortSymbol } from '../../../../shared/i18n/format'
import {
  AmountMark,
  FactLine,
  FormDialog,
  LineForm,
  LineIcon,
  TextLine,
} from '../../components/lineForm'
import { getLocalCurrency } from '../../core/api'
import { formatShortCurrency } from '../../core/shortCurrency'
import { WORDS } from '../../core/words.messages'
import { GOAL_DIALOGS } from './goalDialogs.messages'
import { monthlyPace } from './goalsMath'
import type { JSX } from 'solid-js'
import type { ContributionForm } from '../goalForm'

/** What is offered for a goal with no monthly amount. */
const ROUND = [50, 100, 250]

export default function AddFundsDialog(props: {
  form: ContributionForm
  goal: {
    name: string
    current_amount: number
    target_amount: number
    monthly_contribution?: number | null
  }
  onClose: () => void
}): JSX.Element {
  const offers = () => {
    const missing = props.goal.target_amount - props.goal.current_amount
    if (missing <= 0) return []
    const pace = monthlyPace(props.goal.monthly_contribution)
    return [
      ...(pace > 0 ? [pace] : ROUND)
        .filter((amount) => amount < missing)
        .map((amount) => ({ amount, label: formatShortCurrency(amount) })),
      { amount: missing, label: GOAL_DIALOGS.rest({ amount: formatShortCurrency(missing) }) },
    ]
  }
  return (
    <FormDialog
      form={props.form}
      title={GOAL_DIALOGS.addTo({ name: props.goal.name })}
      titleId="goal-contribute-title"
      testId="goal-contribute-form"
      noticeTestId="goal-contribute-notice"
      closeLabel={GOAL_DIALOGS.closeAdd}
      cancelTestId="goal-contribute-cancel"
      onClose={props.onClose}
      submit={WORDS.add}
      savingLabel={WORDS.adding}
      submitTestId="goal-contribute-submit"
    >
      <LineForm start>
        <FactLine
          name="saved"
          icon={<LineIcon name="check" />}
          label={GOAL_DIALOGS.ofTarget({ amount: formatShortCurrency(props.goal.target_amount) })}
          testId="goal-contribute-saved"
        >
          {GOAL_DIALOGS.saved({ amount: formatShortCurrency(props.goal.current_amount) })}
        </FactLine>
        <TextLine
          form={props.form}
          name="amount"
          label={GOAL_DIALOGS.amount}
          icon={<AmountMark currency={getLocalCurrency()} />}
          look="amount"
          sign={shortSymbol(getLocalCurrency())}
          testId="goal-contribute-amount"
          offers={offers()}
          value={props.form.values.amount}
          onInput={(amount) => props.form.set('amount', amount)}
        />
      </LineForm>
    </FormDialog>
  )
}
