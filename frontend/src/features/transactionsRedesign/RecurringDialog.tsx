/**
 * Adding a recurring transaction, and changing one: a form on a line (components/lineForm), opened from the
 * Recurring strip. The form, what it checks and what it sends are in recurringForm.ts.
 *
 * It asks for the next date alone, and the day of the month is that date's. On the last day of a month of 30
 * or fewer it asks whether that is the last of every month. One an older version stored with a type or a
 * frequency nobody is offered keeps its own as a choice.
 */
import { Show } from 'solid-js'
import { shortSymbol } from '../../../../shared/i18n/format'
import { RECURRING_FREQUENCIES, RECURRING_TYPES } from '../../../../shared/recurringSchema'
import {
  AmountMark,
  CategoryMark,
  ChoiceLine,
  DateLine,
  FormDialog,
  KindTrack,
  LineForm,
  LineIcon,
  SwitchLine,
  TextLine,
} from '../../components/lineForm'
import { getLocalCurrency } from '../../core/api'
import { WORDS } from '../../core/words.messages'
import { makeCategory } from '../newCategory'
import { endsShortMonth } from '../recurringForm'
import { RECURRING_DIALOG } from './recurringDialog.messages'
import type { Choice } from '../../components/lineForm'
import type { Category } from '../../types/models'
import type { RecurringForm } from '../recurringForm'

/** What is offered, and the stored one that is not offered any more, as it was stored. */
function offered(all: readonly string[], stored: string | undefined): readonly string[] {
  return stored && !all.includes(stored) ? [stored, ...all] : all
}
const asLabel = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1)

