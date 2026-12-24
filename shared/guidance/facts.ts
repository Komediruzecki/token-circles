/**
 * The person's own numbers, as the seven circles (circles.ts) and Getting started read them:
 * worked out on the device from what the app already holds, the same way in both storage modes
 * (guidance.md section 3.1).
 *
 * - **The window**: the last twelve tracked months before this one, or all of them when there are
 *   fewer. This month is left out while it is under way, because half a month would pull every
 *   average down. A tracked month is the badges' (shared/trackedMonths.ts), and an average needs
 *   MIN_MONTHS_FOR_AVERAGES of them, as the retirement averages do.
 * - **Spending** is expenses and **income** is income less deductions (flows.ts), a month on
 *   average over the window, in the base currency. An expense filed under a category that holds
 *   transfers (kinds.ts `holdsTransfers`) is money moved, not spent, and counts nowhere here: not
 *   as spending, not as needed (guidance.md 3.1, "transfers excluded"). Nor does income or an
 *   expense under a category excluded from totals, as on the Dashboard: every loan category is
 *   one, so money lent to or borrowed from people is neither (shared/dataScope.ts). **Own
 *   income** leaves out the categories the person marks as support they expect to stop.
 * - **Essential spending** is spending in the categories needed every month (kinds.ts
 *   `essentialOf`: the person's choice, else the kind, else needed). Spending with no category,
 *   or under a category the profile no longer has, counts as needed too: like a category with no
 *   kind, it errs towards a larger cushion, and
 *   `unsure` says how much was counted that way. An expense filed under a category that can take
 *   no kind (an income category; kinds.ts `takesEssential`) is spending but never needed: nothing
 *   can mark it, and the essentials question does not list it. When all of it was, the needed spending is what
 *   is spent, and the cushion says so (`Cushion.against`; guidance.md 3.1, "all spending, labelled
 *   as such").
 * - **Balances** are read as they stand today (`accountsToday`): the stored balance holds every
 *   entry, those dated after today included, so what those moved is taken back out. Every account
 *   below is read that way.
 * - **Liquid money**, the money a person can reach: savings and cash at their balance today, and
 *   the lowest total the current accounts ended a day on in the last 30 days, read back together
 *   as one pool from their balances today through the entries since (guidance.md 3.1, "the lowest
 *   current-account balance"). So a move between two current accounts hides nothing. None of it
 *   counts below zero, and one account's overdraft takes nothing from another.
 * - **Invested** (`investedOf`): investment accounts or the portfolio, whichever holds more, and
 *   savings the person says are held elsewhere.
 * - **Debts** (`debtsOf`, design section 5): loans with a balance left, at the rate charged now,
 *   and credit cards and current accounts below zero whose balance is carried (guidance.md 3.1, "a
 *   carried card or overdraft balance"). A card cleared each month carries none (`cardCarried`).
 *
 * Pure, with no I/O: the caller passes what it read.
 */
import { storedAccountType } from '../accountSchema';
import { addCalendarMonths, addDays } from '../calendarMonths';
import { excludedCategoryIds } from '../dataScope';
import { amortize, loanStatus, rateStretches } from '../loanSchedule';
import { nextPaymentMonth } from '../loanScenarios';
import { DEFAULT_SETTINGS, MIN_MONTHS_FOR_AVERAGES } from '../retirementSettings';
import { monthlyEquivalent } from '../subscriptionMath';
import { trackedMonthsInYearWindow, trackedMonthsOf, YEAR_ON_FILE_MONTHS } from '../trackedMonths';
import { isUncategorised } from '../uncategorised';
import { CLEAR_PICTURE_MONTHS } from './circles';
import { flowsOf } from './flows';
import {
  categoryLookup,
  effectiveKind,
  essentialOf,
  holdsTransfers,
  isCatchAllCategory,
  takesEssential,
} from './kinds';
import type { LoanInput } from '../loanSchedule';
import type { FreeMoneyAnswer } from './answers';
import type { Kind, KindedCategory } from './kinds';
import type { Region } from './region';

/** How many tracked months the averages run over, at most: a year. */
export const WINDOW_MONTHS = YEAR_ON_FILE_MONTHS;

/** The days the current accounts' low point is looked for in: today and the 29 before it. */
export const LOW_POINT_DAYS = 30;

/**
 * The rate from which a debt is expensive, in percent a year: the high edge of `debt.rate` in
 * every region (benchmarks.json, which a test holds this to). A card or overdraft balance is
 * expensive unless its rate is set below it, because a carried balance is where the money goes
 * first (guidance.md 3.1).
 */
export const EXPENSIVE_DEBT_RATE = 10;

/**
 * Where the line comes from, said wherever a debt is held to it: under a debt step, and under the
 * debt check in Solid ground's view. The same words as the benchmark card's note on rate edges.
 */
export const EXPENSIVE_DEBT_NOTE = `${EXPENSIVE_DEBT_RATE}% is a rule of thumb from personal-finance guides, not an official line.`;

/**
 * The full months a card's payment is averaged over: the transfers into it. A card whose payment
 * covers what it owes is cleared each month, and carries no balance (`cardCarried`).
 */
export const CARD_PAYMENT_MONTHS = 3;

/**
 * D6: loan principal repaid counts as saving in the savings rate, as it does in the national
 * figures the rate is set beside. Both rates are worked out either way (`savings`); this says
 * which one is the person's.
 */
export const LOAN_PRINCIPAL_IS_SAVING = true;

/** An entry as the facts read it: the fields both runtimes store. */
export interface FactsEntry {
  /** YYYY-MM-DD; anything after the day is ignored. */
  date: string;
  type: string;
  amount: number;
  /** The amount in the base currency, when the entry was in another. */
  amount_local?: number | null;
  category_id?: number | null;
  account_id?: number | null;
  /** A transfer's other account. */
  transfer_account_id?: number | null;
}

/** An account as the facts read it. */
export interface FactsAccount {
  id: number;
  type: string;
  /**
   * The stored balance, in the base currency: the starting balance and every entry, those dated
   * after today included. The facts read it as it stands today (`accountsToday`). Money owed is
   * below zero.
   */
  balance: number;
  name?: string | null;
  /** A credit card's or an overdraft's yearly rate, in percent; null for none given. */
  credit_rate?: number | null;
}

