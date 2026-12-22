/**
 * Net worth: what a person owns at today's value, less what they still owe. One rule for both
 * runtimes, for every day it is asked about: the Dashboard's figure and its change, the 12-month
 * line, GET /api/dashboard/net-worth and the AI tools' overview.
 *
 *   net worth = money accounts + property - what each counted loan owes that day
 *
 * - **Money accounts** are every account that is not a property: giro, savings, investment, cash,
 *   credit cards (below zero when money is owed on them), and a type this build does not know.
 *   Each counts at its balance, as net worth always summed them.
 * - **Property** is an account of type `property`: a home, a car. Its balance is its value; a new
 *   value is a balance check on its day. It counts from its first value on (its starting date, its
 *   first check, or the day it was made), and nothing is guessed before it. `in_net_worth` 0
 *   leaves it out, and every loan that names it with it.
 * - **A loan** counts with its unpaid principal, never the sum borrowed nor the interest still to
 *   come: nothing before the payout (without a payout date, before a month ahead of the first
 *   payment), the principal until the first payment, then the balance after the last due date that
 *   has passed, from the loan's own schedule (shared/loanSchedule.ts). `in_net_worth` 1 counts it,
 *   0 leaves it out, null is not answered yet and does not count: every loan saved before
 *   migration 0075 starts there, so no figure drops overnight. A loan that names a property is left
 *   out while its property is.
 *
 * The day an installment is paid, money falls by the installment and the loan by its principal:
 * net worth moves by the interest alone.
 *
 * Every sum is to the cent (shared/money.ts toCents).
 */
import { isMoneyAccount, isPropertyAccount } from './accountKinds';
import { balanceAsOf, startingDayOf } from './balanceAnchors';
import type { AnchorLike, RowEffect } from './balanceAnchors';
import { addCalendarMonths, amortize } from './loanSchedule';
import type { LoanInput } from './loanSchedule';
import { toCents } from './money';
import { addDays } from './calendarMonths';

export { isMoneyAccount, isPropertyAccount, PROPERTY_ACCOUNT_TYPE } from './accountKinds';

/** A stored flag: 1 or true is on, 0 or false is off, anything else (NULL) not answered. */
export function netWorthFlag(raw: unknown): 1 | 0 | null {
  if (raw === 1 || raw === true || raw === '1' || raw === 'true') return 1;
  if (raw === 0 || raw === false || raw === '0' || raw === 'false') return 0;
  return null;
}

/** An account as net worth reads it, in either runtime. */
export interface NetWorthAccount {
  id: number;
  name?: string | null;
  type?: unknown;
  /** The stored balance: today's, as the Accounts page shows it. */
  balance?: number | null;
  /** Property only: 0 leaves it out. 1 or none counts it. */
  in_net_worth?: unknown;
  starting_balance?: number | null;
  starting_date?: string | null;
  /** The day it was made on the person's calendar: a property's first day when it has no other. */
  created_day?: string | null;
  /**
   * Its balance checks, oldest first, and the rows that moved it: given, a property's value on a day
   * in the past is worked out from them (shared/balanceAnchors.ts balanceAsOf); left out, every day
   * reads the stored balance.
   */
  anchors?: readonly AnchorLike[];
  effects?: readonly RowEffect[];
}

/** A loan as net worth reads it: its row's flags and its schedule's input. */
export interface NetWorthLoan {
  id: number;
  name?: string | null;
  in_net_worth?: unknown;
  property_account_id?: unknown;
  /** The loan as the schedule reads it, with its rate periods and extra payments. */
  engine: LoanInput;
}

/** Whether a loan counts: counted, left out (by its switch or its property's), or not answered. */
export type LoanInNetWorth = 'counted' | 'left_out' | 'unanswered';

/** The parts of net worth on one day. `loans` is what the counted loans owe, as a positive sum. */
export interface NetWorthParts {
  total: number;
  money: number;
  property: number;
  loans: number;
  /** What the loans that do not count owe: left out, or not answered yet. */
  leftOut: number;
}

