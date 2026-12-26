/**
 * Account picker with in-place creation — a dropdown of the user's accounts plus a
 * "New account…" option that expands into a compact create form, so flows that
 * assign transactions to accounts (bank statement import, onboarding) never have
 * to send the user away to the Accounts page. Creation posts the same payload as
 * the Accounts form (starting_balance mirrors balance so the opening balance
 * survives balance recomputes).
 */
import { createSignal, createUniqueId, For, Show } from 'solid-js'
import { ACCOUNT_MESSAGES, MONEY_ACCOUNT_TYPES } from '../../../shared/accountSchema'
import { ACCOUNT_TYPE_NAMES } from '../core/accountTypes.messages'
import { createdRow } from '../core/afterLostAnswer'
import { SAVED_NOT_SHOWN } from '../core/afterLostAnswer.messages'
import { apiGet, apiPost, getLocalCurrency, toast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { readAmount } from '../core/typedNumber'
import { WORDS } from '../core/words.messages'
import { ACCOUNT_SELECT } from './accountSelect.messages'
import styles from './AccountSelect.module.css'
import BelowZero, { cardAhead } from './BelowZero'
import type { AccountType } from '../types/models'

const CREATE_SENTINEL = '__create-account__'

export interface AccountOption {
  id: number
  name: string
  bank_name?: string | null
}

export interface AccountSelectProps {
  accounts: () => AccountOption[]
  /**
   * Every account name already in the profile, including accounts not offered in this picker (such
   * as a home or another non-money account). New accounts with one of these names are refused
   * before anything is stored.
   */
  takenNames?: () => readonly string[]
  /** Selected account NAME ('' = none). Bank imports link by name (means_of_payment). */
  value: () => string
  onChange: (name: string) => void
  /** Called after a successful in-place creation, before onChange(name). */
  onCreated?: (account: { id: number; name: string }) => void | Promise<void>
  /** Prefill for the new-account name, e.g. derived from the statement's bank. */
  suggestedName?: () => string
  /**
   * Mark the control itself as the thing that is wrong. A form error rendered only at the top of
   * the page is invisible on a phone — the field that needs fixing is what the user is looking
   * at, and it has to say so.
   */
  invalid?: () => boolean
  /** Shown under the control when `invalid`. Keep it to a few words. */
  invalidMessage?: () => string
  testId?: string
}

export function AccountSelect(props: AccountSelectProps) {
  const [creating, setCreating] = createSignal(false)
  const [submitting, setSubmitting] = createSignal(false)
  const [name, setName] = createSignal('')
  const [type, setType] = createSignal<AccountType>('giro')
  const [currency, setCurrency] = createSignal(getLocalCurrency())
  const [balance, setBalance] = createSignal('')
  const [nameError, setNameError] = createSignal<(() => string) | null>(null)
  const [balanceError, setBalanceError] = createSignal<(() => string) | null>(null)
  const [formError, setFormError] = createSignal<(() => string) | null>(null)
  const nameErrorId = createUniqueId()
  const balanceErrorId = createUniqueId()
  const balanceHintId = createUniqueId()
  let nameField: HTMLInputElement | undefined
  let balanceField: HTMLInputElement | undefined
  const ahead = () => cardAhead(type(), balance())

  const openCreate = () => {
    setName(props.suggestedName?.() ?? '')
    setType('giro')
    setCurrency(getLocalCurrency())
    setBalance('')
    setNameError(null)
    setBalanceError(null)
    setFormError(null)
    setCreating(true)
  }

  const closeCreate = () => {
    setCreating(false)
    setNameError(null)
    setBalanceError(null)
    setFormError(null)
  }

  const submit = async () => {
    const trimmed = name().trim()
    let firstBad: HTMLInputElement | undefined
    if (!trimmed) {
      setNameError(() => () => ACCOUNT_SELECT.nameNeeded)
      firstBad = nameField
    } else if (
      props.accounts().some((a) => a.name.trim().toLowerCase() === trimmed.toLowerCase())
    ) {
      setNameError(() => () => ACCOUNT_SELECT.nameTaken)
      firstBad = nameField
    } else if (
      props.takenNames?.().some((taken) => taken.trim().toLowerCase() === trimmed.toLowerCase())
    ) {
      setNameError(() => () => ACCOUNT_SELECT.nameTakenOther)
      firstBad = nameField
    } else {
      setNameError(null)
    }

    const rawBalance = balance().trim()
    const opening = rawBalance === '' ? 0 : readAmount(rawBalance)
    if (opening === null) {
      setBalanceError(() => () => ACCOUNT_MESSAGES.balance)
      firstBad ??= balanceField
    } else {
      setBalanceError(null)
    }

    if (firstBad !== undefined || !trimmed || opening === null) {
      firstBad?.focus()
      return
    }
    setSubmitting(true)
    setFormError(null)
    try {
      // Saved with its answer lost, the account is found again by name (afterLostAnswer.ts): an
      // id that is not there is never handed on.
      const created = await createdRow(
        await apiPost<{ id: number }>('/api/accounts', {
          name: trimmed,
          type: type(),
          currency: currency(),
          balance: opening,
          starting_balance: opening,
        }),
        () => apiGet<Array<{ id: number; name: string }>>('/api/accounts'),
        (a) => a.name.trim() === trimmed
      )
      if (created === null) toast(SAVED_NOT_SHOWN.account({ name: trimmed }), 'warning')
      else {
        toast(ACCOUNT_SELECT.created({ name: trimmed }), 'success')
        await props.onCreated?.({ id: created.id, name: trimmed })
      }
      props.onChange(trimmed)
      setCreating(false)
    } catch (err) {
      setFormError(() => () => plainMessage(err, ACCOUNT_SELECT.notCreated))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div class={styles.wrap}>
      <select
        class={props.invalid?.() ? `${styles.select} ${styles.selectInvalid}` : styles.select}
        aria-invalid={props.invalid?.() ? 'true' : undefined}
        data-test-id={props.testId ?? 'account-select'}
        value={creating() ? CREATE_SENTINEL : props.value()}
        onChange={(e) => {
          const v = e.currentTarget.value
          if (v === CREATE_SENTINEL) {
            openCreate()
            return
          }
          closeCreate()
          props.onChange(v)
        }}
      >
        <option value="">{ACCOUNT_SELECT.choose}</option>
        <For each={props.accounts()}>
          {(a) => (
            <option value={a.name} selected={!creating() && a.name === props.value()}>
              {a.name}
            </option>
          )}
        </For>
        <option value={CREATE_SENTINEL}>{ACCOUNT_SELECT.another}</option>
      </select>

      <Show when={props.invalid?.()}>
        <p class={styles.error} data-test-id="account-select-invalid">
          {props.invalidMessage?.() ?? ACCOUNT_SELECT.chooseOne}
        </p>
      </Show>

      <Show when={creating()}>
        <div class={styles.createCard} data-test-id="account-select-create">
          <div class={styles.createGrid}>
            <div class={styles.fieldGroup}>
              <input
                ref={nameField}
                class={styles.field}
                placeholder={ACCOUNT_SELECT.name}
                value={name()}
                aria-invalid={nameError() !== null ? 'true' : undefined}
                aria-describedby={nameError() !== null ? nameErrorId : undefined}
                data-test-id="account-select-name"
                onInput={(e) => {
                  setName(e.currentTarget.value)
                  setNameError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submit()
                }}
              />
              <Show when={nameError()}>
                <p id={nameErrorId} class={styles.error} data-test-id="account-select-name-error">
                  {nameError()!()}
                </p>
              </Show>
            </div>
            <select
              class={styles.field}
              value={type()}
              data-test-id="account-select-type"
              onChange={(e) => setType(e.currentTarget.value as AccountType)}
            >
              <For each={MONEY_ACCOUNT_TYPES}>
                {(kind) => (
                  <option value={kind} selected={kind === type()}>
                    {ACCOUNT_TYPE_NAMES.short(kind)}
                  </option>
                )}
              </For>
            </select>
            <select
              class={styles.field}
              value={currency()}
              data-test-id="account-select-currency"
              onChange={(e) => setCurrency(e.currentTarget.value)}
            >
              <For each={['EUR', 'USD', 'GBP', 'JPY', 'CAD']}>
                {(c) => <option value={c}>{c}</option>}
              </For>
            </select>
            <div class={`${styles.fieldGroup} ${styles.balanceGroup}`}>
              <input
                ref={balanceField}
                class={styles.field}
                type="text"
                inputmode="decimal"
                placeholder={ACCOUNT_SELECT.opening}
                value={balance()}
                aria-invalid={balanceError() !== null ? 'true' : undefined}
                aria-describedby={
                  balanceError() !== null ? balanceErrorId : ahead() ? balanceHintId : undefined
                }
                data-test-id="account-select-balance"
                onInput={(e) => {
                  setBalance(e.currentTarget.value)
                  setBalanceError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submit()
                }}
              />
              <Show when={balanceError()}>
                <p
                  id={balanceErrorId}
                  class={styles.error}
                  data-test-id="account-select-balance-error"
                >
                  {balanceError()!()}
                </p>
              </Show>
              <Show when={balanceError() === null && ahead()}>
                {(words) => (
                  <p
                    id={balanceHintId}
                    class={styles.hint}
                    data-test-id="account-select-balance-hint"
                  >
                    {words()}
                  </p>
                )}
              </Show>
              <BelowZero
                type={type()}
                value={balance()}
                onInput={(value) => {
                  setBalance(value)
                  setBalanceError(null)
                }}
                field={() => balanceField}
                testId="account-select-balance-below"
              />
            </div>
          </div>
          <Show when={formError()}>
            <p class={styles.error}>{formError()!()}</p>
          </Show>
          <div class={styles.createActions}>
            <button
              class={styles.createBtn}
              disabled={submitting()}
              data-test-id="account-select-submit"
              onClick={() => void submit()}
            >
              {submitting() ? ACCOUNT_SELECT.creating : ACCOUNT_SELECT.create}
            </button>
            <button class={styles.cancelBtn} disabled={submitting()} onClick={closeCreate}>
              {WORDS.cancel}
            </button>
          </div>
        </div>
      </Show>
    </div>
  )
}