/** A bill or subscription as Bills holds it: what the yearly-bills check reads. */
export interface FactsBill {
  /** What one payment costs, in the base currency. */
  amount: number;
  /** weekly, biweekly, monthly or yearly; blank reads as monthly, as Bills does. */
  frequency?: string | null;
  /** 0 or false when paused; absent reads as active, as Bills does. */
  is_active?: number | boolean | null;
  /** 'bill' or 'subscription'; absent reads as a bill, as Bills does. */
  type?: string | null;
}

/** The active subscriptions on Bills: how many, and what they cost a month together. */
export interface Subscriptions {
  count: number;
  /** Each one's monthly equivalent (`monthlyEquivalent`), added up, in the base currency. */
  perMonth: number;
}

/** The yearly entries on Bills, active ones of both types: what setting money aside covers. */
export interface YearlyBills {
  count: number;
  /** Their amounts added up: a year of them. */
  perYear: number;
  /** A year of them over 12: what to set aside each month. */
  perMonth: number;
}

/** A loan as Loans holds it, with its rate periods and extra payments. */
export interface FactsLoan extends LoanInput {
  id?: number | null;
  name?: string | null;
}

/**
 * The answer to the free-money question (guidance.md 5.5): taken in full, in part (the US match,
 * "some of it"), not taken, none on offer, or not sure. The answers record lists them
 * (answers.ts `FREE_MONEY_ANSWERS`).
 */
export type FreeMoney = FreeMoneyAnswer;

/**
 * The questions the circles ask once, each when it is first needed (guidance.md 5.5). Absent or
 * null is not answered yet. The app reads them from the answers record (answers.ts
 * `factsAnswersOf`), each only while it still applies.
 */
export interface FactsAnswers {
  /** Categories whose income is support the person expects to stop (circle 2). */
  supportCategoryIds?: readonly number[] | null;
  /** Whether the employer's or the state's free money is taken (circle 4). */
  freeMoney?: FreeMoney | null;
  /** Pension and investment savings held outside the app, in the base currency (circle 5). */
  savedElsewhere?: number | null;
  /** What a year of more than enough would cost, in the base currency (circle 7). */
  enoughPerYear?: number | null;
  /** "Do you set this aside each month?", about the yearly bills on Bills (circle 4). */
  setsAsideYearly?: boolean | null;
}

export interface GuidanceInput {
  /** YYYY-MM-DD. */
  today: string;
  region: Region;
  transactions: readonly FactsEntry[];
  categories: readonly KindedCategory[];
  /** Null when they could not be read: what they hold is then unknown, not nothing. */
  accounts: readonly FactsAccount[] | null;
  loans?: readonly FactsLoan[];
  /**
   * The portfolio's value now, in the base currency. Null when it could not be read: more may be
   * invested than the accounts say, not nothing.
   */
  holdings?: number | null;
  /** The retirement settings' safe withdrawal rate, in percent; their default when none. */
  withdrawalRatePct?: number | null;
  answers?: FactsAnswers;
  /** The profile's entries on Bills, bills and subscriptions both. */
  bills?: readonly FactsBill[];
}

/** A debt the person carries. */
export interface Debt {
  /** A loan on Loans, a credit card, or a current account below zero. */
  kind: 'loan' | 'card' | 'overdraft';
  /** The loan's or the account's id; null when the row gives none. */
  id: number | null;
  name: string | null;
  /** Still owed today, above zero. */
  owed: number;
  /** The yearly rate charged now, in percent; null for a card or overdraft with none given. */
  rate: number | null;
  /**
   * A month's payment: a loan's next installment, or what went into a card on average over the
   * last CARD_PAYMENT_MONTHS full months. Null when nothing says.
   */
  payment: number | null;
  /**
   * The balance is carried from month to month: a loan's and an overdraft's always, a card's
   * unless its entries show it cleared each month (`cardCarried`). Null is not produced since the
   * card question went (16 Nov 2026); the type keeps it for a debt read from elsewhere.
   */
  carried: boolean | null;
  /**
   * At EXPENSIVE_DEBT_RATE or more; a card or overdraft unless its rate is set below it. Null for a
   * card not known to be carried, unless its rate is below the line, which it is either way.
   */
  expensive: boolean | null;
  /**
   * A card's or an overdraft's first entry on file, YYYY-MM-DD: how long its entries have had to
   * show whether its balance is carried. Null with none, and for a loan. Absent reads as null.
   */
  since?: string | null;
  /** A loan's last payment, YYYY-MM-DD; null without a schedule, and for a card or overdraft. */
  ends?: string | null;
}

/** The money a person can reach against a month of what they need. */
export interface Cushion {
  /** Liquid money today; null when no account it could be in is on file. */
  liquid: number | null;
  /** Essential spending, a month on average; null with too few months. */
  essentials: number | null;
  /** Liquid money in months of essential spending; null when either is unknown. */
  months: number | null;
  /**
   * What `months` is in: months of what is needed, or of what is spent when everything counted as
   * needed was counted only because nothing said otherwise (`unsure.all`).
   */
  against: 'needs' | 'spending';
}

/** A catch-all the window spent in (`GuidanceFacts.catchAlls`). */
export interface CatchAll {
  name: string;
  share: number;
  unsure: number | null;
}

