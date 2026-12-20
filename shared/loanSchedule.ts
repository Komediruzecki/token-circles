/**
 * Loan amortisation: the one schedule behind every loan figure in the app.
 *
 * The Worker (`POST /api/loans/:id/calculate`, `GET /api/loans`) and the browser-only storage
 * layer answer the same endpoints, and the Loans page, the amortisation table and the debt-free
 * badge read the same numbers, so the arithmetic lives here once. Before this module it existed
 * as two hand-copied engines plus three more copies of the annuity formula, and the copies agreed
 * with each other mostly because they shared their mistakes.
 *
 * One month k, starting with a balance B owed:
 *
 *   rate      the rate period covering month k, else the loan's own base rate
 *   interest  B * r, where r is the annual percentage / 100 / 12
 *   payment   the installment, or everything owed (B + interest) when that is less. The last
 *             month pays exactly what is left, so the payments add up to principal plus interest.
 *   extra     every extra payment dated month k, and every repeating one due in it, added together,
 *             paid with the installment and capped at what is still owed. The balance never goes
 *             below zero.
 *
 * A balance within half a cent of zero counts as repaid. Paying the balance the screen shows,
 * rounded to the cent, ends the loan that month, and an installment that would leave a fraction
 * of a cent pays that fraction too, so no loan gets a last month for less than a cent. The end
 * month an extra payment sets, which a later rate change spreads the balance over, counts the
 * same way. What is recorded is what was owed, so the totals stay exact.
 *
 * What an extra payment does, by its mode:
 *
 *   - 'shorten', "Finish sooner", the default and what every saved extra payment does: the
 *     installment stays the same and the loan ends sooner, in the month the balance runs out at it.
 *   - 'lower', "Pay less each month": the end month stays, and the installment becomes the one
 *     that repays the balance by it.
 *
 * Extra payments of both modes in one month apply finish-sooner ones first, then pay-less ones,
 * spread over the end month the first ones set. A mode other than 'lower' is 'shorten'.
 *
 * A repeating extra payment (`extra_rules`) pays its amount every `every_months` months from
 * `from_month`, up to `to_month` when it has one, until the loan is repaid. It is the same as
 * listing each of those payments as an extra payment of its own, in its mode. Its months must be
 * whole numbers of at least 1 and its amount a positive number; a rule that breaks either pays
 * nothing, as an extra payment with a month outside the loan does.
 *
 * What a rate change does, by `on_rate_change`:
 *
 *   - 'keep-term', the default: the new installment repays the balance by the loan's current end
 *     date, the original term or the earlier month that extra payments have brought it forward to.
 *   - 'keep-installment': the installment stays and the end month moves to wherever the balance
 *     runs out at it. The rate of month 1 sets the first installment under either option.
 *
 * A loan can then never be repaid: when a rate change leaves an installment that no longer covers
 * the interest, or one that would take past MAX_TERM_MONTHS. A later rate change or extra payment
 * can bring the end month back within reach; when nothing does, `amortizeLoan` says from which
 * month the loan is never repaid, and its rows stop before that month. Under 'keep-term' this
 * cannot happen: the installment is always set to repay the loan by its end month.
 *
 * Under 'keep-installment' a pay-less extra payment can cost more interest than none at all. It
 * sets the installment that repays the balance by the end month at the rate of its month, and a
 * later rise keeps that lower installment, so the loan runs longer at the higher rate. Under
 * 'keep-term', and for finish-sooner extra payments under either option, an extra payment never
 * adds interest.
 *
 * Dates are calendar arithmetic on the start date's year, month and day, with the day clamped to
 * the length of shorter months: a loan starting on 31 January is due on 28 February (29 in a leap
 * year), then on 31 March. No Date object is involved, so no timezone can move a due date.
 *
 * A loan with none of the scenario fields (modes, `extra_rules`, `on_rate_change`) gets exactly
 * the schedule it got before they existed, to the last bit: the arithmetic of that path is
 * unchanged.
 *
 * A loan that follows its bank
 *
 * A loan with a repayment type, or with the bank's rounding on, follows the rules a Croatian bank's
 * repayment plan ("otplatni plan") was reproduced to the cent with, every one of its rows:
 *
 *   1. The monthly rate, proportional: r = annual % / 100 / 12, cut (never rounded) to 8 decimals
 *      with the rounding on: 3 % is 0.0025, 2.8 % is 0.00233333. Conformal, when the loan says so:
 *      (1 + annual)^(1/12) - 1, cut the same way. Without the rounding neither is cut.
 *   2. Interest is round-half-up(B × r) to the cent, on the whole balance, the residual included.
 *   3. An annuity with a residual value R pays round(annuity(B - R, n)) + round(R × r), each part
 *      to the cent; principal = installment - interest, and the last installment repays all that is
 *      left, the residual included. Without a residual R is 0.
 *   4. Equal principal ("jednaki obroci"): principal = round((B - R) / n), set when the installment
 *      would be, the same each month after; the installment is that plus the month's interest.
 *   5. Interim interest: from the payout to the start of the first installment period, one month
 *      before the first due date, round(P × annual × days / 360), paid on that period start. It is
 *      reported beside the schedule (`interim`), not as a row of it.
 *   6. A rate change on a due date keeps the end date and works the installment out again by rule 3
 *      for the months left ('keep-term'). 'keep-installment' takes the shortest term whose
 *      installment is no higher than the one it had, as rule 8 does. On an equal-principal loan a
 *      rate change leaves the principal as it is: only the interest changes.
 *   7. An extra payment with a date (`paid_on`) goes with the last payment due on or before that day:
 *      the principal drops on the day, and the amount still owes interest for the days since that due
 *      date, round(amount × annual × days / 360), added to the next installment (`day_interest`).
 *   8. Finish sooner after an extra payment takes the smallest whole number of months left whose
 *      rule-3 installment is no higher than the installment before it, and that installment: a little
 *      lower than before, because one month fewer would need more. Pay less keeps the end date and
 *      works the installment out again. On a loan that follows its bank an extra payment without a
 *      date goes on its payment's due date, with no day interest, and is followed by rule 8 too: that
 *      is also what the bank does with money paid beyond two installments of a residual loan (10).
 *   9. Interest-only months ("poček"): interest alone for the first N months, then the annuity over
 *      the rest of the term. An extra payment in them lowers the balance the annuity starts from.
 *
 * Every amount of such a loan is kept to the cent when the rounding is on, so each row's interest
 * is round(B × r) of what was owed after the row before, and each balance carries over exactly.
 * Rule 7 and rule 8 apply to an extra payment with a date on any loan.
 */

