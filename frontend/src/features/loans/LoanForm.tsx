/**
 * Add a loan or edit one: its name, amount, rate, term, first due date and rate periods. Saving
 * goes through apiFetch, which bumps the `loans` data version, so the page reloads its list on its
 * own: nothing here reloads anything by hand.
 *
 * The form is `createLoanForm` (loanForm.ts) on the form kit: a refused save is said under the
 * field it is about, a rate period's under the field of its row, and what belongs to no field in
 * the notice at the top.
 *
 * "Match my bank to the cent" is shut until it is opened, or open for a loan that has the bank's
 * terms. It asks for the loan's type first, then only what that type needs, each with where the
 * bank's repayment plan shows it.
 */
import { createEffect, createResource, createSignal, For, Index, on, Show } from 'solid-js'
import { isPropertyAccount } from '../../../../shared/accountKinds'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import InfoTip from '../../components/InfoTip'
import SupportContact from '../../components/SupportContact'
import ToggleField from '../../components/ToggleField'
import { answered } from '../../core/answered'
import { apiGet, formatDate } from '../../core/api'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { createLoanForm, hasBankTerms, periodDayHint, takesResidual } from './loanForm'
import pageStyles from './LoanForm.module.css'
import styles from './Loans.module.css'
import type { NetWorthResponse } from '../../types/models'
import type { LoanRow, StoredLoan } from './loanData'
import type { LoanFormValues, LoanPrefill } from './loanForm'

/** The loan types, as the section offers them. */
const TYPES: { value: LoanFormValues['repayment_type']; label: string }[] = [
  { value: '', label: "Not set: the app's own estimate" },
  { value: 'annuity', label: 'Annuity: equal installments' },
  { value: 'annuity_residual', label: 'Annuity with a residual value' },
  { value: 'equal_principal', label: 'Equal principal' },
]

interface Props {
  /** The loan being edited, or null to add one. */
  loan: LoanRow | null
  /** Open with the rate periods in view: from the Extra payments tab's "Edit rates". */
  focusRates?: boolean
  /**
   * A new loan opened from a loan payment ("This is a loan payment" with no loan yet): its name
   * and first payment's date, and the note that says what the bank takes.
   */
  prefill?: LoanPrefill & { note: string }
  /** The profile a new loan goes to: the payment's own. Left out, the active profile. */
  profileId?: number
  /** A new loan is in: bind the payment. */
  onCreated?: (loan: { id: number; name: string }) => Promise<void>
  onClose: () => void
}

