/**
 * What a loan costs, its effective rate, and what each extra payment saves.
 *
 * On top of the schedule (loanSchedule.ts) a loan can carry insurance policies and one-off fees:
 *
 *   - A policy is paid once a year, on each anniversary of its renewal day, from the loan's start
 *     (its payout, or the start of the first installment period when it has none). One that runs
 *     until the loan ends (`until_loan_end`) stops with the last payment, so finishing sooner stops
 *     its premiums; one that does not runs to the loan's planned end, the last payment of the same
 *     loan without extra payments, however soon the loan is repaid.
 *   - A fee is paid once, on its date. A fee dated within an extra payment's installment period
 *     (from the due date of the payment it goes with up to the next one) counts as that payment's:
 *     the first of them by day, when the period has more than one.
 *
 * The total cost is every installment, extra payment, interim interest, premium and fee. The
 * effective rate (rule 11, the EKS of Directive 2014/17/EU, Annex I) is the yearly rate at which
 * the payout equals all of those, each discounted from its date: time in years, counted back from
 * each date to the payout in whole months of 1/12 of a year and the days left over 365 (a part
 * month's 30.41666 days, 365/12). It is worked out over three windows:
 *
 *   - from the payout, as the loan stands: every payment of its life, extra payments included;
 *   - from today: what is owed today as the starting amount, and every flow after today
 *     (installments, planned extra payments, premiums and fees). This is the rate a bank prints on
 *     each new repayment plan, and the one to compare with the newest;
 *   - without extra payments: from the payout, the same loan with none of its extra payments or
 *     the fees that count as theirs, its rate changes kept.
 *
 * What an extra payment saves is measured against the same loan without that one payment, all the
 * others kept: the months it brings the last payment forward, the interest it avoids (day interest
 * included), the premiums of policies that end with the loan and fall after the new last payment,
 * less the fees that count as its own.
 *
 * Pure, shared by both runtimes and the page; nothing here is stored or worded.
 */
import { addCalendarMonths as monthsLater, daysBetween } from './calendarMonths';
import { addCalendarMonths, amortizeLoan, paymentsDueBy, roundToCent } from './loanSchedule';
import type { LoanAmortization, LoanInput, LoanPrepayment } from './loanSchedule';

/** An insurance policy on a loan, as both runtimes store one. */
export interface InsurancePolicy {
  id?: number;
  name: string;
  /** Paid once a year, on each anniversary of `renewal_date`. */
  yearly_amount: number;
  /** YYYY-MM-DD: a day it renews on; any year of it gives the same anniversaries. */
  renewal_date: string;
  /** 1 or true: it stops with the loan's last payment. 0, false or empty: it runs to the planned end. */
  until_loan_end?: number | boolean | null;
}

/** A one-off fee on a loan, as both runtimes store one. */
export interface LoanCostFee {
  id?: number;
  /** YYYY-MM-DD. */
  date: string;
  amount: number;
  note?: string | null;
}

/** One premium paid. */
export interface Premium {
  date: string;
  amount: number;
  policy: string;
  policyId?: number;
}

export interface LoanCosts {
  /** The loan's start: its payout, or the start of the first installment period. */
  from: string;
  /** Its last payment, as it stands; and as planned, without extra payments. */
  to: string;
  plannedTo: string;
  /** Installments paid, day interest included, and how many. */
  installments: number;
  payments: number;
  extraPayments: number;
  interim: number;
  premiums: Premium[];
  insurance: number;
  fees: number;
  totalPaid: number;
  principal: number;
  /** Everything paid beyond the amount borrowed. */
  costOfCredit: number;
  /** Rule 11 from the payout as the loan stands, a fraction a year (0.0349 is 3.49 %). */
  effectiveRate: number | null;
  /**
   * From `today`: what is owed then as the starting amount and every later flow. Null without a
   * day, once nothing is left to pay, or for a loan that is never repaid.
   */
  todayRate: number | null;
  /** The day `todayRate` starts from, and what is owed on it, after every payment due by then. */
  today: string | null;
  owedToday: number | null;
  /** From the payout without the extra payments and the fees that count as theirs. */
  withoutExtrasRate: number | null;
  /** The loan is never repaid: no total and no rate can be given. */
  neverRepaid: boolean;
}