/** A property on one day: its value, and what the counted loans that name it still owe. */
export interface PropertyLine {
  id: number;
  name: string;
  value: number;
  counts: boolean;
  /** What its counted loans owe that day; 0 with none. */
  owed: number;
  /** Its value less what its counted loans owe ("€50,000 of it yours"); null without such a loan. */
  yours: number | null;
}

/** A loan on one day: what it owes and whether that counts. */
export interface LoanLine {
  id: number;
  name: string;
  owed: number;
  status: LoanInNetWorth;
  property_account_id: number | null;
  /** The loan's own answer, 1, 0 or null: a loan answered 1 moves with its property's switch. */
  answer: 1 | 0 | null;
}

/** Each property and each loan on one day, for the lists behind the figure. */
export interface NetWorthLines {
  properties: PropertyLine[];
  loans: LoanLine[];
  /**
   * A counted loan that reads as a housing loan names no property: the figure holds the home's
   * debt without the home. The Property part then asks for the home's value, until a property is
   * tied to the loan. A car of one's own does not answer for the home.
   */
  asksForHome: boolean;
}

/**
 * What the loan owes at the end of `day` (YYYY-MM-DD), from its own schedule, to the cent: 0
 * before the payout, the principal until the first payment, then the balance after the last due
 * date on or before `day`; 0 once it is paid off.
 */
export function loanOwedOn(engine: LoanInput, day: string): number {
  return owedReader(engine)(day);
}

/** `loanOwedOn` for one loan, its schedule worked out once for any number of days. */
export function owedReader(engine: LoanInput): (day: string) => number {
  const rows = amortize(engine);
  const borrowed = Number(engine.principal);
  const principal = borrowed > 0 && borrowed < Infinity ? borrowed : 0;
  const payout = payoutDayOf(engine);
  return (day) => {
    if (payout !== null && day < payout) return 0;
    let owed = principal;
    for (const row of rows) {
      if (row.date === '' || row.date > day) break;
      owed = row.balance;
    }
    return toCents(Math.max(owed, 0));
  };
}

/**
 * The day the loan was paid out: its payout date, or without one, a month ahead of its first
 * payment. Null when neither can be read, and then it owes from the start.
 */
export function payoutDayOf(engine: Pick<LoanInput, 'payout_date' | 'start_date'>): string | null {
  const payout = typeof engine.payout_date === 'string' ? engine.payout_date.slice(0, 10) : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(payout)) return payout;
  const start = typeof engine.start_date === 'string' ? engine.start_date.slice(0, 10) : '';
  const before = addCalendarMonths(start, -1);
  return before === '' ? null : before;
}

/** Whether a property counts in net worth: its own switch, on unless it is 0. */
export function propertyCounts(account: Pick<NetWorthAccount, 'type' | 'in_net_worth'>): boolean {
  return isPropertyAccount(account.type) && netWorthFlag(account.in_net_worth) !== 0;
}

/**
 * The first day a property has a value: its starting date, its first balance check, or the day it
 * was made, whichever is known and earliest. Null when none is: it then counts on every day.
 */
export function propertyFirstDay(account: NetWorthAccount): string | null {
  const days = [
    startingDayOf(account.starting_date),
    account.anchors?.[0]?.as_of_date ?? null,
    account.created_day ?? null,
  ].filter((day): day is string => typeof day === 'string' && day !== '');
  if (days.length === 0) return null;
  return days.reduce((first, day) => (day < first ? day : first));
}