export interface GuidanceFacts {
  today: string;
  region: Region;
  /** The window's tracked months, oldest first. */
  months: string[];
  /** Tracked months in the year window that ends this month: a year is on file at twelve. */
  monthsInYear: number;
  /**
   * The months the first circle needs are on file (D10, CLEAR_PICTURE_MONTHS in circles.ts). Until
   * then whatever comes from the averages may still move.
   */
  firm: boolean;
  /** The window has the months an average needs. */
  averaged: boolean;
  /** Of the window's spending, the share filed under a category, in percent; null with none. */
  sortedShare: number | null;
  /** Income less deductions, a month on average; null with too few months, as are the rest. */
  income: number | null;
  /** Income without what the person marks as support. */
  ownIncome: number | null;
  spending: number | null;
  /** A year of spending: twelve times the month. */
  annualSpending: number | null;
  essentials: number | null;
  /**
   * What was counted as needed because nothing said otherwise: the categories with no kind that
   * were spent in, and the spending with no category, a month on average. `all` when that is
   * everything counted as needed, so the needed spending is only what is spent; false with none,
   * and with too few months.
   */
  unsure: { categories: number; uncategorised: number | null; all: boolean };
  /**
   * The catch-alls the window spent in, the most spent first: categories named only for holding
   * what the others don't, Other and Misc (`isCatchAll`), that nothing else gives a kind. Each
   * one's name, its share of the spending in percent, and what of it counted as needed only
   * because nothing said otherwise, a month on average (null with too few months). The bank
   * import files there whatever no rule knows, rent and groceries included (review M1), so the
   * lines that would call it sorted, or count it as needed, say so.
   */
  catchAlls: CatchAll[];
  liquid: number | null;
  /** Liquid money in months of essential spending. */
  cushionMonths: number | null;
  invested: number;
  debts: Debt[];
  /** Whether the accounts were read: without them, a card or an overdraft is not known of. */
  accountsKnown: boolean;
  /** Whether the portfolio was read: without it, `invested` can be more than it says. */
  holdingsKnown: boolean;
  /**
   * Loan principal repaid, a month on average over the window, up to what the window's entries
   * spent paying loans (`loanPaymentsSpent`): a loan paid by transfer or from outside the app is
   * in `cash` as kept already.
   */
  principalRepaid: number | null;
  /**
   * What was kept, in percent of income: `cash` is income less spending, `withPrincipal` adds the
   * loan principal repaid back, and `rate` is the one LOAN_PRINCIPAL_IS_SAVING picks (D6).
   */
  savings: { rate: number | null; cash: number | null; withPrincipal: number | null };
  withdrawalRatePct: number;
  /** What a year of more than enough would cost; null until the person says (D11). */
  enoughPerYear: number | null;
  freeMoney: FreeMoney | null;
  /** The yearly entries on Bills; null with none. Absent reads as none. */
  yearlyBills?: YearlyBills | null;
  /** Whether the person sets the yearly bills aside each month; null until they say. */
  setsAsideYearly?: boolean | null;
  /** Money in reach by where it is; null as `liquid` is. Absent reads as not broken down. */
  liquidParts?: LiquidParts | null;
  /**
   * The categories the window took in or spent in, a month on average, the most first: what the
   * circle views list for the support and essentials questions. Empty with too few months.
   */
  windowCategories?: WindowCategory[];
  /** Expenses in the window with no category. */
  uncategorisedEntries?: number;
  /**
   * The window's month that spent the most, and its largest category by name (null for spending
   * with no category): what the savings card names when more went out than came in. Null with too
   * few months for averages.
   */
  heaviestMonth?: { month: string; spent: number; category: string | null } | null;
  /**
   * Spending by the kind its category goes by (`effectiveKind`), a month on average: what the
   * groceries, eating out, transport and housing cards read. Kinds with no spending are absent;
   * spending with no category, or under a category with no kind, is in none. Null with too few
   * months.
   */
  spendingByKind?: Partial<Record<Kind, number>> | null;
  /**
   * The active subscriptions on Bills, for the household: the subscription card divides them by
   * the adults it covers. Null when the bills were not given.
   */
  subscriptions?: Subscriptions | null;
}

/** A category the window took in or spent in. */
export interface WindowCategory {
  id: number;
  name: string;
  type: 'income' | 'expense';
  /** A month on average over the window. */
  perMonth: number;
  /** Expenses only: whether it counts as needed every month, and why (`essentialOf`). */
  essential: boolean;
  via: 'chosen' | 'kind' | 'no-kind' | null;
}

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const monthOf = (date: string): string => date.slice(0, 7);

/** An entry's amount in the base currency, with the sign it was stored with. */
function baseAmount(entry: FactsEntry): number {
  if (finite(entry.amount_local)) return entry.amount_local;
  return finite(entry.amount) ? entry.amount : 0;
}

/**
 * What an entry does to the balances of the accounts it names, as local-first books it
 * (`computeBalanceDeltas` in frontend/src/core/storage/idb.ts, which a test holds this to): an
 * expense takes from its account and income adds to it, a transfer moves money from its account
 * to the other one, and income or a transfer with no account of its own adds to the other one. A
 * deduction moves nothing.
 *
 * The Worker books one case differently: a transfer from an account with no account to go to,
 * which local-first leaves out and the Worker takes from the account it names
 * (worker/src/recompute-balances.ts). Only older data holds one, as both runtimes refuse a new
 * transfer without both accounts (shared/transactionSchema.ts); for those, the read-back follows
 * local-first, so signed in it starts from a balance the Worker booked the other way.
 */
export function balanceMoves(entry: FactsEntry): Array<{ account: number; delta: number }> {
  const value = baseAmount(entry);
  const from = entry.account_id;
  const to = entry.transfer_account_id;
  if (isId(from)) {
    if (entry.type === 'transfer') {
      return isId(to)
        ? [
            { account: from, delta: -value },
            { account: to, delta: value },
          ]
        : [];
    }
    if (entry.type === 'income') return [{ account: from, delta: value }];
    if (entry.type === 'expense') return [{ account: from, delta: -value }];
    return [];
  }
  if (isId(to) && (entry.type === 'income' || entry.type === 'transfer')) {
    return [{ account: to, delta: value }];
  }
  return [];
}

/** The window: the last WINDOW_MONTHS tracked months before `today`'s month, oldest first. */
export function windowMonths(transactions: readonly FactsEntry[], today: string): string[] {
  const current = monthOf(today);
  const tracked = trackedMonthsOf(transactions.map((entry) => entry.date));
  return tracked.filter((month) => month < current).slice(-WINDOW_MONTHS);
}

interface WindowSums {
  months: number;
  income: number;
  support: number;
  spending: number;
  sorted: number;
  essentials: number;
  uncategorised: number;
  /** Categories with no kind that the window spent in. */
  noKind: Set<number>;
  /** Of `essentials`, what was counted as needed only because nothing said otherwise. */
  unsureSpent: number;
  /** What each category took in over the window: a refund in Groceries is Groceries' too. */
  inBy: Map<number, number>;
  /** What each category spent over the window, apart from what it took in. */
  outBy: Map<number, number>;
  /** Expenses with no category, counted. */
  uncategorisedEntries: number;
  /** Each month's spending, and what each category spent in it (no category: id 0). */
  byMonth: Map<string, { spent: number; byCategory: Map<number, number> }>;
  /** What was spent under each kind, by the kind its category goes by. */
  byKind: Map<Kind, number>;
  /** What each catch-all spent, and of it what counted as needed only because nothing said. */
  catchAll: Map<number, { name: string; spent: number; unsure: number }>;
  /** Each month's expenses filed under the Debt payments kind, one amount each. */
  debtExpenses: Map<string, number[]>;
  /**
   * Each month's other expenses that could be a loan's payment, one amount each: those filed under
   * Housing (a mortgage), Other or no kind, or under no category. Childcare or groceries of a
   * payment's size are not one.
   */
  loanExpenses: Map<string, number[]>;
  /** Each month's transfers, one amount each: a loan paid by transfer was never spending. */
  transfers: Map<string, number[]>;
}

