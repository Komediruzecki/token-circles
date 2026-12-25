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
import { WORDS } from '../../core/words.messages'
import { isTouchPrimary } from '../../utils/dialogFocus'
import { createFeeForm, createPolicyForm } from './costForms'
import {
  rateCopy,
  ratePercent,
  savingCopy,
  todayRateCopy,
  totalCopy,
  withoutExtrasCopy,
} from './loanCostCopy'
import { LOAN_COSTS_TAB } from './loanCostsTab.messages'
import LoanEventTip from './LoanEventTip'
import styles from './Loans.module.css'
import type { LoanInput } from '../../../../shared/loanSchedule'
import type { CostForm, PolicyValues, SavedFee, SavedPolicy } from './costForms'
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
  const feeSaid = (fee: SavedFee) => ({ amount: money(fee.amount), day: day(fee.date) })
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
  let page: HTMLDivElement | undefined
  /** Cancel goes with the change, so the focus goes back to the button that opened it. */
  const stopChanging = (
    form: Pick<CostForm<PolicyValues, SavedPolicy | SavedFee>, 'editing' | 'start'>,
    opener: string
  ) => {
    const saved = form.editing()
    form.start()
    if (saved === null || isTouchPrimary()) return
    page?.querySelector<HTMLElement>(`[data-test-id="${opener}"][data-ref="${saved.id}"]`)?.focus()
  }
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
  const remove = async (what: 'policy' | 'fee', path: string) => {
    try {
      await apiDelete(`/api/loans/${props.loanId}/${path}`)
      showToast(LOAN_COSTS_TAB.removed(what), 'success')
    } catch (err) {
      if (errorStatus(err) === 404) {
        showToast(LOAN_COSTS_TAB.alreadyRemoved(what), 'info')
        invalidateEntity('loans')
        return
      }
      showToast(plainMessage(err, LOAN_COSTS_TAB.notRemoved(what)), 'error')
    }
  }

  return (
    <div class={styles.panel} data-test-id="loans-costs" ref={page}>
      <section class={styles.section} aria-labelledby="loan-costs-title">
        <h2 class={styles.sectionTitle} id="loan-costs-title">
          {LOAN_COSTS_TAB.title}
        </h2>
        <Show
          when={!costs().neverRepaid}
          fallback={
            <p class={styles.notice} data-test-id="loans-costs-never">
              {LOAN_COSTS_TAB.never}
            </p>
          }
        >
          <div class={styles.costCards}>
            <dl class={styles.costList} data-test-id="loans-costs-summary">
              <div>
                <dt>{LOAN_COSTS_TAB.installments}</dt>
                <dd>{money(costs().installments)}</dd>
              </div>
              <Show when={costs().extraPayments > 0}>
                <div>
                  <dt>{LOAN_COSTS_TAB.extras}</dt>
                  <dd>{money(costs().extraPayments)}</dd>
                </div>
              </Show>
              <Show when={costs().interim > 0}>
                <div>
                  <dt>{LOAN_COSTS_TAB.interim}</dt>
                  <dd>{money(costs().interim)}</dd>
                </div>
              </Show>
              <div>
                <dt>{LOAN_COSTS_TAB.insurance}</dt>
                <dd>{money(costs().insurance)}</dd>
              </div>
              <div>
                <dt>{LOAN_COSTS_TAB.fees}</dt>
                <dd>{money(costs().fees)}</dd>
              </div>
              <div class={styles.costTotal} data-test-id="loans-costs-total">
                <dt>
                  {LOAN_COSTS_TAB.total}
                  <LoanEventTip
                    copies={[totalCopy(costs(), props.formats)]}
                    label={LOAN_COSTS_TAB.totalAbout}
                    testId="loans-costs-total-tip"
                    overhang
                  />
                </dt>
                <dd>{money(costs().totalPaid)}</dd>
              </div>
              <div data-test-id="loans-costs-credit">
                <dt>{LOAN_COSTS_TAB.credit}</dt>
                <dd>{money(costs().costOfCredit)}</dd>
              </div>
            </dl>
            <dl class={styles.costList} data-test-id="loans-costs-rates">
              <div data-test-id="loans-costs-rate">
                <dt>
                  {LOAN_COSTS_TAB.fromPayout}
                  <LoanEventTip
                    copies={[rateCopy(costs(), props.formats)]}
                    label={LOAN_COSTS_TAB.fromPayoutAbout}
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
                  {LOAN_COSTS_TAB.fromToday}
                  <LoanEventTip
                    copies={[todayRateCopy(costs(), props.formats)]}
                    label={LOAN_COSTS_TAB.fromTodayAbout}
                    testId="loans-costs-rate-today-tip"
                    overhang
                  />
                </dt>
                <dd>{costs().todayRate === null ? '–' : ratePercent(costs().todayRate!)}</dd>
              </div>
              <Show when={costs().extraPayments > 0}>
                <div data-test-id="loans-costs-rate-without">
                  <dt>
                    {LOAN_COSTS_TAB.withoutExtras}
                    <LoanEventTip
                      copies={[withoutExtrasCopy(costs())]}
                      label={LOAN_COSTS_TAB.withoutExtrasAbout}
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
          {LOAN_COSTS_TAB.savings}
        </h2>
        <Show
          when={savings().length > 0}
          fallback={
            <p class={styles.hint} data-test-id="loans-savings-empty">
              {LOAN_COSTS_TAB.noExtras}
            </p>
          }
        >
          <ul class={styles.list} data-test-id="loans-savings">
            <For each={savings()}>
              {(saving) => (
                <li class={styles.saving} data-test-id="loans-saving">
                  <span class={styles.savingTitle}>
                    {LOAN_COSTS_TAB.extra({
                      amount: money(saving.amount),
                      day: day(saving.date),
                    })}
                    <LoanEventTip
                      copies={[savingCopy(saving, props.formats)]}
                      label={LOAN_COSTS_TAB.extraAbout({ day: day(saving.date) })}
                      testId="loans-saving-tip"
                      overhang
                    />
                  </span>
                  <dl class={styles.savingFacts}>
                    <div>
                      <dt>{LOAN_COSTS_TAB.ends}</dt>
                      <dd>
                        {saving.monthsEarlier === null
                          ? '–'
                          : LOAN_COSTS_TAB.sooner(saving.monthsEarlier)}
                      </dd>
                    </div>
                    <div>
                      <dt>{LOAN_COSTS_TAB.interestSaved}</dt>
                      <dd>{saving.interestSaved === null ? '–' : money(saving.interestSaved)}</dd>
                    </div>
                    <div>
                      <dt>{LOAN_COSTS_TAB.insuranceSaved}</dt>
                      <dd>{money(saving.insuranceSaved)}</dd>
                    </div>
                    <div>
                      <dt>{LOAN_COSTS_TAB.fees}</dt>
                      <dd>{money(saving.feesPaid)}</dd>
                    </div>
                    <div class={styles.savingNet}>
                      <dt>{LOAN_COSTS_TAB.net}</dt>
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
          {LOAN_COSTS_TAB.insurance}
        </h2>
        <Show when={props.policies.length > 0}>
          <ul class={styles.list} data-test-id="loans-policies">
            <For each={props.policies}>
              {(policy) => (
                <li class={styles.listItem} data-test-id="loans-policy">
                  <span class={styles.listWhen}>
                    {policy.name}
                    <small>
                      {(policy.until_loan_end === 1
                        ? LOAN_COSTS_TAB.renewsAndStops
                        : LOAN_COSTS_TAB.renewsAndRuns)({ day: dayOfYear(policy.renewal_date) })}
                    </small>
                  </span>
                  <span class={styles.listAmount}>
                    {LOAN_COSTS_TAB.aYear({ amount: money(policy.yearly_amount) })}
                  </span>
                  <Show when={props.canWrite} fallback={<span />}>
                    <span class={styles.listActions}>
                      <button
                        type="button"
                        class={`${styles.buttonQuiet} ${styles.touchTarget}`}
                        data-test-id="loans-policy-change"
                        data-ref={policy.id}
                        aria-label={LOAN_COSTS_TAB.changePolicy({ name: policy.name })}
                        title={LOAN_COSTS_TAB.change}
                        onClick={() => {
                          policyForm.open(policy)
                        }}
                      >
                        <ChangeIcon />
                      </button>
                      <span data-test-id="loans-policy-remove">
                        <ConfirmButton
                          class={`${styles.buttonQuiet} ${styles.touchTarget}`}
                          aria-label={LOAN_COSTS_TAB.removePolicy({ name: policy.name })}
                          message={LOAN_COSTS_TAB.removePolicyAsk({
                            name: policy.name,
                            amount: money(policy.yearly_amount),
                          })}
                          confirmText={LOAN_COSTS_TAB.remove}
                          onConfirm={() => remove('policy', `insurances/${policy.id}`)}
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
            <p class={styles.notice}>{LOAN_COSTS_TAB.someoneElses({ name: props.ownerName })}</p>
          }
        >
          <form class={styles.form} data-test-id="loans-policy-form" {...policyForm.attrs}>
            <FormNotice form={policyForm} testId="loans-policy-notice" />
            <div class={styles.formFields}>
              <Field
                form={policyForm}
                name="name"
                label={LOAN_COSTS_TAB.policy}
                class={styles.field}
              >
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={styles.input}
                    data-test-id="loans-policy-name"
                    placeholder={LOAN_COSTS_TAB.policyPlaceholder}
                    value={policyForm.values.name}
                    onInput={(e) => policyForm.set('name', e.currentTarget.value)}
                  />
                )}
              </Field>
              <Field
                form={policyForm}
                name="yearly_amount"
                label={LOAN_COSTS_TAB.premium}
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
              <Field
                form={policyForm}
                name="renewal_date"
                label={LOAN_COSTS_TAB.renewsOn}
                class={styles.field}
              >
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
                label={LOAN_COSTS_TAB.stopsWithLoan}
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
                  savingLabel={policyForm.editing() ? undefined : LOAN_COSTS_TAB.adding}
                >
                  {policyForm.editing() ? LOAN_COSTS_TAB.saveChanges : LOAN_COSTS_TAB.addPolicy}
                </SubmitButton>
                <Show when={policyForm.editing()}>
                  <button
                    type="button"
                    class={`${styles.button} ${styles.touchTarget}`}
                    data-test-id="loans-policy-cancel"
                    onClick={() => {
                      stopChanging(policyForm, 'loans-policy-change')
                    }}
                  >
                    {WORDS.cancel}
                  </button>
                </Show>
              </div>
            </div>
          </form>
        </Show>
      </section>

      <section class={styles.section} aria-labelledby="loan-fees-title">
        <h2 class={styles.sectionTitle} id="loan-fees-title">
          {LOAN_COSTS_TAB.fees}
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
                        data-ref={fee.id}
                        aria-label={LOAN_COSTS_TAB.changeFee(feeSaid(fee))}
                        title={LOAN_COSTS_TAB.change}
                        onClick={() => {
                          feeForm.open(fee)
                        }}
                      >
                        <ChangeIcon />
                      </button>
                      <span data-test-id="loans-fee-remove">
                        <ConfirmButton
                          class={`${styles.buttonQuiet} ${styles.touchTarget}`}
                          aria-label={LOAN_COSTS_TAB.removeFee(feeSaid(fee))}
                          message={LOAN_COSTS_TAB.removeFeeAsk(feeSaid(fee))}
                          confirmText={LOAN_COSTS_TAB.remove}
                          onConfirm={() => remove('fee', `fees/${fee.id}`)}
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
              <Field form={feeForm} name="date" label={LOAN_COSTS_TAB.paidOn} class={styles.field}>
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
              <Field
                form={feeForm}
                name="amount"
                label={LOAN_COSTS_TAB.amount}
                class={styles.field}
              >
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
              <Field form={feeForm} name="note" label={LOAN_COSTS_TAB.note} class={styles.field}>
                {(control) => (
                  <input
                    {...control}
                    type="text"
                    class={styles.input}
                    data-test-id="loans-fee-note"
                    placeholder={LOAN_COSTS_TAB.notePlaceholder}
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
                  savingLabel={feeForm.editing() ? undefined : LOAN_COSTS_TAB.adding}
                >
                  {feeForm.editing() ? LOAN_COSTS_TAB.saveChanges : LOAN_COSTS_TAB.addFee}
                </SubmitButton>
                <Show when={feeForm.editing()}>
                  <button
                    type="button"
                    class={`${styles.button} ${styles.touchTarget}`}
                    data-test-id="loans-fee-cancel"
                    onClick={() => {
                      stopChanging(feeForm, 'loans-fee-change')
                    }}
                  >
                    {WORDS.cancel}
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