/** A property's value at the end of `day`: 0 before its first value, to the cent. */
export function propertyValueOn(account: NetWorthAccount, day: string): number {
  const first = propertyFirstDay(account);
  if (first !== null && day < first) return 0;
  const stored = Number(account.balance) || 0;
  if (account.anchors === undefined) return toCents(stored);
  // Without a check, the stored balance is its starting value plus every row: the value on a day
  // is that balance less the rows after it, whatever starting balance the row holds.
  if (account.anchors.length === 0) {
    let value = stored;
    for (const effect of account.effects ?? []) if (effect.date > day) value -= effect.delta;
    return toCents(value);
  }
  return balanceAsOf(
    account.anchors,
    account.effects ?? [],
    Number(account.starting_balance) || 0,
    day,
    account.starting_date ?? null
  );
}

/**
 * Whether a loan counts: its own answer, and while it names one of these properties, that
 * property's switch too. A link to an account that is not a property here is read as none.
 */
export function loanInNetWorth(
  loan: Pick<NetWorthLoan, 'in_net_worth' | 'property_account_id'>,
  propertiesById: ReadonlyMap<number, NetWorthAccount>
): LoanInNetWorth {
  const flag = netWorthFlag(loan.in_net_worth);
  if (flag === null) return 'unanswered';
  if (flag === 0) return 'left_out';
  const property = propertyOf(loan, propertiesById);
  return property && !propertyCounts(property) ? 'left_out' : 'counted';
}

function propertyOf(
  loan: Pick<NetWorthLoan, 'property_account_id'>,
  propertiesById: ReadonlyMap<number, NetWorthAccount>
): NetWorthAccount | null {
  const id = Number(loan.property_account_id);
  const account = Number.isInteger(id) && id > 0 ? propertiesById.get(id) : undefined;
  return account && isPropertyAccount(account.type) ? account : null;
}

/**
 * The property switch a loan's write sets, so a home and its loan count together: when the write
 * gives the loan an answer or a property (`edit` holds `in_net_worth` or `property_account_id`)
 * and the loan, as it is after it (`loanAfter`), names a property and has an answer, that
 * property's `in_net_worth` becomes the loan's. Null when nothing follows.
 */
export function propertySwitchAfterLoanWrite(
  edit: Readonly<Record<string, unknown>>,
  loanAfter: Readonly<Record<string, unknown>>
): { account_id: number; in_net_worth: 1 | 0 } | null {
  if (!('in_net_worth' in edit) && !('property_account_id' in edit)) return null;
  const id = Number(loanAfter.property_account_id);
  const flag = netWorthFlag(loanAfter.in_net_worth);
  if (!Number.isInteger(id) || id <= 0 || flag === null) return null;
  return { account_id: id, in_net_worth: flag };
}

/**
 * The net worth fields a loan's body sends, whatever the loan already holds: a write that answers
 * again, or names its property again, still takes the property's switch along with it
 * (propertySwitchAfterLoanWrite). A loan whose own flag is already 1 and whose home was left out
 * by the home's switch comes back in with it this way.
 */
export function netWorthFieldsSent(body: unknown): Record<string, unknown> {
  const record = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const sent: Record<string, unknown> = {};
  if (record.in_net_worth !== undefined) sent.in_net_worth = record.in_net_worth;
  if (record.property_account_id !== undefined) {
    sent.property_account_id = record.property_account_id;
  }
  return sent;
}

/**
 * Words in a loan's name that say it paid for a home: English, and the Croatian the app's people
 * write ("stambeni kredit", "stan"). Loans carry no kind, so the name decides.
 */
const HOUSING_NAME =
  /\b(mortgage|home|house|housing|apartment|flat|stambeni|stambenog|stan|stana|kuca|kuce|kuci|kucu)\b/;

/** Whether a loan's name says it paid for a home. */
export function isHousingLoanName(name: unknown): boolean {
  if (typeof name !== 'string') return false;
  const plain = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return HOUSING_NAME.test(plain);
}

/**
 * A person's accounts and loans, read once and asked about any number of days: today's figure,
 * the ends of two months for the change, the twelve ends of the months for the line.
 */