/**
 * The window's money, added up, without the expenses that only moved money (`holdsTransfers`), and
 * without the income and expenses the Dashboard leaves out of its totals: those under a category
 * excluded from totals, as every loan category is (shared/dataScope.ts `countedInTotals`).
 * Transfers are kept: they are in no total, and the card and loan payments below read them.
 */
function sumWindow(
  input: Pick<GuidanceInput, 'transactions' | 'categories' | 'answers'>,
  months: readonly string[]
): WindowSums {
  const inWindow = new Set(months);
  const lookup = categoryLookup(input.categories);
  const held = new Map<number, boolean>();
  const moved = (entry: FactsEntry): boolean => {
    const id = entry.category_id;
    if (entry.type !== 'expense' || !isId(id)) return false;
    let holds = held.get(id);
    if (holds === undefined) {
      holds = holdsTransfers(lookup(id), lookup);
      held.set(id, holds);
    }
    return holds;
  };
  const excluded = excludedCategoryIds(input.categories);
  const outOfTotals = (entry: FactsEntry): boolean =>
    entry.type !== 'transfer' && isId(entry.category_id) && excluded.has(entry.category_id);
  const entries = input.transactions.filter(
    (entry) => inWindow.has(monthOf(entry.date)) && !moved(entry) && !outOfTotals(entry)
  );
  const amount = (entry: FactsEntry) => baseAmount(entry);
  const flows = flowsOf(entries, amount);
  const support = new Set(input.answers?.supportCategoryIds ?? []);
  // 'outside': a category that can be marked needed never (kinds.ts `takesEssential`).
  const verdicts = new Map<number, ReturnType<typeof essentialOf> | 'outside'>();
  const kinds = new Map<number, Kind | null>();
  // A catch-all by its name that nothing else gives a kind: under a parent with one, Other is
  // that kind's.
  const catchAll = new Map<number, boolean>();
  const sums: WindowSums = {
    months: months.length,
    income: flows.income,
    support: 0,
    spending: flows.spending,
    sorted: 0,
    essentials: 0,
    uncategorised: 0,
    noKind: new Set(),
    unsureSpent: 0,
    inBy: new Map(),
    outBy: new Map(),
    uncategorisedEntries: 0,
    byMonth: new Map(),
    byKind: new Map(),
    catchAll: new Map(),
    debtExpenses: new Map(),
    loanExpenses: new Map(),
    transfers: new Map(),
  };
  const list = (lists: Map<string, number[]>, month: string, value: number) => {
    const held = lists.get(month);
    if (held) held.push(value);
    else lists.set(month, [value]);
  };
  const add = (totals: Map<number, number>, id: number, value: number) => {
    totals.set(id, (totals.get(id) ?? 0) + value);
  };
  for (const entry of entries) {
    const id = entry.category_id;
    if (entry.type === 'income') {
      if (isId(id)) add(sums.inBy, id, Math.abs(amount(entry)));
      if (isId(id) && support.has(id)) sums.support += Math.abs(amount(entry));
      continue;
    }
    if (entry.type === 'transfer')
      list(sums.transfers, monthOf(entry.date), Math.abs(amount(entry)));
    if (entry.type !== 'expense') continue;
    const spent = Math.abs(amount(entry));
    // Filed under a category the profile no longer has: no category, as every count of them reads
    // it (shared/uncategorised.ts). Before #384 (July 2026), deleting a category in either runtime
    // left its entries pointing at it; both clear it now. Nothing can mark a category that is
    // gone, and the essentials question cannot list it.
    const filed =
      isId(id) && !isUncategorised(entry, (categoryId) => lookup(categoryId) !== undefined);
    const month = sums.byMonth.get(monthOf(entry.date)) ?? { spent: 0, byCategory: new Map() };
    month.spent += spent;
    const key = filed ? id : 0;
    month.byCategory.set(key, (month.byCategory.get(key) ?? 0) + spent);
    sums.byMonth.set(monthOf(entry.date), month);
    if (!filed) {
      list(sums.loanExpenses, monthOf(entry.date), spent);
      sums.uncategorisedEntries += 1;
      sums.uncategorised += spent;
      sums.essentials += spent;
      sums.unsureSpent += spent;
      continue;
    }
    sums.sorted += spent;
    add(sums.outBy, id, spent);
    if (!verdicts.has(id)) {
      const category = lookup(id)!;
      verdicts.set(
        id,
        takesEssential(category, lookup) ? essentialOf(category, lookup) : 'outside'
      );
      const kind = effectiveKind(category, lookup);
      kinds.set(id, kind);
      catchAll.set(id, isCatchAllCategory(category, lookup));
    }
    const kind = kinds.get(id);
    if (kind) sums.byKind.set(kind, (sums.byKind.get(kind) ?? 0) + spent);
    if (kind === 'debt') list(sums.debtExpenses, monthOf(entry.date), spent);
    else if (kind === null || kind === undefined || LOAN_PAYMENT_KINDS.has(kind)) {
      list(sums.loanExpenses, monthOf(entry.date), spent);
    }
    const verdict = verdicts.get(id)!;
    // Filed under a category that can take no kind, an income category: spending, but nothing
    // can mark it needed and the essentials question does not list it, so it counts neither as
    // needed nor among what nothing said anything about.
    if (verdict === 'outside') continue;
    if (verdict.essential) sums.essentials += spent;
    if (verdict.via === 'no-kind') {
      sums.noKind.add(id);
      sums.unsureSpent += spent;
    }
    if (catchAll.get(id)) {
      const held = sums.catchAll.get(id) ?? {
        name: String(lookup(id)!.name ?? '').trim(),
        spent: 0,
        unsure: 0,
      };
      held.spent += spent;
      if (verdict.via === 'no-kind') held.unsure += spent;
      sums.catchAll.set(id, held);
    }
  }
  return sums;
}

/** Whether all the window counted as needed was counted so only because nothing said otherwise. */
function neededIsUnsure(sums: WindowSums): boolean {
  return sums.essentials > 0 && sums.unsureSpent >= sums.essentials;
}

