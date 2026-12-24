/**
 * Costs: what the loan costs over its life and its effective rate (EKS), what each extra payment
 * saves, and the insurance policies and one-off fees those count. An advanced view, on a tab of its
 * own: the loan's form and its other tabs do not ask for any of it.
 *
 * The figures are shared/loanCosts.ts's on the loan as the page has it, the same rows both runtimes
 * store; each sum has an "i" that says what it is made of (loanCostCopy.ts). The tab says nothing
 * else in sentences: what a section is for is in its rows and their "i", not in a paragraph under
 * its title. The amounts and the rates are two groups of rows. A policy and a fee are
 * added and changed with costForms.ts on the form kit, and saved through apiFetch, which bumps the
 * `loans` data version, so the page reads the loan again on its own.
 */
import { createEffect, createMemo, For, on, Show } from 'solid-js'
import { calendarDay, formatDate } from '../../../../shared/dateFormat'
import { extraPaymentSavings, loanCosts } from '../../../../shared/loanCosts'
import ConfirmButton from '../../components/ConfirmButton'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import { apiDelete, errorStatus, showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { invalidateEntity } from '../../core/dataVersions'
import { writeAmount } from '../../core/typedNumber'
import { createFeeForm, createPolicyForm } from './costForms'
import {
  rateCopy,
  ratePercent,
  savingCopy,
  todayRateCopy,
  totalCopy,
  withoutExtrasCopy,
} from './loanCostCopy'
import LoanEventTip from './LoanEventTip'
import styles from './Loans.module.css'
import type { LoanInput } from '../../../../shared/loanSchedule'
import type { SavedFee, SavedPolicy } from './costForms'
import type { Formats } from './loanCopy'

interface Props {
  loanId: number
  loanName: string
  /** The loan as the engine reads it, its extra payments with their ids. */
  input: LoanInput
  policies: SavedPolicy[]
  fees: SavedFee[]
  canWrite: boolean
  ownerName: string
  formats: Formats
  /** The person's date, YYYY-MM-DD: the rate from today starts on it. */
  today: string
  /** "Add to the plan" from the review: a fee already linked, its day and amount. */
  prefill?: { date: string; amount: number } | null
  onPrefilled?: () => void
}

const day = (date: string): string => (calendarDay(date) ? formatDate(date) : '–')

/** "8 Jan": the day of the year a policy renews. */
const dayOfYear = (date: string): string => (calendarDay(date) ? formatDate(date, 'dayMonth') : '–')

function RemoveIcon() {
  return (
    <svg
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
    </svg>
  )
}

function ChangeIcon() {
  return (
    <svg
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  )
}

export default function LoanCosts(props: Props) {
  const money = (amount: number) => props.formats.money(amount)
  const costs = createMemo(() => loanCosts(props.input, props.policies, props.fees, props.today))
  const savings = createMemo(() => extraPaymentSavings(props.input, props.policies, props.fees))

  const options = {
    loanId: () => props.loanId,
    loanName: () => props.loanName,
    money,
    onSaved: () => {},
  }
  const policyForm = createPolicyForm(options)
  const feeForm = createFeeForm(options)
  // "Add to the plan" from the review: the fee form holds its day and amount, and waits for Add.
  let feeAmount: HTMLInputElement | undefined
  const fillFrom = (item: Props['prefill']) => {
    if (!item) return
    feeForm.set('date', item.date)
    feeForm.set('amount', writeAmount(item.amount))
    queueMicrotask(() => {
      feeAmount?.scrollIntoView?.({ block: 'center' })
      feeAmount?.focus({ preventScroll: true })
    })
    props.onPrefilled?.()
  }
  createEffect(on(() => props.prefill, fillFrom))

  /** Removes one, or says another tab already did and reads the loan again. */
  const remove = async (path: string, what: string, gone: string) => {
    try {
      await apiDelete(`/api/loans/${props.loanId}/${path}`)
      showToast(`${what} removed`, 'success')
    } catch (err) {
      if (errorStatus(err) === 404) {
        showToast(gone, 'info')
        invalidateEntity('loans')
        return
      }
      showToast(plainMessage(err, `Couldn't remove the ${what.toLowerCase()}. Try again.`), 'error')
    }
  }

  return (
    <div class={styles.panel} data-test-id="loans-costs">
      <section class={styles.section} aria-labelledby="loan-costs-title">
        <h2 class={styles.sectionTitle} id="loan-costs-title">
          What the loan costs
        </h2>
        <Show
          when={!costs().neverRepaid}
          fallback={
            <p class={styles.notice} data-test-id="loans-costs-never">
              This loan is never repaid as it stands, so it has no total and no effective rate.
            </p>
          }
        >
          <div class={styles.costCards}>
            <dl class={styles.costList} data-test-id="loans-costs-summary">
              <div>
                <dt>Installments</dt>
                <dd>{money(costs().installments)}</dd>
              </div>
              <Show when={costs().extraPayments > 0}>
                <div>
                  <dt>Extra payments</dt>
                  <dd>{money(costs().extraPayments)}</dd>
                </div>
              </Show>
              <Show when={costs().interim > 0}>
                <div>
                  <dt>Interim interest</dt>
                  <dd>{money(costs().interim)}</dd>
                </div>
              </Show>
              <div>
                <dt>Insurance</dt>
                <dd>{money(costs().insurance)}</dd>
              </div>
              <div>
                <dt>Fees</dt>
                <dd>{money(costs().fees)}</dd>
              </div>
              <div class={styles.costTotal} data-test-id="loans-costs-total">
                <dt>
                  Total paid
                  <LoanEventTip
                    copies={[totalCopy(costs(), props.formats)]}
                    label="What the total is made of"
                    testId="loans-costs-total-tip"
                    overhang
                  />
                </dt>
                <dd>{money(costs().totalPaid)}</dd>
              </div>
              <div data-test-id="loans-costs-credit">
                <dt>Cost of credit</dt>
                <dd>{money(costs().costOfCredit)}</dd>
              </div>
            </dl>
            <dl class={styles.costList} data-test-id="loans-costs-rates">
              <div data-test-id="loans-costs-rate">
                <dt>
                  Effective rate from the payout
                  <LoanEventTip
                    copies={[rateCopy(costs(), props.formats)]}
                    label="How the effective rate from the payout is worked out"
                    testId="loans-costs-rate-tip"
                    overhang
                  />
                </dt>
                <dd>
                  {costs().effectiveRate === null ? '–' : ratePercent(costs().effectiveRate!)}
                </dd>
              </div>
              <div data-test-id="loans-costs-rate-today">
                <dt>
                  Effective rate from today
                  <LoanEventTip
                    copies={[todayRateCopy(costs(), props.formats)]}
                    label="What the effective rate from today counts"
                    testId="loans-costs-rate-today-tip"
                    overhang
                  />
                </dt>
                <dd>{costs().todayRate === null ? '–' : ratePercent(costs().todayRate!)}</dd>
              </div>
              <Show when={costs().extraPayments > 0}>
                <div data-test-id="loans-costs-rate-without">
                  <dt>
                    Rate without extra payments
                    <LoanEventTip
                      copies={[withoutExtrasCopy(costs())]}
                      label="What the rate without extra payments counts"
                      testId="loans-costs-rate-without-tip"
                      overhang
                    />
                  </dt>
                  <dd>
                    {costs().withoutExtrasRate === null
                      ? '–'
                      : ratePercent(costs().withoutExtrasRate!)}
                  </dd>
                </div>
              </Show>
            </dl>
          </div>
        </Show>
      </section>

      <section class={styles.section} aria-labelledby="loan-savings-title">
        <h2 class={styles.sectionTitle} id="loan-savings-title">
          What each extra payment saves
        </h2>
        <Show
          when={savings().length > 0}
          fallback={
            <p class={styles.hint} data-test-id="loans-savings-empty">
              No extra payments saved on this loan.
            </p>
          }
        >
          <ul class={styles.list} data-test-id="loans-savings">
            <For each={savings()}>
              {(saving) => (
                <li class={styles.saving} data-test-id="loans-saving">
                  <span class={styles.savingTitle}>
                    {money(saving.amount)} on {day(saving.date)}
                    <LoanEventTip
                      copies={[savingCopy(saving, props.formats)]}
                      label={`What the extra payment on ${day(saving.date)} saves`}
                      testId="loans-saving-tip"
                      overhang
                    />
                  </span>
                  <dl class={styles.savingFacts}>
                    <div>
                      <dt>Ends</dt>
                      <dd>
                        {saving.monthsEarlier === null
                          ? '–'
                          : saving.monthsEarlier === 1
                            ? '1 month sooner'
                            : `${saving.monthsEarlier} months sooner`}
                      </dd>
                    </div>
                    <div>
                      <dt>Interest saved</dt>
                      <dd>{saving.interestSaved === null ? '–' : money(saving.interestSaved)}</dd>
                    </div>
                    <div>
                      <dt>Insurance saved</dt>
                      <dd>{money(saving.insuranceSaved)}</dd>
                    </div>
                    <div>
                      <dt>Fees</dt>
                      <dd>{money(saving.feesPaid)}</dd>
                    </div>
                    <div class={styles.savingNet}>
                      <dt>Net saving</dt>
                      <dd>{saving.net === null ? '–' : money(saving.net)}</dd>
                    </div>
                  </dl>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>

      <section class={styles.section} aria-labelledby="loan-insurance-title">
        <h2 class={styles.sectionTitle} id="loan-insurance-title">
          Insurance
        </h2>
        <Show when={props.policies.length > 0}>
          <ul class={styles.list} data-test-id="loans-policies">
            <For each={props.policies}>
              {(policy) => (
                <li class={styles.listItem} data-test-id="loans-policy">
                  <span class={styles.listWhen}>
                    {policy.name}
                    <small>
                      Renews {dayOfYear(policy.renewal_date)}.{' '}
                      {policy.until_loan_end === 1
                        ? 'Stops when the loan is repaid.'
                        : "Runs to the loan's planned end."}
                    </small>
                  </span>
                  <span class={styles.listAmount}>{money(policy.yearly_amount)} a year</span>
                  <Show when={props.canWrite} fallback={<span />}>
                    <span class={styles.listActions}>
                      <button
                        type="button"
                        class={`${styles.buttonQuiet} ${styles.touchTarget}`}
                        data-test-id="loans-policy-change"
                        aria-label={`Change ${policy.name}`}
                        title="Change"
                        onClick={() => {
                          policyForm.open(policy)
                        }}
                      >
                        <ChangeIcon />
                      </button>
                      <span data-test-id="loans-policy-remove">
                        <ConfirmButton
                          class={`${styles.buttonQuiet} ${styles.touchTarget}`}
                          aria-label={`Remove ${policy.name}`}
                          message={`Remove ${policy.name}, ${money(policy.yearly_amount)} a year?`}
                          confirmText="Remove"
                          onConfirm={() =>
                            remove(
                              `insurances/${policy.id}`,
                              'Insurance policy',
                              'That policy was already removed.'
                            )
                          }
                          label={<RemoveIcon />}
                        />
                      </span>
                    </span>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show
          when={props.canWrite}
          fallback={
            <p class={styles.notice}>
              This loan belongs to {props.ownerName}. Switch to {props.ownerName} to change its
              insurance and fees.
            </p>
          }
        >
          <form class={styles.form} data-test-id="loans-policy-form" {...policyForm.attrs}>
            <FormNotice form={policyForm} testId="loans-policy-notice" />
            <div class={styles.formFields}>
              <Field form={policyForm} name="name" label="Policy" class={styles.field}>
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={styles.input}
                    data-test-id="loans-policy-name"
                    placeholder="Property insurance"
                    value={policyForm.values.name}
                    onInput={(e) => policyForm.set('name', e.currentTarget.value)}
                  />
                )}
              </Field>
              <Field
                form={policyForm}
                name="yearly_amount"
                label="Yearly premium"
                class={styles.field}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    inputmode="decimal"
                    class={styles.input}
                    data-test-id="loans-policy-amount"
                    placeholder="240.00"
                    value={policyForm.values.yearly_amount}
                    onInput={(e) => policyForm.set('yearly_amount', e.currentTarget.value)}
                  />
                )}
              </Field>
              <Field form={policyForm} name="renewal_date" label="Renews on" class={styles.field}>
                {(control) => (
                  <input
                    {...control}
                    type="date"
                    class={`${styles.input} ${styles.dateInput}`}
                    data-test-id="loans-policy-renewal"
                    value={policyForm.values.renewal_date}
                    onInput={(e) => policyForm.set('renewal_date', e.currentTarget.value)}
                  />
                )}
              </Field>
              <Field
                form={policyForm}
                name="until_loan_end"
                label="Stops when the loan is repaid"
                class={styles.checkField}
                labelClass={styles.checkFieldLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    type="checkbox"
                    class={styles.checkFieldBox}
                    data-test-id="loans-policy-until"
                    checked={policyForm.values.until_loan_end}
                    onChange={(e) => policyForm.set('until_loan_end', e.currentTarget.checked)}
                  />
                )}
              </Field>
              <div class={styles.formActions}>
                <SubmitButton
                  class={`${styles.buttonPrimary} ${styles.touchTarget}`}
                  data-test-id="loans-policy-save"
                  busy={policyForm.submitting()}
                  savingLabel={policyForm.editing() ? undefined : 'Adding…'}
                >
                  {policyForm.editing() ? 'Save changes' : 'Add policy'}
                </SubmitButton>
                <Show when={policyForm.editing()}>
                  <button
                    type="button"
                    class={`${styles.button} ${styles.touchTarget}`}
                    onClick={() => {
                      policyForm.start()
                    }}
                  >
                    Cancel
                  </button>
                </Show>
              </div>
            </div>
          </form>
        </Show>
      </section>

      <section class={styles.section} aria-labelledby="loan-fees-title">
        <h2 class={styles.sectionTitle} id="loan-fees-title">
          Fees
        </h2>
        <Show when={props.fees.length > 0}>
          <ul class={styles.list} data-test-id="loans-fees">
            <For each={props.fees}>
              {(fee) => (
                <li class={styles.listItem} data-test-id="loans-fee">
                  <span class={styles.listWhen}>
                    {day(fee.date)}
                    <Show when={fee.note}>
                      <small>{fee.note}</small>
                    </Show>
                  </span>
                  <span class={styles.listAmount}>{money(fee.amount)}</span>
                  <Show when={props.canWrite} fallback={<span />}>
                    <span class={styles.listActions}>
                      <button
                        type="button"
                        class={`${styles.buttonQuiet} ${styles.touchTarget}`}
                        data-test-id="loans-fee-change"
                        aria-label={`Change the fee of ${money(fee.amount)} on ${day(fee.date)}`}
                        title="Change"
                        onClick={() => {
                          feeForm.open(fee)
                        }}
                      >
                        <ChangeIcon />
                      </button>
                      <span data-test-id="loans-fee-remove">
                        <ConfirmButton
                          class={`${styles.buttonQuiet} ${styles.touchTarget}`}
                          aria-label={`Remove the fee of ${money(fee.amount)} on ${day(fee.date)}`}
                          message={`Remove the fee of ${money(fee.amount)} on ${day(fee.date)}?`}
                          confirmText="Remove"
                          onConfirm={() =>
                            remove(`fees/${fee.id}`, 'Fee', 'That fee was already removed.')
                          }
                          label={<RemoveIcon />}
                        />
                      </span>
                    </span>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show when={props.canWrite}>
          <form class={styles.form} data-test-id="loans-fee-form" {...feeForm.attrs}>
            <FormNotice form={feeForm} testId="loans-fee-notice" />
            <div class={styles.formFields}>
              <Field form={feeForm} name="date" label="Paid on" class={styles.field}>
                {(control) => (
                  <input
                    {...control}
                    type="date"
                    class={`${styles.input} ${styles.dateInput}`}
                    data-test-id="loans-fee-date"
                    value={feeForm.values.date}
                    onInput={(e) => feeForm.set('date', e.currentTarget.value)}
                  />
                )}
              </Field>
              <Field form={feeForm} name="amount" label="Amount" class={styles.field}>
                {(control) => (
                  <input
                    {...control}
                    ref={feeAmount}
                    type="text"
                    inputmode="decimal"
                    class={styles.input}
                    data-test-id="loans-fee-amount"
                    placeholder="50.00"
                    value={feeForm.values.amount}
                    onInput={(e) => feeForm.set('amount', e.currentTarget.value)}
                  />
                )}
              </Field>
              <Field form={feeForm} name="note" label="Note (optional)" class={styles.field}>
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={styles.input}
                    data-test-id="loans-fee-note"
                    placeholder="Paperwork for the extra payment"
                    value={feeForm.values.note}
                    onInput={(e) => feeForm.set('note', e.currentTarget.value)}
                  />
                )}
              </Field>
              <div class={styles.formActions}>
                <SubmitButton
                  class={`${styles.buttonPrimary} ${styles.touchTarget}`}
                  data-test-id="loans-fee-save"
                  busy={feeForm.submitting()}
                  savingLabel={feeForm.editing() ? undefined : 'Adding…'}
                >
                  {feeForm.editing() ? 'Save changes' : 'Add fee'}
                </SubmitButton>
                <Show when={feeForm.editing()}>
                  <button
                    type="button"
                    class={`${styles.button} ${styles.touchTarget}`}
                    onClick={() => {
                      feeForm.start()
                    }}
                  >
                    Cancel
                  </button>
                </Show>
              </div>
            </div>
          </form>
        </Show>
      </section>
    </div>
  )
}
