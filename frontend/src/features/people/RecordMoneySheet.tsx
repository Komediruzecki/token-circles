/**
 * Record money, from a person's open row: what happened (a switch at the top, the likeliest first), how much,
 * in which currency, when, on which account, and what to call it. It is saved as a row in a category that
 * holds loans, which is made on the way when there is none yet.
 *
 * GIVEN something is open with them
 * THEN it starts on the repayment that settles the largest balance, with that amount filled in
 * WHEN they say something else happened, or pick another currency
 * THEN the amount and the description follow, until a person has typed over them. What is typed stays
 */
import { batch, createMemo } from 'solid-js'
import { shortSymbol } from '../../../../shared/i18n/format'
import { loanCategoryDefaults, pickLoanCategoryName } from '../../../../shared/peopleLedger'
import { isCalendarDate, TRANSACTION_MESSAGES as ENTRY } from '../../../../shared/transactionSchema'
import { createForm } from '../../components/form'
import {
  AmountMark,
  ChoiceLine,
  DateLine,
  FactLine,
  FormDialog,
  KindTrack,
  LineForm,
  LineIcon,
  TextLine,
} from '../../components/lineForm'
import { accountTypeBadge } from '../../core/accountTypes'
import { createdRow } from '../../core/afterLostAnswer'
import { SAVED_NOT_SHOWN } from '../../core/afterLostAnswer.messages'
import { api, apiPost, formatCurrency, getLocalCurrency, showToast } from '../../core/api'
import { ApiError } from '../../core/apiError'
import { currencyChoices } from '../../core/currencies'
import { convertToBase } from '../../core/currency'
import { readAmount, writeAmount } from '../../core/typedNumber'
import { WORDS } from '../../core/words.messages'
import { localToday } from '../../utils/period'
import { PEOPLE } from './people.messages'
import { goesOut, kindsFor, roleOf, settledBy } from './recordMoney'
import type { CurrencyOpenBalance } from '../../../../shared/peopleLedger'
import type { FieldErrors } from '../../../../shared/refusal'
import type { Account, Category } from '../../types/models'
import type { MoneyKind } from './recordMoney'

/** Who the money moved with, as the list read them when the sheet opened. */
export interface RecordTarget {
  id: number
  name: string
  balances: CurrencyOpenBalance[]
}

export interface RecordMoneySheetProps {
  person: RecordTarget
  /** The accounts money can move through. */
  accounts: Account[]
  categories: Category[]
  onClose: () => void
}

/** Named as the entry's own fields, so that a refusal lands under the field it is about. */
interface RecordValues {
  kind: MoneyKind
  amount: string
  currency: string
  date: string
  account_id: string
  /** null until somebody types one: until then it is called after what happened. */
  description: string | null
}

/** The dialog is named by its title and by who the money goes to or comes from. */
const TITLE = 'record-money-heading'
const WHO = 'record-money-who'

