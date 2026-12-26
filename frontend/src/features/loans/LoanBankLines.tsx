/**
 * "Match my bank to the cent", on the line of a loan's form (LoanForm.tsx): the loan's type, then only what
 * that type needs, each with where the bank's repayment plan shows it, and at the end the way to tell us
 * about a plan that differs.
 */
import { Show } from 'solid-js'
import { shortSymbol } from '../../../../shared/i18n/format'
import {
  AmountMark,
  ChoiceLine,
  DateLine,
  FactLine,
  LineIcon,
  lineStyles,
  SwitchLine,
  TextLine,
} from '../../components/lineForm'
import SupportContact from '../../components/SupportContact'
import { getLocalCurrency } from '../../core/api'
import { monthsUnit, takesResidual } from './loanForm'
import { LOAN_FORM } from './loanForm.messages'
import type { JSX } from 'solid-js'
import type { LoanForm, LoanFormValues } from './loanForm'

/** The loan types, as the form offers them. */
const TYPES: readonly LoanFormValues['repayment_type'][] = [
  '',
  'annuity',
  'annuity_residual',
  'equal_principal',
]

export default function LoanBankLines(props: { form: LoanForm }): JSX.Element {
  const values = () => props.form.values
  const type = () => values().repayment_type
  return (
    <>
      <ChoiceLine
        form={props.form}
        name="repayment_type"
        label={LOAN_FORM.type}
        icon={<LineIcon name="receipt" />}
        info={LOAN_FORM.typeInfo}
        infoTestId="loans-form-type-info"
        testId="loans-form-type"
        choices={TYPES.map((option) => ({
          value: option,
          label: LOAN_FORM.types(option || 'unset'),
        }))}
        value={type()}
        onInput={(value) =>
          props.form.set('repayment_type', value as LoanFormValues['repayment_type'])
        }
      />
      <Show when={type()}>
        <Show when={takesResidual(type())}>
          <TextLine
            form={props.form}
            name="residual_amount"
            label={LOAN_FORM.residual}
            icon={<AmountMark currency={getLocalCurrency()} />}
            sign={shortSymbol(getLocalCurrency())}
            info={LOAN_FORM.residualInfo}
            infoTestId="loans-form-residual-info"
            testId="loans-form-residual"
            value={values().residual_amount}
            onInput={(amount) => props.form.set('residual_amount', amount)}
          />
        </Show>
        <DateLine
          form={props.form}
          name="payout_date"
          label={LOAN_FORM.payout}
          icon={<LineIcon name="date" />}
          looks="behind"
          optional
          info={LOAN_FORM.payoutInfo}
          infoTestId="loans-form-payout-info"
          testId="loans-form-payout"
          value={values().payout_date}
          onInput={(day) => props.form.set('payout_date', day)}
        />
        <TextLine
          form={props.form}
          name="interest_only_months"
          label={LOAN_FORM.interestOnly}
          icon={<LineIcon name="time" />}
          unit={monthsUnit(values().interest_only_months)}
          inputmode="numeric"
          optional
          info={LOAN_FORM.interestOnlyInfo}
          infoTestId="loans-form-interest-only-info"
          testId="loans-form-interest-only"
          value={values().interest_only_months}
          onInput={(months) => props.form.set('interest_only_months', months)}
        />
        <ChoiceLine
          form={props.form}
          name="interest_method"
          label={LOAN_FORM.monthlyRate}
          icon={<LineIcon name="percent" />}
          info={LOAN_FORM.monthlyRateInfo}
          infoTestId="loans-form-method-info"
          testId="loans-form-method"
          choices={[
            { value: 'proportional', label: LOAN_FORM.proportional },
            { value: 'conformal', label: LOAN_FORM.conformal },
          ]}
          value={values().interest_method}
          onInput={(method) =>
            props.form.set('interest_method', method === 'conformal' ? 'conformal' : 'proportional')
          }
        />
        <SwitchLine
          name="bank_rounding"
          label={LOAN_FORM.rounding}
          icon={<LineIcon name="check" />}
          info={LOAN_FORM.roundingInfo}
          infoTestId="loans-form-rounding-info"
          testId="loans-form-rounding"
          on={values().bank_rounding}
          onChange={(on) => props.form.set('bank_rounding', on)}
        />
      </Show>
      <FactLine
        name="bank-ask"
        icon={<LineIcon name="note" />}
        info={type() ? LOAN_FORM.differs : undefined}
        infoTestId="loans-form-bank-how"
        testId="loans-form-bank-ask"
        end={
          <SupportContact
            inForm
            class={lineStyles.act}
            label={LOAN_FORM.tellUs}
            intro={LOAN_FORM.tellUsWhat}
          />
        }
      >
        {LOAN_FORM.anotherType}
      </FactLine>
    </>
  )
}