/**
 * The accounts as they stand at the end of today. A stored balance is the starting balance and
 * every entry, those dated after today included, as both runtimes book an entry when it is saved;
 * what the entries dated after today moved is taken back out, as it has not happened yet. Every
 * balance the facts read goes through here: savings, cash, current accounts, cards and
 * investment accounts alike.
 */
function accountsToday(
  accounts: readonly FactsAccount[],
  transactions: readonly FactsEntry[],
  today: string
): FactsAccount[] {
  const later = new Map<number, number>();
  for (const entry of transactions) {
    if (entry.date.slice(0, 10) <= today) continue;
    for (const move of balanceMoves(entry)) {
      later.set(move.account, (later.get(move.account) ?? 0) + move.delta);
    }
  }
  return accounts.map((account) => {
    const moved = later.get(account.id);
    return moved === undefined ? account : { ...account, balance: account.balance - moved };
  });
}

/**
 * The current accounts' low point: the lowest total they ended a day on in the last
 * LOW_POINT_DAYS days, today and the days before it, read back together from their balances
 * today (`accountsToday`) through the entries since. Each account counts from zero up on each
 * day, so one account's overdraft takes nothing from another, and a move between two of them
 * changes neither the total nor its low point.
 *
 * A move in from savings or cash (`reserves`) is left out of the walk back. Those count at their
 * balance today, which no longer holds the money, so walking the move back would count it
 * nowhere until the 30 days passed it (3 Nov review A2): topping up the current account from
 * savings shrank the cushion for a month. A move out to savings is walked back as it happened: the
 * money counts in savings, and the days before it are what the current account held then.
 */
function currentAccountsLow(
  giros: readonly FactsAccount[],
  reserves: ReadonlySet<number>,
  transactions: readonly FactsEntry[],
  today: string
): number {
  const ids = new Set(giros.map((account) => account.id));
  // The first of the days read: its end-of-day balance already holds its own entries.
  const first = addDays(today, -(LOW_POINT_DAYS - 1));
  const byDay = new Map<string, Array<{ account: number; delta: number }>>();
  for (const entry of transactions) {
    const day = entry.date.slice(0, 10);
    if (day <= first || day > today) continue;
    if (movedInFrom(entry, reserves, ids)) continue;
    for (const move of balanceMoves(entry)) {
      if (!ids.has(move.account)) continue;
      const moves = byDay.get(day);
      if (moves) moves.push(move);
      else byDay.set(day, [move]);
    }
  }
  const balances = new Map(giros.map((account) => [account.id, account.balance]));
  const pooled = (): number => {
    let total = 0;
    for (const balance of balances.values()) if (balance > 0) total += balance;
    return total;
  };
  // The end of today, then the end of each day before one that moved them.
  let low = pooled();
  for (const day of [...byDay.keys()].sort().reverse()) {
    for (const move of byDay.get(day) ?? []) {
      balances.set(move.account, (balances.get(move.account) ?? 0) - move.delta);
    }
    low = Math.min(low, pooled());
  }
  return low;
}

/** Whether the entry moves money from one of `from` into one of `into`, both accounts named. */
function movedInFrom(
  entry: FactsEntry,
  from: ReadonlySet<number>,
  into: ReadonlySet<number>
): boolean {
  return (
    entry.type === 'transfer' &&
    isId(entry.account_id) &&
    isId(entry.transfer_account_id) &&
    from.has(entry.account_id) &&
    into.has(entry.transfer_account_id)
  );
}

/** The account types money can be reached in: savings, cash and current accounts. */
const LIQUID_TYPES: ReadonlySet<string> = new Set(['savings', 'cash', 'giro']);

/** Money in reach, by where it is: what `liquidOf` adds up. */
export interface LiquidParts {
  /** Savings accounts at their balance today. */
  savings: number;
  /** The current accounts' low point over the last LOW_POINT_DAYS days. */
  current: number;
  /** Cash at its balance today. */
  cash: number;
}

/**
 * Liquid money by where it is (`liquidOf`): savings and cash at their balance today, and the
 * current accounts' low point, read as one pool (`currentAccountsLow`), none of it below zero.
 * Null when the accounts are unknown or none of them is one money can be reached in.
 */
export function liquidPartsOf(
  accounts: readonly FactsAccount[] | null,
  transactions: readonly FactsEntry[],
  today: string
): LiquidParts | null {
  if (accounts === null) return null;
  const reachable = accounts.filter((account) => LIQUID_TYPES.has(storedAccountType(account.type)));
  if (reachable.length === 0) return null;
  const counted = accountsToday(reachable, transactions, today).filter((account) =>
    finite(account.balance)
  );
  const giros = counted.filter((account) => storedAccountType(account.type) === 'giro');
  const reserves = new Set(
    counted.filter((account) => storedAccountType(account.type) !== 'giro').map(({ id }) => id)
  );
  const parts: LiquidParts = {
    savings: 0,
    current: giros.length > 0 ? currentAccountsLow(giros, reserves, transactions, today) : 0,
    cash: 0,
  };
  for (const account of counted) {
    const type = storedAccountType(account.type);
    if (type === 'giro' || account.balance <= 0) continue;
    if (type === 'cash') parts.cash += account.balance;
    else parts.savings += account.balance;
  }
  return parts;
}

/**
 * Liquid money: savings and cash at their balance today, and the current accounts' low point,
 * read as one pool (`currentAccountsLow`), none of it below zero. Null when the accounts are
 * unknown or none of them is one money can be reached in.
 */
export function liquidOf(
  accounts: readonly FactsAccount[] | null,
  transactions: readonly FactsEntry[],
  today: string
): number | null {
  const parts = liquidPartsOf(accounts, transactions, today);
  return parts === null ? null : parts.savings + parts.current + parts.cash;
}

/** Liquid money in months of essential spending; with no essential spending, any money covers it. */
function cushionMonthsOf(liquid: number | null, essentials: number | null): number | null {
  if (liquid === null || essentials === null) return null;
  return essentials > 0 ? liquid / essentials : Number.POSITIVE_INFINITY;
}

/**
 * The cushion alone, for Getting started: the same window, essentials and liquid money as
 * `guidanceFacts`, without the rest.
 */
