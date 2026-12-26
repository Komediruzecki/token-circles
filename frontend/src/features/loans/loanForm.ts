/**
 * The Loans dialog's form, written down once: its values, the body it sends, the check it runs
 * before sending, and the toast that says it worked.
 *
 * The check is the one both runtimes run (shared/loanSchema.ts), so a missing name, an amount it
 * cannot read or a rate period past the loan's last payment is caught here, in the same words,
 * before anything is sent, and a field the runtime refuses is marked the same way. Every refused
 * save used to say "The loan was not saved. Check your connection and try again." in a toast,
 * whatever was wrong, with nothing in the dialog marked; a rate period with no first payment was
 * dropped from the save without a word, and an empty rate was sent as 0 %.
 *
 * Every number is typed as text and sent as a number when it reads as one (core/typedNumber.ts:
 * the principal and a residual as amounts, "1.150" being 1150, a rate as a quantity), or as the text when it does not, so the rules say what is wrong with it. A rate
 * period's field is named `rate_periods.<index>.<field>`, as the runtimes name it in a refusal.
 *
 * An edit checks only what it changes, as the runtimes do: a loan saved under older rules (a name
 * over 100 characters, an amount with three decimals) can still be renamed.
 *
 * The bank's terms ("Match my bank to the cent") go only when the loan has a type, or had one and
 * is being set back to none: a loan without them sends exactly the body it always sent.
 */
import { createSignal } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { addCalendarMonths, MAX_TERM_MONTHS } from '../../../../shared/loanSchedule'
import { checkLoanCreate, checkLoanEdit } from '../../../../shared/loanSchema'
import { fieldErrorsOf } from '../../../../shared/refusal'
import { createForm } from '../../components/form'
import { createdRow } from '../../core/afterLostAnswer'
import { SAVED_NOT_SHOWN } from '../../core/afterLostAnswer.messages'
import { apiGet, apiPost, apiPut, listRows, showToast } from '../../core/api'
import { ApiError } from '../../core/apiError'
import {
  readQuantity,
  sentAmount,
  typedQuantity,
  writeAmount,
  writeQuantity,
} from '../../core/typedNumber'
import { LOAN_FORM } from './loanForm.messages'
import type { InterestMethod, RepaymentType } from '../../../../shared/loanSchedule'
import type { Form } from '../../components/form'
import type { StoredLoan, StoredRatePeriod } from './loanData'

export interface RatePeriodValues {
  rate: string
  start_month: string
  /** Blank for the end of the loan. */
  end_month: string
}

export interface LoanFormValues {
  name: string
  principal: string
  interest_rate: string
  term_months: string
  /** The first payment's due date, YYYY-MM-DD. */
  start_date: string
  rate_periods: RatePeriodValues[]
  /** '' for none: the app's own estimate, and none of the fields below are sent. */
  repayment_type: RepaymentType | ''
  residual_amount: string
  interest_method: InterestMethod
  bank_rounding: boolean
  /** YYYY-MM-DD, or '' for none. */
  payout_date: string
  interest_only_months: string
  /**
   * Whether what it owes counts in net worth (migration 0075). Null for a loan not answered yet,
   * which a save leaves so until the switch is moved.
   */
  in_net_worth: boolean | null
  /** The property account it paid for, as the select holds it; '' for none. */
  property_account_id: string
}

type BankValueKey =
  | 'repayment_type'
  | 'residual_amount'
  | 'interest_method'
  | 'bank_rounding'
  | 'payout_date'
  | 'interest_only_months'

type NetWorthValueKey = 'in_net_worth' | 'property_account_id'

/** What `loanBody` reads: the form's values, the bank's terms and net worth left out for none. */
export type LoanBodyValues = Omit<LoanFormValues, BankValueKey | NetWorthValueKey> &
  Partial<Pick<LoanFormValues, BankValueKey | NetWorthValueKey>>

/** The bank's terms of a loan as the page has them. */
export type LoanBankTerms = Pick<
  StoredLoan,
  | 'repayment_type'
  | 'residual_amount'
  | 'interest_method'
  | 'bank_rounding'
  | 'payout_date'
  | 'interest_only_months'
>

