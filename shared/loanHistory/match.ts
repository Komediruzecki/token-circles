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
 *      charge at another amount, with a second one only where that makes an installment the first
 *      is not. A transfer, another account or only part of the payee's words are asked as tier C,
 *      and so is a charge with one of another text that is the month's other part (below).
 *      More than 1.5 times or under a quarter of an installment is none, and nor is a charge in one
 *      everyday word of the payee's and something else ("Stan namjestaj"), unless it is within a
 *      tenth of an installment.
 *   C  another text that fits the plan within SCHEDULE_WINDOW_DAYS: asked once per text, so a
 *      sheet kept before the bank import is one question ("31 payments to Rata za auto"). A text
 *      that fits in RUN_LENGTH months or more is asked about at its other amounts, splits and
 *      doubles too. One that comes near fewer due dates is asked about only when it is the
 *      installment to the cent, or when no more than RUN_LENGTH are unpaid: over years of entries,
 *      something is always within 1% by chance. A charge in words of the payee's that many payees
 *      share (identity.ts sharesWords) fits from a tenth off the plan, or off what a linked
 *      payment paid, and within PAYEE_WINDOW_DAYS.
 *   C  two or three charges that are one installment together, all months weighed at once
 *      (pairing.ts): the category's within CATEGORY_PARTS_SHARE of the plan or of what was paid
 *      either side, then each text's own to the cent. Then, a month at a time, what is left to
 *      the cent of the plan of one day, one text, the category or texts that linked payments have
 *      or, for two, one payee's where one says a loan's word. In texts that linked payments have,
 *      two can also make what a month linked in parts came to.
 *   C  the category four in five of three or more linked payments share (not a catch-all), near
 *      a due date; a charge short of an installment that another of the category completes within
 *      10% is asked about with it, never alone.
 *   D  what is left of the payee: much more than an installment is an extra payment, much less a
 *      fee, where its words name the loan (identity.ts namingOf; only part of the payee's words, only
 *      from the loan's start on) and the charges in the same words are few enough (leftOver.ts);
 *      money in is a payout. Each asks "Add it to the plan?". The rest is offered for the nearest
 *      unpaid due date before it, up to LATE_DAYS back (a late payment), else after it.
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
import { LOAN_WORDS, matchesPayeePattern, payeeKey, payeeText } from '../payeeText';
import { areManyPayees, payeeWordStats, sampleAcross } from '../payeeWords';
import { bankTextOf, learnIdentity, marksOf } from './identity';
import { mayBeTheLoans } from './leftOver';
import { partsByMonth } from './pairing';
import type { InsurancePolicy, LoanCostFee } from '../loanCosts';
import type { LoanInput } from '../loanSchedule';
import type { Identity } from './identity';
import type { LeftOver } from './leftOver';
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
/**
 * How far the category's parts of one installment, or a payment in words many payees share, can be
 * from the plan: a sheet a little under.
 */
export const CATEGORY_PARTS_SHARE = 0.1;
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
  loanPayments: readonly (Pick<
    LoanPaymentRecord,
    'id' | 'transaction_id' | 'due_date' | 'role' | 'amount' | 'run_id'
  > & { created_at?: string | null })[];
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
  /** It goes by words of the payee's that many payees share (identity.ts sharesWords). */
  shared: boolean;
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
      category_id: candidate.charge.category_id ?? null,
    },
  };
}

/**
 * Whether a charge is at the plan's installment for a due date within PAYEE_WINDOW_DAYS of it, by
 * id: for a loan with no bill, three of them in a lone linked payment's words show it is the bank's
 * text (identity.ts).
 */