export function cushionOf(
  input: Pick<GuidanceInput, 'today' | 'transactions' | 'categories' | 'accounts'>
): Cushion {
  const months = windowMonths(input.transactions, input.today);
  const liquid = liquidOf(input.accounts, input.transactions, input.today);
  if (months.length < MIN_MONTHS_FOR_AVERAGES) {
    return { liquid, essentials: null, months: null, against: 'needs' };
  }
  const sums = sumWindow(input, months);
  const essentials = sums.essentials / months.length;
  return {
    liquid,
    essentials,
    months: cushionMonthsOf(liquid, essentials),
    against: neededIsUnsure(sums) ? 'spending' : 'needs',
  };
}

/**
 * A month's spending on average over the window, as the circles count it: full tracked months
 * only, transfers and categories excluded from totals left out. `perMonth` is null with no full
 * month yet. The Emergency Fund page reads this (shared/emergencyFund.ts), so it and Progress
 * average the same months.
 */
export function spendingPerMonth(
  input: Pick<GuidanceInput, 'today' | 'transactions' | 'categories'>
): { months: string[]; perMonth: number | null } {
  const months = windowMonths(input.transactions, input.today);
  if (months.length === 0) return { months, perMonth: null };
  return { months, perMonth: sumWindow(input, months).spending / months.length };
}

/**
 * A month's income and spending on average over `months`, counted as the circles count them:
 * transfers, money only moved and categories excluded from totals left out. Car Costs reads this for
 * the pay a car is measured against (shared/carCosts/entries.ts). Zero of each over no months.
 */
export function flowsPerMonth(
  input: Pick<GuidanceInput, 'transactions' | 'categories'>,
  months: readonly string[]
): { income: number; spending: number } {
  const sums = sumWindow(input, months);
  const count = Math.max(1, months.length);
  return { income: sums.income / count, spending: sums.spending / count };
}

/**
 * Invested money: the investment accounts' balances or the portfolio, whichever holds more, and
 * the savings held elsewhere. The app cannot tell which holdings an investment account's balance
 * already counts, so it never adds the two: counting both could place someone a circle further
 * out than their money is. The balances are taken as given: `guidanceFacts` passes them as they
 * stand today (`accountsToday`).
 */
export function investedOf(
  accounts: readonly FactsAccount[] | null,
  holdings: number | null | undefined,
  savedElsewhere: number | null | undefined
): number {
  let accountsHold = 0;
  for (const account of accounts ?? []) {
    if (
      storedAccountType(account.type) === 'ib' &&
      finite(account.balance) &&
      account.balance > 0
    ) {
      accountsHold += account.balance;
    }
  }
  const portfolio = finite(holdings) && holdings > 0 ? holdings : 0;
  const elsewhere = finite(savedElsewhere) && savedElsewhere > 0 ? savedElsewhere : 0;
  return Math.max(accountsHold, portfolio) + elsewhere;
}

/** The full months before `today`'s month, the latest first. */
function fullMonthsBefore(today: string, count: number): string[] {
  const first = `${monthOf(today)}-01`;
  return Array.from({ length: count }, (_, i) => monthOf(addCalendarMonths(first, -(i + 1))));
}

/** What went into a card on average over the last CARD_PAYMENT_MONTHS full months, or null. */
function cardPayment(
  id: number,
  transactions: readonly FactsEntry[],
  today: string
): number | null {
  const months = new Set(fullMonthsBefore(today, CARD_PAYMENT_MONTHS));
  let paid = 0;
  for (const entry of transactions) {
    if (entry.type !== 'transfer' || !months.has(monthOf(entry.date))) continue;
    for (const move of balanceMoves(entry)) {
      if (move.account === id && move.delta > 0) paid += move.delta;
    }
  }
  return paid > 0 ? paid / CARD_PAYMENT_MONTHS : null;
}

/**
 * Whether a card's balance is carried, as its entries show. Not when what went into it, a month on
 * average over the last CARD_PAYMENT_MONTHS full months, covers what it owes today: it is cleared
 * each month. Carried when its entries go back to the first of those months and that does not
 * cover it. Null when they do not go back that far: too little history to say.
 */
function cardCarried(
  id: number,
  owed: number,
  payment: number | null,
  transactions: readonly FactsEntry[],
  today: string
): boolean | null {
  if (payment !== null && payment >= owed) return false;
  const first = `${fullMonthsBefore(today, CARD_PAYMENT_MONTHS)[CARD_PAYMENT_MONTHS - 1]}-01`;
  const since = transactions.some(
    (entry) =>
      entry.date.slice(0, 10) <= first && balanceMoves(entry).some((move) => move.account === id)
  );
  return since ? true : null;
}

/** The first entry that moves account `id`, YYYY-MM-DD, or null with none. */
function firstEntryOn(id: number, transactions: readonly FactsEntry[]): string | null {
  let first: string | null = null;
  for (const entry of transactions) {
    const date = entry.date.slice(0, 10);
    if (first !== null && date >= first) continue;
    if (balanceMoves(entry).some((move) => move.account === id)) first = date;
  }
  return first;
}

/** Whether a debt at `rate` is expensive: a loan from the line up, a card or overdraft unless set below it. */
export function isExpensive(kind: Debt['kind'], rate: number | null): boolean {
  if (kind === 'loan') return rate !== null && rate >= EXPENSIVE_DEBT_RATE;
  return rate === null || rate >= EXPENSIVE_DEBT_RATE;
}

/**
 * The debts: each loan with a balance left on `today`, at the rate its schedule charges for the
 * next payment, and each credit card and current account below zero. An overdraft counts as
 * carried. A card counts as carried unless what went into it over the last CARD_PAYMENT_MONTHS
 * full months covers what it owes (`cardCarried`): then it is cleared each month and left out.
 *
 * No answer is read here. The card question ("Do you carry a balance on a credit card or
 * overdraft?") was dropped on 16 Nov 2026, and a stored `carriesCardBalance` changes nothing.
 */