/** A loan as the page holds one, to open it for editing. */
export interface EditableLoan {
  id: number
  name: string
  principal: number
  interest_rate: number
  term_months: number
  start_date: string
  /** Its rate periods when the page has them; in cloud mode the loan's own read brings them. */
  rate_periods?: StoredRatePeriod[]
  /** Its bank's terms, from the list's row. */
  bank?: LoanBankTerms
  /** 1, 0 or null (not answered yet), and the property it paid for. */
  in_net_worth?: number | null
  property_account_id?: number | null
}

/** Whether the form holds the loan's own rate periods, so a save can send them. */
export type PeriodsState = 'ready' | 'loading' | 'failed'

export type LoanForm = Form<LoanFormValues> & {
  /** Fill the form for a new loan (prefilled from a loan payment), or with `loan` to edit it. */
  open: (loan?: EditableLoan | null, prefill?: LoanPrefill) => void
  /** The rate periods of the loan being edited arrived from its own read. */
  periodsRead: (periods: StoredRatePeriod[]) => void
  /** They are being read, for the first time or again. */
  periodsAsked: () => void
  /** They could not be read: a save leaves them as they are. */
  periodsFailed: () => void
  periods: () => PeriodsState
  /** A new rate period's row, after the others. */
  addPeriod: () => void
  /** Change one field of the rate period in row `index`. */
  setPeriod: (index: number, field: keyof RatePeriodValues, text: string) => void
  removePeriod: (index: number) => void
}

export const BLANK_LOAN: LoanFormValues = {
  name: '',
  principal: '',
  interest_rate: '',
  term_months: '',
  start_date: '',
  rate_periods: [],
  repayment_type: '',
  residual_amount: '',
  interest_method: 'proportional',
  bank_rounding: true,
  payout_date: '',
  interest_only_months: '',
  // A new loan counts in net worth unless its switch is turned off.
  in_net_worth: true,
  property_account_id: '',
}

/** The types whose loans may have a residual value; 'annuity_residual' must. */
export const takesResidual = (type: LoanFormValues['repayment_type']): boolean =>
  type === 'annuity_residual'

/** Whether a stored loan has any of the bank's terms. */
export function hasBankTerms(bank: LoanBankTerms | undefined): boolean {
  return Boolean(
    bank &&
    (bank.repayment_type ||
      bank.residual_amount ||
      bank.interest_method ||
      bank.bank_rounding ||
      bank.payout_date ||
      bank.interest_only_months)
  )
}

/** The bank's terms as the form shows them; a loan without them shows the defaults. */
export function bankValues(bank: LoanBankTerms | undefined): Pick<LoanFormValues, BankValueKey> {
  if (!hasBankTerms(bank)) {
    const { repayment_type, residual_amount, interest_method, bank_rounding, payout_date } =
      BLANK_LOAN
    return {
      repayment_type,
      residual_amount,
      interest_method,
      bank_rounding,
      payout_date,
      interest_only_months: '',
    }
  }
  return {
    repayment_type: bank!.repayment_type ?? '',
    residual_amount: bank!.residual_amount ? writeAmount(bank!.residual_amount) : '',
    interest_method: bank!.interest_method === 'conformal' ? 'conformal' : 'proportional',
    bank_rounding: bank!.bank_rounding === true || Number(bank!.bank_rounding) === 1,
    // A date input shows a day.
    payout_date: (bank!.payout_date ?? '').slice(0, 10),
    interest_only_months: bank!.interest_only_months ? String(bank!.interest_only_months) : '',
  }
}

/**
 * What the dialog sends. The rate periods go only when the form holds the loan's own: an edit
 * without them keeps the stored ones, where an empty list would delete them. The bank's terms go
 * when the form has a type, and as none when `hadBankTerms` and the type was set back to none;
 * a loan that never had them sends what it always sent.
 */
