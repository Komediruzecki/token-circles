/**
 * Which of a profile's transactions paid a loan, as one proposal to review (audit 6.0.1, section 6,
 * approved). Payee first, the plan second: the plan can be wrong in every way a person enters a
 * loan (only today's rate, only the first, from today's balance), and the bank's text is what
 * stays. Pure: both runtimes read the rows, call proposeLoanHistory and answer what it returns.
 * Nothing is written to propose; linking is the person's press (POST /api/loans/:id/payments).
 *
 * The installments due so far are the plan's due dates up to today, and, where charges of the
 * loan's payee go back before the plan's first date or on after its last, the months on the
 * loan's day that they reach: a loan entered from today's balance still has its history. A loan
 * with a payout date has nothing before it: no charge from more than PAYOUT_LEAD_DAYS before the
 * payout is its, and no month goes before the plan's first.
 *
 * The installments linked so far teach the payee (identity.ts), its account and its category; an
 * extra payment or a fee linked in other words does not.
 *
 * In this order, each charge and each due date taken once (best one-to-one pairs first):
 *   A  full identity, the plan's amount, within PAYEE_WINDOW_DAYS of the due date, an expense, on
 *      the linked payments' account: found, ticked.
 *   D  the payee and an amount the plan has for an extra payment, a fee, the interim interest, an
 *      insurance premium or the payout: offered in that role. One no charge of the payee pays is
 *      offered the only charge of any payee at its amount to the cent within OTHER_TEXT_DAYS (a
 *      premium from PREMIUM_EARLY_DAYS before it renews to PAYEE_WINDOW_DAYS after).
 *   B  the payee: two charges that add up to one installment, one charge for two in a row, then a
 *      charge at another amount. A transfer, another account or only part of the payee's words
 *      are asked as tier C. More than 1.5 times or under a quarter of an installment is none.
 *   C  another text that fits the plan within SCHEDULE_WINDOW_DAYS: asked once per text, so a
 *      sheet kept before the bank import is one question ("31 payments to Rata za auto"). A text
 *      that fits in RUN_LENGTH months or more is asked about at its other amounts, splits and
 *      doubles too.
 *   C  two or three charges that are one installment together: to the cent of the plan from one
 *      day, one payee or the category; or the category's parts that repeat, within 10% of the plan
 *      or of what was paid either side: the texts that repeat over the most months in a row win
 *      (RUN_LENGTH or more, a month already paid is no gap), on the run's usual days.
 *   C  the category four in five of three or more linked payments share (not a catch-all), near
 *      a due date; a charge short of an installment that another of the category completes within
 *      10% is asked about with it, never alone.
 *   D  what is left of the payee: much more than an installment is an extra payment, much less a
 *      fee (of the payee's full words, or of some from the loan's start on), money in a payout,
 *      each with "Add it to the plan?"; the rest is offered for the nearest unpaid due date before
 *      it, up to LATE_DAYS back (a late payment), else after it.
 *
 * Every kind but a split, a double and a role is one question per group: due dates in a row of one
 * kind and one text, whatever the amounts, with no unpaid due date between them. Categories and
 * other texts are only ever asked about, never ticked.
 *
 * Amounts: to the cent for a loan that follows its bank (loanSchedule.ts followsBank), within 1%
 * for any other, and within 3% for a charge in kuna dated before the euro, converted at the fixed
 * rate of 7.53450.
 */
import { addCalendarMonths, dayNumber } from '../calendarMonths';
import { insurancePremiums } from '../loanCosts';
import { amortizeLoan, followsBank, roundToCent } from '../loanSchedule';
import { payeeKey, payeeText } from '../payeeText';
import { bankTextOf, learnIdentity, marksOf } from './identity';
import type { InsurancePolicy, LoanCostFee } from '../loanCosts';
import type { LoanInput } from '../loanSchedule';
import type { Identity } from './identity';
import type {
  DueInstallment,
  HistoryBillPayment,
  HistoryCharge,
  LinkedPayment,
  LoanHistoryProposal,
  LoanPaymentRecord,
  LoanPaymentRole,
  MatchQuestion,
  ProposedLink,
  QuestionKind,
} from './types';

/** Kuna to the euro, the fixed conversion rate of 1 January 2023. */
export const KUNA_PER_EURO = 7.5345;
/** The first day of the euro in Croatia: a kuna charge before it is read at KUNA_PER_EURO. */
export const EURO_DAY = '2023-01-01';
/** How far from a due date a charge of the loan's payee can pay it. */
export const PAYEE_WINDOW_DAYS = 15;
/** How far from a due date a charge of another payee can fit the plan. */
export const SCHEDULE_WINDOW_DAYS = 10;
/** Months a text or a category's parts must fit the plan in before they are trusted further. */
export const RUN_LENGTH = 3;
/** How late a payment of the loan's payee can be for an open due date before it. */
export const LATE_DAYS = 62;
/** How far after a due date a part of it in the category can be (the end of its month). */
export const PART_DAYS = 30;
/** How long before the loan's payout date a charge can still be the loan's (a fee paid ahead). */
export const PAYOUT_LEAD_DAYS = 5;
/** How far from the plan's extra payment, fee, interim interest or payout another text can pay it. */
export const OTHER_TEXT_DAYS = 5;
/** How long before a policy renews its premium can be paid in other words: the bill comes early. */
export const PREMIUM_EARLY_DAYS = 60;

/** A loan as the matcher reads it: the plan's input, with its policies and fees. */
export interface HistoryLoan extends LoanInput {
  id: number;
  insurances?: readonly InsurancePolicy[] | null;
  fees?: readonly LoanCostFee[] | null;
}

/** What proposeLoanHistory reads. */
export interface ProposeInput {
  loan: HistoryLoan;
  /** The person's date. */
  today: string;
  /**
   * The profile's transactions the loan could have: none that pays another bill or another loan.
   * The ones this loan's links name are in it too: they teach the matcher the payee.
   */
  charges: readonly HistoryCharge[];
  /** This loan's loan_payments rows. */
  loanPayments: readonly Pick<
    LoanPaymentRecord,
    'id' | 'transaction_id' | 'due_date' | 'role' | 'amount' | 'run_id'
  >[];
  /** The payments of the loan's own bill (bills.loan_id). */
  billPayments: readonly HistoryBillPayment[];
  /** Transactions the person said are not this loan's. */
  decisions: readonly number[];
  /** The loan's bill's payee words, when it has a bill. */
  payeePattern?: string | null;
  /** The day of the profile's first transaction: a due date before it is before the history. */
  historyFrom?: string | null;
  /**
   * The day of the month the loan's bill is set up for (bills.day_of_month), when it has a bill: a
   * loan entered on 28 February for the 31st still has its months off the plan on the 31st.
   */
  billDay?: number | null;
  /**
   * The profile's catch-all categories ("Other", "Misc"): a category shared by the linked payments
   * says nothing when it is one of these.
   */
  catchAllCategories?: readonly number[];
}