export function debtsOf(
  input: Pick<GuidanceInput, 'today' | 'transactions' | 'accounts' | 'loans'>
): Debt[] {
  const debts: Debt[] = [];
  for (const loan of input.loans ?? []) {
    const status = loanStatus(loan, input.today);
    if (!(status.remaining_balance > 0)) continue;
    const month = nextPaymentMonth(loan, input.today) ?? 1;
    const rate = rateStretches(loan, month)[0]?.rate ?? 0;
    debts.push({
      kind: 'loan',
      id: isId(loan.id) ? loan.id : null,
      name: loan.name ?? null,
      owed: status.remaining_balance,
      rate,
      payment: status.monthly_payment > 0 ? status.monthly_payment : null,
      carried: true,
      expensive: isExpensive('loan', rate),
      ends: status.payoff_date,
    });
  }
  for (const account of accountsToday(input.accounts ?? [], input.transactions, input.today)) {
    const type = storedAccountType(account.type);
    if ((type !== 'credit' && type !== 'giro') || !(account.balance < 0)) continue;
    const kind = type === 'credit' ? 'card' : 'overdraft';
    const owed = -account.balance;
    const rate = finite(account.credit_rate) ? account.credit_rate : null;
    const payment =
      kind === 'card' ? cardPayment(account.id, input.transactions, input.today) : null;
    // A card too new for its entries to say (null) counts as carried, as an overdraft does.
    const carried =
      kind === 'card'
        ? cardCarried(account.id, owed, payment, input.transactions, input.today) !== false
        : true;
    if (!carried) continue;
    debts.push({
      kind,
      id: account.id,
      name: account.name ?? null,
      owed,
      rate,
      payment,
      carried,
      expensive: !isExpensive(kind, rate) ? false : carried ? true : null,
      since: firstEntryOn(account.id, input.transactions),
    });
  }
  return debts;
}

/** The kinds besides Debt payments a loan's payment can be filed under: Housing (a mortgage), Other. */
const LOAN_PAYMENT_KINDS: ReadonlySet<Kind> = new Set<Kind>(['housing', 'other']);

/**
 * How far a booked payment may be from the schedule's and still be that payment: 1%, or 5% for
 * one filed under Debt payments, which says it is a loan's. A loan entered in the app is often a
 * little off the bank's installment: Jordan's personal loan is due 103.57 and paid at 105.
 */
const paymentLeeway = (due: number, debt: boolean): number =>
  Math.max(1, due * (debt ? 0.05 : 0.01));

/**
 * Loan principal repaid in the window that its payments spent, loan by loan (D6). A loan's
 * payments are the entries the size of a payment its schedule has due that month: a transfer
 * first, then an expense that could be one (`loanExpenses`). They count only when they recur, in
 * at least half its due months in the window: an entry of about its size once is chance. Its
 * extra payments are then looked for the same way. Each entry is one loan's payment at most.
 *
 * What a loan adds back is its principal in the window, at most what its own payments spent. A
 * loan paid by transfer, or from an account the app does not hold, adds none: its payments were
 * never spending, so `cash` has them as kept already (3 Nov review A5). Pooled across loans, as it
 * was, any Debt payments expense, or a childcare fee within 1% of a payment, let a loan paid by
 * transfer count its principal twice (3 Nov review, round 3).
 */
function principalKeptIn(
  sums: WindowSums,
  loans: readonly FactsLoan[],
  months: readonly string[]
): number {
  const inWindow = new Set(months);
  const copy = (lists: Map<string, number[]>) =>
    new Map([...lists].map(([month, amounts]) => [month, [...amounts]]));
  type Pool = 'transfer' | 'debt' | 'expense';
  const pools: Record<Pool, Map<string, number[]>> = {
    transfer: copy(sums.transfers),
    debt: copy(sums.debtExpenses),
    expense: copy(sums.loanExpenses),
  };
  type Found = { month: string; amount: number; pool: Pool };
  /** Take an entry the size of `due` from `month`'s: a transfer, then Debt payments, then others. */
  const take = (month: string, due: number): Found | null => {
    for (const pool of ['transfer', 'debt', 'expense'] as const) {
      const amounts = pools[pool].get(month);
      const leeway = paymentLeeway(due, pool === 'debt');
      const at = amounts ? amounts.findIndex((amount) => Math.abs(amount - due) <= leeway) : -1;
      if (amounts && at >= 0) return { month, amount: amounts.splice(at, 1)[0], pool };
    }
    return null;
  };
  const giveBack = (found: Found) => pools[found.pool].get(found.month)?.push(found.amount);
  let kept = 0;
  for (const loan of loans) {
    const rows = amortize(loan).filter((row) => inWindow.has(monthOf(row.date)));
    const due = rows.filter((row) => row.payment > 0);
    const found: Found[] = [];
    for (const row of due) {
      const payment = take(monthOf(row.date), row.payment);
      if (payment !== null) found.push(payment);
    }
    if (found.length * 2 < due.length) {
      found.forEach(giveBack);
      continue;
    }
    for (const row of rows) {
      const extra = row.prepayment > 0 ? take(monthOf(row.date), row.prepayment) : null;
      if (extra !== null) found.push(extra);
    }
    const spent = found.reduce(
      (sum, payment) => sum + (payment.pool === 'transfer' ? 0 : payment.amount),
      0
    );
    const principal = rows.reduce((sum, row) => sum + row.principal + row.prepayment, 0);
    kept += Math.min(principal, spent);
  }
  return kept;
}

const percentOf = (part: number, whole: number): number | null =>
  whole > 0 ? (part / whole) * 100 : null;

