/**
 * Record money, from a person's open row: what happened (one track, the likeliest first), how much, in
 * which currency, when, on which account, and what to call it. It is saved as a row in a category that
 * holds loans, which is made on the way when there is none yet.
 *
 * GIVEN something is open with them
 * THEN it starts on the repayment that settles the largest balance, with that amount filled in
 * WHEN they say something else happened, or pick another currency
 * THEN the amount and the description follow, until a person has typed over them. What is typed stays
 */
import { batch, createMemo, For, Show } from 'solid-js'
import { loanCategoryDefaults, pickLoanCategoryName } from '../../../../shared/peopleLedger'
import { createForm, Field, FormNotice, SubmitButton } from '../../components/form'
import { createdRow } from '../../core/afterLostAnswer'
import { SAVED_NOT_SHOWN } from '../../core/afterLostAnswer.messages'
import { api, apiPost, formatCurrency, getLocalCurrency, showToast } from '../../core/api'
import { ApiError } from '../../core/apiError'
import { currencyChoices } from '../../core/currencies'
import { convertToBase } from '../../core/currency'
import { readAmount, writeAmount } from '../../core/typedNumber'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { localToday } from '../../utils/period'
import { pressBeside } from '../../utils/pressBeside'
import shell from '../redesignShell/RedesignShell.module.css'
import { PEOPLE } from './people.messages'
import styles from './PeoplePage.module.css'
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

export default function RecordMoneySheet(props: RecordMoneySheetProps) {
  useSheetViewport(() => true)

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
      if (!values.date.trim()) errors.date = PEOPLE.dateNeeded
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

  return (
    <div
      class={shell.modalOverlay}
      {...pressBeside(() => {
        props.onClose()
      })}
    >
      <div
        ref={(el) => {
          dialogFocus(el, { onEscape: props.onClose })
        }}
        class={shell.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="record-money-heading record-money-who"
        data-test-id="record-loan-modal"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={shell.modalHeader}>
          <h2 id="record-money-heading" class={shell.modalTitle}>
            {PEOPLE.recordMoney}
          </h2>
          <button
            type="button"
            class={shell.modalClose}
            aria-label={WORDS.close}
            onClick={props.onClose}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </div>

        <p class={styles.who}>
          <span id="record-money-who" class={styles.whoName}>
            {name}
          </span>
          <Show when={openNow()}>
            {(open) => (
              <span class={styles.whoOpen} data-test-id="record-open-now">
                {open()}
              </span>
            )}
          </Show>
        </p>

        <form {...form.attrs}>
          <FormNotice form={form} testId="record-form-notice" />

          <div class={styles.kinds}>
            <div class={styles.kindTrack} role="group" aria-label={PEOPLE.whatHappened}>
              <For each={kinds}>
                {(kind) => (
                  <button
                    type="button"
                    class={styles.kind}
                    aria-pressed={form.values.kind === kind}
                    data-test-id={`record-kind-${kind}`}
                    onClick={(e) => {
                      pickKind(kind)
                      // In the middle, so that the words on both sides of it show too.
                      e.currentTarget.scrollIntoView?.({ inline: 'center', block: 'nearest' })
                    }}
                  >
                    {PEOPLE.kind(kind)}
                  </button>
                )}
              </For>
            </div>
          </div>

          <div class={styles.twoCol}>
            <Field
              form={form}
              name="amount"
              label={PEOPLE.amount}
              class={styles.formGroup}
              labelClass={styles.formLabel}
            >
              {(control) => (
                <input
                  {...control}
                  type="text"
                  inputmode="decimal"
                  autocomplete="off"
                  class={shell.textInput}
                  data-test-id="record-amount-input"
                  placeholder="0.00"
                  value={form.values.amount}
                  onInput={(e) => form.set('amount', e.currentTarget.value)}
                  required
                />
              )}
            </Field>
            <Field
              form={form}
              name="currency"
              label={PEOPLE.currency}
              class={styles.formGroup}
              labelClass={styles.formLabel}
            >
              {(control) => (
                <select
                  {...control}
                  class={shell.ctrlSelect}
                  data-test-id="record-currency-input"
                  value={form.values.currency}
                  onChange={(e) => {
                    pickCurrency(e.currentTarget.value)
                  }}
                  required
                >
                  <For each={currencies()}>
                    {(currency) => (
                      <option
                        value={currency.code}
                        selected={currency.code === form.values.currency}
                      >
                        {currency.name}
                      </option>
                    )}
                  </For>
                </select>
              )}
            </Field>
            <Field
              form={form}
              name="date"
              label={PEOPLE.date}
              class={styles.formGroup}
              labelClass={styles.formLabel}
            >
              {(control) => (
                <input
                  {...control}
                  type="date"
                  class={shell.textInput}
                  data-test-id="record-date-input"
                  value={form.values.date}
                  onInput={(e) => form.set('date', e.currentTarget.value)}
                  required
                />
              )}
            </Field>
            <Field
              form={form}
              name="account_id"
              label={PEOPLE.account}
              class={styles.formGroup}
              labelClass={styles.formLabel}
            >
              {(control) => (
                <select
                  {...control}
                  class={shell.ctrlSelect}
                  data-test-id="record-account-select"
                  value={form.values.account_id}
                  onChange={(e) => {
                    pickAccount(e.currentTarget.value)
                  }}
                  required
                >
                  <For each={props.accounts}>
                    {(acc) => (
                      <option
                        value={String(acc.id)}
                        selected={String(acc.id) === form.values.account_id}
                      >
                        {acc.name}
                      </option>
                    )}
                  </For>
                </select>
              )}
            </Field>
          </div>

          <Field
            form={form}
            name="description"
            label={PEOPLE.description}
            class={styles.formGroup}
            labelClass={styles.formLabel}
          >
            {(control) => (
              <input
                {...control}
                type="text"
                class={shell.textInput}
                data-test-id="record-desc-input"
                placeholder={calledAfter()}
                value={form.values.description ?? calledAfter()}
                onInput={(e) => form.set('description', e.currentTarget.value)}
              />
            )}
          </Field>

          <div class={shell.modalFooter}>
            <button type="button" class={shell.btnSecondary} onClick={props.onClose}>
              {WORDS.cancel}
            </button>
            <SubmitButton
              busy={form.submitting()}
              class={shell.btnPrimary}
              data-test-id="record-save-btn"
            >
              {WORDS.save}
            </SubmitButton>
          </div>
        </form>
      </div>
    </div>
  )
}
