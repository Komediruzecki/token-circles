/**
 * Which of a profile's transactions paid a loan, as one proposal to review (audit 6.0.1, section 6,
 * approved). Payee first, the plan second: the plan can be wrong in every way a person enters a
 * loan (only today's rate, only the first, from today's balance), and the bank's text is what
 * stays. Pure: both runtimes read the rows, call proposeLoanHistory and answer what it returns.
 * Nothing is written to propose; linking is the person's press (POST /api/loans/:id/payments).
 *
 * The installments due so far are the plan's due dates up to today, and, where charges of the
 * loan's payee go back before the plan's first date or on after its last, the months on the
 * loan's day that they reach: a loan entered from today's balance still has its history.
 *
 * In this order, each charge and each due date taken once (best one-to-one pairs first):
 *   A  full identity, the plan's amount, within PAYEE_WINDOW_DAYS of the due date, an expense, on
 *      the linked payments' account: found, ticked.
 *   D  the payee and an amount the plan has for an extra payment, a fee, the interim interest, an
 *      insurance premium or the payout: offered in that role.
 *   B  two charges of the payee that add up to one installment, then one charge for two in a row.
 *   B  the payee near a due date at another amount: three or more in a row at one amount are one
 *      question ("12 payments of 348.47"), fewer are asked one by one. A transfer, another account
 *      or only part of the payee's words are asked as tier C.
 *   C  the plan's amount within SCHEDULE_WINDOW_DAYS from another payee that is not a payee of its
 *      own every month (a rent of a similar amount): asked, never ticked.
 *   D  what is left of the payee: much more than an installment is an extra payment, much less a
 *      fee, money in a payout, each with "Add it to the plan?"; the rest is asked as a payment near
 *      its nearest due date.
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
/** Installments in a row at one amount that are asked as one question. */
export const RUN_LENGTH = 3;
/** The months a payee of its own pays in before its charges are no longer offered for the plan. */
export const OWN_PAYEE_MONTHS = 3;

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
  outflow: boolean;
  inflow: boolean;
  used: boolean;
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
  const marksById = new Map<number, ReadonlySet<string>>();
  const marksMemo = new Map<string, ReadonlySet<string>>();
  for (const charge of input.charges) marksById.set(charge.id, marksOf(charge, marksMemo));
  const seeds = input.charges.filter((charge) => linkedIds.has(charge.id));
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
  const candidates: Candidate[] = [];
  for (const charge of input.charges) {
    if (linkedIds.has(charge.id) || decided.has(charge.id) || typeof charge.date !== 'string')
      continue;
    const date = charge.date.slice(0, 10);
    const day = dayNumber(date);
    if (Number.isNaN(day)) continue;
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
    for (let k = 1; k <= 1200; k++) {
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
      amount: Number(row.amount),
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
      amount: Number(payment.amount),
      run_id: null,
    });
  }
  const linkedDue = new Set(dues.filter((due) => due.taken).map((due) => due.due_date));

  const found: ProposedLink[] = [];
  const questions: MatchQuestion[] = [];
  const ask = (
    tier: MatchQuestion['tier'],
    kind: QuestionKind,
    links: ProposedLink[],
    extra: Partial<Pick<MatchQuestion, 'amount' | 'expected' | 'add_to_plan'>> = {}
  ) => {
    const dates = links.map((link) => link.due_date).sort();
    questions.push({
      key: `${kind}:${dates[0]}:${links.map((link) => link.transaction_id).join('-')}`,
      tier,
      kind,
      links,
      amount: extra.amount ?? null,
      expected: extra.expected ?? null,
      from: dates[0]!,
      to: dates[dates.length - 1]!,
      add_to_plan: extra.add_to_plan ?? false,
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
    const taken = new Set<Expected>();
    for (const { item, c } of pairs) {
      if (taken.has(item) || c.used) continue;
      taken.add(item);
      c.used = true;
      ask('D', 'role', [linkOf(c, item.date, item.role, c.amount)], {
        amount: c.amount,
        expected: item.amount,
      });
    }
  }

  // ── B: two charges for one installment, then one charge for two ──
  const split = (due: Due, references: readonly number[]): boolean => {
    const options = near(payee, due.day, PAYEE_WINDOW_DAYS).filter(
      (c) => !c.used && c.charge.type === 'expense'
    );
    let best: [Candidate, Candidate, number] | null = null;
    for (let i = 0; i < options.length; i++) {
      for (let j = i + 1; j < options.length; j++) {
        const [a, b] = [options[i]!, options[j]!];
        const sum = roundToCent(a.amount + b.amount);
        if (!references.some((reference) => fits(sum, reference, due.due_date, a))) continue;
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
      'B',
      'split',
      [
        linkOf(a, due.due_date, 'installment', a.amount),
        linkOf(b, due.due_date, 'installment', b.amount),
      ],
      {
        amount: due.pairedAmount,
        expected: due.expected,
      }
    );
    return true;
  };
  for (const due of open()) if (due.expected !== null) split(due, [due.expected]);

  const double = (
    first: Due,
    second: Due,
    shares: readonly [number, number][],
    from: readonly Candidate[]
  ) => {
    for (const c of from) {
      if (c.used || c.charge.type !== 'expense') continue;
      const share = shares.find(([a, b]) => fits(c.amount, roundToCent(a + b), second.due_date, c));
      if (!share) continue;
      c.used = true;
      first.taken = second.taken = true;
      first.pairedAmount = second.pairedAmount = c.amount;
      ask(
        'B',
        'double',
        [
          linkOf(c, first.due_date, 'installment', share[0]),
          linkOf(c, second.due_date, 'installment', roundToCent(c.amount - share[0])),
        ],
        { amount: c.amount, expected: roundToCent(share[0] + share[1]) }
      );
      return true;
    }
    return false;
  };
  for (let i = 0; i + 1 < dues.length; i++) {
    const [first, second] = [dues[i]!, dues[i + 1]!];
    if (first.taken || second.taken || first.expected === null || second.expected === null)
      continue;
    const nearBoth = [
      ...near(payee, second.day, PAYEE_WINDOW_DAYS),
      ...near(payee, first.day, PAYEE_WINDOW_DAYS),
    ];
    double(first, second, [[first.expected, second.expected]], nearBoth);
  }

  // ── B: the payee near a due date at another amount ──
  const pending: { due: Due; c: Candidate }[] = [];
  {
    const withPayee = candidates.filter((c) => c.identity !== 'none' && c.outflow);
    const pairs: { due: Due; c: Candidate; rank: number; apart: number; off: number }[] = [];
    for (const due of open()) {
      for (const c of near(withPayee, due.day, PAYEE_WINDOW_DAYS)) {
        if (c.used) continue;
        const rank = (c.identity === 'full' ? 0 : 2) + (c.charge.type === 'expense' ? 0 : 1);
        const off = due.expected === null ? 0 : Math.abs(cents(c.amount) - cents(due.expected));
        pairs.push({ due, c, rank, apart: Math.abs(c.day - due.day), off });
      }
    }
    pairs.sort((a, b) => a.rank - b.rank || a.apart - b.apart || a.off - b.off || a.c.id - b.c.id);
    for (const { due, c } of pairs) {
      if (due.taken || c.used) continue;
      due.taken = true;
      c.used = true;
      due.pairedAmount = c.amount;
      const link = linkOf(c, due.due_date, 'installment', c.amount);
      if (c.charge.type === 'transfer')
        ask('C', 'transfer', [link], { amount: c.amount, expected: due.expected });
      else if (c.identity === 'partial')
        ask('C', 'payee', [link], { amount: c.amount, expected: due.expected });
      else if (!accountFits(c))
        ask('C', 'account', [link], { amount: c.amount, expected: due.expected });
      else pending.push({ due, c });
    }
  }

  // What the payee paid on the due dates either side: where the plan is wrong, that is what an
  // installment was then.
  const beside = (due: Due): number[] => {
    const amounts: number[] = [];
    if (due.expected !== null) amounts.push(due.expected);
    for (const other of [dues[due.index - 1], dues[due.index + 1]]) {
      if (other?.pairedAmount != null) amounts.push(other.pairedAmount);
    }
    return amounts;
  };
  // One charge for two: a pending charge on one of two due dates in a row, the other unpaid, that
  // is two installments of the plan, or of what was paid either side.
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
      if (double(first, second, shares, [c])) {
        pending.splice(pending.indexOf(entry), 1);
        break;
      }
      c.used = true;
      due.taken = true;
    }
  }
  // Two charges for one: a pending charge and a charge of the payee near the same date that is left
  // over, together one installment around it.
  for (const entry of [...pending]) {
    const { due, c } = entry;
    const references = beside(due);
    const partners = near(payee, due.day, PAYEE_WINDOW_DAYS).filter(
      (other) => !other.used && other.charge.type === 'expense'
    );
    const partner = partners.find((other) =>
      references.some((reference) =>
        fits(roundToCent(c.amount + other.amount), reference, due.due_date, c)
      )
    );
    if (!partner) continue;
    pending.splice(pending.indexOf(entry), 1);
    partner.used = true;
    due.pairedAmount = roundToCent(c.amount + partner.amount);
    ask(
      'B',
      'split',
      [
        linkOf(c, due.due_date, 'installment', c.amount),
        linkOf(partner, due.due_date, 'installment', partner.amount),
      ],
      {
        amount: due.pairedAmount,
        expected: due.expected,
      }
    );
  }
  // Runs of one amount in a row are one question; fewer are asked one by one.
  pending.sort((a, b) => a.due.index - b.due.index);
  for (let i = 0; i < pending.length;) {
    let j = i + 1;
    while (
      j < pending.length &&
      pending[j]!.due.index === pending[j - 1]!.due.index + 1 &&
      cents(pending[j]!.c.amount) === cents(pending[i]!.c.amount)
    ) {
      j++;
    }
    const run = pending.slice(i, j);
    if (run.length >= RUN_LENGTH) {
      const plans = new Set(run.map((p) => p.due.expected));
      ask(
        'B',
        'amount-run',
        run.map((p) => linkOf(p.c, p.due.due_date, 'installment', p.c.amount)),
        { amount: run[0]!.c.amount, expected: plans.size === 1 ? run[0]!.due.expected : null }
      );
    } else {
      for (const p of run) {
        ask('B', 'amount', [linkOf(p.c, p.due.due_date, 'installment', p.c.amount)], {
          amount: p.c.amount,
          expected: p.due.expected,
        });
      }
    }
    i = j;
  }

  // ── C: the plan's amount and day from another payee ──
  {
    // A payee with charges in OWN_PAYEE_MONTHS months or more pays something of its own.
    const monthsOf = new Map<string, Set<string>>();
    const keyOf = new Map<Candidate, string>();
    const keyMemo = new Map<string, string>();
    for (const c of candidates) {
      if (c.identity !== 'none' || !c.outflow) continue;
      const text = payeeText(c.charge);
      let key = keyMemo.get(text);
      if (key === undefined) {
        key = payeeKey(text);
        keyMemo.set(text, key);
      }
      keyOf.set(c, key);
      if (key === '') continue;
      const months = monthsOf.get(key) ?? new Set<string>();
      months.add(c.date.slice(0, 7));
      monthsOf.set(key, months);
    }
    const others = candidates.filter((c) => keyOf.has(c));
    const pairs: { due: Due; c: Candidate; apart: number; off: number }[] = [];
    for (const due of open()) {
      if (due.expected === null) continue;
      for (const c of near(others, due.day, SCHEDULE_WINDOW_DAYS)) {
        const key = keyOf.get(c) ?? '';
        if (c.used || (key !== '' && (monthsOf.get(key)?.size ?? 0) >= OWN_PAYEE_MONTHS)) continue;
        if (!fits(c.amount, due.expected, due.due_date, c)) continue;
        pairs.push({
          due,
          c,
          apart: Math.abs(c.day - due.day),
          off: Math.abs(cents(c.amount) - cents(due.expected)),
        });
      }
    }
    pairs.sort((a, b) => a.apart - b.apart || a.off - b.off || a.c.id - b.c.id);
    for (const { due, c } of pairs) {
      if (due.taken || c.used) continue;
      due.taken = true;
      c.used = true;
      ask('C', 'schedule-only', [linkOf(c, due.due_date, 'installment', c.amount)], {
        amount: c.amount,
        expected: due.expected,
      });
    }
  }

  // ── D: what is left of the payee ──
  const typical = (day: number): number | null => {
    let best: Due | null = null;
    for (const due of dues) {
      const amount = due.expected ?? due.pairedAmount;
      if (amount === null) continue;
      if (best === null || Math.abs(due.day - day) < Math.abs(best.day - day)) best = due;
    }
    return best ? (best.expected ?? best.pairedAmount) : null;
  };
  for (const c of candidates) {
    if (c.used || c.identity === 'none') continue;
    if (c.inflow) {
      if (c.amount >= Number(loan.principal) * 0.5) {
        c.used = true;
        ask('D', 'role', [linkOf(c, c.date, 'payout', c.amount)], {
          amount: c.amount,
          add_to_plan: true,
        });
      }
      continue;
    }
    if (!c.outflow) continue;
    const installment = typical(c.day);
    if (installment === null) continue;
    c.used = true;
    if (c.amount > installment * 1.5) {
      ask('D', 'role', [linkOf(c, c.date, 'extra', c.amount)], {
        amount: c.amount,
        add_to_plan: true,
      });
    } else if (c.amount < installment * 0.25) {
      ask('D', 'role', [linkOf(c, c.date, 'fee', c.amount)], {
        amount: c.amount,
        add_to_plan: true,
      });
    } else {
      let nearest: Due | null = null;
      for (const due of dues) {
        if (nearest === null || Math.abs(due.day - c.day) < Math.abs(nearest.day - c.day))
          nearest = due;
      }
      if (nearest) {
        ask('B', 'unplaced', [linkOf(c, nearest.due_date, 'installment', c.amount)], {
          amount: c.amount,
          expected: nearest.expected,
        });
      }
    }
  }

  found.sort((a, b) => a.due_date.localeCompare(b.due_date) || a.transaction_id - b.transaction_id);
  questions.sort((a, b) => a.from.localeCompare(b.from) || a.key.localeCompare(b.key));
  const foundDue = new Set(found.map((link) => link.due_date));
  const askedDue = new Set<string>();
  for (const question of questions) {
    for (const link of question.links) {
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
  const notFound = dues
    .filter(
      (due) =>
        !linkedDue.has(due.due_date) && !foundDue.has(due.due_date) && !askedDue.has(due.due_date)
    )
    .map((due) => due.due_date);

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