export default function LoanForm(props: Props) {
  const form = createLoanForm({
    onSaved: () => {
      props.onClose()
    },
    profileId: () => props.profileId,
    onCreated: props.onCreated,
  })
  useSheetViewport(() => true)
  let ratesRef: HTMLDivElement | undefined
  let nameRef: HTMLInputElement | undefined
  // "Match my bank to the cent": open for a loan that has the bank's terms.
  const [bankOpen, setBankOpen] = createSignal(false)
  const type = () => form.values.repayment_type

  // The homes and cars of the loan's profile, for "Property", and the loans that already name
  // each: one read of net worth's parts (`parts=1`, no transactions read). The switch says what
  // it takes along, since a property and its loans count together.
  const [netWorthRows] = createResource(
    () => props.loan?.profile_id ?? props.profileId ?? 0,
    async (profileId) => {
      const row = profileId ? { profileId } : undefined
      const worth = await apiGet<NetWorthResponse>(
        '/api/dashboard/net-worth?parts=1',
        'active',
        row
      ).catch(() => null)
      return {
        properties: (worth?.accounts ?? []).filter((a) => isPropertyAccount(a.type)),
        loans: worth?.loanLines ?? [],
      }
    }
  )
  const properties = () => answered(netWorthRows)?.properties ?? []
  /** The loan's own answer as stored: 1, 0 or null (not answered yet). */
  const ownAnswer = () => props.loan?.listed.in_net_worth ?? null
  const storedProperty = () => props.loan?.listed.property_account_id ?? null
  /**
   * Whether the loan counts now: its own answer, and the switch of the property it names. A
   * property chosen in the form takes the loan's answer when it is saved.
   */
  const countsNow = () => {
    if (!props.loan) return true
    if (ownAnswer() !== 1) return false
    const chosen = Number(form.values.property_account_id) || null
    if (chosen === null || chosen !== storedProperty()) return true
    return properties().find((p) => p.id === chosen)?.in_net_worth !== 0
  }
  /** The switch as shown: what the person set, or whether the loan counts now. */
  const switchOn = () => form.values.in_net_worth ?? countsNow()
  /** Every loan that moves with the switch: the property's other loans answered yes. */
  const takesAlong = (): string | undefined => {
    const id = Number(form.values.property_account_id)
    const home = properties().find((p) => p.id === id)
    if (!home) return undefined
    const others = (answered(netWorthRows)?.loans ?? [])
      .filter(
        (line) => line.property_account_id === id && line.id !== props.loan?.id && line.answer === 1
      )
      .map((line) => line.name)
    const names = [home.name, ...others]
    const list =
      names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
    return `${list} with it`
  }

  // Fill the form from the loan being edited, at once: it is typed into straight away. Its rate
  // periods come with a local-first row; in cloud mode they come from the loan's own read, which
  // then fills in the periods alone, so nothing typed meanwhile is overwritten.
  createEffect(
    on(
      () => props.loan,
      async (loan) => {
        if (!loan) {
          form.open(null, props.prefill)
          return
        }
        const known = loan.listed.rate_periods
        const bank = {
          repayment_type: loan.listed.repayment_type,
          residual_amount: loan.listed.residual_amount,
          interest_method: loan.listed.interest_method,
          bank_rounding: loan.listed.bank_rounding,
          payout_date: loan.listed.payout_date,
          interest_only_months: loan.listed.interest_only_months,
        }
        form.open({
          id: loan.id,
          name: loan.name,
          principal: loan.principal,
          interest_rate: loan.interest_rate,
          term_months: loan.term_months,
          start_date: loan.start_date,
          rate_periods: known,
          bank,
          in_net_worth: loan.listed.in_net_worth ?? null,
          property_account_id: loan.listed.property_account_id ?? null,
        })
        setBankOpen(hasBankTerms(bank))
        if (props.focusRates) queueMicrotask(() => ratesRef?.scrollIntoView({ block: 'center' }))
        if (known) return
        try {
          const read = await apiGet<StoredLoan>(`/api/loans/${loan.id}`)
          if (props.loan?.id !== loan.id) return
          form.periodsRead(read.rate_periods ?? [])
        } catch {
          if (props.loan?.id === loan.id) form.periodsFailed()
        }
      }
    )
  )

  // Focus goes to the name when the form opens, and back to what opened it when it shuts
  // (dialogFocus). Opened at its rate periods, the first rate field takes it instead, where the
  // effect above scrolled. Escape shuts it as Cancel does, unless a dialog is open over it.
  const takeFocus = (dialog: HTMLElement) => {
    dialogFocus(dialog, {
      first: props.focusRates
        ? () =>
            ratesRef?.querySelector<HTMLElement>(
              'input, button:not(:disabled):not([data-info-tip])'
            ) ?? nameRef
        : undefined,
      preventScroll: props.focusRates === true,
      onEscape: () => {
        props.onClose()
      },
    })
  }

  return (
    <div
      ref={takeFocus}
      data-test-id="loans-modal"
      class={pageStyles.modalOverlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby="loan-form-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div class={pageStyles.modal}>
        <div class={pageStyles.modalHeader}>
          <h3 class={pageStyles.modalTitle} id="loan-form-title">
            {props.loan ? `Edit ${props.loan.name}` : 'Add a loan'}
          </h3>
          <button
            type="button"
            class={pageStyles.modalClose}
            aria-label="Close"
            onClick={() => {
              props.onClose()
            }}
          >
            <svg
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <form class={pageStyles.modalBody} {...form.attrs}>
          <FormNotice form={form} testId="loans-form-notice" />
          <Show when={!props.loan && props.prefill}>
            {(prefill) => (
              <p class={pageStyles.bankNote} data-test-id="loans-form-bank-note">
                {prefill().note}
              </p>
            )}
          </Show>
          <Field
            form={form}
            name="name"
            label="Name"
            class={pageStyles.formGroup}
            labelClass={pageStyles.formLabel}
          >
            {(control) => (
              <input
                {...control}
                type="text"
                class={pageStyles.formControl}
                placeholder="e.g., Auto Loan, Student Loan"
                value={form.values.name}
                onInput={(e) => form.set('name', e.currentTarget.value)}
                ref={nameRef}
                required
              />
            )}
          </Field>
          <Field
            form={form}
            name="principal"
            label="Amount borrowed"
            class={pageStyles.formGroup}
            labelClass={pageStyles.formLabel}
          >
            {(control) => (
              <input
                {...control}
                type="text"
                inputmode="decimal"
                class={pageStyles.formControl}
                placeholder="15000.00"
                value={form.values.principal}
                onInput={(e) => form.set('principal', e.currentTarget.value)}
                required
              />
            )}
          </Field>
          <Field
            form={form}
            name="interest_rate"
            label="Interest rate (%)"
            class={pageStyles.formGroup}
            labelClass={pageStyles.formLabel}
          >
            {(control) => (
              <input
                {...control}
                type="text"
                inputmode="decimal"
                class={pageStyles.formControl}
                placeholder="5.5"
                value={form.values.interest_rate}
                onInput={(e) => form.set('interest_rate', e.currentTarget.value)}
                required
              />
            )}
          </Field>
          <Field
            form={form}
            name="term_months"
            label="Term (months)"
            class={pageStyles.formGroup}
            labelClass={pageStyles.formLabel}
          >
            {(control) => (
              <input
                {...control}
                type="text"
                inputmode="numeric"
                class={pageStyles.formControl}
                data-test-id="loans-form-term"
                placeholder="60"
                value={form.values.term_months}
                onInput={(e) => form.set('term_months', e.currentTarget.value)}
                required
              />
            )}
          </Field>
          <Field
            form={form}
            name="start_date"
            label="First payment due"
            class={pageStyles.formGroup}
            labelClass={pageStyles.formLabel}
            hint={
              !props.loan && props.prefill?.earliest ? (
                <span data-test-id="loans-form-start-date-hint">
                  The earliest payment found is {formatDate(props.prefill.earliest)}.
                </span>
              ) : undefined
            }
          >
            {(control) => (
              <input
                {...control}
                data-test-id="loans-form-start-date"
                type="date"
                class={pageStyles.formControl}
                value={form.values.start_date}
                onInput={(e) => form.set('start_date', e.currentTarget.value)}
                required
              />
            )}
          </Field>

          <div class={pageStyles.formGroup} ref={ratesRef}>
            <div class={pageStyles.formLabel}>
              <span>Rate periods</span>
              <InfoTip
                text="A different rate for some of the payments, such as a fixed rate that ends. Leave the last payment empty to keep the rate to the end. A rate from 1 Mar is charged on the interest from that day, so the first installment at the new rate is the one due 1 Apr."
                testId="loans-form-periods-info"
                onLabel
              />
            </div>
            <Show when={form.periods() !== 'ready'}>
              <p class={pageStyles.periodsHint} data-test-id="loans-form-periods-pending">
                {form.periods() === 'loading'
                  ? "Loading this loan's rate periods."
                  : "This loan's rate periods did not load. Saving keeps them as they are."}
              </p>
            </Show>
            <div class={pageStyles.periods}>
              <Index each={form.values.rate_periods}>
                {(period, i) => (
                  <div class={pageStyles.period} data-test-id="loans-form-rate-period">
                    <Field
                      form={form}
                      name={`rate_periods.${i}.rate`}
                      label="Rate (%)"
                      class={pageStyles.periodField}
                      labelClass={pageStyles.periodLabel}
                    >
                      {(control) => (
                        <input
                          {...control}
                          type="text"
                          inputmode="decimal"
                          class={styles.input}
                          placeholder="Rate %"
                          value={period().rate}
                          onInput={(e) => {
                            form.setPeriod(i, 'rate', e.currentTarget.value)
                          }}
                        />
                      )}
                    </Field>
                    <Field
                      form={form}
                      name={`rate_periods.${i}.start_month`}
                      label="From payment"
                      class={pageStyles.periodField}
                      labelClass={pageStyles.periodLabel}
                      hintClass={pageStyles.periodHint}
                      hint={periodDayHint(
                        form.values.start_date,
                        period().start_month,
                        'from',
                        form.values.term_months
                      )}
                    >
                      {(control) => (
                        <input
                          {...control}
                          type="text"
                          inputmode="numeric"
                          class={styles.input}
                          placeholder="1"
                          value={period().start_month}
                          onInput={(e) => {
                            form.setPeriod(i, 'start_month', e.currentTarget.value)
                          }}
                        />
                      )}
                    </Field>
                    <Field
                      form={form}
                      name={`rate_periods.${i}.end_month`}
                      label="To payment"
                      class={pageStyles.periodField}
                      labelClass={pageStyles.periodLabel}
                      hintClass={pageStyles.periodHint}
                      hint={periodDayHint(
                        form.values.start_date,
                        period().end_month,
                        'to',
                        form.values.term_months
                      )}
                    >
                      {(control) => (
                        <input
                          {...control}
                          type="text"
                          inputmode="numeric"
                          class={styles.input}
                          placeholder="end"
                          value={period().end_month}
                          onInput={(e) => {
                            form.setPeriod(i, 'end_month', e.currentTarget.value)
                          }}
                        />
                      )}
                    </Field>
                    <button
                      type="button"
                      class={`${styles.buttonQuiet} ${pageStyles.periodRemove}`}
                      aria-label="Remove this rate period"
                      onClick={() => {
                        form.removePeriod(i)
                      }}
                    >
                      <svg
                        width="14"
                        height="14"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                )}
              </Index>
            </div>
            <button
              type="button"
              class={styles.button}
              disabled={form.periods() !== 'ready'}
              onClick={() => {
                form.addPeriod()
              }}
            >
              Add a rate period
            </button>
          </div>

          <Show when={properties().length > 0}>
            <Field
              form={form}
              name="property_account_id"
              label="Property"
              class={pageStyles.formGroup}
              labelClass={pageStyles.formLabel}
            >
              {(control) => (
                <select
                  {...control}
                  class={pageStyles.formControl}
                  data-test-id="loans-form-property"
                  value={form.values.property_account_id}
                  onChange={(e) => {
                    const chosen = e.currentTarget.value
                    form.set('property_account_id', chosen)
                    // A loan not answered yet, given its home, counts with it: in view, and the
                    // save answers it.
                    if (chosen && form.values.in_net_worth === null && ownAnswer() === null) {
                      form.set('in_net_worth', true)
                    }
                  }}
                >
                  <option value="" selected={form.values.property_account_id === ''}>
                    None
                  </option>
                  <For each={properties()}>
                    {(home) => (
                      <option
                        value={String(home.id)}
                        selected={form.values.property_account_id === String(home.id)}
                      >
                        {home.name}
                      </option>
                    )}
                  </For>
                </select>
              )}
            </Field>
          </Show>

          <div class={pageStyles.netWorth}>
            <ToggleField
              title="Counts in net worth"
              description={takesAlong()}
              checked={switchOn}
              onChange={(value) => form.set('in_net_worth', value)}
              data-test-id="loans-form-in-net-worth"
            />
          </div>

          <div class={pageStyles.bank} data-test-id="loans-form-bank">
            <button
              type="button"
              class={pageStyles.bankToggle}
              aria-expanded={bankOpen()}
              aria-controls="loan-form-bank"
              data-test-id="loans-form-bank-toggle"
              onClick={() => setBankOpen(!bankOpen())}
            >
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
                class={pageStyles.bankChevron}
              >
                <path d="M9 6l6 6-6 6" />
              </svg>
              Match my bank to the cent
            </button>
            <Show when={bankOpen()}>
              <div id="loan-form-bank" class={pageStyles.bankBody}>
                <Field
                  form={form}
                  name="repayment_type"
                  label="Loan type"
                  class={pageStyles.formGroup}
                  labelClass={pageStyles.formLabel}
                  info="Named at the top of your bank's repayment plan: annuity, annuity with a residual value, or equal principal. Equal principal repays the same principal each month, so its installments fall."
                  infoTestId="loans-form-type-info"
                >
                  {(control) => (
                    <select
                      {...control}
                      class={pageStyles.formControl}
                      data-test-id="loans-form-type"
                      value={type()}
                      onChange={(e) =>
                        form.set(
                          'repayment_type',
                          e.currentTarget.value as LoanFormValues['repayment_type']
                        )
                      }
                    >
                      {TYPES.map((option) => (
                        <option value={option.value} selected={option.value === type()}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Show when={type()}>
                  <Show when={takesResidual(type())}>
                    <Field
                      form={form}
                      name="residual_amount"
                      label="Residual value"
                      class={pageStyles.formGroup}
                      labelClass={pageStyles.formLabel}
                      info="What the last installment repays on top. The plan lists it as the residual value."
                      infoTestId="loans-form-residual-info"
                    >
                      {(control) => (
                        <input
                          {...control}
                          type="text"
                          inputmode="decimal"
                          class={pageStyles.formControl}
                          data-test-id="loans-form-residual"
                          placeholder="30000.00"
                          value={form.values.residual_amount}
                          onInput={(e) => form.set('residual_amount', e.currentTarget.value)}
                        />
                      )}
                    </Field>
                  </Show>
                  <Field
                    form={form}
                    name="payout_date"
                    label="Payout date (optional)"
                    class={pageStyles.formGroup}
                    labelClass={pageStyles.formLabel}
                    info="The day the bank paid the loan out. Interest up to the first installment period is charged once, as interim interest."
                    infoTestId="loans-form-payout-info"
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="date"
                        class={pageStyles.formControl}
                        data-test-id="loans-form-payout"
                        value={form.values.payout_date}
                        onInput={(e) => form.set('payout_date', e.currentTarget.value)}
                      />
                    )}
                  </Field>
                  <Field
                    form={form}
                    name="interest_only_months"
                    label="Interest-only months (optional)"
                    class={pageStyles.formGroup}
                    labelClass={pageStyles.formLabel}
                    info="Months at the start when you pay only interest. The plan shows them with no principal."
                    infoTestId="loans-form-interest-only-info"
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="text"
                        inputmode="numeric"
                        class={pageStyles.formControl}
                        data-test-id="loans-form-interest-only"
                        placeholder="0"
                        value={form.values.interest_only_months}
                        onInput={(e) => form.set('interest_only_months', e.currentTarget.value)}
                      />
                    )}
                  </Field>
                  <Field
                    form={form}
                    name="interest_method"
                    label="Monthly rate"
                    class={pageStyles.formGroup}
                    labelClass={pageStyles.formLabel}
                    info="The plan names its monthly rate proportional or conformal. Most are proportional."
                    infoTestId="loans-form-method-info"
                  >
                    {(control) => (
                      <select
                        {...control}
                        class={pageStyles.formControl}
                        data-test-id="loans-form-method"
                        value={form.values.interest_method}
                        onChange={(e) =>
                          form.set(
                            'interest_method',
                            e.currentTarget.value === 'conformal' ? 'conformal' : 'proportional'
                          )
                        }
                      >
                        <option
                          value="proportional"
                          selected={form.values.interest_method === 'proportional'}
                        >
                          Proportional: yearly rate / 12
                        </option>
                        <option
                          value="conformal"
                          selected={form.values.interest_method === 'conformal'}
                        >
                          Conformal: compounded monthly
                        </option>
                      </select>
                    )}
                  </Field>
                  <Field
                    form={form}
                    name="bank_rounding"
                    label="Round to the cent each month, as the bank does"
                    class={pageStyles.check}
                    labelClass={pageStyles.checkLabel}
                    info="Interest and each installment are rounded before the next month is worked out. Leave it on to match a bank's plan."
                    infoTestId="loans-form-rounding-info"
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="checkbox"
                        class={pageStyles.checkBox}
                        data-test-id="loans-form-rounding"
                        checked={form.values.bank_rounding}
                        onChange={(e) => form.set('bank_rounding', e.currentTarget.checked)}
                      />
                    )}
                  </Field>
                  <div class={pageStyles.bankHow} data-test-id="loans-form-bank-how">
                    <p>
                      <strong>How the app works it out.</strong> The monthly rate is the yearly rate
                      divided by 12, cut to 8 decimals. Interest is rounded to the cent on all you
                      owe, the residual included. After an extra payment, the loan takes the
                      shortest term whose installment is no higher than before.
                    </p>
                    <p>
                      <strong>Where your plan can still differ.</strong> Fees the bank adds to an
                      installment, a variable rate that resets on dates the app doesn't know, or a
                      payment made late. Equal principal and the conformal rate follow the textbook
                      rule and haven't been checked against a bank's plan yet, so if yours differs,
                      tell us.
                    </p>
                  </div>
                </Show>
                <p class={pageStyles.bankAsk}>
                  Is your loan another type, or does your plan differ?{' '}
                  <SupportContact
                    inForm
                    class={pageStyles.bankAskButton}
                    label="Tell us about it"
                    intro="Tell us what your bank calls the loan, and what its plan shows that this form can't take or where its figures differ from these. We'll write back to your email."
                  />
                </p>
              </div>
            </Show>
          </div>

          <div class={pageStyles.modalFooter}>
            <button
              type="button"
              class={pageStyles.cancel}
              onClick={() => {
                props.onClose()
              }}
            >
              Cancel
            </button>
            <SubmitButton
              class={styles.buttonPrimary}
              busy={form.submitting()}
              savingLabel={props.loan ? undefined : 'Adding…'}
            >
              {props.loan ? 'Save changes' : 'Add loan'}
            </SubmitButton>
          </div>
        </form>
      </div>
    </div>
  )
}

/** Whether a form is open, and for which loan. */
export interface FormState {
  loan: LoanRow | null
  focusRates?: boolean
}

export function FormHost(props: { state: FormState | null; onClose: () => void }) {
  return (
    <Show when={props.state} keyed>
      {(state) => (
        <LoanForm loan={state.loan} focusRates={state.focusRates} onClose={props.onClose} />
      )}
    </Show>
  )
}