function fitsPlanOf(
  charges: readonly HistoryCharge[],
  rows: readonly { date: string; payment: number }[],
  bank: boolean
): (id: number) => boolean {
  const rowDays = rows.map((row) => dayNumber(row.date));
  const byId = new Map(charges.map((charge) => [charge.id, charge]));
  return (id) => {
    const charge = byId.get(id);
    if (!charge || typeof charge.date !== 'string') return false;
    const day = dayNumber(charge.date.slice(0, 10));
    const kuna = String(charge.currency ?? '').toUpperCase() === 'HRK';
    const amount = chargeAmountOf(charge, kuna);
    return rows.some(
      (row, at) =>
        Math.abs(rowDays[at]! - day) <= PAYEE_WINDOW_DAYS &&
        amountFits(amount, row.payment, row.date, { bank, kuna })
    );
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
  const chargeById = new Map(input.charges.map((charge) => [charge.id, charge]));
  // What the rows say about words that name nobody: the holder's own name, on every row of a sheet.
  const rowWords = payeeWordStats(sampleAcross(input.charges));
  const identity = learnIdentity(
    seeds,
    marksById,
    input.payeePattern,
    fitsPlanOf(input.charges, rows, bank),
    {
      holderWords: rowWords.holderWords,
      manyPayees: (ids) => areManyPayees(ids.map((id) => chargeById.get(id)!)),
      foundBy: (pattern) =>
        new Set(
          input.charges
            .filter((charge) => matchesPayeePattern(pattern, charge))
            .map((charge) => charge.id)
        ),
      monthOf: (id) => String(chargeById.get(id)?.date ?? '').slice(0, 7),
    }
  );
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
  // The text a charge's payee goes by, for asking once per text. The account holder's own name only
  // where a row says nothing else: a sheet that writes it on every row would be one text, and any
  // row near the installment by chance would vouch for the next.
  const keys = new Map<string, string>();
  const nameOnly = new Set<string>();
  const keyOfText = (text: string): string => {
    let key = keys.get(text);
    if (key === undefined) {
      key = payeeKey(text) || text.trim().toLowerCase();
      keys.set(text, key);
    }
    return key;
  };
  const keyOf = (charge: HistoryCharge): string => {
    const named = payeeText(charge, rowWords);
    const key = keyOfText(named || payeeText(charge));
    if (named === '') nameOnly.add(key);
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
    const known = identityOf(charge);
    candidates.push({
      charge,
      id: charge.id,
      date,
      day,
      amount,
      kuna,
      identity: known,
      shared: identity.sharesWords(charge, marksById.get(charge.id) ?? new Set()),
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

  // A linked transaction answers as it stands: its own amount and date, read now, so an edit since
  // shows. A share of one charge for two installments keeps the share that was linked.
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
        category_id: charge.category_id ?? null,
      },
    };
  };
  // What was paid for each month linked so far, together and part by part, each with its text: a
  // charge that pays two months counts in both with its share.
  const paidFor = new Map<string, { amount: number; parts: { key: string; amount: number }[] }>();
  for (const [date, row] of [
    ...input.loanPayments
      .filter((row) => row.role === 'installment')
      .map((row) => [row.due_date, row] as const),
    ...input.billPayments.map((row) => [row.occurrence, row] as const),
  ]) {
    const charge = chargeById.get(Number(row.transaction_id));
    if (!charge) continue;
    const paid = paidFor.get(date) ?? { amount: 0, parts: [] };
    const { amount } = live(charge.id, Number(row.amount));
    paidFor.set(date, {
      amount: roundToCent(paid.amount + amount),
      parts: [...paid.parts, { key: keyOf(charge), amount }],
    });
  }

  // Within a tenth of the plan's installment or of what was paid for one.
  const paidAmounts = [...new Set([...paidFor.values()].map((paid) => paid.amount))];
  const withinATenth = (amount: number, ref: number | null) =>
    ref !== null && Math.abs(amount - ref) <= ref * CATEGORY_PARTS_SHARE;
  const about = (amount: number, plans: readonly (number | null)[]) =>
    [...plans, ...paidAmounts].some((ref) => withinATenth(amount, ref));
  // One everyday word of the payee's beside something else ("Stan namjestaj") says little: such a
  // charge is an installment only at about its amount.
  const saysLittle = (c: Candidate) =>
    c.identity === 'full' &&
    identity.namingOf(c.charge, marksById.get(c.id) ?? new Set<string>()) === null;

  // ── The installments due so far ──
  const planDue = rows.filter((row) => row.date <= today);
  const payee = candidates.filter((c) => c.identity === 'full' && c.outflow);
  const dueList: DueInstallment[] = planDue.map((row) => ({
    due_date: row.date,
    month: row.month,
    expected: row.payment,
    before_history: false,
  }));
  const plans = [...new Set(rows.map((row) => row.payment))];
  const paying = payee.filter((c) => about(c.amount, plans) || !saysLittle(c));
  if (loanDay >= 1 && loanDay <= 31 && paying.length > 0) {
    const first = rows[0]?.date ?? String(loan.start_date).slice(0, 10);
    const earliest = paying[0]!.day;
    for (let k = 1; k <= 1200 && payoutDay === null; k++) {
      const date = addCalendarMonths(first, -k, loanDay);
      if (date === '' || dayNumber(date) + PAYEE_WINDOW_DAYS < earliest) break;
      if (date <= today)
        dueList.unshift({ due_date: date, month: null, expected: null, before_history: false });
    }
    const last = rows[rows.length - 1]?.date;
    const latest = paying[paying.length - 1]!.day;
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
      created_at: row.created_at ?? null,
      add_to_plan: false,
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
      created_at: null,
      add_to_plan: false,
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
  // The plan's own extra payments and fees, by day: a linked one the plan does not have on its day
  // is offered "Add to the plan" in the review, as its question was, until the plan has it.
  const planDays: Record<'extra' | 'fee', number[]> = { extra: [], fee: [] };
  for (const extra of loan.prepayments ?? []) {
    const row = rows.find((r) => r.month === Number(extra.month));
    const date = isDay(extra.paid_on) ? extra.paid_on : row?.date;
    if (isDay(date)) planDays.extra.push(dayNumber(date.slice(0, 10)));
    addExpected('extra', date, extra.amount);
  }
  for (const fee of loan.fees ?? []) {
    if (isDay(fee.date)) planDays.fee.push(dayNumber(fee.date.slice(0, 10)));
    addExpected('fee', fee.date, fee.amount);
  }
  for (const row of linked) {
    if (row.source !== 'loan' || (row.role !== 'extra' && row.role !== 'fee')) continue;
    const day = dayNumber(row.due_date);
    row.add_to_plan = !planDays[row.role].some((d) => Math.abs(d - day) <= PAYEE_WINDOW_DAYS);
  }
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
  const installmentSized = (amount: number, due: Due): boolean => {
    const ref = reference(due);
    return ref === null || (amount <= ref * 1.5 && amount >= ref * 0.25);
  };

  // ── The parts of one month ──
  const inCategory = (c: Candidate) => category !== null && c.category === category;
  const linkedParts = [...paidFor.values()].flatMap((paid) => paid.parts);
  const linkedKeys = new Set(linkedParts.map((part) => part.key));
  const inLinkedTexts = (group: readonly Candidate[]) => group.every((c) => linkedKeys.has(c.key));
  // Charges near one due date go together when they are of one day, in one text, in the category, or
  // all in texts that linked payments have.
  const together = (group: readonly Candidate[]) =>
    group.every((c) => c.day === group[0]!.day) ||
    group.every((c) => c.key === group[0]!.key) ||
    group.every(inCategory) ||
    inLinkedTexts(group);
  // Two in one payee's name, the holder's own too, go together when one says a loan's word ("Rata
  // kredita") and neither is about the plan's installment by itself.
  const saysALoansWord = (c: Candidate) =>
    [...(marksById.get(c.id) ?? [])].some((mark) => LOAN_WORDS.has(mark));
  const inOneName = (due: Due, a: Candidate, b: Candidate) =>
    (saysALoansWord(a) || saysALoansWord(b)) &&
    keyOfText(payeeText(a.charge)) === keyOfText(payeeText(b.charge)) &&
    !withinATenth(a.amount, due.expected) &&
    !withinATenth(b.amount, due.expected);
  const linkedAmounts = new Set(linkedParts.map((part) => cents(part.amount)));
  const sumsInParts = new Set(
    [...paidFor.values()].filter((paid) => paid.parts.length > 1).map((paid) => cents(paid.amount))
  );
  /** Whether `a` and `b` are the parts of the month `due`. */
  const areParts = (due: Due, a: Candidate, b: Candidate) => {
    const sum = cents(a.amount) + cents(b.amount);
    // The plan's installment to the cent.
    if (due.expected !== null && sum === cents(due.expected))
      return together([a, b]) || inOneName(due, a, b);
    // What a month linked in parts came to, in linked payments' texts. Of rows in nothing but the
    // holder's name many come to a round sum: those are of one day, or at an amount that is linked.
    return (
      sumsInParts.has(sum) &&
      installmentSized(sum / 100, due) &&
      inLinkedTexts([a, b]) &&
      (a.day === b.day ||
        linkedAmounts.has(cents(a.amount)) ||
        ![a, b].every((c) => nameOnly.has(c.key)))
    );
  };
  /**
   * The parts of the month `due`, one of `first` and one of `second`: two in linked payments' texts
   * before any others, and of those the two nearest each other.
   */
  const partsOf = (due: Due, first: readonly Candidate[], second: readonly Candidate[]) => {
    const seconds = near(second, due.day, PAYEE_WINDOW_DAYS);
    let best: { parts: [Candidate, Candidate]; rank: number } | null = null;
    for (const a of near(first, due.day, PAYEE_WINDOW_DAYS)) {
      if (a.used) continue;
      for (const b of seconds) {
        if (b === a || b.used || !areParts(due, a, b)) continue;
        const apart = Math.abs(a.day - b.day);
        const rank = inLinkedTexts([a, b]) ? apart : apart + 2 * PAYEE_WINDOW_DAYS + 1;
        if (best === null || rank < best.rank) best = { parts: [a, b], rank };
      }
    }
    return best?.parts ?? null;
  };
  const signature = (group: readonly Candidate[]) =>
    group
      .map((c) => c.key)
      .sort()
      .join(' + ');
  const askTogether = (due: Due, group: readonly Candidate[]) => {
    for (const c of group) c.used = true;
    due.taken = true;
    due.pairedAmount = roundToCent(group.reduce((n, c) => n + c.amount, 0));
    ask(
      'C',
      'sum',
      group.map((c) => linkOf(c, due.due_date, 'installment', c.amount)),
      { expected: due.expected, due },
      `sum:${signature(group)}`
    );
  };
  const others = candidates.filter((c) => c.identity === 'none' && c.outflow);
  /**
   * The open months with a part in `first` and the other in `second`, the rows without identity:
   * both are asked about together, before a step below takes one of them alone.
   */
  const askAboutParts = (first: readonly Candidate[], second: readonly Candidate[] = others) => {
    for (const due of open()) {
      const parts = partsOf(due, first, second);
      if (parts !== null) askTogether(due, parts);
    }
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
        if (c.used || !c.outflow || !installmentSized(c.amount, due)) continue;
        if (!about(c.amount, [due.expected]) && saysLittle(c)) continue;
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
      ].filter((c) => !c.used && c.outflow && !installmentSized(c.amount, first));
      double(first, second, shares, large, tier);
    }
    // Two charges for one: a pending charge and one left over near the same date, together one
    // installment around it.
    for (const entry of [...pending]) {
      const { due, c } = entry;
      // Only for an amount it does not have already: a fee of the bank's beside it is not its part.
      const references = beside(due).filter((ref) => !fits(c.amount, ref, due.due_date, c));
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
  const inPayeesWords = candidates.filter((c) => c.identity !== 'none' && c.outflow);
  askAboutParts(inPayeesWords);
  splitsAndDoubles(payee, 'B');
  // Both in the payee's words, where the splits don't look: a transfer, or only part of the words.
  askAboutParts(inPayeesWords, inPayeesWords);
  for (const { due, c } of anotherAmount(inPayeesWords, 'B')) {
    const link = linkOf(c, due.due_date, 'installment', c.amount);
    const extra = { expected: due.expected, due };
    if (c.charge.type === 'transfer') ask('C', 'transfer', [link], extra, `transfer:${c.key}`);
    else if (c.identity === 'partial') ask('C', 'payee', [link], extra, `payee:${c.key}`);
    else if (!accountFits(c)) ask('C', 'account', [link], extra, `account:${c.key}`);
    else ask('B', 'amount', [link], extra, `amount:${c.key}`);
  }

  // ── C: another text that fits the plan, asked once per text ──
  {
    // One of a month's two parts: they are asked about below, never one of them alone.
    const isPart = (c: Candidate, due: Due) => partsOf(due, [c], others) !== null;
    const unpaid = open();
    const close: { due: Due; c: Candidate; exact: boolean; apart: number; off: number }[] = [];
    const duesOf = new Map<string, Set<Due>>();
    for (const due of unpaid) {
      if (due.expected === null) continue;
      // In words of the payee's that many payees share, the payee's days count, and about the
      // installment is near enough.
      for (const c of near(others, due.day, PAYEE_WINDOW_DAYS)) {
        const apart = Math.abs(c.day - due.day);
        if (c.used || (apart > SCHEDULE_WINDOW_DAYS && !c.shared)) continue;
        const exact = fits(c.amount, due.expected, due.due_date, c);
        if (!exact && !(c.shared && about(c.amount, [due.expected]) && !isPart(c, due))) continue;
        close.push({
          due,
          c,
          exact,
          apart,
          off: Math.abs(cents(c.amount) - cents(due.expected)),
        });
        if (c.key !== '') duesOf.set(c.key, (duesOf.get(c.key) ?? new Set()).add(due));
      }
    }
    const pairs = close.filter(
      ({ due, c }) =>
        unpaid.length <= RUN_LENGTH ||
        (duesOf.get(c.key)?.size ?? 0) >= RUN_LENGTH ||
        beside(due).some((paid) => cents(paid) === cents(c.amount))
    );
    pairs.sort(
      (a, b) =>
        Number(b.exact) - Number(a.exact) || a.apart - b.apart || a.off - b.off || a.c.id - b.c.id
    );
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
    // doubles and other amounts are asked about too, with it. Not other amounts of the holder's own
    // name, or of words many payees share: any of their rows would do.
    for (const [key, n] of fitsOf) {
      if (n < RUN_LENGTH || key === '') continue;
      const pool = others.filter((c) => c.key === key);
      askAboutParts(pool);
      splitsAndDoubles(pool, 'C');
      if (nameOnly.has(key)) continue;
      const own = pool.filter((c) => !c.shared);
      for (const { due, c } of anotherAmount(own, 'C')) {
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
   * The parts of `members` that pay each open due date, all months weighed together (pairing.ts),
   * each sum within `tolerance` of the plan or of what was paid either side.
   */
  const partsOfMonths = (
    members: readonly Candidate[],
    tolerance: number,
    commit: (due: Due, group: readonly Candidate[]) => void
  ) => {
    const partDues = open()
      .map((due) => ({
        due,
        index: due.index,
        day: due.day,
        nextDay: dues[due.index + 1]?.day ?? null,
        references: beside(due),
      }))
      .filter((due) => due.references.length > 0);
    const free = members.filter((c) => !c.used);
    for (const { due: month, parts } of partsByMonth(partDues, free, tolerance, RUN_LENGTH)) {
      // Each part is one month's (pairing.ts); this keeps it so whatever the search did.
      if (parts.some((c) => c.used)) continue;
      commit(
        month.due,
        [...parts].sort((a, b) => a.key.localeCompare(b.key) || a.day - b.day)
      );
    }
  };

  // ── C: two or three charges that together are one installment ──
  {
    // The category's parts within 10% of the plan (a sheet a little under it), then each text's own
    // parts to the cent: two entries a month that only their text ties together. A text needs two
    // entries a month for RUN_LENGTH months to be looked at.
    if (category !== null)
      partsOfMonths(others.filter(inCategory), CATEGORY_PARTS_SHARE, askTogether);
    const byText = new Map<string, Candidate[]>();
    for (const c of others)
      if (!c.used && c.key !== '') byText.set(c.key, [...(byText.get(c.key) ?? []), c]);
    for (const list of byText.values())
      if (list.length >= 2 * RUN_LENGTH) partsOfMonths(list, 0, askTogether);
    // Two that are a month's parts, else three that go together and make the plan's to the cent.
    for (const due of open()) {
      let best: Candidate[] | null = partsOf(due, others, others);
      if (best === null && due.expected !== null) {
        const target = cents(due.expected);
        const options = near(others, due.day, PAYEE_WINDOW_DAYS).filter(
          (c) => !c.used && cents(c.amount) < target
        );
        // Three parts: only among one day's charges, one text's, the category's or linked texts'.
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
      if (best !== null) askTogether(due, best);
    }
  }

  // ── C: the linked payments' category near a due date ──
  if (category !== null) {
    const members = candidates.filter((c) => c.identity === 'none' && c.outflow && inCategory(c));
    const pairs: { due: Due; c: Candidate; apart: number }[] = [];
    for (const due of open()) {
      for (const c of near(members, due.day, PAYEE_WINDOW_DAYS)) {
        if (!c.used && installmentSized(c.amount, due))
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
  const left: (LeftOver & { c: Candidate; role: 'extra' | 'fee' })[] = [];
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
    if (c.amount > installment * 1.5 || c.amount < installment * 0.25) {
      // An extra payment or a fee the plan does not have. In only some of the payee's words it is
      // one from the loan's start on: another loan at the same bank paid before it.
      if (c.identity === 'partial' && !(loanStartDay !== null && c.day >= loanStartDay)) continue;
      const naming = identity.namingOf(c.charge, marksById.get(c.id) ?? new Set<string>());
      if (naming === null) continue;
      const extra = naming.by === 'extra' || c.amount > installment;
      left.push({ c, charge: c.charge, naming, role: extra ? 'extra' : 'fee' });
    } else if (pays !== null) {
      if (!about(c.amount, [pays.expected]) && saysLittle(c)) continue;
      c.used = true;
      pays.taken = true;
      ask('B', 'unplaced', [linkOf(c, pays.due_date, 'installment', c.amount)], {
        expected: pays.expected,
      });
    }
  }
  const oneOffs = mayBeTheLoans(left, dues.length);
  for (const { c, role } of left) {
    if (!oneOffs.has(c.id)) continue;
    c.used = true;
    ask('D', 'role', [linkOf(c, c.date, role, c.amount)], { add_to_plan: true });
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
