/**
 * Adding or changing what a loan costs besides its installments, from its Costs tab: an insurance policy and
 * a one-off fee, each a form on a line (components/lineForm). The forms, what they check and what they send
 * are in costForms.ts.
 */
import { shortSymbol } from '../../../../shared/i18n/format'
import {
  AmountMark,
  DateLine,
  FormDialog,
  LineForm,
  LineIcon,
  SwitchLine,
  TextLine,
} from '../../components/lineForm'
import { getLocalCurrency } from '../../core/api'
import { WORDS } from '../../core/words.messages'
import { LOAN_COSTS_TAB } from './loanCostsTab.messages'
import type { JSX } from 'solid-js'
import type { CostForm, FeeValues, PolicyValues, SavedFee, SavedPolicy } from './costForms'

interface Props<V extends object, S> {
  form: CostForm<V, S>
  /** Where the focus goes as it shuts, when no press opened it. */
  returnTo?: () => HTMLElement | null | undefined
}

export function PolicyDialog(props: Props<PolicyValues, SavedPolicy>): JSX.Element {
  const values = () => props.form.values
  const saved = () => props.form.editing()
  return (
    <FormDialog
      form={props.form}
      title={saved() ? LOAN_COSTS_TAB.editPolicy : LOAN_COSTS_TAB.addPolicy}
      titleId="loan-policy-title"
      testId="loans-policy-form"
      noticeTestId="loans-policy-notice"
      closeLabel={WORDS.close}
      cancelTestId="loans-policy-cancel"
      onClose={() => {
        props.form.close()
      }}
      submit={saved() ? WORDS.save : WORDS.add}
      savingLabel={saved() ? undefined : WORDS.adding}
      submitTestId="loans-policy-save"
      returnTo={() => props.returnTo?.()}
    >
      <LineForm start={!saved()}>
        <TextLine
          form={props.form}
          name="name"
          label={LOAN_COSTS_TAB.name}
          icon={<LineIcon name="name" />}
          look="title"
          testId="loans-policy-name"
          value={values().name}
          onInput={(name) => props.form.set('name', name)}
        />
        <TextLine
          form={props.form}
          name="yearly_amount"
          label={LOAN_COSTS_TAB.premium}
          icon={<AmountMark currency={getLocalCurrency()} />}
          look="amount"
          sign={shortSymbol(getLocalCurrency())}
          testId="loans-policy-amount"
          value={values().yearly_amount}
          onInput={(amount) => props.form.set('yearly_amount', amount)}
        />
        <DateLine
          form={props.form}
          name="renewal_date"
          label={LOAN_COSTS_TAB.renewsOn}
          icon={<LineIcon name="repeat" />}
          looks="ahead"
          testId="loans-policy-renewal"
          value={values().renewal_date}
          onInput={(day) => props.form.set('renewal_date', day)}
        />
        <SwitchLine
          name="until_loan_end"
          label={LOAN_COSTS_TAB.stopsWithLoan}
          icon={<LineIcon name="check" />}
          testId="loans-policy-until"
          on={values().until_loan_end}
          onChange={(on) => props.form.set('until_loan_end', on)}
        />
      </LineForm>
    </FormDialog>
  )
}

export function FeeDialog(props: Props<FeeValues, SavedFee>): JSX.Element {
  const values = () => props.form.values
  const saved = () => props.form.editing()
  return (
    <FormDialog
      form={props.form}
      title={saved() ? LOAN_COSTS_TAB.editFee : LOAN_COSTS_TAB.addFee}
      titleId="loan-fee-title"
      testId="loans-fee-form"
      noticeTestId="loans-fee-notice"
      closeLabel={WORDS.close}
      cancelTestId="loans-fee-cancel"
      onClose={() => {
        props.form.close()
      }}
      submit={saved() ? WORDS.save : WORDS.add}
      savingLabel={saved() ? undefined : WORDS.adding}
      submitTestId="loans-fee-save"
      returnTo={() => props.returnTo?.()}
    >
      <LineForm
        start={!saved()}
        more={[
          {
            name: 'note',
            get label() {
              return LOAN_COSTS_TAB.note
            },
            filled: () => values().note !== '',
            draw: () => (
              <TextLine
                form={props.form}
                name="note"
                label={LOAN_COSTS_TAB.note}
                icon={<LineIcon name="note" />}
                optional
                testId="loans-fee-note"
                value={values().note}
                onInput={(note) => props.form.set('note', note)}
              />
            ),
          },
        ]}
      >
        <TextLine
          form={props.form}
          name="amount"
          label={LOAN_COSTS_TAB.amount}
          icon={<AmountMark currency={getLocalCurrency()} />}
          look="amount"
          sign={shortSymbol(getLocalCurrency())}
          testId="loans-fee-amount"
          value={values().amount}
          onInput={(amount) => props.form.set('amount', amount)}
        />
        <DateLine
          form={props.form}
          name="date"
          label={LOAN_COSTS_TAB.paidOn}
          icon={<LineIcon name="date" />}
          looks="behind"
          testId="loans-fee-date"
          value={values().date}
          onInput={(day) => props.form.set('date', day)}
        />
      </LineForm>
    </FormDialog>
  )
}
