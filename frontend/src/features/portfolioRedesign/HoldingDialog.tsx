/**
 * Adding a holding, and changing one: a form on a line (components/lineForm). The form, what it checks and
 * what it sends are in holdingForm.ts.
 *
 * A buy of a ticker the profile holds already is asked about here, with what the two make together beside
 * the answer.
 */
import { Show } from 'solid-js'
import { HOLDING_TICKER_MAX } from '../../../../shared/holdingSchema'
import { shortSymbol } from '../../../../shared/i18n/format'
import {
  AmountMark,
  ChoiceLine,
  DateLine,
  FormDialog,
  LineForm,
  LineIcon,
  TextLine,
} from '../../components/lineForm'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { writeHolding } from '../../core/typedNumber'
import { WORDS } from '../../core/words.messages'
import { HOLDING_FORM } from '../holdingForm.messages'
import type { JSX } from 'solid-js'
import type { HoldingForm } from '../holdingForm'

export default function HoldingDialog(props: { form: HoldingForm }): JSX.Element {
  const values = () => props.form.values
  const editing = () => props.form.editing()
  const cost = () => {
    const amount = props.form.cost()
    return amount === null ? undefined : HOLDING_FORM.cost({ amount: formatCurrency(amount) })
  }
  const together = () => {
    const both = props.form.together()
    return (
      both &&
      HOLDING_FORM.together({
        shares: writeHolding(both.shares),
        price: formatCurrency(both.purchase_price),
      })
    )
  }
  return (
    <FormDialog
      form={props.form}
      title={editing() ? HOLDING_FORM.edit : HOLDING_FORM.add}
      titleId="portfolio-modal-heading"
      titleTestId="portfolio-modal-title"
      testId="portfolio-modal"
      overlayTestId="portfolio-modal-overlay"
      noticeTestId="portfolio-form-notice"
      closeLabel={HOLDING_FORM.close}
      onClose={() => {
        props.form.close()
      }}
      submit={editing() ? WORDS.save : WORDS.add}
      savingLabel={editing() ? undefined : WORDS.adding}
      submitTestId="portfolio-modal-submit"
    >
      <LineForm
        start={!editing()}
        more={[
          {
            name: 'notes',
            label: HOLDING_FORM.notes,
            filled: () => values().notes !== '',
            draw: () => (
              <TextLine
                form={props.form}
                name="notes"
                label={HOLDING_FORM.notes}
                icon={<LineIcon name="note" />}
                several
                optional
                testId="portfolio-form-notes"
                value={values().notes}
                onInput={(notes) => props.form.set('notes', notes)}
              />
            ),
          },
        ]}
      >
        <TextLine
          form={props.form}
          name="ticker"
          label={HOLDING_FORM.ticker}
          icon={<LineIcon name="name" />}
          look="title"
          capitals
          testId="portfolio-form-ticker"
          maxlength={HOLDING_TICKER_MAX}
          value={values().ticker}
          onInput={(ticker) => {
            props.form.set('ticker', ticker)
            // The answer below was about the holding of the ticker that stood here.
            props.form.set('with_held', '')
          }}
        />
        <TextLine
          form={props.form}
          name="shares"
          label={HOLDING_FORM.shares}
          icon={<LineIcon name="shares" />}
          exact
          testId="portfolio-form-shares"
          value={values().shares}
          onInput={(shares) => props.form.set('shares', shares)}
        />
        <TextLine
          form={props.form}
          name="purchase_price"
          label={HOLDING_FORM.price}
          icon={<AmountMark currency={getLocalCurrency()} />}
          look="amount"
          sign={shortSymbol(getLocalCurrency())}
          exact
          hint={cost()}
          testId="portfolio-form-price"
          value={values().purchase_price}
          onInput={(price) => props.form.set('purchase_price', price)}
        />
        <DateLine
          form={props.form}
          name="purchase_date"
          label={HOLDING_FORM.date}
          icon={<LineIcon name="date" />}
          looks="behind"
          testId="portfolio-form-date"
          value={values().purchase_date}
          onInput={(day) => props.form.set('purchase_date', day)}
        />
        <Show when={props.form.held()}>
          {(held) => (
            <ChoiceLine
              form={props.form}
              name="with_held"
              label={HOLDING_FORM.held({ shares: writeHolding(held().shares) })}
              icon={<LineIcon name="merge" />}
              look="rows"
              testId="portfolio-form-held"
              choices={[
                {
                  value: 'merge',
                  label: HOLDING_FORM.merge,
                  figure: together() ?? undefined,
                },
                { value: 'separate', label: HOLDING_FORM.separate },
              ]}
              value={values().with_held}
              onInput={(answer) => props.form.set('with_held', answer)}
            />
          )}
        </Show>
      </LineForm>
    </FormDialog>
  )
}