export interface NetWorthBook {
  /** The parts on `day`, with `money` as the caller worked it out for that day. */
  on(day: string, money: number): NetWorthParts;
  /** Each property and loan on `day`. */
  lines(day: string): NetWorthLines;
  /** What the property and the loans add to money on `day`: property - counted loans. */
  beyondMoney(day: string): number;
}

/** The book for these accounts and loans: the scope's own, Totals only profiles' included. */
export function netWorthBook(
  accounts: readonly NetWorthAccount[],
  loans: readonly NetWorthLoan[]
): NetWorthBook {
  const properties = accounts.filter((account) => isPropertyAccount(account.type));
  const propertiesById = new Map(properties.map((account) => [account.id, account]));
  const readers = loans.map((loan) => ({
    loan,
    owed: owedReader(loan.engine),
    status: loanInNetWorth(loan, propertiesById),
    property: propertyOf(loan, propertiesById),
  }));

  const sums = (day: string) => {
    let property = 0;
    for (const account of properties) {
      if (propertyCounts(account)) property += propertyValueOn(account, day);
    }
    let owed = 0;
    let leftOut = 0;
    for (const reader of readers) {
      const amount = reader.owed(day);
      if (reader.status === 'counted') owed += amount;
      else leftOut += amount;
    }
    return { property: toCents(property), loans: toCents(owed), leftOut: toCents(leftOut) };
  };

  return {
    on(day, money) {
      const { property, loans: owed, leftOut } = sums(day);
      const cash = toCents(money);
      return {
        total: toCents(cash + property - owed),
        money: cash,
        property,
        loans: owed,
        leftOut,
      };
    },
    beyondMoney(day) {
      const { property, loans: owed } = sums(day);
      return toCents(property - owed);
    },
    lines(day) {
      const loanLines: LoanLine[] = readers.map((reader) => ({
        id: reader.loan.id,
        name: String(reader.loan.name ?? ''),
        owed: reader.owed(day),
        status: reader.status,
        property_account_id: reader.property ? reader.property.id : null,
        answer: netWorthFlag(reader.loan.in_net_worth),
      }));
      const propertyLines: PropertyLine[] = properties.map((account) => {
        const counts = propertyCounts(account);
        let owed = 0;
        let named = false;
        for (const line of loanLines) {
          if (line.property_account_id !== account.id || line.status !== 'counted') continue;
          owed += line.owed;
          named = true;
        }
        const value = propertyValueOn(account, day);
        return {
          id: account.id,
          name: String(account.name ?? ''),
          value,
          counts,
          owed: toCents(owed),
          yours: named ? toCents(value - owed) : null,
        };
      });
      const asksForHome = loanLines.some(
        (line, i) =>
          line.status === 'counted' &&
          line.owed > 0 &&
          line.property_account_id === null &&
          isHousingLoanName(readers[i].loan.name)
      );
      return { properties: propertyLines, loans: loanLines, asksForHome };
    },
  };
}

/**
 * Loans largest first, then by id: one order for both runtimes, whatever order their stores read
 * the loans in (the Worker newest first, local-first by id). A new list; `rows` is left as it is.
 */
export function largestOwedFirst<T extends { id: number; owed: number }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.owed - a.owed || a.id - b.id);
}

/** The money accounts' balances today, summed to the cent: what net worth summed before 0075. */
export function moneyToday(accounts: readonly Pick<NetWorthAccount, 'type' | 'balance'>[]): number {
  let sum = 0;
  for (const account of accounts) {
    if (isMoneyAccount(account.type)) sum += Number(account.balance) || 0;
  }
  return toCents(sum);
}

/**
 * The day a month's point stands for: its last day, or `today` while the month runs, so a payment
 * due later this month is not counted as made.
 */
export function monthPointDay(month: string, today: string): string {
  const next = addCalendarMonths(`${month}-01`, 1);
  const end = next === '' ? today : addDays(next, -1);
  return end > today ? today : end;
}