interface Due extends DueInstallment {
  index: number;
  day: number;
  /** Paid by a stored link, a found pair or a question's answer. */
  taken: boolean;
  /** The charge the B pass paired with it, for the passes after it. */
  pairedAmount: number | null;
}

interface Candidate {
  charge: HistoryCharge;
  id: number;
  date: string;
  day: number;
  amount: number;
  kuna: boolean;
  identity: Identity;
  /** The text its payee goes by (payeeText.ts payeeKey). */
  key: string;
  category: number | null;
  outflow: boolean;
  inflow: boolean;
  used: boolean;
}

type Tier = MatchQuestion['tier'];

/** One answer the passes suggest; entries of one group in a row become one question. */
interface Entry {
  tier: Tier;
  kind: QuestionKind;
  links: ProposedLink[];
  expected: number | null;
  add_to_plan: boolean;
  /** The due date it pays, for grouping; null for one that is not grouped. */
  due: Due | null;
  /** Its kind and its text: entries with one group and no unpaid due date between are one question. */
  group: string | null;
}

/** One question for a run of entries. */
function questionOf(run: readonly Entry[]): MatchQuestion {
  const links = run.flatMap((entry) => entry.links);
  const dates = [...new Set(links.map((link) => link.due_date))].sort();
  const totals = run.map((entry) =>
    roundToCent(entry.links.reduce((n, link) => n + link.amount, 0))
  );
  const plans = new Set(run.map((entry) => entry.expected));
  const first = run[0]!;
  return {
    key: `${first.kind}:${dates[0]}:${links.map((link) => link.transaction_id).join('-')}`,
    tier: first.tier,
    kind: first.kind,
    links,
    amount: new Set(totals).size === 1 ? totals[0]! : null,
    amount_min: Math.min(...totals),
    amount_max: Math.max(...totals),
    expected: plans.size === 1 ? first.expected : null,
    from: dates[0]!,
    to: dates[dates.length - 1]!,
    months: dates.length,
    texts: [...new Set(links.map((link) => link.charge.text))],
    add_to_plan: first.add_to_plan,
  };
}

interface Expected {
  role: LoanPaymentRole;
  date: string;
  day: number;
  amount: number;
}

const cents = (amount: number) => Math.round(amount * 100);
const isDay = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(dayNumber(value.slice(0, 10)));

/** What a charge paid, positive, in the base currency: a kuna charge at the fixed rate. */
export function chargeAmountOf(
  charge: HistoryCharge,
  kuna = String(charge.currency ?? '').toUpperCase() === 'HRK'
): number {
  if (kuna) return roundToCent(Math.abs(Number(charge.amount) || 0) / KUNA_PER_EURO);
  const local = charge.amount_local;
  const value = Math.abs(
    Number(local !== null && local !== undefined ? local : charge.amount) || 0
  );
  // A stored amount has two decimals at most: its cents are a whole number to within 1e-9.
  return Math.round(value * 100) / 100;
}

/**
 * Whether `actual` pays `expected` for a due date `due`: to the cent for a loan that follows its
 * bank, within 1% otherwise, within 3% for a kuna charge before the euro.
 */
export function amountFits(
  actual: number,
  expected: number,
  due: string,
  options: { bank: boolean; kuna: boolean }
): boolean {
  if (!(actual > 0) || !(expected > 0)) return false;
  const apart = Math.abs(cents(actual) - cents(expected));
  if (options.kuna && due < EURO_DAY) return apart <= cents(expected) * 0.03;
  if (options.bank) return apart === 0;
  return apart <= cents(expected) * 0.01;
}

/** The candidates within `window` days of `day`, from a list sorted by day. */
function near(sorted: readonly Candidate[], day: number, window: number): Candidate[] {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]!.day < day - window) lo = mid + 1;
    else hi = mid;
  }
  const found: Candidate[] = [];
  for (let i = lo; i < sorted.length && sorted[i]!.day <= day + window; i++) found.push(sorted[i]!);
  return found;
}

function linkOf(
  candidate: Candidate,
  dueDate: string,
  role: LoanPaymentRole,
  amount: number
): ProposedLink {
  return {
    transaction_id: candidate.id,
    due_date: dueDate,
    role,
    amount: roundToCent(amount),
    charge: {
      date: candidate.date,
      amount: candidate.amount,
      text: bankTextOf(candidate.charge),
      type: candidate.charge.type,
      account_id: candidate.charge.account_id ?? null,
    },
  };
}