import { daysBetween } from './calendarMonths';

/** A stretch of months charged at its own annual rate. */
export interface LoanRatePeriod {
  /** Annual rate, in percent. */
  rate: number;
  /** First month it applies to, counting the first payment as month 1. */
  start_month: number;
  /** Last month it applies to, inclusive. Empty (null, undefined or 0) runs to the end. */
  end_month?: number | null;
}

/**
 * What an extra payment does to the rest of the loan: 'shorten' ("Finish sooner") keeps the
 * installment and ends the loan sooner; 'lower' ("Pay less each month") keeps the end month and
 * lowers the installment.
 */
export type ExtraMode = 'shorten' | 'lower';

/** What a rate change keeps: the end month (the installment is recomputed), or the installment. */
export type RateChangeOption = 'keep-term' | 'keep-installment';

/** A payment on top of the installment, made in the same month as it. */
export interface LoanPrepayment {
  /** Its row's id in either runtime, which the schedule does not read. */
  id?: number;
  /** The month it is paid in, counting the first payment as month 1. */
  month: number;
  amount: number;
  note?: string | null;
  /** 'shorten' when absent, which is what every extra payment stored so far does. */
  mode?: ExtraMode | null;
  /**
   * YYYY-MM-DD: the day it was paid, when that is not a due date (rule 7). It then goes with the
   * last payment due on or before the day, whatever `month` says, and owes day interest.
   */
  paid_on?: string | null;
}

/**
 * An extra payment that repeats: `amount` every `every_months` months from `from_month`, up to
 * and including `to_month` when there is one, until the loan is repaid.
 */
export interface LoanExtraRule {
  amount: number;
  every_months: number;
  /** The month of the first payment, counting the loan's first payment as month 1. */
  from_month: number;
  /** The last month it may pay in. Absent (null or undefined) runs until the loan is repaid. */
  to_month?: number | null;
  /** 'shorten' when absent. */
  mode?: ExtraMode | null;
  note?: string | null;
}

/** A loan as both runtimes store it, together with its rate periods and extra payments. */
export interface LoanInput {
  principal: number;
  /**
   * The loan's own annual rate, in percent. Every month no rate period covers is charged at it.
   * It is part of the input, rather than a period each caller has to remember to prepend, because
   * a caller that forgot it charged those months nothing.
   */
  interest_rate: number;
  /** YYYY-MM-DD: the date the first payment is due. Anything after the day is ignored. */
  start_date: string;
  term_months: number;
  rate_periods?: readonly LoanRatePeriod[] | null;
  prepayments?: readonly LoanPrepayment[] | null;
  /** Repeating extra payments. Not stored yet: the loan scenarios pass them. */
  extra_rules?: readonly LoanExtraRule[] | null;
  /** 'keep-term' when absent. Not stored yet: an engine option until it can be. */
  on_rate_change?: RateChangeOption | null;
  /**
   * How the loan is repaid, as its bank's plan names it. Absent, the app's own annuity: none of the
   * bank's rules apply unless the bank rounding is on. Any type follows the bank (module comment).
   */
  repayment_type?: RepaymentType | null;
  /** What the last installment repays on top (rule 3): 'annuity_residual' and 'equal_principal'. */
  residual_amount?: number | null;
  /** How the annual rate becomes a monthly one: 'proportional' when absent. */
  interest_method?: InterestMethod | null;
  /** Rules 1 to 3: the rate cut to 8 decimals, and every amount to the cent. 1 or true is on. */
  bank_rounding?: boolean | number | null;
  /** YYYY-MM-DD the bank paid the loan out: interim interest runs from it (rule 5). */
  payout_date?: string | null;
  /** Months of interest only at the start (rule 9). */
  interest_only_months?: number | null;
}

/** The repayment types a bank's plan names. */
export type RepaymentType = 'annuity' | 'annuity_residual' | 'equal_principal';

/** The bank's terms of a loan, as the engine reads them. */
export type BankTerms = Pick<
  LoanInput,
  | 'repayment_type'
  | 'residual_amount'
  | 'interest_method'
  | 'bank_rounding'
  | 'payout_date'
  | 'interest_only_months'
>;

/**
 * The bank's terms of a stored loan, a D1 row or a local-first record, each empty (null) when the
 * loan has none: what every runtime hands the engine, so none of them forgets one.
 */
export function bankTermsOf(loan: Readonly<Record<string, unknown>>): BankTerms {
  const pick = (field: keyof BankTerms) => (loan[field] ?? null) as never;
  return {
    repayment_type: pick('repayment_type'),
    residual_amount: pick('residual_amount'),
    interest_method: pick('interest_method'),
    bank_rounding: pick('bank_rounding'),
    payout_date: pick('payout_date'),
    interest_only_months: pick('interest_only_months'),
  };
}

/** How the annual rate becomes a monthly one (rule 1). */
export type InterestMethod = 'proportional' | 'conformal';

/** One month of the schedule, in the shape `POST /api/loans/:id/calculate` has always returned. */
export interface ScheduleRow {
  month: number;
  /** YYYY-MM-DD the payment is due; '' when the loan's start date cannot be read. */
  date: string;
  /** The installment paid this month: the full one, or what was left in the last month. */
  payment: number;
  /** The part of `payment` that repaid principal. Extra payments are counted in `prepayment`. */
  principal: number;
  interest: number;
  /** Still owed after this month's payment and extra payments. */
  balance: number;
  /** Extra payments applied this month: no more than was still owed. */
  prepayment: number;
  /** Annual rate charged this month, in percent. */
  rate: number;
  /** The notes of this month's extra payments, joined with '; '. */
  note: string;
  /**
   * Of `interest`, what a dated extra payment owed for its days (rule 7), paid with this
   * installment. Present only when there is some: `interest - day_interest` is round(B × r).
   */
  day_interest?: number;
}

/** Rule 5: interest from the payout to the start of the first installment period. */
export interface InterimInterest {
  /** The payout date. */
  from: string;
  /** The start of the first installment period, one month before the first payment: paid on it. */
  to: string;
  days: number;
  /** The annual rate charged, in percent: the first month's. */
  rate: number;
  principal: number;
  amount: number;
}

