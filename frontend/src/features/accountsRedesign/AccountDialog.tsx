/**
 * Adding an account, and changing one: a form on a line (components/lineForm). The form, what it checks and
 * what it sends are in accountForm.ts.
 *
 * A new account's balance is asked once. There used to be a starting one and a current one, and whoever
 * filled in both lost the second: with no transactions between them they are the same amount.
 *
 * A property (a home, a car) is its worth, the day it is worth that, and the loans on it.
 */
import { Show } from 'solid-js'
import { ACCOUNT_NAME_MAX, ACCOUNT_TYPES, takesCreditLine } from '../../../../shared/accountSchema'
import { shortSymbol } from '../../../../shared/i18n/format'
import {
  AccountMark,
  AmountMark,
  ChoiceLine,
  DateLine,
  FormDialog,
  LineForm,
  LineIcon,
  SeveralLine,
  SwitchLine,
  TextLine,
} from '../../components/lineForm'
import { ACCOUNT_TYPE_NAMES, knownAccountType, PLAIN_ACCOUNT } from '../../core/accountTypes'
import { formatWholeCurrency, getLocalCurrency } from '../../core/api'
import { readAmount } from '../../core/typedNumber'
import { WORDS } from '../../core/words.messages'
import { localToday } from '../../utils/period'
import { isPropertyForm } from '../accountForm'
import { ACCOUNT_DIALOG } from './accountDialog.messages'
import type { JSX } from 'solid-js'
import type { Choice, MoreLine } from '../../components/lineForm'
import type { AccountForm } from '../accountForm'

/** A housing loan without a property, offered under a new one. */
export interface HomeLoan {
  id: number
  name: string
  owed: number
}