export function loanBody(
  values: LoanBodyValues,
  withPeriods = true,
  hadBankTerms = false,
  stored: { principal?: number; residual_amount?: number | null } | null = null
): Record<string, unknown> {
  const type = values.repayment_type ?? ''
  return {
    name: values.name,
    principal: sentAmount(values.principal, stored?.principal),
    interest_rate: typedQuantity(values.interest_rate),
    term_months: typedQuantity(values.term_months),
    start_date: values.start_date,
    // Not answered yet stays so: the switch sends an answer once it is moved.
    ...(typeof values.in_net_worth === 'boolean'
      ? { in_net_worth: values.in_net_worth ? 1 : 0 }
      : {}),
    ...(values.property_account_id !== undefined
      ? { property_account_id: typedQuantity(values.property_account_id) }
      : {}),
    ...(withPeriods
      ? {
          rate_periods: values.rate_periods.map((period) => ({
            rate: typedQuantity(period.rate),
            start_month: typedQuantity(period.start_month),
            end_month: typedQuantity(period.end_month),
          })),
        }
      : {}),
    ...(type
      ? {
          repayment_type: type,
          residual_amount: takesResidual(type)
            ? sentAmount(values.residual_amount ?? '', stored?.residual_amount)
            : null,
          interest_method: values.interest_method ?? 'proportional',
          bank_rounding: values.bank_rounding === false ? 0 : 1,
          payout_date: values.payout_date || null,
          interest_only_months: typedQuantity(values.interest_only_months ?? ''),
        }
      : hadBankTerms
        ? {
            repayment_type: null,
            residual_amount: null,
            interest_method: null,
            bank_rounding: null,
            payout_date: null,
            interest_only_months: null,
          }
        : {}),
  }
}

/**
 * What a rate period's From or To payment means in days. A bank charges a new rate "from" a day on
 * the interest from that day, so the first installment at it is the one due a month later: a rate
 * from 1 March is first paid with the installment due 1 April. The hint names the payment's due
 * day and, for From, the day its interest starts, which is the day to match against the plan.
 * Null for a payment the loan does not have, or a start date that cannot be read.
 */
export function periodDayHint(
  startDate: string,
  payment: string,
  which: 'from' | 'to',
  termMonths = ''
): string | null {
  const n = readQuantity(payment) ?? Number.NaN
  const term = readQuantity(termMonths) ?? Number.NaN
  const last =
    Number.isInteger(term) && term >= 1 ? Math.min(term, MAX_TERM_MONTHS) : MAX_TERM_MONTHS
  if (payment.trim() === '' || !Number.isInteger(n) || n < 1 || n > last) return null
  const due = addCalendarMonths(startDate, n - 1)
  const interestFrom = addCalendarMonths(startDate, n - 2)
  if (!due || !interestFrom) return null
  return which === 'from'
    ? LOAN_FORM.dueFrom({ day: formatDate(due), from: formatDate(interestFrom) })
    : LOAN_FORM.dueLast({ day: formatDate(due) })
}

/** What stands after a number of months: "months", and for whole years how many: "months (7 years)". */
export function monthsUnit(typed: string): string {
  const n = readQuantity(typed)
  if (n === null || !Number.isInteger(n)) return LOAN_FORM.months(0)
  return n >= 12 && n % 12 === 0
    ? `${LOAN_FORM.months(n)} ${LOAN_FORM.years(n / 12)}`
    : LOAN_FORM.months(n)
}

/** A stored rate period as the form shows it. An end of 0, as older versions stored it, is none. */
export function periodValues(period: StoredRatePeriod): RatePeriodValues {
  return {
    rate: writeQuantity(period.rate),
    start_month: String(period.start_month),
    end_month: period.end_month ? String(period.end_month) : '',
  }
}

export interface LoanFormOptions {
  /** After a save: close the dialog. */
  onSaved: () => void
  /**
   * The profile a new loan is added to: a loan payment's own, which a household view need not
   * have active. Left out, the active profile.
   */
  profileId?: () => number | undefined
  /**
   * A new loan is in: bind the payment the form was opened for. It says how that went itself, so
   * the form's own "Added" toast is left out.
   */
  onCreated?: (loan: { id: number; name: string }) => Promise<void>
}

/**
 * A new loan opened from a loan payment: the payee as its name, and the earliest payment found,
 * which the form shows as a hint under First payment due. That date is often a payment in the
 * middle of the loan, so the field starts empty.
 */
export interface LoanPrefill {
  name: string
  earliest: string
}