/**
 * Why the installment or the end month is what it is after an event:
 *
 *   'keep-term'        a rate change: worked out again for the months left to the same end date.
 *   'keep-installment' a rate change: the installment stays and the end month moves.
 *   'shortest-term'    rule 8: the fewest months whose installment is no higher than before.
 *   'shorten'          finish sooner as the app has it: the installment stays, the loan ends when
 *                      the balance runs out at it.
 *   'lower'            pay less each month: the end date stays and the installment is worked out
 *                      again.
 *   'interest-only'    in the interest-only months: the annuity after them starts from the balance.
 *   'paid-off'         the extra payment repaid everything.
 */
export type LoanEventRule =
  | 'keep-term'
  | 'keep-installment'
  | 'shortest-term'
  | 'shorten'
  | 'lower'
  | 'interest-only'
  | 'paid-off';

/** What an installment, or an equal-principal loan's principal, was and became, and to when. */
export interface LoanTerms {
  amount: number;
  /** The month the loan was due to end in: past MAX_TERM_MONTHS, Infinity included, out of reach. */
  endMonth: number;
}

/** A rate change or an extra payment, and how the schedule was worked out again after it. */
export interface LoanEvent {
  kind: 'rate' | 'extra';
  /** The row it shows on: the payment a rate change starts with, or the one an extra came after. */
  month: number;
  /** YYYY-MM-DD: the payment's due date, or the day a dated extra payment was paid; '' undated. */
  date: string;
  /** What an extra payment took off the balance; 0 for a rate change. */
  amount: number;
  rateBefore: number;
  rateAfter: number;
  /** Owed before and after: the same for a rate change, which moves no money. */
  balanceBefore: number;
  balanceAfter: number;
  /** Rule 7: the day interest it owes, and the days counted from the due date before it. */
  dayInterest: number;
  days: number;
  rule: LoanEventRule;
  /** What `before` and `after` measure: the installment, or the principal of an equal-principal loan. */
  basis: 'installment' | 'principal';
  /** Null in the interest-only months, before an installment is set. */
  before: LoanTerms | null;
  after: LoanTerms | null;
  /** Rule 8: the months left it chose, and what one month fewer would have needed (none for 1). */
  term?: number;
  shorter?: number | null;
}

/** A schedule, and whether it ends. */
export interface LoanAmortization {
  /** One row per month, up to the month the loan is repaid, or up to `neverPaysOffFrom`. */
  rows: ScheduleRow[];
  /**
   * The month from which the loan is never repaid: its installment no longer covers the interest,
   * or would take past MAX_TERM_MONTHS, and nothing later changes that. The rows stop before it.
   * Null for a loan that is repaid, and for one with no schedule at all.
   */
  neverPaysOffFrom: number | null;
  /** Every rate change and extra payment the rows show, in order, with what it changed. */
  events: LoanEvent[];
  /** Rule 5, when the loan has a payout date before its first installment period. */
  interim: InterimInterest | null;
}

export interface LoanSummary {
  /** Every payment and extra payment: principal plus total interest. */
  totalPaid: number;
  totalInterest: number;
  /** Interest the extra payments avoid, against the same loan without them. */
  interestSaved: number;
  /** Months the extra payments remove, against the same loan without them. */
  monthsSaved: number;
  /** Date of the last payment, or null when there is no schedule. */
  payoffDate: string | null;
  totalPayments: number;
  avgMonthlyPayment: number;
  /** The highest balance in the schedule: the one after the first payment. */
  maxBalance: number;
  originalTotalInterest: number;
  originalTotalPayments: number;
  /** Rule 5's interim interest, counted in the totals above. Present only when there is some. */
  interimInterest?: number;
}

/** The body of `POST /api/loans/:id/calculate`, in both runtimes. */
export interface LoanCalculation {
  schedule: ScheduleRow[];
  summary: LoanSummary;
  comparison: { withPrepayments: LoanSummary; withoutPrepayments: LoanSummary };
  /** Rule 5, present only for a loan that owes interim interest. */
  interim?: InterimInterest;
}

/** Where a loan stands on a given day. `GET /api/loans` adds these fields to every loan. */
export interface LoanStatus {
  /** Owed after every payment due on or before the day, extra payments and rate changes included. */
  remaining_balance: number;
  /** The next payment due after the day; 0 once the loan is paid off. */
  monthly_payment: number;
  /**
   * Date of the next payment due after the day: null once the loan is paid off, and when the
   * start date cannot be read, so the schedule has no dates.
   */
  next_payment_date: string | null;
  /** Date of the last payment, or null when there is no schedule. */
  payoff_date: string | null;
  /**
   * The annual rate, in percent, charged from the day on: the next payment's, so a rate period
   * that has started is the rate shown, not the loan's first one. Once the loan is paid off, the
   * last payment's; the loan's own rate when there is no schedule.
   */
  current_rate: number;
}

/**
 * The longest term the engine amortises. A century covers every loan anyone has; a longer term is
 * a typo or a malformed row, and is treated like a term of zero, an empty schedule, rather than
 * amortised month by month for as long as it asks.
 */
export const MAX_TERM_MONTHS = 1200;

/**
 * The most that can be left over and still count as repaid: what rounds to zero on a screen
 * that shows cents. See the module comment.
 */
const HALF_CENT = 0.005;

/**
 * The installment that repays `principal` in `months` equal monthly payments at an annual rate
 * of `annualRatePct` percent: P r (1+r)^n / ((1+r)^n - 1), with r = annualRatePct / 100 / 12.
 * Written as P r / (1 - (1+r)^-n) through expm1/log1p, which stays accurate for rates near zero.
 * 0 when there are no months to pay in.
 */
export function annuityPayment(principal: number, annualRatePct: number, months: number): number {
  if (!(months > 0)) return 0;
  const r = annualRatePct / 100 / 12;
  if (r === 0) return principal / months;
  return (principal * r) / -Math.expm1(-months * Math.log1p(r));
}

/** `annuityPayment` at a monthly rate `r` already worked out. */
function annuityAt(principal: number, r: number, months: number): number {
  if (!(months > 0)) return 0;
  if (r === 0) return principal / months;
  return (principal * r) / -Math.expm1(-months * Math.log1p(r));
}

/**
 * An amount rounded to the cent, half away from zero: 1.005 is 1.01 and 2.675 is 2.68, though
 * neither is exactly that in floating point (1.005 * 100 is 100.49999999999999). The product is
 * read to 15 significant digits first, which drops that noise and keeps every real digit of an
 * amount below ten million a month.
 */