export default function RecurringDialog(props: {
  form: RecurringForm
  categories: readonly Category[]
  accounts: ReadonlyArray<{ id: number; name: string }>
}) {
  const values = () => props.form.values
  const editing = () => props.form.editing() !== null
  const isTransfer = () => values().type === 'transfer'

  const kinds = () => {
    const words: Readonly<Record<string, string>> = {
      expense: RECURRING_DIALOG.expense,
      income: RECURRING_DIALOG.income,
      transfer: RECURRING_DIALOG.transfer,
    }
    return offered(RECURRING_TYPES, props.form.editing()?.type).map((value) => ({
      value,
      label: words[value] ?? asLabel(value),
    }))
  }
  const repeats = (): Choice[] => {
    const words: Readonly<Record<string, string>> = {
      daily: RECURRING_DIALOG.daily,
      weekly: RECURRING_DIALOG.weekly,
      monthly: RECURRING_DIALOG.monthly,
      yearly: RECURRING_DIALOG.yearly,
    }
    return offered(RECURRING_FREQUENCIES, props.form.editing()?.frequency).map((value) => ({
      value,
      label: words[value] ?? asLabel(value),
    }))
  }
  /** Those of its own type, and the one it has. */
  const categories = (): Choice[] =>
    props.categories
      .filter(
        (category) =>
          category.type === values().type ||
          !['expense', 'income'].includes(values().type) ||
          String(category.id) === values().category_id
      )
      .map((category) => ({
        value: String(category.id),
        label: category.name,
        icon: () => <CategoryMark name={category.name} icon={category.icon} />,
      }))
  const accounts = (): Choice[] =>
    props.accounts.map((account) => ({ value: String(account.id), label: account.name }))
  /** Where the money goes: not to the account it comes from. */
  const otherAccounts = () =>
    accounts().filter(
      ({ value }) => value !== values().account_id || value === values().transfer_account_id
    )

  const chooseKind = (kind: string) => {
    props.form.set('type', kind)
    // Money that only moves has no category, and one of the other type is none of this one's.
    const chosen = props.categories.find(({ id }) => String(id) === values().category_id)
    if (chosen && chosen.type !== kind) props.form.set('category_id', '')
  }

  return (
    <Show when={props.form.isOpen()}>
      <FormDialog
        form={props.form}
        title={editing() ? RECURRING_DIALOG.edit : RECURRING_DIALOG.add}
        titleId="recurring-modal-heading"
        testId="recurring-modal"
        noticeTestId="recurring-form-notice"
        closeLabel={RECURRING_DIALOG.close}
        steady
        onClose={props.form.close}
        submit={editing() ? WORDS.save : WORDS.add}
        savingLabel={editing() ? undefined : WORDS.adding}
        submitTestId="recurring-form-submit"
      >
        <KindTrack
          form={props.form}
          name="type"
          label={RECURRING_DIALOG.type}
          testId="recurring-form-type"
          kinds={kinds()}
          value={values().type}
          onChoose={chooseKind}
        />
        <LineForm
          start={!editing()}
          more={[
            {
              name: 'notes',
              label: RECURRING_DIALOG.note,
              filled: () => values().notes !== '',
              draw: () => (
                <TextLine
                  form={props.form}
                  name="notes"
                  label={RECURRING_DIALOG.note}
                  icon={<LineIcon name="note" />}
                  optional
                  several
                  testId="recurring-form-notes"
                  value={values().notes}
                  onInput={(value) => props.form.set('notes', value)}
                />
              ),
            },
          ]}
        >
          <TextLine
            form={props.form}
            name="description"
            label={RECURRING_DIALOG.description}
            icon={<LineIcon name="name" />}
            look="title"
            testId="recurring-form-description"
            value={values().description}
            onInput={(value) => props.form.set('description', value)}
          />
          <TextLine
            form={props.form}
            name="amount"
            label={RECURRING_DIALOG.amount}
            icon={<AmountMark currency={getLocalCurrency()} />}
            look="amount"
            sign={shortSymbol(getLocalCurrency())}
            testId="recurring-form-amount"
            value={values().amount}
            onInput={(value) => props.form.set('amount', value)}
          />
          <ChoiceLine
            form={props.form}
            name="frequency"
            label={RECURRING_DIALOG.repeats}
            icon={<LineIcon name="repeat" />}
            look="track"
            testId="recurring-form-frequency"
            choices={repeats()}
            value={values().frequency}
            onInput={(value) => props.form.set('frequency', value)}
          />
          <DateLine
            form={props.form}
            name="next_date"
            label={RECURRING_DIALOG.nextDate}
            icon={<LineIcon name="date" />}
            looks="ahead"
            testId="recurring-form-next-date"
            value={values().next_date}
            onInput={(value, last) => {
              props.form.set('next_date', value)
              if (last) props.form.set('last_day', true)
            }}
          />
          <Show when={endsShortMonth(values())}>
            <SwitchLine
              name="last_day"
              label={RECURRING_DIALOG.lastDay}
              icon={<LineIcon name="repeat" />}
              testId="recurring-form-last-day"
              on={values().last_day}
              onChange={(on) => props.form.set('last_day', on)}
            />
          </Show>
          <Show when={!isTransfer() || values().category_id !== ''}>
            <ChoiceLine
              form={props.form}
              name="category_id"
              label={RECURRING_DIALOG.category}
              icon={<LineIcon name="category" />}
              look="rounds"
              // Asked of a new one. A saved one without it is not asked again.
              optional={editing()}
              required={false}
              none
              testId="recurring-form-category"
              choices={categories()}
              add={{
                ask: RECURRING_DIALOG.newCategory,
                make: (name) =>
                  makeCategory(name, values().type === 'income' ? 'income' : 'expense'),
                testId: 'recurring-form-category-new',
              }}
              value={values().category_id}
              onInput={(value) => props.form.set('category_id', value)}
            />
          </Show>
          <ChoiceLine
            form={props.form}
            name="account_id"
            label={isTransfer() ? RECURRING_DIALOG.fromAccount : RECURRING_DIALOG.account}
            icon={<LineIcon name="account" />}
            optional={editing() && !isTransfer()}
            required={isTransfer()}
            none={isTransfer() ? undefined : true}
            testId="recurring-form-account"
            choices={accounts()}
            value={values().account_id}
            onInput={(value) => props.form.set('account_id', value)}
          />
          <Show when={isTransfer()}>
            <ChoiceLine
              form={props.form}
              name="transfer_account_id"
              label={RECURRING_DIALOG.toAccount}
              icon={<LineIcon name="account" />}
              testId="recurring-form-transfer-account"
              choices={otherAccounts()}
              value={values().transfer_account_id}
              onInput={(value) => props.form.set('transfer_account_id', value)}
            />
          </Show>
        </LineForm>
      </FormDialog>
    </Show>
  )
}