/** What one extra payment saves, against the same loan without it. */
export interface ExtraPaymentSaving {
  /** The extra payment's id, when it has one, and its place in the loan's list. */
  id?: number;
  index: number;
  /** The day it was paid, or its payment's due date. */
  date: string;
  amount: number;
  /** The last payment with it and without it. Null when the loan is not repaid. */
  endWith: string | null;
  endWithout: string | null;
  monthsEarlier: number | null;
  interestWith: number | null;
  interestWithout: number | null;
  interestSaved: number | null;
  /** Premiums of policies that end with the loan, after the new last payment. */
  premiumsSaved: Premium[];
  insuranceSaved: number;
  /** The fees that count as this payment's. */
  fees: LoanCostFee[];
  feesPaid: number;
  /** interestSaved + insuranceSaved - feesPaid; null when the interest saved is. */
  net: number | null;
}

const isOn = (flag: unknown): boolean => flag === true || flag === 1 || flag === '1';

/** A YYYY-MM-DD day, or '' when `value` is not one. */
const dayOf = (value: unknown): string =>
  typeof value === 'string' ? addCalendarMonths(value, 0) : '';

/**
 * Years from `from` to `to`, as the directive counts them: whole months counted back from `to`
 * while they stay on or after `from`, each 1/12 of a year, and the days left over 365.
 */
export function yearsBetween(from: string, to: string): number {
  const [fy, fm] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))];
  const [ty, tm] = [Number(to.slice(0, 4)), Number(to.slice(5, 7))];
  let months = (ty - fy) * 12 + (tm - fm);
  while (months > 0 && monthsLater(to, -months) < from) months -= 1;
  if (months < 0) months = 0;
  return months / 12 + daysBetween(from, monthsLater(to, -months)) / 365;
}

/** A cash flow: positive is money the borrower gets, negative what they pay. */
export interface CashFlow {
  date: string;
  amount: number;
}

/**
 * The yearly rate X at which the flows' present value at `start` is zero:
 * sum(amount (1 + X)^-t) = 0, t in years from `start` (`yearsBetween`). Found by halving between
 * -99 % and 1,000 %, where the value only falls as the rate rises for a loan. Null when the flows
 * have no such rate.
 */
export function effectiveRateOf(start: string, flows: readonly CashFlow[]): number | null {
  const timed = flows
    .filter((flow) => flow.amount !== 0 && dayOf(flow.date) !== '')
    .map((flow) => ({ t: yearsBetween(start, dayOf(flow.date)), amount: flow.amount }));
  const value = (rate: number) =>
    timed.reduce((sum, flow) => sum + flow.amount * Math.pow(1 + rate, -flow.t), 0);
  let low = -0.99;
  let high = 10;
  let atLow = value(low);
  if (!(atLow * value(high) < 0)) return null;
  for (let i = 0; i < 200 && high - low > 1e-15; i++) {
    const mid = (low + high) / 2;
    const atMid = value(mid);
    if (atMid === 0) return mid;
    if (atMid > 0 === atLow > 0) {
      low = mid;
      atLow = atMid;
    } else {
      high = mid;
    }
  }
  return (low + high) / 2;
}

/**
 * The premiums of `policies` paid from `from` to the last payment, `to`, for a policy that ends
 * with the loan, and to `plannedTo` for one that does not, each on an anniversary of its renewal
 * day, in date order.
 */
