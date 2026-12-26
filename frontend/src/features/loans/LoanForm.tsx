/**
 * Add a loan or edit one: a form on a line (components/lineForm). Saving goes through apiFetch, which bumps
 * the `loans` data version, so the page reloads its list on its own: nothing here reloads anything by hand.
 *
 * What it asks from the start is what the schedule needs. A rate that changes (RateLine.tsx), the property
 * it paid for and the bank's own terms (LoanBankLines.tsx) are buttons under the line until one is wanted,
 * or the loan has it. The form, what it checks and what it sends are in loanForm.ts.
 */
import { createResource, Index, Show } from 'solid-js'
import { isPropertyAccount } from '../../../../shared/accountKinds'
import { formatDate } from '../../../../shared/dateFormat'
import { formatList, shortSymbol } from '../../../../shared/i18n/format'
import {
  AccountMark,
  AmountMark,
  ChoiceLine,
  DateLine,
  FactLine,
  FormDialog,
  LineForm,
  LineIcon,
  SwitchLine,
  TextLine,
} from '../../components/lineForm'
import { answered } from '../../core/answered'
import { apiGet, getLocalCurrency } from '../../core/api'
import { WORDS } from '../../core/words.messages'
import LoanBankLines from './LoanBankLines'
import { createLoanForm, hasBankTerms, monthsUnit } from './loanForm'
import { LOAN_FORM } from './loanForm.messages'
import RateLine from './RateLine'
import type { MoreLine, MoreOf } from '../../components/lineForm'
import type { NetWorthResponse } from '../../types/models'
import type { LoanRow, StoredLoan } from './loanData'
import type { LoanPrefill } from './loanForm'

interface Props {
  /** The loan being edited, or null to add one. The form is made for it: another loan, another form. */
  loan: LoanRow | null
  /** Open at its rates: from the Extra payments tab's "Edit rates". */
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
  const values = () => form.values
  const { loan } = props