export function createLoanForm(options: LoanFormOptions): LoanForm {
  /** The loan an edit opened, which its check compares against. Null for a new one. */
  let editing: EditableLoan | null = null
  const [periods, setPeriods] = createSignal<PeriodsState>('ready')

  /** The opened loan had bank terms: setting the type back to none clears them. */
  const hadBank = () => hasBankTerms(editing?.bank)
  /** The opened loan as the edit's check compares against it, its bank terms with it. */
  const opened = () => (editing ? { ...editing, ...(editing.bank ?? {}) } : null)

  const form = createForm<LoanFormValues>({
    initial: BLANK_LOAN,
    check: (values) => {
      const body = loanBody(values, periods() === 'ready', hadBank(), opened())
      const before = opened()
      return fieldErrorsOf(before ? checkLoanEdit(body, before) : checkLoanCreate(body))
    },
    send: async (values) => {
      const body = loanBody(values, periods() === 'ready', hadBank(), opened())
      const name = values.name.trim()
      if (editing) {
        await apiPut(`/api/loans/${editing.id}`, body)
        showToast(LOAN_FORM.changed({ name }), 'success')
        return
      }
      const profileId = options.profileId?.()
      const answer = await apiPost<{ id: number }>(
        '/api/loans',
        body,
        profileId === undefined ? undefined : { profileId }
      )
      if (options.onCreated) {
        // What is bound to the new loan needs its id: saved with its answer lost, the loan is found
        // again by name (afterLostAnswer.ts), never handed on without one.
        const created = await createdRow(
          answer,
          async () =>
            listRows<{ id: number; name: string }>(
              await apiGet(
                '/api/loans',
                'active',
                profileId === undefined ? undefined : { profileId }
              )
            ),
          (loan) => loan.name === name
        )
        if (created === null) throw new ApiError(0, () => SAVED_NOT_SHOWN.loan({ name }))
        await options.onCreated({ id: created.id, name })
        return
      }
      showToast(LOAN_FORM.added({ name }), 'success')
    },
    saved: () => {
      options.onSaved()
    },
    failure: () => LOAN_FORM.notSaved,
  })

  const open = (loan?: EditableLoan | null, prefill?: LoanPrefill) => {
    editing = loan ? { ...loan } : null
    setPeriods(!loan || loan.rate_periods ? 'ready' : 'loading')
    // Principal, rate, term and the first payment's date stay empty: the schedule needs the
    // person's own (decision D5).
    const fresh = prefill ? { ...BLANK_LOAN, name: prefill.name } : BLANK_LOAN
    form.reset(
      loan
        ? {
            name: loan.name,
            principal: writeAmount(loan.principal),
            interest_rate: writeQuantity(loan.interest_rate),
            term_months: String(loan.term_months),
            // A date input shows a day, and older rows can carry a time after it.
            start_date: (loan.start_date ?? '').slice(0, 10),
            rate_periods: (loan.rate_periods ?? []).map(periodValues),
            ...bankValues(loan.bank),
            // Sent only once the switch is moved (or a property chosen): the form shows whether
            // the loan counts now, its property's switch included (LoanForm.tsx).
            in_net_worth: null,
            property_account_id: loan.property_account_id ? String(loan.property_account_id) : '',
          }
        : fresh
    )
  }

  const periodsRead = (stored: StoredRatePeriod[]) => {
    if (!editing) return
    editing = { ...editing, rate_periods: stored }
    setPeriods('ready')
    form.set('rate_periods', stored.map(periodValues))
  }

  const setPeriod = (index: number, field: keyof RatePeriodValues, text: string) => {
    form.set(
      'rate_periods',
      form.values.rate_periods.map((period, i) =>
        i === index ? { ...period, [field]: text } : period
      )
    )
  }

  return Object.assign(form, {
    open,
    periodsRead,
    periodsAsked: () => setPeriods('loading'),
    periodsFailed: () => setPeriods('failed'),
    periods,
    // Blank: neither its rate nor the payment it starts with is known before it is asked.
    addPeriod: () =>
      form.set('rate_periods', [
        ...form.values.rate_periods,
        { rate: '', start_month: '', end_month: '' },
      ]),
    setPeriod,
    removePeriod: (index: number) =>
      form.set(
        'rate_periods',
        form.values.rate_periods.filter((_, i) => i !== index)
      ),
  })
}