export function insurancePremiums(
  policies: readonly InsurancePolicy[],
  from: string,
  to: string,
  plannedTo: string
): Premium[] {
  const premiums: Premium[] = [];
  for (const policy of policies) {
    const renewal = dayOf(policy.renewal_date);
    const amount = Number(policy.yearly_amount);
    if (!renewal || !(amount > 0)) continue;
    const until = isOn(policy.until_loan_end) ? to : plannedTo;
    // The first anniversary on or after the start, from any year of the renewal day.
    let years = Number(from.slice(0, 4)) - Number(renewal.slice(0, 4)) - 1;
    while (monthsLater(renewal, 12 * years) < from) years += 1;
    for (let date = monthsLater(renewal, 12 * years); date <= until;) {
      premiums.push({
        date,
        amount,
        policy: policy.name,
        ...(policy.id !== undefined ? { policyId: policy.id } : {}),
      });
      years += 1;
      date = monthsLater(renewal, 12 * years);
    }
  }
  return premiums.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** The loan's start: the payout day, or one month before the first payment. */
function startOf(loan: LoanInput): string {
  const payout = dayOf(loan.payout_date);
  return payout || addCalendarMonths(String(loan.start_date ?? ''), -1);
}

/** Every interest payment of a schedule: the rows' interest, day interest in it. */
const interestOf = (run: LoanAmortization): number =>
  roundToCent(run.rows.reduce((sum, row) => sum + row.interest, 0));

const lastDateOf = (run: LoanAmortization): string | null =>
  run.neverPaysOffFrom === null && run.rows.length > 0 ? run.rows[run.rows.length - 1].date : null;

/** The installment period of payment `month`: its due date up to the next one, not included. */
function periodOf(loan: LoanInput, month: number): { from: string; to: string } {
  return {
    from: addCalendarMonths(loan.start_date, month - 1),
    to: addCalendarMonths(loan.start_date, month),
  };
}

/** The day an extra payment was paid: its own day, or its payment's due date. */
function dayPaid(loan: LoanInput, extra: LoanPrepayment): string {
  return dayOf(extra.paid_on) || addCalendarMonths(loan.start_date, Number(extra.month) - 1);
}

/** The payment an extra payment goes with: its day decides when it has one (rule 7). */
function paymentOf(loan: LoanInput, extra: LoanPrepayment): number {
  const day = dayOf(extra.paid_on);
  const due = day ? paymentsDueBy(loan.start_date, day) : null;
  return due !== null && due >= 1 ? due : Number(extra.month);
}

/** Each fee that counts as an extra payment's, by the extra payment's place in the loan's list. */
function feesOfExtras(loan: LoanInput, fees: readonly LoanCostFee[]): Map<number, LoanCostFee[]> {
  const extras = (loan.prepayments ?? [])
    .map((extra, index) => ({ index, day: dayPaid(loan, extra), month: paymentOf(loan, extra) }))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.index - b.index));
  const byExtra = new Map<number, LoanCostFee[]>();
  for (const fee of fees) {
    const date = dayOf(fee.date);
    const owner = extras.find((extra) => {
      const period = periodOf(loan, extra.month);
      return date !== '' && date >= period.from && date < period.to;
    });
    if (!owner) continue;
    byExtra.set(owner.index, [...(byExtra.get(owner.index) ?? []), fee]);
  }
  return byExtra;
}

const total = <T>(list: readonly T[], amount: (item: T) => number): number =>
  roundToCent(list.reduce((sum, item) => sum + amount(item), 0));

/** The cash flows of a schedule for rule 11: the payout, then every payment at its date. */
function flowsOf(
  loan: LoanInput,
  run: LoanAmortization,
  premiums: readonly Premium[],
  fees: readonly LoanCostFee[]
): CashFlow[] {
  const flows: CashFlow[] = [{ date: startOf(loan), amount: Number(loan.principal) }];
  if (run.interim) flows.push({ date: run.interim.to, amount: -run.interim.amount });
  for (const row of run.rows) flows.push({ date: row.date, amount: -row.payment });
  for (const event of run.events) {
    if (event.kind === 'extra') flows.push({ date: event.date, amount: -event.amount });
  }
  for (const premium of premiums) flows.push({ date: premium.date, amount: -premium.amount });
  for (const fee of fees) flows.push({ date: dayOf(fee.date), amount: -Number(fee.amount) });
  return flows;
}

/**
 * Rule 11 from `today`: what is owed today, after every installment due and every extra payment
 * made by then, as the starting amount, and every flow after today. Before the payout nothing has
 * been paid, and the window is the payout's. Null once nothing is left to pay.
 */
function fromToday(
  loan: LoanInput,
  run: LoanAmortization,
  premiums: readonly Premium[],
  fees: readonly LoanCostFee[],
  today: string
): { rate: number | null; owed: number; from: string } | null {
  const start = startOf(loan);
  if (today < start) {
    return {
      rate: effectiveRateOf(start, flowsOf(loan, run, premiums, fees)),
      owed: Number(loan.principal),
      from: start,
    };
  }
  let owed = Number(loan.principal);
  const later: CashFlow[] = [];
  for (const row of run.rows) {
    if (row.date <= today) owed -= row.principal;
    else later.push({ date: row.date, amount: -row.payment });
  }
  for (const event of run.events) {
    if (event.kind !== 'extra') continue;
    if (event.date <= today) owed -= event.amount;
    else later.push({ date: event.date, amount: -event.amount });
  }
  if (run.interim && run.interim.to > today) {
    later.push({ date: run.interim.to, amount: -run.interim.amount });
  }
  for (const premium of premiums) {
    if (premium.date > today) later.push({ date: premium.date, amount: -premium.amount });
  }
  for (const fee of fees) {
    const date = dayOf(fee.date);
    if (date > today) later.push({ date, amount: -Number(fee.amount) });
  }
  if (later.length === 0) return null;
  const left = roundToCent(owed);
  return {
    rate: effectiveRateOf(today, [{ date: today, amount: left }, ...later]),
    owed: left,
    from: today,
  };
}