export default function RecordMoneySheet(props: RecordMoneySheetProps) {
  // Read once: what the sheet opened on stays while it is open, whatever the page reads behind it.
  const { id, name, balances } = props.person
  const base = getLocalCurrency().toUpperCase()
  const kinds = kindsFor(balances)
  const currencyOf = (account: Account) => (account.currency || base).toUpperCase()

  /** What is suggested for a kind: the balance it settles, in `currency` when one is asked for. */
  const suggested = (kind: MoneyKind, currency?: string) => {
    const open = settledBy(kind, balances).find(
      (balance) => currency === undefined || balance.currency.toUpperCase() === currency
    )
    return {
      amount: open ? writeAmount(Math.abs(open.open)) : '',
      currency: open?.currency.toUpperCase(),
    }
  }

  const accountIn = (currency: string | undefined) =>
    props.accounts.find((account) => currencyOf(account) === currency) ?? props.accounts[0]

  const first = suggested(kinds[0]!)
  const account = accountIn(first.currency)
  const initial: RecordValues = {
    kind: kinds[0]!,
    amount: first.amount,
    currency: first.currency ?? (account ? currencyOf(account) : base),
    date: localToday(),
    account_id: account ? String(account.id) : '',
    description: null,
  }
  /** What the sheet filled in itself: only that is ever replaced. */
  let filled = initial

  const form = createForm<RecordValues>({
    initial,
    check: (values) => {
      const errors: FieldErrors = {}
      if ((readAmount(values.amount) ?? 0) <= 0) errors.amount = PEOPLE.amountNeeded
      const date = values.date.trim()
      if (!isCalendarDate(date)) errors.date = date === '' ? PEOPLE.dateNeeded : ENTRY.date
      if (!parseInt(values.account_id, 10)) errors.account_id = PEOPLE.accountNeeded
      return errors
    },
    send: async (values) => {
      const out = goesOut(values.kind)
      const type = out ? 'expense' : 'income'
      const amount = readAmount(values.amount)!
      const categoryId = await ensureLoanCategoryId(type)
      const currency = values.currency || base
      const converted = currency !== base ? convertToBase(amount, currency, base) : null
      await api.createTransaction({
        type,
        description: values.description?.trim() || PEOPLE.recordedAs(values.kind, { name }),
        amount,
        currency,
        ...(converted !== null
          ? {
              amount_local: Math.round(converted * 100) / 100,
              exchange_rate: Math.round((converted / amount) * 1e6) / 1e6,
            }
          : {}),
        date: values.date.trim(),
        account_id: parseInt(values.account_id, 10),
        category_id: categoryId,
        person_id: id,
        loan_role: roleOf(values.kind),
        beneficiary: out ? name : '',
        payor: out ? '' : name,
      } as Parameters<typeof api.createTransaction>[0])
      showToast(
        roleOf(values.kind) === 'repaid'
          ? PEOPLE.repaymentRecorded({ name })
          : PEOPLE.loanRecorded({ name }),
        'success'
      )
    },
    saved: () => {
      props.onClose()
    },
    failure: () => PEOPLE.notRecorded,
  })

  const ensureLoanCategoryId = async (type: 'expense' | 'income'): Promise<number> => {
    const existing = props.categories
      .filter((c) => c.type === type && Boolean(c.holds_loans))
      .sort((a, b) => a.id - b.id)[0]
    if (existing) return existing.id
    const category = pickLoanCategoryName(props.categories.map((c) => c.name))
    const visual = loanCategoryDefaults(type)
    // Saved with its answer lost, the category is found again (afterLostAnswer.ts): the row is
    // never filed under an id that is not there.
    const created = await createdRow(
      await apiPost<{ id: number }>('/api/categories', {
        name: category,
        type,
        color: visual.color,
        icon: visual.icon,
        holds_loans: true,
        exclude_from_totals: true,
      }),
      () => api.getCategories(),
      (c) => c.name === category && c.type === type && Boolean(c.holds_loans)
    )
    if (created === null) throw new ApiError(0, () => SAVED_NOT_SHOWN.category({ name: category }))
    return created.id
  }

  /** Fills a field in anew, unless a person changed it. */
  const fill = (field: 'amount' | 'currency' | 'account_id', value: string) => {
    if (form.values[field] === filled[field]) form.set(field, value)
    filled = { ...filled, [field]: value }
  }

  const pickKind = (kind: MoneyKind) => {
    if (kind === form.values.kind) return
    const ownCurrency = form.values.currency !== filled.currency
    const next = suggested(kind, ownCurrency ? form.values.currency : undefined)
    batch(() => {
      form.set('kind', kind)
      fill('amount', next.amount)
      if (next.currency === undefined || ownCurrency) return
      fill('currency', next.currency)
      const at = accountIn(next.currency)
      if (at) fill('account_id', String(at.id))
    })
  }

  const pickCurrency = (currency: string) => {
    batch(() => {
      form.set('currency', currency)
      fill('amount', suggested(form.values.kind, currency).amount)
    })
  }

  const pickAccount = (accountId: string) => {
    form.set('account_id', accountId)
    const chosen = props.accounts.find((a) => String(a.id) === accountId)
    if (chosen?.currency) pickCurrency(chosen.currency.toUpperCase())
  }

  /** What the entry is called where nobody names it. */
  const calledAfter = () => PEOPLE.recordedAs(form.values.kind, { name })

  const currencies = createMemo(() =>
    currencyChoices([
      base,
      ...balances.map((balance) => balance.currency.toUpperCase()),
      ...props.accounts.map(currencyOf),
      form.values.currency,
    ])
  )

  /** What is open in the currency chosen, as the list says it. */
  const openNow = () => {
    const balance = balances.find((b) => b.currency.toUpperCase() === form.values.currency)
    if (!balance) return null
    const amount = formatCurrency(Math.abs(balance.open), balance.currency)
    return balance.open > 0 ? PEOPLE.owesYou({ amount }) : PEOPLE.youOwe({ amount })
  }

  const accountCurrency = () => {
    const account = props.accounts.find((a) => String(a.id) === form.values.account_id)
    return account ? currencyOf(account) : base
  }

  return (
    <FormDialog
      form={form}
      title={PEOPLE.recordMoney}
      titleId={TITLE}
      labelledBy={`${TITLE} ${WHO}`}
      testId="record-loan-modal"
      noticeTestId="record-form-notice"
      closeLabel={WORDS.close}
      onClose={props.onClose}
      submit={WORDS.save}
      submitTestId="record-save-btn"
    >
      <KindTrack
        form={form}
        name="kind"
        label={PEOPLE.whatHappened}
        kinds={kinds.map((kind) => ({
          value: kind,
          label: PEOPLE.kind(kind),
          testId: `record-kind-${kind}`,
        }))}
        value={form.values.kind}
        onChoose={pickKind}
      />
      <LineForm
        start
        more={[
          {
            name: 'currency',
            label: PEOPLE.currency,
            // The amount has its sign, and most money moves in the account's own.
            filled: () => form.values.currency !== accountCurrency(),
            draw: () => (
              <ChoiceLine
                form={form}
                name="currency"
                label={PEOPLE.currency}
                icon={<LineIcon name="amount" />}
                testId="record-currency-input"
                choices={currencies().map(({ code, name: label }) => ({ value: code, label }))}
                value={form.values.currency}
                onInput={pickCurrency}
              />
            ),
          },
          {
            name: 'description',
            label: PEOPLE.description,
            filled: () => form.values.description !== null,
            draw: () => (
              <TextLine
                form={form}
                name="description"
                label={PEOPLE.description}
                icon={<LineIcon name="name" />}
                optional
                testId="record-desc-input"
                value={form.values.description ?? calledAfter()}
                onInput={(description) => form.set('description', description)}
              />
            ),
          },
        ]}
      >
        <FactLine
          name="person"
          icon={<LineIcon name="payee" />}
          label={openNow() ?? undefined}
          testId="record-person"
        >
          <span id={WHO}>{name}</span>
        </FactLine>
        <TextLine
          form={form}
          name="amount"
          label={PEOPLE.amount}
          icon={<AmountMark currency={form.values.currency} />}
          look="amount"
          sign={shortSymbol(form.values.currency)}
          testId="record-amount-input"
          value={form.values.amount}
          onInput={(amount) => form.set('amount', amount)}
        />
        <DateLine
          form={form}
          name="date"
          label={PEOPLE.date}
          icon={<LineIcon name="date" />}
          looks="behind"
          testId="record-date-input"
          value={form.values.date}
          onInput={(date) => form.set('date', date)}
        />
        <ChoiceLine
          form={form}
          name="account_id"
          label={PEOPLE.account}
          icon={<LineIcon name="account" />}
          testId="record-account-select"
          choices={props.accounts.map((account) => ({
            value: String(account.id),
            label: account.name,
            figure: accountTypeBadge(account.type),
          }))}
          value={form.values.account_id}
          onInput={pickAccount}
        />
      </LineForm>
    </FormDialog>
  )
}