/** The proposal for `input.loan` on `input.today` (module comment). */
export function proposeLoanHistory(input: ProposeInput): LoanHistoryProposal {
  const { loan, today } = input;
  const bank = followsBank(loan);
  const plan = amortizeLoan(loan);
  const rows = plan.rows.filter((row) => row.date !== '');
  const startDay = Number(String(loan.start_date ?? '').slice(8, 10));
  const billDay = Number(input.billDay);
  // The start date's day, unless a short month clamped it and the bill keeps the later day.
  const loanDay =
    Number.isInteger(billDay) &&
    billDay > startDay &&
    billDay <= 31 &&
    addCalendarMonths(String(loan.start_date).slice(0, 10), 0, 31) ===
      String(loan.start_date).slice(0, 10)
      ? billDay
      : startDay;

  // ── The linked charges, which teach the payee, and the rest, which are candidates ──
  const linkedIds = new Set<number>();
  for (const row of input.loanPayments)
    if (row.transaction_id != null) linkedIds.add(Number(row.transaction_id));
  for (const row of input.billPayments)
    if (row.transaction_id != null) linkedIds.add(Number(row.transaction_id));
  const decided = new Set(input.decisions.map(Number));
  const catchAll = new Set((input.catchAllCategories ?? []).map(Number));
  const marksById = new Map<number, ReadonlySet<string>>();
  const marksMemo = new Map<string, ReadonlySet<string>>();
  for (const charge of input.charges) marksById.set(charge.id, marksOf(charge, marksMemo));
  // The installments teach the payee, its account and its category; an extra payment, a fee or a
  // premium linked in other words says nothing about them.
  const installmentIds = new Set<number>();
  for (const row of input.loanPayments)
    if (row.transaction_id != null && row.role === 'installment')
      installmentIds.add(Number(row.transaction_id));
  for (const row of input.billPayments)
    if (row.transaction_id != null) installmentIds.add(Number(row.transaction_id));
  const seeds = input.charges.filter((charge) => installmentIds.has(charge.id));
  const identity = learnIdentity(seeds, marksById, input.payeePattern);
  const linkedAccounts = new Set(
    seeds
      .map((seed) => seed.account_id)
      .filter((id): id is number => id !== null && id !== undefined)
  );
  const accountFits = (candidate: Candidate) =>
    linkedAccounts.size === 0 ||
    candidate.charge.account_id === null ||
    candidate.charge.account_id === undefined ||
    linkedAccounts.has(candidate.charge.account_id);

  // One verdict per text: with no payee words, the pattern is looked for in the texts themselves.
  const verdicts = new Map<ReadonlySet<string>, Identity>();
  const identityOf = (charge: HistoryCharge): Identity => {
    const marks = marksById.get(charge.id) ?? new Set<string>();
    if (identity.pattern !== null) return identity.identityOf(charge, marks);
    let verdict = verdicts.get(marks);
    if (verdict === undefined) {
      verdict = identity.identityOf(charge, marks);
      verdicts.set(marks, verdict);
    }
    return verdict;
  };
  // The text a charge's payee goes by, for asking once per text.
  const keys = new Map<string, string>();
  const keyOf = (charge: HistoryCharge): string => {
    const text = payeeText(charge);
    let key = keys.get(text);
    if (key === undefined) {
      key = payeeKey(text) || text.trim().toLowerCase();
      keys.set(text, key);
    }
    return key;
  };
  // The linked payments' category, when three or more are linked and four in five share it: one
  // the person files the loan under, not none and not a catch-all.
  const category = ((): number | null => {
    if (seeds.length < 3) return null;
    const tally = new Map<number, number>();
    for (const seed of seeds) {
      const id = seed.category_id;
      if (id === null || id === undefined || catchAll.has(id)) continue;
      tally.set(id, (tally.get(id) ?? 0) + 1);
    }
    for (const [id, n] of tally) if (n >= seeds.length * 0.8) return id;
    return null;
  })();
  // Nothing from before the loan: with a payout date, no charge from more than PAYOUT_LEAD_DAYS
  // before it is the loan's, and no due date goes before the plan's first.
  const payoutDay = isDay(loan.payout_date) ? dayNumber(loan.payout_date.slice(0, 10)) : null;
  // The loan's start: the payout day, else a month before the plan's first payment.
  const firstRow = rows[0]?.date;
  const loanStartDay = payoutDay ?? (firstRow ? dayNumber(addCalendarMonths(firstRow, -1)) : null);
  const candidates: Candidate[] = [];
  for (const charge of input.charges) {
    if (linkedIds.has(charge.id) || decided.has(charge.id) || typeof charge.date !== 'string')
      continue;
    const date = charge.date.slice(0, 10);
    const day = dayNumber(date);
    if (Number.isNaN(day)) continue;
    if (payoutDay !== null && day < payoutDay - PAYOUT_LEAD_DAYS) continue;
    const kuna = charge.currency === 'HRK' || charge.currency === 'hrk';
    const amount = chargeAmountOf(charge, kuna);
    if (!(amount > 0)) continue;
    candidates.push({
      charge,
      id: charge.id,
      date,
      day,
      amount,
      kuna,
      identity: identityOf(charge),
      key: keyOf(charge),
      category: charge.category_id ?? null,
      outflow: charge.type === 'expense' || charge.type === 'transfer',
      inflow: charge.type === 'income',
      used: false,
    });
  }
  candidates.sort((a, b) => a.day - b.day || a.id - b.id);
  const fits = (actual: number, expected: number, due: string, candidate?: Candidate) =>
    amountFits(actual, expected, due, { bank, kuna: candidate?.kuna ?? false });

  // ── The installments due so far ──
  const planDue = rows.filter((row) => row.date <= today);
  const payee = candidates.filter((c) => c.identity === 'full' && c.outflow);
  const dueList: DueInstallment[] = planDue.map((row) => ({
    due_date: row.date,
    month: row.month,
    expected: row.payment,
    before_history: false,
  }));
  if (loanDay >= 1 && loanDay <= 31 && payee.length > 0) {
    const first = rows[0]?.date ?? String(loan.start_date).slice(0, 10);
    const earliest = payee[0]!.day;
    for (let k = 1; k <= 1200 && payoutDay === null; k++) {
      const date = addCalendarMonths(first, -k, loanDay);
      if (date === '' || dayNumber(date) + PAYEE_WINDOW_DAYS < earliest) break;
      if (date <= today)
        dueList.unshift({ due_date: date, month: null, expected: null, before_history: false });
    }
    const last = rows[rows.length - 1]?.date;
    const latest = payee[payee.length - 1]!.day;
    if (last) {
      for (let k = 1; k <= 1200; k++) {
        const date = addCalendarMonths(last, k, loanDay);
        if (date === '' || date > today || dayNumber(date) - PAYEE_WINDOW_DAYS > latest) break;
        dueList.push({ due_date: date, month: null, expected: null, before_history: false });
      }
    }
  }
  const historyFrom = isDay(input.historyFrom) ? input.historyFrom.slice(0, 10) : null;
  const dues: Due[] = dueList.map((due, index) => ({
    ...due,
    before_history: historyFrom !== null && due.due_date < historyFrom,
    index,
    day: dayNumber(due.due_date),
    taken: false,
    pairedAmount: null,
  }));
  const byDate = new Map(dues.map((due) => [due.due_date, due]));

  // ── What is linked already ──
  // A row stays on the date it was linked for; where the plan has no due date on it any more (its
  // day moved since), it pays the nearest one within PAYEE_WINDOW_DAYS, as a bill payment does.
  const nearestOpen = (date: string): Due | null => {
    const at = dayNumber(date.slice(0, 10));
    let best: Due | null = null;
    for (const due of dues) {
      const apart = Math.abs(due.day - at);
      if (
        apart <= PAYEE_WINDOW_DAYS &&
        !due.taken &&
        (best === null || apart < Math.abs(best.day - at))
      ) {
        best = due;
      }
    }
    return best;
  };
  const linked: LinkedPayment[] = [];
  const placedOn = new Map<string, string>();
  const installments = input.loanPayments.filter((row) => row.role === 'installment');
  for (const row of installments) {
    const due = byDate.get(row.due_date);
    if (due) {
      due.taken = true;
      placedOn.set(row.due_date, row.due_date);
    }
  }
  for (const row of [...installments].sort((a, b) => a.due_date.localeCompare(b.due_date))) {
    if (placedOn.has(row.due_date)) continue;
    const due = nearestOpen(row.due_date);
    if (due) due.taken = true;
    // Two rows on one stored date (a split) move together.
    placedOn.set(row.due_date, due?.due_date ?? row.due_date);
  }
  // A linked transaction answers as it stands: its own amount and date, read now, so an edit since
  // shows. A share of one charge for two installments keeps the share that was linked.
  const chargeById = new Map(input.charges.map((charge) => [charge.id, charge]));
  const rowsOf = new Map<number, number>();
  for (const row of input.loanPayments) {
    if (row.transaction_id != null)
      rowsOf.set(row.transaction_id, (rowsOf.get(row.transaction_id) ?? 0) + 1);
  }
  const live = (transactionId: number | null | undefined, stored: number) => {
    const charge = transactionId == null ? undefined : chargeById.get(Number(transactionId));
    if (!charge) return { amount: Number(stored), charge: null };
    const shared = (rowsOf.get(charge.id) ?? 0) > 1;
    return {
      amount: shared ? Number(stored) : chargeAmountOf(charge),
      charge: {
        date: charge.date.slice(0, 10),
        amount: chargeAmountOf(charge),
        text: bankTextOf(charge),
        type: charge.type,
        account_id: charge.account_id ?? null,
      },
    };
  };
  for (const row of input.loanPayments) {
    const placed =
      row.role === 'installment' ? (placedOn.get(row.due_date) ?? row.due_date) : row.due_date;
    linked.push({
      source: 'loan',
      id: row.id,
      transaction_id: row.transaction_id ?? null,
      due_date: placed,
      stored_due_date: row.due_date,
      role: row.role,
      ...live(row.transaction_id, Number(row.amount)),
      run_id: row.run_id ?? null,
    });
  }
  for (const payment of [...input.billPayments].sort((a, b) =>
    a.occurrence.localeCompare(b.occurrence)
  )) {
    const best = nearestOpen(payment.occurrence);
    if (best) best.taken = true;
    linked.push({
      source: 'bill',
      id: payment.id,
      transaction_id: payment.transaction_id ?? null,
      due_date: best?.due_date ?? payment.occurrence.slice(0, 10),
      stored_due_date: payment.occurrence.slice(0, 10),
      role: 'installment',
      ...live(payment.transaction_id, Number(payment.amount)),
      run_id: null,
    });
  }
  const linkedDue = new Set(dues.filter((due) => due.taken).map((due) => due.due_date));

  const found: ProposedLink[] = [];
  const entries: Entry[] = [];
  const ask = (
    tier: Tier,
    kind: QuestionKind,
    links: ProposedLink[],
    extra: { expected?: number | null; add_to_plan?: boolean; due?: Due } = {},
    group: string | null = null
  ) => {
    entries.push({
      tier,
      kind,
      links,
      expected: extra.expected ?? null,
      add_to_plan: extra.add_to_plan ?? false,
      due: extra.due ?? null,
      group,
    });
  };
  const open = () => dues.filter((due) => !due.taken);

  // ── A: the payee and the plan, best pairs first ──
  {
    const pairs: { due: Due; c: Candidate; apart: number; off: number }[] = [];
    for (const due of open()) {
      if (due.expected === null) continue;
      for (const c of near(payee, due.day, PAYEE_WINDOW_DAYS)) {
        if (
          c.charge.type !== 'expense' ||
          !accountFits(c) ||
          !fits(c.amount, due.expected, due.due_date, c)
        ) {
          continue;
        }
        pairs.push({
          due,
          c,
          apart: Math.abs(c.day - due.day),
          off: Math.abs(cents(c.amount) - cents(due.expected)),
        });
      }
    }
    pairs.sort(
      (a, b) => a.apart - b.apart || a.off - b.off || a.c.id - b.c.id || a.due.index - b.due.index
    );
    for (const { due, c } of pairs) {
      if (due.taken || c.used) continue;
      due.taken = true;
      c.used = true;
      due.pairedAmount = c.amount;
      found.push(linkOf(c, due.due_date, 'installment', c.amount));
    }
  }

  // ── D: what the plan has besides installments ──
  const expected: Expected[] = [];
  const addExpected = (role: LoanPaymentRole, date: string | null | undefined, amount: unknown) => {
    const value = Number(amount);
    if (!isDay(date) || !(value > 0) || date.slice(0, 10) > today) return;
    const day = date.slice(0, 10);
    const covered = input.loanPayments.some(
      (row) =>
        row.role === role && Math.abs(dayNumber(row.due_date) - dayNumber(day)) <= PAYEE_WINDOW_DAYS
    );
    if (!covered)
      expected.push({ role, date: day, day: dayNumber(day), amount: roundToCent(value) });
  };
  for (const extra of loan.prepayments ?? []) {
    const row = rows.find((r) => r.month === Number(extra.month));
    addExpected('extra', isDay(extra.paid_on) ? extra.paid_on : row?.date, extra.amount);
  }
  for (const fee of loan.fees ?? []) addExpected('fee', fee.date, fee.amount);
  if (plan.interim) addExpected('interim', plan.interim.to, plan.interim.amount);
  if (rows.length > 0) {
    const to = rows[rows.length - 1]!.date < today ? rows[rows.length - 1]!.date : today;
    for (const premium of insurancePremiums(
      loan.insurances ?? [],
      addCalendarMonths(rows[0]!.date, -1),
      to,
      to
    )) {
      addExpected('insurance', premium.date, premium.amount);
    }
  }
  if (isDay(loan.payout_date)) addExpected('payout', loan.payout_date, loan.principal);
  // The plan's items a charge pays, and the days of those charges and items.
  const paidItems = new Set<Expected>();
  {
    const withPayee = candidates.filter((c) => c.identity !== 'none');
    const pairs: { item: Expected; c: Candidate; apart: number }[] = [];
    for (const item of expected) {
      for (const c of near(withPayee, item.day, PAYEE_WINDOW_DAYS)) {
        if (c.used || (item.role === 'payout' ? !c.inflow : !c.outflow)) continue;
        if (!fits(c.amount, item.amount, item.date, c)) continue;
        pairs.push({ item, c, apart: Math.abs(c.day - item.day) });
      }
    }
    pairs.sort((a, b) => a.apart - b.apart || a.c.id - b.c.id);
    for (const { item, c } of pairs) {
      if (paidItems.has(item) || c.used) continue;
      paidItems.add(item);
      c.used = true;
      ask('D', 'role', [linkOf(c, item.date, item.role, c.amount)], { expected: item.amount });
    }
  }
  // The plan's one-off items in other words: one no charge of the payee pays is offered a charge of
  // any payee at its amount to the cent, near its day (a premium's bill comes early), when that
  // charge is the only one there. Asked, never ticked.
  for (const item of expected) {
    if (paidItems.has(item)) continue;
    const [before, after] =
      item.role === 'insurance'
        ? [PREMIUM_EARLY_DAYS, PAYEE_WINDOW_DAYS]
        : [OTHER_TEXT_DAYS, OTHER_TEXT_DAYS];
    const there = candidates.filter(
      (c) =>
        !c.used &&
        (item.role === 'payout' ? c.inflow : c.outflow) &&
        c.day >= item.day - before &&
        c.day <= item.day + after &&
        cents(c.amount) === cents(item.amount)
    );
    if (there.length !== 1) continue;
    const c = there[0]!;
    paidItems.add(item);
    c.used = true;
    ask('D', 'role', [linkOf(c, item.date, item.role, c.amount)], { expected: item.amount });
  }

  // What the loan's payee, or the text or category the passes below learn, paid on the due dates
  // either side: where the plan is wrong, that is what an installment was then.
  const beside = (due: Due): number[] => {
    const amounts: number[] = [];
    if (due.expected !== null) amounts.push(due.expected);
    for (const other of [dues[due.index - 1], dues[due.index + 1]]) {
      if (other?.pairedAmount != null) amounts.push(other.pairedAmount);
    }
    return amounts;
  };
  // The installment a charge near `due` is measured against: the plan's, else what was paid nearest.
  const reference = (due: Due): number | null => {
    if (due.expected !== null) return due.expected;
    let best: Due | null = null;
    for (const other of dues) {
      if (other.pairedAmount === null || other === due) continue;
      if (best === null || Math.abs(other.index - due.index) < Math.abs(best.index - due.index)) {
        best = other;
      }
    }
    return best?.pairedAmount ?? null;
  };
  // More than 1.5 times or under a quarter of an installment is no installment (an extra payment,
  // a fee): those go to the last pass.
  const installmentSized = (c: Candidate, due: Due): boolean => {
    const ref = reference(due);
    return ref === null || (c.amount <= ref * 1.5 && c.amount >= ref * 0.25);
  };

  // ── Two charges for one installment, then one charge for two ──
  const split = (
    due: Due,
    references: readonly number[],
    pool: readonly Candidate[],
    tier: Tier
  ): boolean => {
    const options = near(pool, due.day, PAYEE_WINDOW_DAYS).filter(
      (c) => !c.used && c.charge.type === 'expense'
    );
    let best: [Candidate, Candidate, number] | null = null;
    for (let i = 0; i < options.length; i++) {
      for (let j = i + 1; j < options.length; j++) {
        const [a, b] = [options[i]!, options[j]!];
        const sum = roundToCent(a.amount + b.amount);
        if (!references.some((ref) => fits(sum, ref, due.due_date, a))) continue;
        const apart = Math.abs(a.day - due.day) + Math.abs(b.day - due.day);
        if (best === null || apart < best[2]) best = [a, b, apart];
      }
    }
    if (!best) return false;
    const [a, b] = best;
    a.used = b.used = true;
    due.taken = true;
    due.pairedAmount = roundToCent(a.amount + b.amount);
    ask(
      tier,
      'split',
      [
        linkOf(a, due.due_date, 'installment', a.amount),
        linkOf(b, due.due_date, 'installment', b.amount),
      ],
      { expected: due.expected }
    );
    return true;
  };
  const double = (
    first: Due,
    second: Due,
    shares: readonly [number, number][],
    from: readonly Candidate[],
    tier: Tier
  ) => {
    for (const c of from) {
      if (c.used || !c.outflow) continue;
      const share = shares.find(([a, b]) => fits(c.amount, roundToCent(a + b), second.due_date, c));
      if (!share) continue;
      c.used = true;
      first.taken = second.taken = true;
      first.pairedAmount = second.pairedAmount = share[0];
      // Kept as a transfer, it is asked as one, whoever's it is.
      ask(
        c.charge.type === 'expense' ? tier : 'C',
        'double',
        [
          linkOf(c, first.due_date, 'installment', share[0]),
          linkOf(c, second.due_date, 'installment', roundToCent(c.amount - share[0])),
        ],
        { expected: roundToCent(share[0] + share[1]) }
      );
      return true;
    }
    return false;
  };
  /** Splits and doubles of `pool` the plan's amounts show. */
  const splitsAndDoubles = (pool: readonly Candidate[], tier: Tier) => {
    for (const due of open()) if (due.expected !== null) split(due, [due.expected], pool, tier);
    for (let i = 0; i + 1 < dues.length; i++) {
      const [first, second] = [dues[i]!, dues[i + 1]!];
      if (first.taken || second.taken || first.expected === null || second.expected === null) {
        continue;
      }
      const nearBoth = [
        ...near(pool, second.day, PAYEE_WINDOW_DAYS),
        ...near(pool, first.day, PAYEE_WINDOW_DAYS),
      ];
      double(first, second, [[first.expected, second.expected]], nearBoth, tier);
    }
  };
  /**
   * Charges of `pool` near open due dates at another amount, best pairs first, then the splits and
   * doubles that what was paid either side shows. Answers the pairs that are none of those.
   */
  const anotherAmount = (pool: readonly Candidate[], tier: Tier) => {
    const pending: { due: Due; c: Candidate }[] = [];
    const pairs: { due: Due; c: Candidate; rank: number; apart: number; off: number }[] = [];
    for (const due of open()) {
      for (const c of near(pool, due.day, PAYEE_WINDOW_DAYS)) {
        if (c.used || !c.outflow || !installmentSized(c, due)) continue;
        const rank = (c.identity === 'partial' ? 2 : 0) + (c.charge.type === 'expense' ? 0 : 1);
        const off = due.expected === null ? 0 : Math.abs(cents(c.amount) - cents(due.expected));
        pairs.push({ due, c, rank, apart: Math.abs(c.day - due.day), off });
      }
    }
    pairs.sort((a, b) => a.rank - b.rank || a.apart - b.apart || a.off - b.off || a.c.id - b.c.id);
    for (const pair of pairs) {
      if (pair.due.taken || pair.c.used) continue;
      pair.due.taken = true;
      pair.c.used = true;
      pair.due.pairedAmount = pair.c.amount;
      pending.push(pair);
    }
    // One charge for two: a charge on one of two due dates in a row, the other unpaid, that is two
    // installments of the plan, or of what was paid either side.
    for (const entry of [...pending]) {
      const { due, c } = entry;
      for (const [first, second] of [
        [dues[due.index - 1], due],
        [due, dues[due.index + 1]],
      ] as const) {
        if (!first || !second || (first === due ? second : first).taken) continue;
        const shares: [number, number][] = [];
        if (first.expected !== null && second.expected !== null) {
          shares.push([first.expected, second.expected]);
        }
        for (const other of [dues[first.index - 1], dues[second.index + 1]]) {
          if (other?.pairedAmount != null) shares.push([other.pairedAmount, other.pairedAmount]);
        }
        c.used = false;
        due.taken = false;
        if (double(first, second, shares, [c], tier)) {
          pending.splice(pending.indexOf(entry), 1);
          break;
        }
        c.used = true;
        due.taken = true;
      }
    }
    // One charge for two that is too large to be one installment: two open due dates in a row and a
    // charge near them that is two of what was paid either side.
    for (let i = 0; i + 1 < dues.length; i++) {
      const [first, second] = [dues[i]!, dues[i + 1]!];
      if (first.taken || second.taken) continue;
      const shares: [number, number][] = [];
      if (first.expected !== null && second.expected !== null) {
        shares.push([first.expected, second.expected]);
      }
      for (const other of [dues[i - 1], dues[i + 2]]) {
        if (other?.pairedAmount != null) shares.push([other.pairedAmount, other.pairedAmount]);
      }
      if (shares.length === 0) continue;
      const large = [
        ...near(pool, second.day, PAYEE_WINDOW_DAYS),
        ...near(pool, first.day, PAYEE_WINDOW_DAYS),
      ].filter((c) => !c.used && c.outflow && !installmentSized(c, first));
      double(first, second, shares, large, tier);
    }
    // Two charges for one: a pending charge and one left over near the same date, together one
    // installment around it.
    for (const entry of [...pending]) {
      const { due, c } = entry;
      const references = beside(due);
      const partner = near(pool, due.day, PAYEE_WINDOW_DAYS).find(
        (other) =>
          !other.used &&
          other.charge.type === 'expense' &&
          references.some((ref) => fits(roundToCent(c.amount + other.amount), ref, due.due_date, c))
      );
      if (!partner) continue;
      pending.splice(pending.indexOf(entry), 1);
      partner.used = true;
      due.pairedAmount = roundToCent(c.amount + partner.amount);
      ask(
        tier,
        'split',
        [
          linkOf(c, due.due_date, 'installment', c.amount),
          linkOf(partner, due.due_date, 'installment', partner.amount),
        ],
        { expected: due.expected }
      );
    }
    return pending;
  };

  // ── B: the loan's payee ──
  splitsAndDoubles(payee, 'B');
  for (const { due, c } of anotherAmount(
    candidates.filter((c) => c.identity !== 'none'),
    'B'
  )) {
    const link = linkOf(c, due.due_date, 'installment', c.amount);
    const extra = { expected: due.expected, due };
    if (c.charge.type === 'transfer') ask('C', 'transfer', [link], extra, `transfer:${c.key}`);
    else if (c.identity === 'partial') ask('C', 'payee', [link], extra, `payee:${c.key}`);
    else if (!accountFits(c)) ask('C', 'account', [link], extra, `account:${c.key}`);
    else ask('B', 'amount', [link], extra, `amount:${c.key}`);
  }

  // ── C: another text that fits the plan, asked once per text ──
  {
    const others = candidates.filter((c) => c.identity === 'none' && c.outflow);
    const pairs: { due: Due; c: Candidate; apart: number; off: number }[] = [];
    for (const due of open()) {
      if (due.expected === null) continue;
      for (const c of near(others, due.day, SCHEDULE_WINDOW_DAYS)) {
        if (c.used || !fits(c.amount, due.expected, due.due_date, c)) continue;
        pairs.push({
          due,
          c,
          apart: Math.abs(c.day - due.day),
          off: Math.abs(cents(c.amount) - cents(due.expected)),
        });
      }
    }
    pairs.sort((a, b) => a.apart - b.apart || a.off - b.off || a.c.id - b.c.id);
    const fitsOf = new Map<string, number>();
    for (const { due, c } of pairs) {
      if (due.taken || c.used) continue;
      due.taken = true;
      c.used = true;
      due.pairedAmount = c.amount;
      fitsOf.set(c.key, (fitsOf.get(c.key) ?? 0) + 1);
      ask(
        'C',
        'schedule-only',
        [linkOf(c, due.due_date, 'installment', c.amount)],
        {
          expected: due.expected,
          due,
        },
        `schedule-only:${c.key}`
      );
    }
    // A text that fits the plan three times or more is the loan's in other words: its splits,
    // doubles and other amounts are asked about too, with it.
    for (const [key, n] of fitsOf) {
      if (n < RUN_LENGTH || key === '') continue;
      const pool = others.filter((c) => c.key === key);
      splitsAndDoubles(pool, 'C');
      for (const { due, c } of anotherAmount(pool, 'C')) {
        ask(
          'C',
          'schedule-only',
          [linkOf(c, due.due_date, 'installment', c.amount)],
          {
            expected: due.expected,
            due,
          },
          `schedule-only:${key}`
        );
      }
    }
  }

  /**
   * The category's parts that repeat. For each open due date, every group of two or three of the
   * category's charges near it that comes within 10% of the plan or of what was paid either side.
   * The texts that repeat over the most months in a row win (RUN_LENGTH or more; a month already
   * paid does not break a run), then the next; where one due date has two groups of those texts, the
   * one whose days from the due date are the run's usual ones. A month beside a run whose parts
   * carry other texts is left to the category pass, which asks about its parts together.
   */
  const repeatingParts = (
    members: readonly Candidate[],
    commit: (due: Due, group: readonly Candidate[]) => void
  ) => {
    interface Group {
      parts: Candidate[];
      sig: string;
      off: number;
    }
    const groupsOf = new Map<Due, Group[]>();
    for (const due of open()) {
      const refs = beside(due);
      if (refs.length === 0) continue;
      // From PAYEE_WINDOW_DAYS before the due date to the day before the next one, and at least
      // PART_DAYS after it: a person's entries on the 5th and at the end of the month are one
      // month's, February's end in March included.
      const next = dues[due.index + 1];
      const last = Math.max(due.day + PART_DAYS, next ? next.day - 1 : 0);
      const from = due.day - PAYEE_WINDOW_DAYS;
      const options = near(members, (from + last) / 2, (last - from) / 2)
        .filter((c) => !c.used && c.day >= from && c.day <= last)
        .slice(0, 40);
      const list: Group[] = [];
      // In cents, whole numbers: a sum of cents needs no rounding.
      const refCents = refs.map(cents);
      const consider = (parts: Candidate[]) => {
        let sum = 0;
        for (const c of parts) sum += cents(c.amount);
        let off = Infinity;
        for (const ref of refCents) off = Math.min(off, Math.abs(sum - ref) / ref);
        if (off > 0.1) return;
        // Its parts in the order of their texts, then their days: the run's usual days line up.
        const sorted = [...parts].sort((a, b) => a.key.localeCompare(b.key) || a.day - b.day);
        // A part around the due date and one more than PAYEE_WINDOW_DAYS after it are two ways
        // of pairing the same texts: each is a run of its own.
        const sig = sorted
          .map((c) => (c.day - due.day > PAYEE_WINDOW_DAYS ? `${c.key} (late)` : c.key))
          .join(' + ');
        list.push({ parts: sorted, sig, off });
      };
      // Smallest first, so a sum past the largest reference ends its loop.
      const bySize = [...options].sort((a, b) => a.amount - b.amount || a.id - b.id);
      const most = Math.max(...refs) * 1.1;
      for (let i = 0; i < bySize.length; i++) {
        for (let j = i + 1; j < bySize.length; j++) {
          const two = bySize[i]!.amount + bySize[j]!.amount;
          if (two > most) break;
          consider([bySize[i]!, bySize[j]!]);
          for (let k = j + 1; k < bySize.length; k++) {
            if (two + bySize[k]!.amount > most) break;
            consider([bySize[i]!, bySize[j]!, bySize[k]!]);
          }
        }
      }
      if (list.length > 0) groupsOf.set(due, list);
    }
    const live = (due: Due, sig?: string) =>
      due.taken
        ? []
        : (groupsOf.get(due) ?? []).filter(
            (g) => (sig === undefined || g.sig === sig) && g.parts.every((c) => !c.used)
          );
    // The longest run of due dates in a row that have a group of `sig`; paid ones between are no gap.
    const longestRun = (sig: string): Due[] => {
      let best: Due[] = [];
      let run: Due[] = [];
      for (const due of dues) {
        if (live(due, sig).length > 0) run.push(due);
        else if (!due.taken) {
          if (run.length > best.length) best = run;
          run = [];
        }
      }
      return run.length > best.length ? run : best;
    };
    /** The groups a run of `sig` takes: on each due date, the one on the run's usual days. */
    const chosen = (sig: string, run: readonly Due[]): { due: Due; group: Group }[] => {
      // The run's usual days from the due date, part by part: the most common, the nearest on a tie.
      const usual = sig.split(' + ').map((_, at) => {
        const tally = new Map<number, number>();
        for (const due of run)
          for (const g of live(due, sig)) {
            const off = g.parts[at]!.day - due.day;
            tally.set(off, (tally.get(off) ?? 0) + 1);
          }
        let mode = 0;
        let most = -1;
        for (const [off, n] of tally) {
          if (n > most || (n === most && Math.abs(off) < Math.abs(mode))) [mode, most] = [off, n];
        }
        return mode;
      });
      const distance = (g: Group, due: Due) =>
        g.parts.reduce((n, c, at) => n + Math.abs(c.day - due.day - usual[at]!), 0);
      const picked: { due: Due; group: Group }[] = [];
      const taken = new Set<Candidate>();
      for (const due of run) {
        const group = live(due, sig)
          .filter((g) => g.parts.every((c) => !taken.has(c)))
          .sort((a, b) => distance(a, due) - distance(b, due) || a.off - b.off)[0];
        if (!group) continue;
        for (const c of group.parts) taken.add(c);
        picked.push({ due, group });
      }
      return picked;
    };
    for (;;) {
      const sigs = new Set<string>();
      for (const due of groupsOf.keys()) for (const g of live(due)) sigs.add(g.sig);
      // The run after which the most due months have all their parts: its own, and the other open
      // months that still find a whole group without its charges. On a tie, the nearer days.
      let pick: { picked: { due: Due; group: Group }[]; score: number; apart: number } | null =
        null;
      for (const sig of [...sigs].sort()) {
        const run = longestRun(sig);
        if (run.length < RUN_LENGTH) continue;
        const picked = chosen(sig, run);
        const inRun = new Set(picked.map((p) => p.due));
        const charges = new Set(picked.flatMap((p) => p.group.parts));
        let score = picked.length;
        for (const due of groupsOf.keys()) {
          if (inRun.has(due) || due.taken) continue;
          if (live(due).some((g) => g.parts.every((c) => !charges.has(c)))) score += 1;
        }
        let apart = 0;
        for (const { due, group } of picked)
          for (const c of group.parts) apart += Math.abs(c.day - due.day);
        if (pick === null || score > pick.score || (score === pick.score && apart < pick.apart)) {
          pick = { picked, score, apart };
        }
      }
      if (pick === null) break;
      for (const { due, group } of pick.picked) commit(due, group.parts);
    }
  };

  // ── C: two or three charges that together are one installment ──
  const inCategory = (c: Candidate) => category !== null && c.category === category;
  {
    const parts = candidates.filter((c) => c.identity === 'none' && c.outflow);
    const sumOf = (group: readonly Candidate[]) =>
      roundToCent(group.reduce((n, c) => n + c.amount, 0));
    const signature = (group: readonly Candidate[]) =>
      group
        .map((c) => c.key)
        .sort()
        .join(' + ');
    const commit = (due: Due, group: readonly Candidate[]) => {
      for (const c of group) c.used = true;
      due.taken = true;
      due.pairedAmount = sumOf(group);
      ask(
        'C',
        'sum',
        group.map((c) => linkOf(c, due.due_date, 'installment', c.amount)),
        { expected: due.expected, due },
        `sum:${signature(group)}`
      );
    };
    // To the cent of the plan, from any payee on one day, or from one payee or the category on
    // any days near the due date.
    const together = (group: readonly Candidate[]) =>
      group.every((c) => c.day === group[0]!.day) ||
      group.every((c) => c.key === group[0]!.key && c.key !== '') ||
      group.every(inCategory);
    for (const due of open()) {
      if (due.expected === null) continue;
      const target = cents(due.expected);
      const options = near(parts, due.day, PAYEE_WINDOW_DAYS).filter(
        (c) => !c.used && cents(c.amount) < target
      );
      let best: Candidate[] | null = null;
      const byCents = new Map<number, Candidate[]>();
      for (const c of options) {
        const list = byCents.get(cents(c.amount)) ?? [];
        list.push(c);
        byCents.set(cents(c.amount), list);
      }
      for (const a of options) {
        for (const b of byCents.get(target - cents(a.amount)) ?? []) {
          if (b.id <= a.id || !together([a, b])) continue;
          if (best === null || Math.abs(a.day - b.day) < Math.abs(best[0]!.day - best[1]!.day)) {
            best = [a, b];
          }
        }
      }
      if (best === null) {
        // Three parts: only among one day's charges, one payee's or the category's.
        const small = options.filter(inCategory).slice(0, 40);
        const days = new Map<number, Candidate[]>();
        for (const c of options) days.set(c.day, [...(days.get(c.day) ?? []), c]);
        for (const group of [
          small,
          ...[...days.values()].filter((d) => d.length >= 3 && d.length <= 12),
        ]) {
          for (let i = 0; i < group.length && best === null; i++) {
            for (let j = i + 1; j < group.length && best === null; j++) {
              for (let k = j + 1; k < group.length && best === null; k++) {
                const three = [group[i]!, group[j]!, group[k]!];
                if (
                  cents(three[0]!.amount) + cents(three[1]!.amount) + cents(three[2]!.amount) ===
                    target &&
                  together(three)
                )
                  best = three;
              }
            }
          }
          if (best !== null) break;
        }
      }
      if (best !== null) commit(due, best);
    }
    // The category's parts that repeat (repeatingParts): the texts that repeat over the most months
    // in a row decide, not the total closest to the plan.
    if (category !== null) repeatingParts(parts.filter(inCategory), commit);
  }

  // ── C: the linked payments' category near a due date ──
  if (category !== null) {
    const members = candidates.filter((c) => c.identity === 'none' && c.outflow && inCategory(c));
    const pairs: { due: Due; c: Candidate; apart: number }[] = [];
    for (const due of open()) {
      for (const c of near(members, due.day, PAYEE_WINDOW_DAYS)) {
        if (!c.used && installmentSized(c, due))
          pairs.push({ due, c, apart: Math.abs(c.day - due.day) });
      }
    }
    pairs.sort((a, b) => a.apart - b.apart || a.c.id - b.c.id);
    const within = (amount: number, refs: readonly number[]) =>
      refs.some((ref) => Math.abs(amount - ref) / ref <= 0.1);
    for (const { due, c } of pairs) {
      if (due.taken || c.used) continue;
      // Never one part alone: a charge short of the installment that another of the category near
      // the due date completes within 10% is asked about with it.
      const refs = beside(due);
      if (!within(c.amount, refs)) {
        let partner: { other: Candidate; off: number } | null = null;
        for (const other of near(members, due.day, PAYEE_WINDOW_DAYS)) {
          if (other === c || other.used) continue;
          const sum = cents(c.amount) + cents(other.amount);
          const off = Math.min(...refs.map((ref) => Math.abs(sum - cents(ref)) / cents(ref)));
          if (off <= 0.1 && (partner === null || off < partner.off)) partner = { other, off };
        }
        if (partner !== null) {
          const group = [c, partner.other].sort((a, b) => a.key.localeCompare(b.key));
          for (const part of group) part.used = true;
          due.taken = true;
          due.pairedAmount = roundToCent(c.amount + partner.other.amount);
          ask(
            'C',
            'sum',
            group.map((part) => linkOf(part, due.due_date, 'installment', part.amount)),
            { expected: due.expected, due },
            `sum:${group.map((part) => part.key).join(' + ')}`
          );
          continue;
        }
      }
      due.taken = true;
      c.used = true;
      due.pairedAmount = c.amount;
      ask(
        'C',
        'category',
        [linkOf(c, due.due_date, 'installment', c.amount)],
        {
          expected: due.expected,
          due,
        },
        `category:${c.key}`
      );
    }
  }

  // ── D: what is left of the loan's payee ──
  for (const c of candidates) {
    if (c.used || c.identity === 'none') continue;
    if (c.inflow) {
      if (c.amount >= Number(loan.principal) * 0.5) {
        c.used = true;
        ask('D', 'role', [linkOf(c, c.date, 'payout', c.amount)], { add_to_plan: true });
      }
      continue;
    }
    if (!c.outflow) continue;
    // The open due date it most likely pays: the nearest before it, up to two months back (a late
    // payment), else the nearest after it within the payee's window. Never one that is paid.
    let pays: Due | null = null;
    for (const due of dues) {
      if (due.taken) continue;
      const late = c.day - due.day;
      if (late >= 0 && late <= LATE_DAYS && (pays === null || due.day > pays.day)) pays = due;
    }
    if (pays === null) {
      for (const due of dues) {
        const early = due.day - c.day;
        if (
          !due.taken &&
          early > 0 &&
          early <= PAYEE_WINDOW_DAYS &&
          (pays === null || due.day < pays.day)
        ) {
          pays = due;
        }
      }
    }
    let nearest: Due | null = null;
    for (const due of dues) {
      if (nearest === null || Math.abs(due.day - c.day) < Math.abs(nearest.day - c.day))
        nearest = due;
    }
    const installment = nearest ? reference(nearest) : null;
    if (installment === null) continue;
    // An extra payment or a fee the plan does not have: of the payee's full words, or of a
    // distinctive one from the loan's start on (another loan at the same bank paid before it).
    const oneOff = c.identity === 'full' || (loanStartDay !== null && c.day >= loanStartDay);
    if (c.amount > installment * 1.5) {
      if (!oneOff) continue;
      c.used = true;
      ask('D', 'role', [linkOf(c, c.date, 'extra', c.amount)], { add_to_plan: true });
    } else if (c.amount < installment * 0.25) {
      if (!oneOff) continue;
      c.used = true;
      ask('D', 'role', [linkOf(c, c.date, 'fee', c.amount)], { add_to_plan: true });
    } else if (pays !== null) {
      c.used = true;
      pays.taken = true;
      ask('B', 'unplaced', [linkOf(c, pays.due_date, 'installment', c.amount)], {
        expected: pays.expected,
      });
    }
  }

  // ── One question per group: due dates in a row of one kind and one text ──
  found.sort((a, b) => a.due_date.localeCompare(b.due_date) || a.transaction_id - b.transaction_id);
  const foundDue = new Set(found.map((link) => link.due_date));
  const askedDue = new Set<string>();
  for (const entry of entries) {
    for (const link of entry.links) {
      if (
        link.role === 'installment' &&
        byDate.has(link.due_date) &&
        !linkedDue.has(link.due_date) &&
        !foundDue.has(link.due_date)
      ) {
        askedDue.add(link.due_date);
      }
    }
  }
  const missing = new Set(
    dues
      .filter(
        (due) =>
          !linkedDue.has(due.due_date) && !foundDue.has(due.due_date) && !askedDue.has(due.due_date)
      )
      .map((due) => due.index)
  );
  const questions: MatchQuestion[] = [];
  const grouped = new Map<string, Entry[]>();
  for (const entry of entries) {
    if (entry.group === null || entry.due === null) questions.push(questionOf([entry]));
    else grouped.set(entry.group, [...(grouped.get(entry.group) ?? []), entry]);
  }
  for (const list of grouped.values()) {
    list.sort((a, b) => a.due!.index - b.due!.index);
    let run: Entry[] = [];
    for (const entry of list) {
      const last = run[run.length - 1];
      // A due date nothing pays between two of them ends the run.
      let gap = false;
      if (last)
        for (let i = last.due!.index + 1; i < entry.due!.index; i++) if (missing.has(i)) gap = true;
      if (last && gap) {
        questions.push(questionOf(run));
        run = [];
      }
      run.push(entry);
    }
    if (run.length > 0) questions.push(questionOf(run));
  }
  questions.sort((a, b) => a.from.localeCompare(b.from) || a.key.localeCompare(b.key));
  const notFound = dues.filter((due) => missing.has(due.index)).map((due) => due.due_date);

  return {
    loan_id: loan.id,
    today,
    due: dues.map(({ due_date, month, expected: amount, before_history }) => ({
      due_date,
      month,
      expected: amount,
      before_history,
    })),
    linked: linked.sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id),
    found,
    questions,
    not_found: notFound,
    counts: {
      due: dues.length,
      linked: linkedDue.size,
      found: foundDue.size,
      asked: askedDue.size,
      not_found: notFound.length,
    },
  };
}