export function roundToCent(amount: number): number {
  if (!Number.isFinite(amount)) return amount;
  const cents = Math.round(Number((Math.abs(amount) * 100).toPrecision(15)));
  if (cents === 0) return 0;
  return amount < 0 ? -cents / 100 : cents / 100;
}

/**
 * The monthly rate charged for an annual rate of `annualPct` percent (rule 1): annual / 12, or
 * (1 + annual)^(1/12) - 1 for the conformal method, cut to 8 decimals with the bank rounding on.
 * The proportional cut is taken from the percent itself (pct × 10^6 / 12, then down to a whole
 * number), so 4.8 % is 0.004 and not the 0.00399999 that 4.8 / 100 / 12 is in floating point.
 */
export function monthlyRateOf(
  annualPct: number,
  method: InterestMethod | null | undefined,
  rounding: boolean
): number {
  const conformal = method === 'conformal';
  const r = conformal ? Math.expm1(Math.log1p(annualPct / 100) / 12) : annualPct / 100 / 12;
  if (!rounding) return r;
  const scaled = conformal ? r * 1e8 : (annualPct * 1e6) / 12;
  return Math.floor(scaled + 1e-7) / 1e8;
}

/**
 * How a loan works out its amounts: the app's own way, or its bank's (the module comment). The
 * app's own is exactly the arithmetic the engine has always done: `money` changes nothing, and
 * `amount` is `annuityPayment`.
 */
interface Arithmetic {
  /** The monthly rate charged at `annualPct`. */
  monthly: (annualPct: number) => number;
  /** An amount as the loan keeps it: to the cent with the bank rounding, as it is otherwise. */
  money: (amount: number) => number;
  /**
   * What a plan pays for `months` months from `balance` at `annualPct`: the installment (rule 3),
   * or the principal of each month for equal principal (rule 4).
   */
  amount: (balance: number, annualPct: number, months: number) => number;
  equalPrincipal: boolean;
  /** Extra payments without a date follow the bank too (rules 8 and 10). */
  bank: boolean;
  /** Rule 9: the months of interest only. */
  interestOnly: number;
}

const OWN: Arithmetic = {
  monthly: (annualPct) => annualPct / 100 / 12,
  money: (amount) => amount,
  amount: annuityPayment,
  equalPrincipal: false,
  bank: false,
  interestOnly: 0,
};

/** Whether a stored flag is on: true, 1 or '1', as the runtimes keep it. */
const isOn = (flag: unknown): boolean => flag === true || flag === 1 || flag === '1';

/**
 * Whether `loan` follows its bank's rules (the module comment): it has a repayment type, or the
 * bank's rounding is on.
 */
export function followsBank(loan: LoanInput): boolean {
  const type = loan.repayment_type;
  return (
    isOn(loan.bank_rounding) ||
    type === 'annuity' ||
    type === 'annuity_residual' ||
    type === 'equal_principal'
  );
}

/** The arithmetic of `loan`, whose principal is `principal`. */
function arithmeticOf(loan: LoanInput, principal: number): Arithmetic {
  const type = loan.repayment_type;
  const rounding = isOn(loan.bank_rounding);
  const method = loan.interest_method === 'conformal' ? 'conformal' : 'proportional';
  const months = Number(loan.interest_only_months);
  const interestOnly = Number.isInteger(months) && months > 0 ? months : 0;
  const equalPrincipal = type === 'equal_principal';
  const bank = followsBank(loan);
  if (!bank && method === 'proportional') return interestOnly ? { ...OWN, interestOnly } : OWN;
  const stated = Number(loan.residual_amount);
  const residual =
    (type === 'annuity_residual' || equalPrincipal) && stated > 0 && stated < principal
      ? stated
      : 0;
  const monthly = (annualPct: number) => monthlyRateOf(annualPct, method, rounding);
  const money = rounding ? roundToCent : (amount: number) => amount;
  return {
    monthly,
    money,
    amount: (balance, annualPct, months) => {
      if (!(months > 0)) return 0;
      // A balance below the residual (an extra payment took it there) carries no residual of its own.
      const left = Math.min(residual, Math.max(balance, 0));
      if (equalPrincipal) return money((balance - left) / months);
      const r = monthly(annualPct);
      const annuity = annuityAt(balance - left, r, months);
      return left > 0 ? money(money(annuity) + money(left * r)) : money(annuity);
    },
    equalPrincipal,
    bank,
    interestOnly,
  };
}

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

