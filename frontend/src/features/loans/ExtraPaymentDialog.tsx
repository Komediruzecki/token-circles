/**
 * Adding an extra payment to a loan, or changing a saved one, from its Extra payments tab: a form on a line
 * (components/lineForm). The form, what it checks and what it sends are in extraPaymentForm.ts.
 *
 * It asks for the day, and says under it which of the loan's payments that day goes with. Only a loan whose
 * dates cannot be read is asked for the payment by its number.
 */
import { Show } from 'solid-js'
import { shortSymbol } from '../../../../shared/i18n/format'
import { addCalendarMonths } from '../../../../shared/loanSchedule'
import {
  AmountMark,
  ChoiceLine,
  DateLine,
  FormDialog,
  LineForm,
  LineIcon,
  TextLine,
} from '../../components/lineForm'
import { getLocalCurrency } from '../../core/api'
import { WORDS } from '../../core/words.messages'
import { LOAN_EXTRAS } from './loanExtras.messages'
import { dayLabel } from './LoanSchedule'
import type { JSX } from 'solid-js'
import type { ExtraPaymentForm } from './extraPaymentForm'

/** "Payment 13, 1 Mar 2027", or its number alone for a loan without dates. */
export function paymentWords(startDate: string, n: number): string {
  const date = addCalendarMonths(startDate, n - 1)
  return date
    ? LOAN_EXTRAS.withPaymentOn({ n, day: dayLabel(date) })
    : LOAN_EXTRAS.withPayment({ n })
}

export default function ExtraPaymentDialog(props: {
  form: ExtraPaymentForm
  startDate: string
  /** The loan's next payment, and the last one as it stands. */
  nextMonth: number
  lastMonth: number
  /** Where the focus goes as it shuts, when no press opened it. */
  returnTo?: () => HTMLElement | null | undefined
}): JSX.Element {
  const values = () => props.form.values
  const saved = () => props.form.editing()
  /** One saved past the end of a loan that got shorter keeps its payment among the choices. */
  const payments = () =>
    Array.from({ length: Math.max(1, props.lastMonth, saved()?.month ?? 0) }, (_, i) => i + 1)
  /** The loan's next due dates, to press. */
  const dueDates = () =>
    [0, 1, 2]
      .map((more) => props.nextMonth + more)
      .filter((month) => month <= props.lastMonth)
      .map((month) => addCalendarMonths(props.startDate, month - 1))
  const dayHint = () => {
    const goes = props.form.goesWith()
    if (!goes) return undefined
    const due = dayLabel(goes.due)
    if (!props.form.dayCounts()) return LOAN_EXTRAS.goesWith({ n: goes.month, day: due })
    return goes.days > 0
      ? LOAN_EXTRAS.dayInterest(goes.days, { payment: goes.month, due })
      : LOAN_EXTRAS.noDayInterest({ n: goes.month })
  }
  return (
    <FormDialog
      form={props.form}
      title={saved() ? LOAN_EXTRAS.edit : LOAN_EXTRAS.add}
      titleId="loan-extra-title"
      testId="loans-extra-form"
      noticeTestId="loans-extra-notice"
      closeLabel={WORDS.close}
      cancelTestId="loans-extra-cancel"
      onClose={() => {
        props.form.close()
      }}
      submit={saved() ? WORDS.save : WORDS.add}
      savingLabel={saved() ? undefined : WORDS.adding}
      submitTestId="loans-extra-save"
      returnTo={() => props.returnTo?.()}
    >
      <LineForm
        start={!saved()}
        more={[
          {
            name: 'note',
            get label() {
              return LOAN_EXTRAS.note
            },
            filled: () => values().note !== '',
            draw: () => (
              <TextLine
                form={props.form}
                name="note"
                label={LOAN_EXTRAS.note}
                icon={<LineIcon name="note" />}
                optional
                testId="loans-extra-note"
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
          label={LOAN_EXTRAS.amount}
          icon={<AmountMark currency={getLocalCurrency()} />}
          look="amount"
          sign={shortSymbol(getLocalCurrency())}
          testId="loans-extra-amount"
          value={values().amount}
          onInput={(amount) => props.form.set('amount', amount)}
        />
        <Show
          when={props.form.dated()}
          fallback={
            <ChoiceLine
              form={props.form}
              name="month"
              label={LOAN_EXTRAS.when}
              icon={<LineIcon name="time" />}
              testId="loans-extra-month"
              choices={payments().map((n) => ({
                value: String(n),
                label: paymentWords(props.startDate, n),
              }))}
              value={values().month}
              onInput={(month) => props.form.set('month', month)}
            />
          }
        >
          <DateLine
            form={props.form}
            name="paid_on"
            speaksFor={() => ['month']}
            label={LOAN_EXTRAS.paidOn}
            icon={<LineIcon name="date" />}
            looks="ahead"
            days={dueDates()}
            info={props.form.dayCounts() ? LOAN_EXTRAS.dayWanted : undefined}
            infoTestId="loans-extra-paid-on-info"
            hint={dayHint() && <span data-test-id="loans-extra-paid-on-hint">{dayHint()}</span>}
            testId="loans-extra-paid-on"
            value={values().paid_on}
            onInput={(day) => props.form.set('paid_on', day)}
          />
        </Show>
      </LineForm>
    </FormDialog>
  )
}
