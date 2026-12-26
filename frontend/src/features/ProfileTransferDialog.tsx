/**
 * Record transfer: money moved from an account of one profile to an account of another, on the line
 * (components/lineForm). What it checks and what it sends are in profileTransferForm.ts.
 */
import { shortSymbol } from '../../../shared/i18n/format'
import {
  AccountMark,
  AmountMark,
  ChoiceLine,
  DateLine,
  FormDialog,
  LineForm,
  LineIcon,
  TextLine,
} from '../components/lineForm'
import { formatCurrency } from '../core/api'
import { WORDS } from '../core/words.messages'
import { PROFILE_TRANSFER } from './profileTransfer.messages'
import { currencyOf } from './profileTransferForm'
import type { JSX } from 'solid-js'
import type { CrossProfileTransferRole } from '../../../shared/crossProfileTransfer'
import type { ProfileTransferForm, TransferAccount } from './profileTransferForm'

/** What a transfer can be, the likeliest first. */
const ROLES: readonly CrossProfileTransferRole[] = ['borrowed', 'reimbursement', 'standard']

export default function ProfileTransferDialog(props: {
  form: ProfileTransferForm
  nameOf: (profileId: number) => string
}): JSX.Element {
  const values = () => props.form.values
  const from = () => props.form.accountOf(values().from)
  const to = () => props.form.accountOf(values().to)
  const currency = () => currencyOf(from())
  const choice = (account: TransferAccount) => ({
    value: String(account.id),
    label: account.name,
    group: props.nameOf(account.profile_id),
    figure: formatCurrency(account.balance, currencyOf(account)),
    icon: () => <AccountMark type={account.type} />,
  })
  const goesTo = () => props.form.goesTo(from())
  /** Another profile has an account that is not offered: it holds another currency. */
  const leftOut = () =>
    props.form.accounts().filter((account) => account.profile_id !== from()?.profile_id).length >
    goesTo().length
  const profile = (account: TransferAccount | undefined) =>
    account ? props.nameOf(account.profile_id) : ''
  const kinds = () =>
    ROLES.map((role) => ({
      value: role,
      label: PROFILE_TRANSFER.kind(role, { from: profile(from()), to: profile(to()) }),
    }))

  return (
    <FormDialog
      form={props.form}
      title={PROFILE_TRANSFER.title}
      titleId="cross-transfer-heading"
      testId="cross-transfer-modal"
      noticeTestId="cross-transfer-error"
      closeLabel={PROFILE_TRANSFER.close}
      onClose={props.form.close}
      submit={WORDS.save}
      submitTestId="cross-transfer-submit"
    >
      <LineForm
        start
        more={[
          {
            name: 'description',
            label: PROFILE_TRANSFER.description,
            filled: () => values().description !== '',
            draw: () => (
              <TextLine
                form={props.form}
                name="description"
                label={PROFILE_TRANSFER.description}
                icon={<LineIcon name="note" />}
                optional
                testId="cross-transfer-description"
                value={values().description}
                onInput={(description) => props.form.set('description', description)}
              />
            ),
          },
        ]}
      >
        <TextLine
          form={props.form}
          name="amount"
          label={PROFILE_TRANSFER.amount}
          icon={<AmountMark currency={currency()} />}
          look="amount"
          sign={shortSymbol(currency())}
          testId="cross-transfer-amount"
          value={values().amount}
          onInput={(amount) => props.form.set('amount', amount)}
        />
        <ChoiceLine
          form={props.form}
          name="from"
          label={PROFILE_TRANSFER.from}
          keeps
          icon={<LineIcon name="account" />}
          look="rows"
          testId="cross-transfer-from"
          choices={props.form.accounts().map(choice)}
          value={values().from}
          onInput={props.form.takeFrom}
        />
        <ChoiceLine
          form={props.form}
          name="to"
          label={PROFILE_TRANSFER.to}
          keeps
          icon={<LineIcon name="account" />}
          look="rows"
          testId="cross-transfer-to"
          choices={goesTo().map(choice)}
          empty={PROFILE_TRANSFER.nowhere({ currency: currency() })}
          info={
            leftOut() && goesTo().length > 0
              ? PROFILE_TRANSFER.oneCurrency({ currency: currency() })
              : undefined
          }
          infoTestId="cross-transfer-to-info"
          value={values().to}
          onInput={(account) => props.form.set('to', account)}
        />
        <ChoiceLine
          form={props.form}
          name="role"
          label={PROFILE_TRANSFER.happened}
          icon={<LineIcon name="exchange" />}
          look="rows"
          testId="cross-transfer-role"
          choices={kinds()}
          value={values().role}
          onInput={(role) => props.form.set('role', role as CrossProfileTransferRole)}
        />
        <DateLine
          form={props.form}
          name="date"
          label={PROFILE_TRANSFER.date}
          icon={<LineIcon name="date" />}
          looks="behind"
          testId="cross-transfer-date"
          value={values().date}
          onInput={(date) => props.form.set('date', date)}
        />
      </LineForm>
    </FormDialog>
  )
}