export default function AccountDialog(props: {
  form: AccountForm
  /** An account is being changed, not added. */
  editing: boolean
  homeLoans: readonly HomeLoan[]
  loanTicked: (id: number) => boolean
  onToggleLoan: (id: number) => void
  /** The counted loans on the property being changed: "Sample Home Loan with it". */
  takesAlong?: string
  onClose: () => void
}): JSX.Element {
  const values = () => props.form.values
  const property = () => isPropertyForm(values())
  const isCard = () => values().type === 'credit'
  const sign = () => shortSymbol(getLocalCurrency())

  const types = (): Choice[] => {
    const known = ACCOUNT_TYPES.map((type) => ({
      value: type as string,
      label: ACCOUNT_TYPE_NAMES[type],
      icon: () => <AccountMark type={type} />,
    }))
    const { type } = values()
    // One this build does not have stays what it is until another is chosen.
    return knownAccountType(type) === null
      ? [{ value: type, label: PLAIN_ACCOUNT, icon: () => <AccountMark type={type} /> }, ...known]
      : known
  }
  const chooseType = (type: string) => {
    const was = property()
    props.form.set('type', type)
    if (props.editing || was === property()) return
    // One amount, whatever it is called: what a home is worth is the balance of another account.
    const [from, to] = was
      ? (['starting_balance', 'balance'] as const)
      : (['balance', 'starting_balance'] as const)
    props.form.set(to, values()[from])
    props.form.set(from, '')
    // A home's worth is on a day: today, until the person says another.
    if (!was && !values().starting_date) props.form.set('starting_date', localToday())
  }

  const balanceInfo = () =>
    [
      isCard() ? ACCOUNT_DIALOG.balanceCard : '',
      props.editing ? ACCOUNT_DIALOG.balanceCorrection : ACCOUNT_DIALOG.balanceNow,
      ACCOUNT_DIALOG.balanceCurrency({ currency: getLocalCurrency() }),
    ]
      .filter(Boolean)
      .join(' ')
  /** The word for a balance below zero, where one is likely: on a card, and on an overdraft in use. */
  const below = () => {
    if (isCard()) return ACCOUNT_DIALOG.owed
    const minus = (readAmount(values().balance) ?? 0) < 0
    const overdraft = values().type === 'giro' && values().credit_limit !== ''
    return minus || overdraft ? ACCOUNT_DIALOG.overdrawn : undefined
  }
  const ahead = () =>
    isCard() && (readAmount(values().balance) ?? 0) > 0
      ? ACCOUNT_DIALOG.cardAhead({ button: ACCOUNT_DIALOG.owed })
      : undefined

  const startingDate = (label: string, info?: string) => (
    <DateLine
      form={props.form}
      name="starting_date"
      label={label}
      icon={<LineIcon name="date" />}
      looks="behind"
      optional
      info={info}
      testId="account-form-date"
      value={values().starting_date}
      onInput={(day) => props.form.set('starting_date', day)}
    />
  )
  const bank = (): MoreLine => ({
    name: 'bank_name',
    label: ACCOUNT_DIALOG.bank,
    filled: () => values().bank_name !== '',
    draw: () => (
      <TextLine
        form={props.form}
        name="bank_name"
        label={ACCOUNT_DIALOG.bank}
        icon={<LineIcon name="loan" />}
        optional
        testId="account-form-bank"
        value={values().bank_name}
        onInput={(name) => props.form.set('bank_name', name)}
      />
    ),
  })
  const limitLabel = () => (isCard() ? ACCOUNT_DIALOG.creditLimit : ACCOUNT_DIALOG.overdraftLimit)
  const limit = (): MoreLine => ({
    name: 'credit_limit',
    label: limitLabel(),
    filled: () => values().credit_limit !== '',
    draw: () => (
      <TextLine
        form={props.form}
        name="credit_limit"
        label={limitLabel()}
        icon={<LineIcon name="limit" />}
        sign={sign()}
        optional
        info={isCard() ? undefined : ACCOUNT_DIALOG.overdraftInfo}
        infoTestId="account-credit-limit-info"
        testId="account-credit-limit"
        value={values().credit_limit}
        onInput={(amount) => props.form.set('credit_limit', amount)}
      />
    ),
  })
  const rate = (): MoreLine => ({
    name: 'credit_rate',
    label: ACCOUNT_DIALOG.rate,
    filled: () => values().credit_rate !== '',
    draw: () => (
      <TextLine
        form={props.form}
        name="credit_rate"
        label={ACCOUNT_DIALOG.rate}
        icon={<LineIcon name="percent" />}
        unit="%"
        optional
        info={isCard() ? ACCOUNT_DIALOG.rateCard : ACCOUNT_DIALOG.rateOverdraft}
        infoTestId="account-credit-rate-info"
        testId="account-credit-rate"
        value={values().credit_rate}
        onInput={(percent) => props.form.set('credit_rate', percent)}
      />
    ),
  })
  const more = (): MoreLine[] =>
    property()
      ? []
      : [
          bank(),
          {
            name: 'starting_date',
            label: ACCOUNT_DIALOG.startingDate,
            filled: () => values().starting_date !== '',
            draw: () =>
              startingDate(
                ACCOUNT_DIALOG.startingDate,
                props.editing ? ACCOUNT_DIALOG.startingDateOf : ACCOUNT_DIALOG.startingDateInfo
              ),
          },
          ...(takesCreditLine(values().type) ? [limit(), rate()] : []),
        ]

  return (
    <FormDialog
      form={props.form}
      title={props.editing ? ACCOUNT_DIALOG.edit : ACCOUNT_DIALOG.add}
      titleId="account-modal-heading"
      overlayTestId={props.editing ? 'edit-account-modal' : 'add-account-modal'}
      testId="account-dialog"
      noticeTestId="account-form-notice"
      closeLabel={ACCOUNT_DIALOG.close}
      onClose={props.onClose}
      submit={props.editing ? WORDS.save : ACCOUNT_DIALOG.submit}
      savingLabel={props.editing ? undefined : ACCOUNT_DIALOG.adding}
      submitTestId="account-form-submit"
    >
      <LineForm more={more()}>
        <TextLine
          form={props.form}
          name="name"
          label={ACCOUNT_DIALOG.name}
          icon={<LineIcon name="name" />}
          look="title"
          maxlength={ACCOUNT_NAME_MAX}
          testId="account-form-name"
          value={values().name}
          onInput={(name) => props.form.set('name', name)}
        />
        <ChoiceLine
          form={props.form}
          name="type"
          label={ACCOUNT_DIALOG.type}
          icon={<AccountMark type={values().type} />}
          look="rounds"
          testId="account-form-type"
          choices={types()}
          value={values().type}
          onInput={chooseType}
        />
        <Show when={!property()}>
          <TextLine
            form={props.form}
            name="balance"
            label={props.editing ? ACCOUNT_DIALOG.currentBalance : ACCOUNT_DIALOG.balance}
            icon={<AmountMark currency={getLocalCurrency()} />}
            look="amount"
            sign={sign()}
            // A blank one is 0 on a new account.
            required={props.editing}
            below={below()}
            hint={ahead()}
            info={balanceInfo()}
            infoTestId="account-balance-info"
            testId="account-form-balance"
            value={values().balance}
            onInput={(amount) => props.form.set('balance', amount)}
          />
        </Show>
        <Show when={property() && !props.editing}>
          <TextLine
            form={props.form}
            name="starting_balance"
            label={ACCOUNT_DIALOG.worth}
            icon={<AmountMark currency={getLocalCurrency()} />}
            look="amount"
            sign={sign()}
            testId="account-form-worth"
            value={values().starting_balance}
            onInput={(amount) => props.form.set('starting_balance', amount)}
          />
          {startingDate(ACCOUNT_DIALOG.worthOn)}
          <Show when={props.homeLoans.length > 0}>
            <SeveralLine
              name="loans"
              label={ACCOUNT_DIALOG.loans(props.homeLoans.length)}
              icon={<LineIcon name="link" />}
              optional
              testId="account-home-loans"
              choices={props.homeLoans.map((loan) => ({
                value: String(loan.id),
                label: ACCOUNT_DIALOG.loan({
                  name: loan.name,
                  owed: formatWholeCurrency(Math.abs(loan.owed)),
                }),
              }))}
              chosen={props.homeLoans
                .filter((loan) => props.loanTicked(loan.id))
                .map((loan) => String(loan.id))}
              onInput={(chosen) => {
                for (const { id } of props.homeLoans)
                  if (props.loanTicked(id) !== chosen.includes(String(id))) props.onToggleLoan(id)
              }}
            />
          </Show>
        </Show>
        <Show when={property() && props.editing}>
          <SwitchLine
            name="in_net_worth"
            label={ACCOUNT_DIALOG.inNetWorth}
            icon={<LineIcon name="plus" />}
            hint={props.takesAlong}
            testId="account-in-net-worth"
            on={values().in_net_worth}
            onChange={(on) => props.form.set('in_net_worth', on)}
          />
        </Show>
      </LineForm>
    </FormDialog>
  )
}
