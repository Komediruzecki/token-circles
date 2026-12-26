/**
 * A rate the loan changes to, on the line of its form (LoanForm.tsx). The rate is its answer; which
 * payments it is charged on are questions of its own, there while one is at it. Shut, it says them as the
 * loan's page does: "From payment 61, interest from 1 Feb 2031".
 */
import { untrack } from 'solid-js'
import { LineForm, LineIcon, lineStyles, TextLine, useLines } from '../../components/lineForm'
import { readQuantity } from '../../core/typedNumber'
import { periodDayHint } from './loanForm'
import { LOAN_FORM } from './loanForm.messages'
import { ratePeriodWords } from './ratePeriodWords'
import type { JSX } from 'solid-js'
import type { LoanForm, RatePeriodValues } from './loanForm'

export default function RateLine(props: {
  form: LoanForm
  /** Its place in the form's list, which is its name in the form for as long as it is drawn. */
  at: number
  period: RatePeriodValues
}): JSX.Element {
  const lines = useLines()
  const at = untrack(() => props.at)
  const name = `rate_periods.${at}.rate` as const
  const from = `rate_periods.${at}.start_month` as const
  const to = `rate_periods.${at}.end_month` as const
  const start = () => props.form.values.start_date
  const term = () => props.form.values.term_months
  const day = (which: 'from' | 'to') =>
    periodDayHint(
      start(),
      which === 'from' ? props.period.start_month : props.period.end_month,
      which,
      term()
    )
  /** Which payments it is charged on, once they can be read. */
  const span = () => {
    if (lines.open() === name || !day('from')) return undefined
    const first = readQuantity(props.period.start_month)
    return first === null
      ? undefined
      : ratePeriodWords(start(), first, readQuantity(props.period.end_month))
  }
  const remove = () => {
    lines.settle(() => {
      props.form.removePeriod(at)
    })
    lines.go(at === 0 ? 'interest_rate' : `rate_periods.${at - 1}.rate`)
  }

  return (
    <TextLine
      form={props.form}
      name={name}
      label={LOAN_FORM.newRate}
      icon={<LineIcon name="percent" />}
      unit="%"
      testId="loans-form-period-rate"
      info={at === 0 ? LOAN_FORM.periodsInfo : undefined}
      infoTestId="loans-form-periods-info"
      hint={span()}
      value={props.period.rate}
      onInput={(text) => {
        props.form.setPeriod(at, 'rate', text)
      }}
      under={{
        names: [from, to],
        draw: () => (
          <>
            <LineForm of={name}>
              <TextLine
                form={props.form}
                name={from}
                label={LOAN_FORM.fromPayment}
                icon={null}
                exact
                inputmode="numeric"
                hint={day('from')}
                testId="loans-form-period-from"
                value={props.period.start_month}
                onInput={(text) => {
                  props.form.setPeriod(at, 'start_month', text)
                }}
              />
              <TextLine
                form={props.form}
                name={to}
                label={LOAN_FORM.toPayment}
                icon={null}
                exact
                optional
                inputmode="numeric"
                hint={props.period.end_month === '' ? LOAN_FORM.toTheEnd : day('to')}
                testId="loans-form-period-to"
                value={props.period.end_month}
                onInput={(text) => {
                  props.form.setPeriod(at, 'end_month', text)
                }}
              />
            </LineForm>
            <button
              type="button"
              class={lineStyles.act}
              data-test-id="loans-form-period-remove"
              onClick={remove}
            >
              {LOAN_FORM.removePeriod}
            </button>
          </>
        ),
      }}
    />
  )
}
