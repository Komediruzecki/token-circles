/**
 * Adding a retirement goal, and changing one: a form on a line (components/lineForm). The form, what it
 * checks and what it sends are in features/retirementGoalForm.ts.
 */
import { shortSymbol } from '../../../../shared/i18n/format'
import { RETIREMENT_GOAL_NAME_MAX } from '../../../../shared/retirementGoalSchema'
import {
  AmountMark,
  DateLine,
  FormDialog,
  LineForm,
  LineIcon,
  TextLine,
} from '../../components/lineForm'
import { getLocalCurrency } from '../../core/api'
import { WORDS } from '../../core/words.messages'
import { RETIREMENT } from './retirement.messages'
import type { JSX } from 'solid-js'
import type { RetirementGoalForm } from '../retirementGoalForm'

export default function RetirementGoalDialog(props: {
  form: RetirementGoalForm
  onClose: () => void
}): JSX.Element {
  const values = () => props.form.values
  const editing = () => props.form.editing() !== null
  return (
    <FormDialog
      form={props.form}
      title={editing() ? RETIREMENT.editRetirementGoal : RETIREMENT.addRetirementGoal}
      titleId="retirement-modal-title"
      titleTestId="retirement-modal-title"
      testId="retirement-modal"
      overlayTestId="retirement-modal-overlay"
      noticeTestId="retirement-form-notice"
      closeLabel={RETIREMENT.closeGoal}
      closeTestId="retirement-modal-close"
      cancelTestId="retirement-modal-cancel"
      onClose={props.onClose}
      submit={editing() ? WORDS.save : WORDS.add}
      savingLabel={editing() ? undefined : WORDS.adding}
      submitTestId="retirement-modal-submit"
    >
      <LineForm
        start={!editing()}
        more={[
          {
            name: 'deadline',
            label: RETIREMENT.targetDate,
            filled: () => values().deadline !== '',
            draw: () => (
              <DateLine
                form={props.form}
                name="deadline"
                label={RETIREMENT.targetDate}
                icon={<LineIcon name="date" />}
                looks="far"
                optional
                testId="retirement-form-target-date"
                value={values().deadline}
                onInput={(day) => props.form.set('deadline', day)}
              />
            ),
          },
        ]}
      >
        <TextLine
          form={props.form}
          name="name"
          label={RETIREMENT.goalName}
          icon={<LineIcon name="goal" />}
          look="title"
          testId="retirement-form-name"
          maxlength={RETIREMENT_GOAL_NAME_MAX}
          value={values().name}
          onInput={(name) => props.form.set('name', name)}
        />
        <TextLine
          form={props.form}
          name="target_amount"
          label={RETIREMENT.target}
          icon={<AmountMark currency={getLocalCurrency()} />}
          look="amount"
          sign={shortSymbol(getLocalCurrency())}
          testId="retirement-form-target-amount"
          value={values().target_amount}
          onInput={(amount) => props.form.set('target_amount', amount)}
        />
        <TextLine
          form={props.form}
          name="current_amount"
          label={RETIREMENT.savedSoFar}
          icon={<LineIcon name="check" />}
          sign={shortSymbol(getLocalCurrency())}
          optional
          testId="retirement-form-current-amount"
          value={values().current_amount}
          onInput={(amount) => props.form.set('current_amount', amount)}
        />
        <TextLine
          form={props.form}
          name="current_age"
          label={RETIREMENT.currentAge}
          icon={<LineIcon name="payee" />}
          inputmode="numeric"
          testId="retirement-form-current-age"
          value={values().current_age}
          onInput={(age) => props.form.set('current_age', age)}
        />
        <TextLine
          form={props.form}
          name="retirement_age"
          label={RETIREMENT.retirementAge}
          icon={<LineIcon name="time" />}
          inputmode="numeric"
          testId="retirement-form-retirement-age"
          value={values().retirement_age}
          onInput={(age) => props.form.set('retirement_age', age)}
        />
        <TextLine
          form={props.form}
          name="monthly_contribution"
          label={RETIREMENT.contribution}
          icon={<LineIcon name="repeat" />}
          sign={shortSymbol(getLocalCurrency())}
          optional
          testId="retirement-form-monthly-contribution"
          value={values().monthly_contribution}
          onInput={(amount) => props.form.set('monthly_contribution', amount)}
        />
        <TextLine
          form={props.form}
          name="expected_return_rate"
          label={RETIREMENT.returnRate}
          icon={<LineIcon name="percent" />}
          unit="%"
          testId="retirement-form-expected-return"
          value={values().expected_return_rate}
          onInput={(rate) => props.form.set('expected_return_rate', rate)}
        />
      </LineForm>
    </FormDialog>
  )
}
