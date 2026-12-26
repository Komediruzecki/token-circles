/**
 * Forgive the rest, from the menu of a person's open row: what they owe you in one currency becomes
 * spending in a category you pick or make, dated today (shared/peopleForgive.ts). Remove on the forgiven
 * row opens the loan again.
 */
import { createForm } from '../../components/form'
import {
  CategoryMark,
  ChoiceLine,
  FactLine,
  FormDialog,
  LineForm,
  LineIcon,
} from '../../components/lineForm'
import { api, formatCurrency, showToast } from '../../core/api'
import { WORDS } from '../../core/words.messages'
import { localToday } from '../../utils/period'
import { makeCategory } from '../newCategory'
import { PEOPLE } from './people.messages'
import { PANEL } from './personPanel.messages'
import type { JSX } from 'solid-js'
import type { CurrencyOpenBalance } from '../../../../shared/peopleLedger'
import type { Category } from '../../types/models'

export interface ForgiveSheetProps {
  personId: number
  name: string
  /** What they owe you: the balance that is forgiven. */
  balance: CurrencyOpenBalance
  /** What it can be forgiven into: spending categories that do not hold loans. */
  categories: Category[]
  onClose: () => void
}

/** The dialog is named by its title and by whose debt it is. */
const TITLE = 'forgive-heading'
const WHO = 'forgive-who'

export default function ForgiveSheet(props: ForgiveSheetProps): JSX.Element {
  const amount = () => formatCurrency(props.balance.open, props.balance.currency)

  const form = createForm({
    initial: { category_id: '' },
    check: (values): Record<string, string> =>
      parseInt(values.category_id, 10) > 0 ? {} : { category_id: PANEL.categoryNeeded },
    send: async (values) => {
      const said = PANEL.forgiven({ name: props.name, amount: amount() })
      await api.forgivePersonLoan(props.personId, {
        currency: props.balance.currency,
        category_id: parseInt(values.category_id, 10),
        date: localToday(),
      })
      showToast(said, 'success')
    },
    saved: () => {
      props.onClose()
    },
    failure: () => PANEL.notForgiven,
  })

  return (
    <FormDialog
      form={form}
      title={PANEL.forgiveRest}
      titleId={TITLE}
      labelledBy={`${TITLE} ${WHO}`}
      testId="forgive-modal"
      noticeTestId="forgive-form-notice"
      closeLabel={WORDS.close}
      cancelTestId="forgive-cancel-btn"
      onClose={props.onClose}
      submit={PANEL.forgive({ amount: amount() })}
      submitTestId="forgive-confirm-btn"
    >
      <LineForm start="category_id">
        <FactLine
          name="person"
          icon={<LineIcon name="payee" />}
          label={PEOPLE.owesYou({ amount: amount() })}
          testId="forgive-person"
        >
          <span id={WHO}>{props.name}</span>
        </FactLine>
        <ChoiceLine
          form={form}
          name="category_id"
          label={PANEL.category}
          icon={<LineIcon name="category" />}
          look="rounds"
          info={PANEL.categoryInfo}
          infoTestId="forgive-category-info"
          testId="forgive-category-select"
          choices={props.categories.map((category) => ({
            value: String(category.id),
            label: category.name,
            icon: () => <CategoryMark name={category.name} icon={category.icon} />,
          }))}
          add={{
            ask: PANEL.newCategory,
            make: (name) => makeCategory(name, 'expense'),
            testId: 'forgive-category-new',
          }}
          value={form.values.category_id}
          onInput={(id) => form.set('category_id', id)}
        />
      </LineForm>
    </FormDialog>
  )
}