  // The homes and cars of the loan's profile, for "Property", and the loans that already name
  // each: one read of net worth's parts (`parts=1`, no transactions read). The switch says what
  // it takes along, since a property and its loans count together.
  const [netWorthRows] = createResource(
    () => loan?.profile_id ?? props.profileId ?? 0,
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
  /** A loan that names its property has the line from the start: added once the names are here, it would
      come in under the lines after it. */
  const asksProperty = () =>
    properties().length > 0 || (netWorthRows.loading && values().property_account_id !== '')
  /** The loan's own answer as stored: 1, 0 or null (not answered yet). */
  const ownAnswer = () => loan?.listed.in_net_worth ?? null
  /**
   * Whether the loan counts now: its own answer, and the switch of the property it names. A
   * property chosen in the form takes the loan's answer when it is saved.
   */
  const countsNow = () => {
    if (!loan) return true
    if (ownAnswer() !== 1) return false
    const chosen = Number(values().property_account_id) || null
    if (chosen === null || chosen !== (loan.listed.property_account_id ?? null)) return true
    return properties().find((p) => p.id === chosen)?.in_net_worth !== 0
  }
  /** Every loan that moves with the switch: the property's other loans answered yes. */
  const takesAlong = (): string | undefined => {
    const id = Number(values().property_account_id)
    const home = properties().find((p) => p.id === id)
    if (!home) return undefined
    const others = (answered(netWorthRows)?.loans ?? [])
      .filter(
        (line) => line.property_account_id === id && line.id !== loan?.id && line.answer === 1
      )
      .map((line) => line.name)
    return LOAN_FORM.countsWithIt({ names: formatList([home.name, ...others]) })
  }

  // The form is filled at once: it is typed into straight away. The rate periods come with a local-first
  // row; in cloud mode they come from the loan's own read, which then fills in the periods alone, so
  // nothing typed meanwhile is overwritten.
  const bank = loan
    ? {
        repayment_type: loan.listed.repayment_type,
        residual_amount: loan.listed.residual_amount,
        interest_method: loan.listed.interest_method,
        bank_rounding: loan.listed.bank_rounding,
        payout_date: loan.listed.payout_date,
        interest_only_months: loan.listed.interest_only_months,
      }
    : undefined
  const readPeriods = async (id: number) => {
    form.periodsAsked()
    try {
      const read = await apiGet<StoredLoan>(`/api/loans/${id}`)
      form.periodsRead(read.rate_periods ?? [])
    } catch {
      form.periodsFailed()
    }
  }
  if (loan) {
    form.open({
      id: loan.id,
      name: loan.name,
      principal: loan.principal,
      interest_rate: loan.interest_rate,
      term_months: loan.term_months,
      start_date: loan.start_date,
      rate_periods: loan.listed.rate_periods,
      bank,
      in_net_worth: loan.listed.in_net_worth ?? null,
      property_account_id: loan.listed.property_account_id ?? null,
    })
    if (!loan.listed.rate_periods) void readPeriods(loan.id)
  } else {
    form.open(null, props.prefill)
  }

  const rates: () => MoreOf = () => ({
    name: 'rates',
    label: form.periods() === 'loading' ? LOAN_FORM.periodsLoading : LOAN_FORM.rateChange,
    waits: form.periods() === 'loading',
    add: () => {
      form.addPeriod()
      return `rate_periods.${values().rate_periods.length - 1}.rate`
    },
  })
  const property: MoreLine = {
    name: 'property_account_id',
    get label() {
      return LOAN_FORM.property
    },
    filled: () => values().property_account_id !== '',
    draw: () => (
      <ChoiceLine
        form={form}
        name="property_account_id"
        label={LOAN_FORM.property}
        icon={<LineIcon name="account" />}
        optional
        none
        testId="loans-form-property"
        choices={properties().map((home) => ({
          value: String(home.id),
          label: home.name,
          icon: () => <AccountMark type={home.type} />,
        }))}
        value={values().property_account_id}
        onInput={(chosen) => {
          form.set('property_account_id', chosen)
          // A loan not answered yet, given its home, counts with it: in view, and the save answers it.
          if (chosen && values().in_net_worth === null && ownAnswer() === null) {
            form.set('in_net_worth', true)
          }
        }}
      />
    ),
  }
  const matchBank: MoreLine = {
    name: 'repayment_type',
    get label() {
      return LOAN_FORM.matchBank
    },
    filled: () => values().repayment_type !== '' || hasBankTerms(bank),
    draw: () => <LoanBankLines form={form} />,
  }

  return (
    <FormDialog
      form={form}
      title={loan ? LOAN_FORM.edit({ name: loan.name }) : LOAN_FORM.addALoan}
      titleId="loan-form-title"
      testId="loans-modal"
      overlayTestId="loans-modal-overlay"
      noticeTestId="loans-form-notice"
      closeLabel={WORDS.close}
      onClose={() => {
        props.onClose()
      }}
      submit={loan ? WORDS.save : WORDS.add}
      savingLabel={loan ? undefined : WORDS.adding}
      submitTestId="loans-form-submit"
    >
      <LineForm
        start={
          props.focusRates
            ? values().rate_periods.length > 0
              ? 'rate_periods.0.rate'
              : 'interest_rate'
            : undefined
        }
        more={[
          ...(form.periods() === 'failed' ? [] : [rates()]),
          ...(asksProperty() ? [property] : []),
          matchBank,
        ]}
      >
        <TextLine
          form={form}
          name="name"
          label={LOAN_FORM.name}
          icon={<LineIcon name="loan" />}
          look="title"
          testId="loans-form-name"
          value={values().name}
          onInput={(name) => form.set('name', name)}
        />
        <Show when={!loan && props.prefill}>
          {(prefill) => (
            <FactLine
              name="bank-takes"
              icon={<LineIcon name="receipt" />}
              testId="loans-form-bank-note"
            >
              {prefill().note}
            </FactLine>
          )}
        </Show>
        <TextLine
          form={form}
          name="principal"
          label={LOAN_FORM.borrowed}
          icon={<AmountMark currency={getLocalCurrency()} />}
          look="amount"
          sign={shortSymbol(getLocalCurrency())}
          testId="loans-form-principal"
          value={values().principal}
          onInput={(amount) => form.set('principal', amount)}
        />
        <TextLine
          form={form}
          name="interest_rate"
          label={LOAN_FORM.rate}
          icon={<LineIcon name="percent" />}
          unit="%"
          testId="loans-form-rate"
          value={values().interest_rate}
          onInput={(rate) => form.set('interest_rate', rate)}
        />
        <Index each={values().rate_periods}>
          {(period, at) => <RateLine form={form} at={at} period={period()} />}
        </Index>
        <Show when={form.periods() === 'failed'}>
          <FactLine
            name="rates-failed"
            icon={<LineIcon name="percent" />}
            testId="loans-form-periods-failed"
            action={{
              label: WORDS.tryAgain,
              run: () => {
                if (loan) void readPeriods(loan.id)
              },
            }}
          >
            {LOAN_FORM.periodsNotLoaded}
          </FactLine>
        </Show>
        <TextLine
          form={form}
          name="term_months"
          label={LOAN_FORM.term}
          icon={<LineIcon name="time" />}
          unit={monthsUnit(values().term_months)}
          inputmode="numeric"
          testId="loans-form-term"
          value={values().term_months}
          onInput={(months) => form.set('term_months', months)}
        />
        <DateLine
          form={form}
          name="start_date"
          label={LOAN_FORM.firstDue}
          icon={<LineIcon name="date" />}
          looks="ahead"
          testId="loans-form-start-date"
          hint={
            !loan && props.prefill?.earliest ? (
              <span data-test-id="loans-form-start-date-hint">
                {LOAN_FORM.earliestFound({ day: formatDate(props.prefill.earliest) })}
              </span>
            ) : undefined
          }
          value={values().start_date}
          onInput={(day) => form.set('start_date', day)}
        />
        <SwitchLine
          name="in_net_worth"
          label={LOAN_FORM.countsInNetWorth}
          icon={<LineIcon name="plus" />}
          hint={takesAlong()}
          testId="loans-form-in-net-worth"
          on={values().in_net_worth ?? countsNow()}
          onChange={(on) => form.set('in_net_worth', on)}
        />
      </LineForm>
    </FormDialog>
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