function parseDate(date: unknown): CalendarDate | null {
  if (typeof date !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** A date as YYYY-MM-DD. */
function ymd(date: CalendarDate): string {
  return `${String(date.year).padStart(4, '0')}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

function shift(start: CalendarDate, months: number): string {
  const index = start.year * 12 + (start.month - 1) + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  const day = Math.min(start.day, daysInMonth(year, month));
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * `date` (YYYY-MM-DD) moved by a whole number of calendar months, its day clamped to the length of
 * the month it lands in: 2026-01-31 plus one month is 2026-02-28, plus two is 2026-03-31. Every
 * step is taken from `date` itself, so a clamped month never shortens the ones after it.
 * '' when `date` cannot be read.
 */
export function addCalendarMonths(date: string, months: number): string {
  const start = parseDate(date);
  return start && Number.isInteger(months) ? shift(start, months) : '';
}

/**
 * How many of a loan's payments, the first due on `startDate`, are due on or before `date`: 0 for a
 * day before the first. Null when either date cannot be read. A dated extra payment goes with the
 * last of them (rule 7).
 */
export function paymentsDueBy(startDate: string, date: string): number | null {
  const start = parseDate(startDate);
  const day = parseDate(date);
  if (!start || !day) return null;
  const inMonth = (day.year - start.year) * 12 + (day.month - start.month) + 1;
  if (inMonth < 1) return 0;
  return shift(start, inMonth - 1) <= ymd(day) ? inMonth : inMonth - 1;
}

interface Period {
  rate: number;
  start: number;
  end: number | null;
}

/** Usable rate periods, ordered by start month. The sort is stable, so ties keep input order. */
function periodsOf(list: LoanInput['rate_periods']): Period[] {
  const periods: Period[] = [];
  for (const p of list ?? []) {
    const rate = Number(p.rate);
    const start = Number(p.start_month);
    if (!Number.isFinite(rate) || !Number.isFinite(start)) continue;
    const end = p.end_month ? Number(p.end_month) : NaN;
    periods.push({ rate, start, end: Number.isFinite(end) ? end : null });
  }
  return periods.sort((a, b) => a.start - b.start);
}

/**
 * The rate charged in `month`: the covering period that starts latest (the one listed last among
 * equal starts), or the base rate when no period covers it. A period that has ended hands the
 * month back to whatever covers it next, the base rate included.
 */
function rateIn(month: number, baseRate: number, periods: readonly Period[]): number {
  let rate = baseRate;
  for (const p of periods) {
    if (p.start <= month && (p.end === null || month <= p.end)) rate = p.rate;
  }
  return rate;
}

/** The loan's own rate: 0 when it is not a number, as the schedule charges it. */
function baseRateOf(loan: LoanInput): number {
  return Number.isFinite(Number(loan.interest_rate)) ? Number(loan.interest_rate) : 0;
}

/** Months charged at one rate: `start` to `end`, inclusive, `end` null for the rest of the loan. */
export interface RateStretch {
  start: number;
  end: number | null;
  rate: number;
}

/**
 * The rates the schedule charges from month `from` on, as stretches of months at one rate, in
 * order. Neighbouring stretches always differ in rate, and the last one runs to the end of the
 * loan. A `from` below 1, or not a number, counts from month 1.
 */
export function rateStretches(loan: LoanInput, from: number): RateStretch[] {
  const first = Number.isFinite(from) ? Math.max(1, Math.ceil(from)) : 1;
  const baseRate = baseRateOf(loan);
  const periods = periodsOf(loan.rate_periods);
  // The rate can only change in the first month of a period, or in the month after one ends.
  const edges = new Set([first]);
  for (const p of periods) {
    edges.add(Math.max(first, Math.ceil(p.start)));
    if (p.end !== null) edges.add(Math.max(first, Math.floor(p.end) + 1));
  }
  const stretches: RateStretch[] = [];
  for (const start of [...edges].sort((a, b) => a - b)) {
    const rate = rateIn(start, baseRate, periods);
    const last = stretches[stretches.length - 1];
    if (last && last.rate === rate) continue;
    if (last) last.end = start - 1;
    stretches.push({ start, end: null, rate });
  }
  return stretches;
}

/** One month's extra payments, added together by mode. */
interface MonthExtras {
  shorten: number;
  lower: number;
  notes: string[];
}

const modeOf = (mode: unknown): ExtraMode => (mode === 'lower' ? 'lower' : 'shorten');

/** A positive amount that is a number: what an extra payment must be to pay anything. */
const payable = (amount: number): boolean => amount > 0 && amount !== Infinity;

/** A whole number of at least 1: what every month number must be. */
const wholeMonth = (n: number): boolean => Number.isInteger(n) && n >= 1;

/**
 * Extra payments by month, added together in the order listed. One with a month outside the loan
 * or an amount that is not a positive number pays nothing, so it is left out.
 */
function extrasOf(list: LoanInput['prepayments']): Map<number, MonthExtras> {
  const byMonth = new Map<number, MonthExtras>();
  for (const p of list ?? []) {
    const month = Number(p.month);
    const amount = Number(p.amount);
    if (!wholeMonth(month) || !payable(amount)) continue;
    const entry = byMonth.get(month) ?? { shorten: 0, lower: 0, notes: [] };
    entry[modeOf(p.mode)] += amount;
    if (p.note) entry.notes.push(String(p.note));
    byMonth.set(month, entry);
  }
  return byMonth;
}

interface Rule {
  amount: number;
  every: number;
  from: number;
  /** Infinity for a rule with no last month. */
  to: number;
  mode: ExtraMode;
  note: string;
}

/** Usable repeating extra payments: whole months of at least 1 and a positive amount. */
function rulesOf(list: LoanInput['extra_rules']): Rule[] {
  const rules: Rule[] = [];
  for (const r of list ?? []) {
    const amount = Number(r.amount);
    const every = Number(r.every_months);
    const from = Number(r.from_month);
    const to = r.to_month === null || r.to_month === undefined ? Infinity : Number(r.to_month);
    if (!payable(amount) || !wholeMonth(every) || !wholeMonth(from)) continue;
    if (to !== Infinity && !wholeMonth(to)) continue;
    rules.push({
      amount,
      every,
      from,
      to,
      mode: modeOf(r.mode),
      note: r.note ? String(r.note) : '',
    });
  }
  return rules;
}

/**
 * Month k's extra payments: the ones dated k, then every rule due in k, in the order listed. A
 * loan without rules gets the dated ones exactly as they were added up.
 */
function extrasIn(
  month: number,
  dated: Map<number, MonthExtras>,
  rules: readonly Rule[]
): MonthExtras | undefined {
  const own = dated.get(month);
  let entry: MonthExtras | undefined;
  for (const rule of rules) {
    if (month < rule.from || month > rule.to || (month - rule.from) % rule.every !== 0) continue;
    entry ??= own ? { ...own, notes: [...own.notes] } : { shorten: 0, lower: 0, notes: [] };
    entry[rule.mode] += rule.amount;
    if (rule.note) entry.notes.push(rule.note);
  }
  return entry ?? own;
}

/** The terms in force: what is paid each month, at which rate, until which month. */
interface Plan {
  /** The installment; the principal of each month for equal principal; 0 while interest only. */
  installment: number;
  /** The annual rate the installment was set for. */
  rate: number;
  /**
   * The month the loan is due to end in, at this installment. Past MAX_TERM_MONTHS, Infinity
   * included, when it is out of reach: see `amortizeLoan`.
   */
  endMonth: number;
  /** In the interest-only months (rule 9): no installment is set yet. */
  interestOnly?: boolean;
}

/**
 * Installments needed to repay `balance` at `installment` a month, the last one possibly partial,
 * by the schedule's own rule that half a cent left counts as repaid: with h = HALF_CENT, the
 * smallest n with B_n = B (1+r)^n - A ((1+r)^n - 1) / r <= h, which is
 * ln((A - rh) / (A - rB)) / ln(1 + r), and (B - h) / A at 0 %, for a monthly rate r. The 1e-9 keeps
 * floating-point noise on an exact count from adding a month.
 * Infinity when the installment does not cover the interest, which is never the case for an
 * installment set by `annuityPayment`.
 */
function installmentsToRepay(balance: number, r: number, installment: number): number {
  const exact =
    r === 0
      ? (balance - HALF_CENT) / installment
      : (Math.log1p((-r * HALF_CENT) / installment) - Math.log1p((-r * balance) / installment)) /
        Math.log1p(r);
  if (!(exact > 0) || !Number.isFinite(exact)) return Infinity;
  return Math.max(1, Math.ceil(exact - 1e-9));
}

/** Rule 8's answer: the months left it chose, what they pay, and what one month fewer would. */
interface ShortestTerm {
  term: number;
  installment: number;
  shorter: number | null;
}

/**
 * Rule 8: the fewest months, 1 to `most`, whose plan for `balance` at `rate` pays no more than
 * `ceiling` a month, and what it pays. What a plan pays only falls as its months grow, so the first
 * is found by halving. Null when not even `most` months come within the ceiling.
 */
function shortestTerm(
  calc: Arithmetic,
  balance: number,
  rate: number,
  ceiling: number,
  most: number
): ShortestTerm | null {
  if (!(most >= 1)) return null;
  const pays = (months: number) => calc.amount(balance, rate, months);
  if (!(pays(most) <= ceiling)) return null;
  let low = 1;
  let high = most;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (pays(mid) <= ceiling) high = mid;
    else low = mid + 1;
  }
  return { term: low, installment: pays(low), shorter: low > 1 ? pays(low - 1) : null };
}

/** What changed: the plan's rule, and rule 8's answer when it chose the months. */
interface Change {
  plan: Plan;
  rule: LoanEventRule;
  chosen?: ShortestTerm;
}

/**
 * The terms from `month` on, charged at `rate`: the first month's, the first after the
 * interest-only months, or a rate change's. `balance` is what is owed before the month's payment.
 * The first month, and every rate change under 'keep-term', set the installment that repays the
 * balance by the current end month. Under 'keep-installment' a rate change keeps the installment,
 * and the end month becomes the last of the installments that repay the balance at it: out of
 * reach when there is none. A loan that follows its bank takes rule 8's shortest term instead, and
 * an equal-principal loan keeps its principal through a rate change under either option.
 */
function termsFrom(
  plan: Plan | null,
  rate: number,
  balance: number,
  month: number,
  term: number,
  keepInstallment: boolean,
  calc: Arithmetic
): Change {
  if (plan !== null && !plan.interestOnly && calc.equalPrincipal) {
    return { plan: { ...plan, rate }, rule: 'keep-term' };
  }
  if (plan === null || plan.interestOnly || !keepInstallment) {
    const endMonth: number = plan?.endMonth ?? term;
    return {
      plan: { rate, endMonth, installment: calc.amount(balance, rate, endMonth - month + 1) },
      rule: 'keep-term',
    };
  }
  if (calc.bank) {
    const chosen = shortestTerm(calc, balance, rate, plan.installment, MAX_TERM_MONTHS - month + 1);
    if (!chosen) {
      return {
        plan: { rate, installment: plan.installment, endMonth: Infinity },
        rule: 'keep-installment',
      };
    }
    return {
      plan: { rate, installment: chosen.installment, endMonth: month - 1 + chosen.term },
      rule: 'shortest-term',
      chosen,
    };
  }
  const left = installmentsToRepay(balance, calc.monthly(rate), plan.installment);
  return {
    plan: { rate, installment: plan.installment, endMonth: month - 1 + left },
    rule: 'keep-installment',
  };
}

/**
 * What an extra payment made in `month` does to the rest of the loan, `balance` being what is
 * still owed after it. Finish sooner: the installment stays, and the loan ends in the month the
 * balance runs out at it; by rule 8 (`bankRule`) the fewest months left whose installment is no
 * higher, at that installment. Pay less each month: the end month stays, and the installment from
 * the next month on is the one that repays the balance by then. In the interest-only months nothing
 * changes yet: the annuity after them starts from the balance.
 */
function afterExtraPayment(
  plan: Plan,
  balance: number,
  month: number,
  mode: ExtraMode,
  calc: Arithmetic,
  bankRule: boolean
): Change {
  if (plan.interestOnly) return { plan, rule: 'interest-only' };
  if (mode === 'lower') {
    return {
      plan: { ...plan, installment: calc.amount(balance, plan.rate, plan.endMonth - month) },
      rule: 'lower',
    };
  }
  if (!bankRule) {
    const left = installmentsToRepay(balance, calc.monthly(plan.rate), plan.installment);
    return { plan: { ...plan, endMonth: Math.min(plan.endMonth, month + left) }, rule: 'shorten' };
  }
  const most = Math.min(plan.endMonth, MAX_TERM_MONTHS) - month;
  const chosen = shortestTerm(calc, balance, plan.rate, plan.installment, most);
  if (!chosen) {
    // Nothing shorter comes within the installment: the end month stays, as pay less has it.
    return {
      plan: { ...plan, installment: calc.amount(balance, plan.rate, most) },
      rule: 'lower',
    };
  }
  return {
    plan: { ...plan, installment: chosen.installment, endMonth: month + chosen.term },
    rule: 'shortest-term',
    chosen,
  };
}

/** The order a month's extra payments apply in: finish sooner first, then pay less. */
const MODES: readonly ExtraMode[] = ['shorten', 'lower'];

/** An extra payment paid on a day of its own (rule 7). */
interface DayExtra {
  /** YYYY-MM-DD. */
  paidOn: string;
  amount: number;
  mode: ExtraMode;
  note: string;
}

/**
 * The extra payments with a readable `paid_on`, by the last payment due on or before their day
 * (the first payment for a day before it), each month's in the order of their days, ties in the
 * order listed. Without a readable start date there are no due dates to count from, and every
 * extra payment goes by its month instead.
 */
function dayExtrasOf(
  list: LoanInput['prepayments'],
  start: CalendarDate | null
): { byMonth: Map<number, DayExtra[]>; undated: LoanPrepayment[] } {
  const byMonth = new Map<number, DayExtra[]>();
  const undated: LoanPrepayment[] = [];
  for (const p of list ?? []) {
    const day = start && p.paid_on ? parseDate(p.paid_on) : null;
    if (!start || !day) {
      undated.push(p);
      continue;
    }
    const amount = Number(p.amount);
    if (!payable(amount)) continue;
    const paidOn = ymd(day);
    const month = Math.max(1, paymentsDueBy(ymd(start), paidOn) ?? 1);
    const entry = byMonth.get(month) ?? [];
    entry.push({ paidOn, amount, mode: modeOf(p.mode), note: p.note ? String(p.note) : '' });
    byMonth.set(month, entry);
  }
  for (const entry of byMonth.values()) {
    entry.sort((a, b) => (a.paidOn < b.paidOn ? -1 : a.paidOn > b.paidOn ? 1 : 0));
  }
  return { byMonth, undated };
}

/** Rule 5: the interim interest of a loan paid out before its first installment period. */
function interimOf(
  loan: LoanInput,
  start: CalendarDate | null,
  principal: number,
  rate: number
): InterimInterest | null {
  const payout = typeof loan.payout_date === 'string' ? parseDate(loan.payout_date) : null;
  if (!start || !payout) return null;
  const from = ymd(payout);
  const to = shift(start, -1);
  const days = daysBetween(from, to);
  if (!(days > 0)) return null;
  return {
    from,
    to,
    days,
    rate,
    principal,
    amount: roundToCent((principal * rate * days) / 36000),
  };
}

/**
 * The amortisation schedule, extra payments, repeating ones and rate periods included, and the
 * month from which the loan is never repaid, if there is one. Empty for a loan with nothing to
 * repay or no usable term: a principal or term of zero, negative or not a number, or a term over
 * MAX_TERM_MONTHS.
 */
export function amortizeLoan(loan: LoanInput): LoanAmortization {
  const principal = Number(loan.principal);
  const term = Math.floor(Number(loan.term_months));
  if (!(principal > 0 && principal < Infinity) || !(term >= 1 && term <= MAX_TERM_MONTHS)) {
    return { rows: [], neverPaysOffFrom: null, events: [], interim: null };
  }
  const baseRate = baseRateOf(loan);
  const periods = periodsOf(loan.rate_periods);
  const start = parseDate(loan.start_date);
  const { byMonth: onDays, undated } = dayExtrasOf(loan.prepayments, start);
  const withPayments = extrasOf(undated);
  const rules = rulesOf(loan.extra_rules);
  const keepInstallment = loan.on_rate_change === 'keep-installment';
  const calc = arithmeticOf(loan, principal);
  const { money } = calc;
  const basis = calc.equalPrincipal ? 'principal' : 'installment';
  const dueOn = (month: number) => (start ? shift(start, month - 1) : '');

  const schedule: ScheduleRow[] = [];
  const events: LoanEvent[] = [];
  let balance = principal;
  let plan: Plan | null = null;
  // The month since which the end month has been out of reach, for as long as it still is.
  let outOfReachSince: number | null = null;
  // Rule 7: day interest owed with the next installment.
  let owedForDays = 0;

  const termsOf = (p: Plan | null): LoanTerms | null =>
    p && !p.interestOnly ? { amount: p.installment, endMonth: p.endMonth } : null;
  const reach = (month: number) => {
    if (plan!.endMonth <= MAX_TERM_MONTHS) outOfReachSince = null;
    else outOfReachSince ??= month;
  };

  for (
    let month = 1;
    balance > 0 && month <= Math.min(plan?.endMonth ?? term, MAX_TERM_MONTHS);
    month++
  ) {
    const rate = rateIn(month, baseRate, periods);
    const interestOnly = month <= calc.interestOnly;
    if (plan === null || rate !== plan.rate || (plan.interestOnly && !interestOnly)) {
      // The first month, a rate change, or the first month after the interest-only ones.
      // Widened: the closures that also read `plan` keep it from narrowing across the loop.
      const before = plan as Plan | null;
      let rule: LoanEventRule = 'interest-only';
      let chosen: ShortestTerm | undefined;
      if (interestOnly) {
        plan = { installment: 0, rate, endMonth: before?.endMonth ?? term, interestOnly: true };
      } else {
        ({ plan, rule, chosen } = termsFrom(
          plan,
          rate,
          balance,
          month,
          term,
          keepInstallment,
          calc
        ));
      }
      reach(month);
      if (before !== null && rate !== before.rate) {
        events.push({
          kind: 'rate',
          month,
          date: dueOn(month),
          amount: 0,
          rateBefore: before.rate,
          rateAfter: rate,
          balanceBefore: balance,
          balanceAfter: balance,
          dayInterest: 0,
          days: 0,
          rule,
          basis,
          before: termsOf(before),
          after: termsOf(plan),
          ...(chosen ? { term: chosen.term, shorter: chosen.shorter } : {}),
        });
      }
    }
    const current: Plan = plan!;

    const interest = money(balance * calc.monthly(rate));
    let payment: number;
    let principalPaid: number;
    if (current.interestOnly && month < current.endMonth) {
      payment = interest;
      principalPaid = 0;
    } else if (calc.equalPrincipal && !current.interestOnly) {
      const last = month >= current.endMonth || balance <= current.installment + HALF_CENT;
      principalPaid = last ? balance : current.installment;
      payment = money(principalPaid + interest);
      balance = last ? 0 : money(balance - principalPaid);
    } else {
      const owed = money(balance + interest);
      // The last month pays what is owed: in the scheduled end month, or earlier when that is no
      // more than an installment and half a cent.
      const last = month >= current.endMonth || owed <= current.installment + HALF_CENT;
      payment = last ? owed : current.installment;
      principalPaid = last ? balance : money(payment - interest);
      balance = last ? 0 : money(balance - principalPaid);
    }
    let dayInterest = owedForDays;
    owedForDays = 0;

    let prepayment = 0;
    const notes: string[] = [];
    const extra = extrasIn(month, withPayments, rules);
    if (extra && balance > 0) {
      for (const mode of MODES) {
        const amount = extra[mode];
        if (!(amount > 0) || !(balance > 0)) continue;
        const was = balance;
        const before = termsOf(plan);
        // Within half a cent of the balance pays it off, recorded as the balance it repaid.
        const paysOff = amount >= balance - HALF_CENT;
        prepayment += paysOff ? balance : amount;
        balance = paysOff ? 0 : money(balance - amount);
        let rule: LoanEventRule = 'paid-off';
        let chosen: ShortestTerm | undefined;
        if (balance > 0) {
          ({ plan, rule, chosen } = afterExtraPayment(
            plan!,
            balance,
            month,
            mode,
            calc,
            calc.bank
          ));
          reach(month);
        }
        events.push({
          kind: 'extra',
          month,
          date: dueOn(month),
          amount: paysOff ? was : amount,
          rateBefore: rate,
          rateAfter: rate,
          balanceBefore: was,
          balanceAfter: balance,
          dayInterest: 0,
          days: 0,
          rule,
          basis,
          before,
          after: balance > 0 ? termsOf(plan) : null,
          ...(chosen ? { term: chosen.term, shorter: chosen.shorter } : {}),
        });
      }
      notes.push(...extra.notes);
    }

    // Rule 7: paid on days of their own after this payment, before the next one.
    for (const paid of onDays.get(month) ?? []) {
      if (!(balance > 0)) break;
      const was = balance;
      const before = termsOf(plan);
      const paysOff = paid.amount >= balance - HALF_CENT;
      const applied = paysOff ? balance : paid.amount;
      const days = Math.max(0, daysBetween(dueOn(month), paid.paidOn));
      const owes =
        days > 0 ? roundToCent((applied * rateIn(month + 1, baseRate, periods) * days) / 36000) : 0;
      prepayment = money(prepayment + applied);
      balance = paysOff ? 0 : money(balance - paid.amount);
      let rule: LoanEventRule = 'paid-off';
      let chosen: ShortestTerm | undefined;
      if (balance > 0) {
        owedForDays = roundToCent(owedForDays + owes);
        ({ plan, rule, chosen } = afterExtraPayment(plan!, balance, month, paid.mode, calc, true));
        reach(month);
      } else {
        // Nothing comes after it: what it owes for its days is paid with it.
        dayInterest = roundToCent(dayInterest + owes);
      }
      if (paid.note) notes.push(paid.note);
      events.push({
        kind: 'extra',
        month,
        date: paid.paidOn,
        amount: applied,
        rateBefore: rate,
        rateAfter: rate,
        balanceBefore: was,
        balanceAfter: balance,
        dayInterest: owes,
        days,
        rule,
        basis,
        before,
        after: balance > 0 ? termsOf(plan) : null,
        ...(chosen ? { term: chosen.term, shorter: chosen.shorter } : {}),
      });
    }

    const row: ScheduleRow = {
      month,
      date: dueOn(month),
      payment,
      principal: principalPaid,
      interest,
      balance,
      prepayment,
      rate,
      note: notes.join('; '),
    };
    if (dayInterest > 0) {
      row.payment = money(payment + dayInterest);
      row.interest = money(interest + dayInterest);
      row.day_interest = dayInterest;
    }
    schedule.push(row);
  }

  const interim = interimOf(loan, start, principal, rateIn(1, baseRate, periods));
  // Still owing once the loop is done means the end month stayed out of reach: the last month
  // under a reachable end month always pays everything that is owed.
  if (balance > 0) {
    const from = outOfReachSince ?? schedule.length + 1;
    return {
      rows: schedule.slice(0, from - 1),
      neverPaysOffFrom: from,
      events: events.filter((event) => event.month < from),
      interim,
    };
  }
  return { rows: schedule, neverPaysOffFrom: null, events, interim };
}

/** The amortisation schedule: the rows of `amortizeLoan`. */
export function amortize(loan: LoanInput): ScheduleRow[] {
  return amortizeLoan(loan).rows;
}

/** Date of the last payment, or null when there is no schedule or no readable start date. */
export function payoffDate(schedule: readonly ScheduleRow[]): string | null {
  return schedule.length > 0 ? schedule[schedule.length - 1].date || null : null;
}

function total(schedule: readonly ScheduleRow[], pick: (row: ScheduleRow) => number): number {
  let sum = 0;
  for (const row of schedule) sum += pick(row);
  return sum;
}

/**
 * Totals for `schedule`, measured against `original`, the same loan without extra payments. The
 * interest totals and `totalPaid` count `interim`, the loan's interim interest (rule 5), which
 * both schedules owe alike.
 */
export function summarize(
  schedule: readonly ScheduleRow[],
  original: readonly ScheduleRow[],
  interim = 0
): LoanSummary {
  const withInterim = (sum: number) => (interim > 0 ? sum + interim : sum);
  const totalInterest = withInterim(total(schedule, (r) => r.interest));
  const originalTotalInterest = withInterim(total(original, (r) => r.interest));
  return {
    totalPaid: withInterim(total(schedule, (r) => r.payment + r.prepayment)),
    totalInterest,
    interestSaved: originalTotalInterest - totalInterest,
    monthsSaved: original.length - schedule.length,
    payoffDate: payoffDate(schedule),
    totalPayments: schedule.length,
    avgMonthlyPayment:
      schedule.length > 0 ? total(schedule, (r) => r.payment) / schedule.length : 0,
    maxBalance: schedule.length > 0 ? schedule[0].balance : 0,
    originalTotalInterest,
    originalTotalPayments: original.length,
    ...(interim > 0 ? { interimInterest: interim } : {}),
  };
}

/** Everything `POST /api/loans/:id/calculate` returns, from the loan as stored. */
export function calculateLoan(loan: LoanInput): LoanCalculation {
  const run = amortizeLoan(loan);
  const schedule = run.rows;
  // The same loan without extra payments: neither the ones with a month or a day nor the
  // repeating ones.
  const original = amortize({ ...loan, prepayments: [], extra_rules: [] });
  const interim = run.interim?.amount ?? 0;
  const summary = summarize(schedule, original, interim);
  return {
    schedule,
    summary,
    comparison: {
      withPrepayments: summary,
      withoutPrepayments: summarize(original, original, interim),
    },
    ...(run.interim ? { interim: run.interim } : {}),
  };
}

/**
 * Where the loan stands on `today` (YYYY-MM-DD): the balance after every payment due on or before
 * it, the next payment, the payoff date, and the rate charged from today on. A loan whose start
 * date cannot be read has had no payment fall due.
 *
 * The rate is the next payment's because a payment's interest runs from the payment before it: a
 * rate that starts on a due date is already the one accruing the day after it. Interest charged
 * from today to the end of a loan whose rate never changes again is all at this rate.
 */
export function loanStatus(loan: LoanInput, today: string): LoanStatus {
  const schedule = amortize(loan);
  const principal = Number(loan.principal);
  let remaining = principal > 0 && principal < Infinity ? principal : 0;
  let next: ScheduleRow | undefined;
  for (const row of schedule) {
    if (row.date === '' || row.date > today) {
      next = row;
      break;
    }
    remaining = row.balance;
  }
  const last = schedule[schedule.length - 1];
  return {
    remaining_balance: remaining,
    monthly_payment: next ? next.payment : 0,
    next_payment_date: next && next.date !== '' ? next.date : null,
    payoff_date: payoffDate(schedule),
    current_rate: (next ?? last)?.rate ?? Number(loan.interest_rate),
  };
}
