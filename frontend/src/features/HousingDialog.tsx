/**
 * Adding a housing expense: a form on a line (components/lineForm). The form, what it checks and what it
 * sends are in housingForm.ts.
 */
import { HOUSING_NAME_MAX, HOUSING_TYPES } from '../../../shared/housingSchema'
import { shortSymbol } from '../../../shared/i18n/format'
import {
  AmountMark,
  ChoiceLine,
  DateLine,
  FormDialog,
  LineForm,
  LineIcon,
  SwitchLine,
  TextLine,
} from '../components/lineForm'
import { getLocalCurrency } from '../core/api'
import { WORDS } from '../core/words.messages'
import { HOUSING_DIALOG } from './housingDialog.messages'
import { housingKind, HousingMark } from './housingKinds'
import type { JSX } from 'solid-js'
import type { HousingForm } from './housingForm'

export default function HousingDialog(props: {
  form: HousingForm
  onClose: () => void
}): JSX.Element {
  const values = () => props.form.values
  return (
    <FormDialog
      form={props.form}
      title={HOUSING_DIALOG.add}
      titleId="housing-modal-title"
      testId="housing-modal"
      noticeTestId="housing-form-notice"
      closeLabel={HOUSING_DIALOG.close}
      onClose={props.onClose}
      submit={WORDS.add}
      savingLabel={WORDS.adding}
      submitTestId="housing-form-submit"
    >
      <LineForm
        start
        more={[
          {
            name: 'notes',
            label: HOUSING_DIALOG.notes,
            filled: () => values().notes !== '',
            draw: () => (
              <TextLine
                form={props.form}
                name="notes"
                label={HOUSING_DIALOG.notes}
                icon={<LineIcon name="note" />}
                several
                optional
                testId="housing-form-notes"
                value={values().notes}
                onInput={(notes) => props.form.set('notes', notes)}
              />
            ),
          },
        ]}
      >
        <TextLine
          form={props.form}
          name="property_name"
          label={HOUSING_DIALOG.name}
          icon={<LineIcon name="name" />}
          look="title"
          testId="housing-form-name"
          maxlength={HOUSING_NAME_MAX}
          value={values().property_name}
          onInput={(name) => props.form.set('property_name', name)}
        />
        <ChoiceLine
          form={props.form}
          name="type"
          label={HOUSING_DIALOG.type}
          icon={<LineIcon name="category" />}
          look="rounds"
          testId="housing-form-type"
          choices={HOUSING_TYPES.map((type) => ({
            value: type,
            label: housingKind(type),
            icon: () => <HousingMark type={type} />,
          }))}
          value={values().type}
          onInput={(type) => props.form.set('type', type)}
        />
        <TextLine
          form={props.form}
          name="monthly_amount"
          label={HOUSING_DIALOG.amount}
          icon={<AmountMark currency={getLocalCurrency()} />}
          look="amount"
          sign={shortSymbol(getLocalCurrency())}
          testId="housing-form-amount"
          value={values().monthly_amount}
          onInput={(amount) => props.form.set('monthly_amount', amount)}
        />
        <DateLine
          form={props.form}
          name="due"
          label={HOUSING_DIALOG.due}
          icon={<LineIcon name="date" />}
          looks="ahead"
          testId="housing-form-due"
          value={values().due}
          onInput={(day) => props.form.set('due', day)}
        />
        <SwitchLine
          name="autopay"
          label={HOUSING_DIALOG.autopay}
          icon={<LineIcon name="automatic" />}
          testId="housing-form-autopay"
          on={values().autopay}
          onChange={(on) => props.form.set('autopay', on)}
        />
      </LineForm>
    </FormDialog>
  )
}
