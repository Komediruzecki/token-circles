/**
 * Adding a savings goal, and changing one: a form on a line (components/lineForm). The form, what it checks
 * and what it sends are in goalForm.ts.
 *
 * Under the monthly amount it says when the goal is reached at that pace, as the goal's card does.
 */
import { Show } from 'solid-js'
import { addCalendarMonths } from '../../../../shared/calendarMonths'
import { formatDate } from '../../../../shared/dateFormat'
import { GOAL_NAME_MAX } from '../../../../shared/goalSchema'
import { shortSymbol } from '../../../../shared/i18n/format'
import {
  AmountMark,
  CategoryMark,
  ChoiceLine,
  DateLine,
  FactLine,
  FormDialog,
  LineForm,
  LineIcon,
  TextLine,
} from '../../components/lineForm'
import ProfileOwnerBadge from '../../components/ProfileOwnerBadge'
import { getLocalCurrency } from '../../core/api'
import { formatShortCurrency } from '../../core/shortCurrency'
import { readAmount } from '../../core/typedNumber'
import { WORDS } from '../../core/words.messages'
import { localToday } from '../../utils/period'
import { GOAL_DIALOGS } from './goalDialogs.messages'
import { monthsToTarget } from './goalsMath'
import type { JSX } from 'solid-js'
import type { Choice } from '../../components/lineForm'
import type { GoalForm } from '../goalForm'

export default function GoalDialog(props: {
  form: GoalForm
  /** Of the goal's own profile: it can count no other's. */
  categories: ReadonlyArray<{ id: number; name: string; type: string; icon?: string | null }>
  /** Whose the goal is, where several profiles' stand on the page. */
  owner?: number | null
  onClose: () => void
}): JSX.Element {
  const values = () => props.form.values
  const editing = () => props.form.editing()
  /** What is spent on first: money put aside is booked there. */
  const choices = (): Choice[] =>
    [...props.categories]
      .sort((a, b) => Number(a.type === 'income') - Number(b.type === 'income'))
      .map((category) => ({
        value: String(category.id),
        label: category.name,
        icon: () => <CategoryMark name={category.name} icon={category.icon} />,
      }))
  /** The month the goal is reached in at the pace typed: of this day in it, to compare with the date. */
  const reached = () => {
    const months = monthsToTarget({
      id: 0,
      name: '',
      target_amount: readAmount(values().target_amount) ?? 0,
      current_amount: editing()?.current_amount ?? 0,
      monthly_contribution: readAmount(values().monthly_contribution),
      target_date: null,
    })
    // Beyond a century it is no month anybody plans for.
    return months === null || months > 1200 ? null : addCalendarMonths(localToday(), months)
  }
  const pace = () => {
    const day = reached()
    if (day === null) return undefined
    const late =
      /^\d{4}-\d{2}/.test(values().deadline) && day.slice(0, 7) > values().deadline.slice(0, 7)
    return (late ? GOAL_DIALOGS.reachedLate : GOAL_DIALOGS.reached)({
      month: formatDate(day.slice(0, 7), 'monthLong'),
    })
  }
  return (
    <FormDialog
      form={props.form}
      title={editing() ? GOAL_DIALOGS.edit : GOAL_DIALOGS.add}
      titleId="goals-modal-title"
      titleTestId="goals-modal-title"
      testId="goals-modal"
      noticeTestId="goals-form-notice"
      closeLabel={GOAL_DIALOGS.close}
      cancelTestId="goals-modal-cancel"
      beside={
        <Show when={props.owner !== undefined}>
          <ProfileOwnerBadge profileId={props.owner ?? null} testId="goals-modal-owner" />
        </Show>
      }
      onClose={props.onClose}
      submit={editing() ? WORDS.save : WORDS.add}
      savingLabel={editing() ? undefined : WORDS.adding}
      submitTestId="goals-modal-submit"
    >
      <LineForm
        start={!editing()}
        more={[
          {
            name: 'category_id',
            label: GOAL_DIALOGS.category,
            filled: () => values().category_id !== '',
            draw: () => (
              <ChoiceLine
                form={props.form}
                name="category_id"
                label={GOAL_DIALOGS.category}
                icon={<LineIcon name="category" />}
                look="rounds"
                optional
                none
                info={GOAL_DIALOGS.counts({
                  day: formatDate(values().tracking_start_date || localToday()),
                })}
                infoTestId="goals-form-category-info"
                testId="goals-form-category"
                choices={choices()}
                value={values().category_id}
                onInput={(id) => props.form.set('category_id', id)}
              />
            ),
          },
        ]}
      >
        <TextLine
          form={props.form}
          name="name"
          label={GOAL_DIALOGS.name}
          icon={<LineIcon name="goal" />}
          look="title"
          testId="goals-form-name"
          maxlength={GOAL_NAME_MAX}
          value={values().name}
          onInput={(name) => props.form.set('name', name)}
        />
        <TextLine
          form={props.form}
          name="target_amount"
          label={GOAL_DIALOGS.target}
          icon={<AmountMark currency={getLocalCurrency()} />}
          look="amount"
          sign={shortSymbol(getLocalCurrency())}
          testId="goals-form-target"
          value={values().target_amount}
          onInput={(amount) => props.form.set('target_amount', amount)}
        />
        <Show when={editing()}>
          {(goal) => (
            <FactLine name="saved" icon={<LineIcon name="check" />} testId="goals-form-saved">
              {GOAL_DIALOGS.saved({ amount: formatShortCurrency(goal().current_amount ?? 0) })}
            </FactLine>
          )}
        </Show>
        <TextLine
          form={props.form}
          name="monthly_contribution"
          label={GOAL_DIALOGS.monthly}
          icon={<LineIcon name="repeat" />}
          sign={shortSymbol(getLocalCurrency())}
          inputmode="decimal"
          optional
          hint={pace()}
          testId="goals-form-monthly"
          value={values().monthly_contribution}
          onInput={(amount) => props.form.set('monthly_contribution', amount)}
        />
        <DateLine
          form={props.form}
          name="deadline"
          label={GOAL_DIALOGS.date}
          icon={<LineIcon name="date" />}
          looks="far"
          optional
          testId="goals-form-date"
          value={values().deadline}
          onInput={(day) => props.form.set('deadline', day)}
        />
      </LineForm>
    </FormDialog>
  )
}