/**
 * What the loan costs as it stands, and its effective rate from the payout, from `today` (the
 * person's YYYY-MM-DD) when given, and without extra payments.
 */
export function loanCosts(
  loan: LoanInput,
  policies: readonly InsurancePolicy[] = [],
  fees: readonly LoanCostFee[] = [],
  today?: string
): LoanCosts {
  const run = amortizeLoan(loan);
  const planned = amortizeLoan({ ...loan, prepayments: [], extra_rules: [] });
  const from = startOf(loan);
  const to = lastDateOf(run) ?? '';
  const plannedTo = lastDateOf(planned) ?? '';
  const neverRepaid = !to || !plannedTo;
  const premiums = neverRepaid ? [] : insurancePremiums(policies, from, to, plannedTo);
  const installments = total(run.rows, (row) => row.payment);
  const extraPayments = total(run.rows, (row) => row.prepayment);
  const interim = run.interim?.amount ?? 0;
  const insurance = total(premiums, (premium) => premium.amount);
  const feeTotal = total(fees, (fee) => Number(fee.amount));
  const principal = Number(loan.principal);
  const totalPaid = roundToCent(installments + extraPayments + interim + insurance + feeTotal);
  const extraFees = new Set([...feesOfExtras(loan, fees).values()].flat());
  const plannedPremiums = neverRepaid
    ? []
    : insurancePremiums(policies, from, plannedTo, plannedTo);
  const day = dayOf(today);
  const now = neverRepaid || !day ? null : fromToday(loan, run, premiums, fees, day);
  return {
    from,
    to,
    plannedTo,
    installments,
    payments: run.rows.length,
    extraPayments,
    interim,
    premiums,
    insurance,
    fees: feeTotal,
    totalPaid,
    principal,
    costOfCredit: roundToCent(totalPaid - principal),
    effectiveRate: neverRepaid ? null : effectiveRateOf(from, flowsOf(loan, run, premiums, fees)),
    todayRate: now?.rate ?? null,
    today: now?.from ?? null,
    owedToday: now?.owed ?? null,
    withoutExtrasRate: neverRepaid
      ? null
      : effectiveRateOf(
          from,
          flowsOf(
            loan,
            planned,
            plannedPremiums,
            fees.filter((fee) => !extraFees.has(fee))
          )
        ),
    neverRepaid,
  };
}

/** What each of the loan's extra payments saves, in the order the loan lists them. */
export function extraPaymentSavings(
  loan: LoanInput,
  policies: readonly InsurancePolicy[] = [],
  fees: readonly LoanCostFee[] = []
): ExtraPaymentSaving[] {
  const extras = loan.prepayments ?? [];
  const withAll = amortizeLoan(loan);
  const endWith = lastDateOf(withAll);
  const planned = lastDateOf(amortizeLoan({ ...loan, prepayments: [], extra_rules: [] }));
  const from = startOf(loan);
  const ending = policies.filter((policy) => isOn(policy.until_loan_end));
  const byExtra = feesOfExtras(loan, fees);
  return extras.map((extra, index) => {
    const without = amortizeLoan({ ...loan, prepayments: extras.filter((_, i) => i !== index) });
    const endWithout = lastDateOf(without);
    const repaid = endWith !== null && endWithout !== null;
    const interestWith = repaid ? interestOf(withAll) : null;
    const interestWithout = repaid ? interestOf(without) : null;
    const interestSaved = repaid ? roundToCent(interestWithout! - interestWith!) : null;
    // Premiums of the policies that end with the loan: due without this payment, not with it.
    const premiumsSaved =
      repaid && planned
        ? insurancePremiums(ending, from, endWithout!, planned).filter(
            (premium) => premium.date > endWith!
          )
        : [];
    const insuranceSaved = total(premiumsSaved, (premium) => premium.amount);
    const own = byExtra.get(index) ?? [];
    const feesPaid = total(own, (fee) => Number(fee.amount));
    return {
      ...(extra.id !== undefined ? { id: extra.id } : {}),
      index,
      date: dayPaid(loan, extra),
      amount: Number(extra.amount),
      endWith,
      endWithout,
      monthsEarlier: repaid ? without.rows.length - withAll.rows.length : null,
      interestWith,
      interestWithout,
      interestSaved,
      premiumsSaved,
      insuranceSaved,
      fees: own,
      feesPaid,
      net: interestSaved === null ? null : roundToCent(interestSaved + insuranceSaved - feesPaid),
    };
  });
}