/** Everything the circles read, from what the app holds. */
export function guidanceFacts(input: GuidanceInput): GuidanceFacts {
  const { today } = input;
  const months = windowMonths(input.transactions, today);
  const monthsInYear = trackedMonthsInYearWindow(
    trackedMonthsOf(input.transactions.map((entry) => entry.date)),
    today
  );
  const averaged = months.length >= MIN_MONTHS_FOR_AVERAGES;
  const sums = sumWindow(input, months);
  const perMonth = (total: number): number | null => (averaged ? total / months.length : null);
  const income = perMonth(sums.income);
  const spending = perMonth(sums.spending);
  const essentials = perMonth(sums.essentials);
  const liquid = liquidOf(input.accounts, input.transactions, today);
  // D6 counts principal repaid as kept where its payments were spent, loan by loan: no more than
  // each loan's own payments spent, or a loan paid by transfer would count twice.
  const principalRepaid = perMonth(principalKeptIn(sums, input.loans ?? [], months));
  const kept = income !== null && spending !== null ? income - spending : null;
  const cash = kept === null || income === null ? null : percentOf(kept, income);
  const withPrincipal =
    kept === null || income === null || principalRepaid === null
      ? null
      : percentOf(kept + principalRepaid, income);
  const swr = input.withdrawalRatePct;
  const enough = input.answers?.enoughPerYear;
  const accountsNow =
    input.accounts === null ? null : accountsToday(input.accounts, input.transactions, today);
  return {
    today,
    region: input.region,
    months,
    monthsInYear,
    firm: monthsInYear >= CLEAR_PICTURE_MONTHS,
    averaged,
    sortedShare: sums.spending > 0 ? (sums.sorted / sums.spending) * 100 : null,
    income,
    ownIncome: perMonth(sums.income - sums.support),
    spending,
    annualSpending: spending === null ? null : spending * 12,
    essentials,
    unsure: {
      categories: sums.noKind.size,
      uncategorised: perMonth(sums.uncategorised),
      all: averaged && neededIsUnsure(sums),
    },
    catchAlls:
      sums.spending > 0
        ? [...sums.catchAll.values()]
            .sort((a, b) => b.spent - a.spent)
            .map((held) => ({
              name: held.name,
              share: (held.spent / sums.spending) * 100,
              unsure: perMonth(held.unsure),
            }))
        : [],
    liquid,
    cushionMonths: cushionMonthsOf(liquid, essentials),
    invested: investedOf(accountsNow, input.holdings, input.answers?.savedElsewhere),
    debts: debtsOf(input),
    accountsKnown: input.accounts !== null,
    holdingsKnown: input.holdings !== null,
    principalRepaid,
    savings: {
      rate: LOAN_PRINCIPAL_IS_SAVING ? withPrincipal : cash,
      cash,
      withPrincipal,
    },
    withdrawalRatePct: finite(swr) && swr > 0 ? swr : DEFAULT_SETTINGS.safeWithdrawalRatePct,
    enoughPerYear: finite(enough) && enough > 0 ? enough : null,
    freeMoney: input.answers?.freeMoney ?? null,
    yearlyBills: yearlyBillsOf(input.bills ?? []),
    subscriptions: input.bills ? subscriptionsOf(input.bills) : null,
    setsAsideYearly: input.answers?.setsAsideYearly ?? null,
    liquidParts: liquidPartsOf(input.accounts, input.transactions, today),
    windowCategories: averaged ? windowCategoriesOf(input.categories, sums, months.length) : [],
    uncategorisedEntries: sums.uncategorisedEntries,
    heaviestMonth: averaged ? heaviestMonthOf(sums, input.categories) : null,
    spendingByKind: averaged ? perKind(sums.byKind, months.length) : null,
  };
}

/** Each kind's spending a month on average, for the kinds that had any. */
function perKind(byKind: ReadonlyMap<Kind, number>, months: number): Partial<Record<Kind, number>> {
  const out: Partial<Record<Kind, number>> = {};
  for (const [kind, total] of byKind) if (total > 0) out[kind] = total / months;
  return out;
}

/** The month that spent the most, the earliest of equals, and its largest category's name. */
function heaviestMonthOf(
  sums: WindowSums,
  categories: readonly KindedCategory[]
): { month: string; spent: number; category: string | null } | null {
  let heaviest: [string, { spent: number; byCategory: Map<number, number> }] | null = null;
  for (const entry of [...sums.byMonth].sort(([month], [other]) => month.localeCompare(other))) {
    if (heaviest === null || entry[1].spent > heaviest[1].spent) heaviest = entry;
  }
  if (heaviest === null) return null;
  let top: [number, number] | null = null;
  for (const entry of heaviest[1].byCategory) {
    if (top === null || entry[1] > top[1]) top = entry;
  }
  const lookup = categoryLookup(categories);
  const name = top === null || top[0] === 0 ? null : lookup(top[0])?.name;
  return {
    month: heaviest[0],
    spent: heaviest[1].spent,
    category: typeof name === 'string' && name !== '' ? name : null,
  };
}

/**
 * The window's categories with what each took in or spent a month, the most first: the income
 * categories with what they took in, for the support question, and the categories that can be
 * marked needed (`takesEssential`) with what they spent, for the essentials question. A refund
 * under Groceries neither lists Groceries as income nor takes from what it spent, and a transfer
 * category is on neither list.
 */
function windowCategoriesOf(
  categories: readonly KindedCategory[],
  sums: WindowSums,
  months: number
): WindowCategory[] {
  const lookup = categoryLookup(categories);
  const nameOf = (category: KindedCategory) =>
    typeof category.name === 'string' ? category.name : '';
  const out: WindowCategory[] = [];
  for (const [id, total] of sums.inBy) {
    const category = lookup(id);
    if (!category || total <= 0 || category.type !== 'income') continue;
    out.push({
      id,
      name: nameOf(category),
      type: 'income',
      perMonth: total / months,
      essential: false,
      via: null,
    });
  }
  for (const [id, total] of sums.outBy) {
    const category = lookup(id);
    if (!category || total <= 0 || !takesEssential(category, lookup)) continue;
    const verdict = essentialOf(category, lookup);
    out.push({
      id,
      name: nameOf(category),
      type: 'expense',
      perMonth: total / months,
      essential: verdict.essential,
      via: verdict.via,
    });
  }
  return out.sort((a, b) => b.perMonth - a.perMonth);
}

/**
 * The active subscriptions on Bills (guidance.md 4.4.1): the ones the scan found and the person
 * kept are subscriptions there too. Their cost a month is each one's monthly equivalent, as the
 * Bills page totals them.
 */
export function subscriptionsOf(bills: readonly FactsBill[]): Subscriptions {
  const active = bills.filter(
    (bill) =>
      bill.type === 'subscription' &&
      bill.is_active !== 0 &&
      bill.is_active !== false &&
      finite(bill.amount) &&
      bill.amount > 0
  );
  return {
    count: active.length,
    perMonth: active.reduce((sum, bill) => sum + monthlyEquivalent(bill.amount, bill.frequency), 0),
  };
}

/**
 * The active entries on Bills that come once a year, bills and subscriptions both (a yearly
 * subscription needs setting aside as much as a yearly bill): how many, a year of them, and that
 * over 12. Null with none.
 */
export function yearlyBillsOf(bills: readonly FactsBill[]): YearlyBills | null {
  const yearly = bills.filter(
    (bill) =>
      bill.frequency === 'yearly' &&
      bill.is_active !== 0 &&
      bill.is_active !== false &&
      finite(bill.amount) &&
      bill.amount > 0
  );
  if (yearly.length === 0) return null;
  const perYear = yearly.reduce((sum, bill) => sum + bill.amount, 0);
  return { count: yearly.length, perYear, perMonth: perYear / 12 };
}
