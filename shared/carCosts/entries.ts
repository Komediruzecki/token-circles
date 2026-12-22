/**
 * What a car costs, read from the person's own entries, bills and loans.
 *
 * `carEntries` runs where the entries are, on the Worker or in the browser, and answers with sums:
 * a year of expenses grouped by category, payee and bill, the active bills, and the loans still
 * being repaid. `foundRows` turns that into the rows of the tick list, and `foundCosts` into the
 * car's parts, by what the person ticked (`CarPick`). Both runtimes share all three.
 *
 * - **The window** is the twelve calendar months before this one, and of those the tracked ones
 *   (shared/trackedMonths.ts). Fewer than MIN_MONTHS_FOR_AVERAGES make no average, so then only
 *   bills and loans are found.
 * - **An entry counts once.** Each goes to the first row that takes it: the bill it paid, a payee
 *   the person added, its category when that says one thing ("Fuel") or the person added it, what
 *   its payee's name says ("Example Petrol"), and last what is left of a category about cars or
 *   transport. So no row's amount depends on what else is ticked.
 * - **A loan's installments are no running cost.** An entry linked to a loan on Loans, or one that
 *   paid a bill naming a loan, is left out, and the loan's interest comes from its schedule. One filed
 *   under a category about cars, with neither, is known by its words or by its amount. It gets a row
 *   that asks and is not ticked.
 * - **Nor is the car's own price.** A single large entry under such a category is asked about too.
 * - Expenses only, and none under a category excluded from totals: money lent, and what someone
 *   else pays back, is not what the car cost.
 * - **What a bill or a loan says is not what was paid.** A row's cost goes by the bill's amount and
 *   the loan's schedule. What the person would keep without the car (`FoundCosts.held`) goes by the
 *   entries alone, as what they keep now does.
 */
import { addCalendarMonths } from '../calendarMonths';
import { excludedCategoryIds } from '../dataScope';
import { flowsPerMonth } from '../guidance/facts';
import { categoryLookup, holdsTransfers } from '../guidance/kinds';
import { amortize, loanStatus, roundToCent } from '../loanSchedule';
import { payeeKey, payeeText } from '../payeeText';
import { MIN_MONTHS_FOR_AVERAGES } from '../retirementSettings';
import { monthlyEquivalent } from '../subscriptionMath';
import { trackedMonthsOf } from '../trackedMonths';
import { convertWithStaticRates } from '../transactionPageRequest';
import { broadCategory, namesACarLoan, namesAnInstallment, whatItPays } from './words';
import type { TotalsCategory } from '../dataScope';
import type { LoanInput } from '../loanSchedule';
import type { PayeeTexts } from '../payeeText';
import type { DebtMonth, RunningPart } from './model';
import type { Seen } from './words';

const WINDOW = 12;

/** From this many euros on, one entry under a category about cars may be the car itself. */
const MAY_BE_THE_CAR = 2_000;

/** How close to a loan's payment an entry is to be that payment. */
const SAME_PAYMENT = 0.01;

// ── What a runtime reads ─────────────────────────────────────────────────────

/** An entry as either runtime stores it. */
export interface CarEntry extends PayeeTexts {
  id: number;
  date: string;
  type: string;
  amount: number;
  /** The amount in the base currency, when the entry was in another. */
  amount_local?: number | null;
  category_id?: number | null;
}

export interface CarEntriesInput {
  /** The person's date, YYYY-MM-DD. */
  today: string;
  /** Their base currency, which every amount here is in. */
  currency: string;
  /** Every entry from `windowStart` on, of any type: which months are tracked counts them all. */
  entries: readonly CarEntry[];
  categories: readonly (TotalsCategory & {
    id: number;
    name: string;
    type?: unknown;
    parent_id?: number | null;
    profile_id: number;
  })[];
  bills: readonly {
    id: number;
    name: string;
    amount: number;
    frequency?: string | null;
    is_active?: number | boolean | null;
    category_id?: number | null;
    loan_id?: number | null;
    profile_id: number;
  }[];
  /** Which bill an entry paid. */
  payments: readonly { bill_id: number; transaction_id?: number | null }[];
  /** Which loan an entry paid, linked on Loans, whatever it was: an installment, an extra, a fee. */
  loanPayments: readonly { loan_id: number; transaction_id?: number | null }[];
  loans: readonly { id: number; name: string; profile_id: number; terms: LoanInput }[];
}

/** The first day `carEntries` reads: twelve calendar months before this one. */
export const windowStart = (today: string): string =>
  addCalendarMonths(`${today.slice(0, 7)}-01`, -WINDOW);

// ── What it answers ──────────────────────────────────────────────────────────

/** A year of expenses with one category, one payee and one bill. */
export interface EntryGroup {
  category: number | null;
  /** The key a payee's entries go by (shared/payeeText.ts), '' for none. */
  payee: string;
  /** The payee as last written. */
  name: string;
  /** The bill these entries paid. */
  bill: number | null;
  /** What the payee's name, or else the description, says it paid for. */
  seen: Seen | null;
  /** The loan whose payment these entries are by their amount, when `seen` is an installment. */
  loan: number | null;
  entries: number;
  /** Cents in each of `CarEntries.months`. */
  cents: number[];
  /** Their sum as far as it is spending: none under a category that only moves money. */
  spent: number;
}

export interface EntryBill {
  id: number;
  name: string;
  profile: number;
  category: number | null;
  frequency: string;
  /** A year of it, in cents. */
  cents: number;
}

export interface EntryLoan {
  id: number;
  name: string;
  profile: number;
  /** Still owed today, in cents. */
  owed: number;
  /** The next payment, in cents. */
  payment: number;
  /** The months still to repay. */
  debt: DebtMonth[];
  /** What the entries that paid it come to over the months, as `EntryGroup.spent`. */
  spent: number;
}

export interface CarEntries {
  /** The months the sums run over, YYYY-MM, oldest first. */
  months: string[];
  groups: EntryGroup[];
  /** The categories the groups and the bills are in. */
  categories: { id: number; name: string; profile: number }[];
  bills: EntryBill[];
  loans: EntryLoan[];
  /**
   * What came in, and what of it was kept, a month on average over `months`, in cents. Null with no
   * average to make, or nothing that came in.
   */
  pay: { income: number; kept: number } | null;
}

const cents = (amount: number): number => Math.round(roundToCent(amount) * 100);

function loanFound(
  loan: CarEntriesInput['loans'][number],
  today: string,
  spent: number
): EntryLoan | null {
  const status = loanStatus(loan.terms, today);
  const owed = cents(status.remaining_balance);
  if (!(owed > 0)) return null;
  let before = owed;
  const debt = amortize(loan.terms)
    .filter((row) => row.date === '' || row.date > today)
    .map((row): DebtMonth => {
      const left = cents(row.balance);
      // An extra payment repays principal too, so it is what the balance falls by.
      const month = { interest: cents(row.interest), principal: before - left, left };
      before = left;
      return month;
    });
  return {
    id: loan.id,
    name: loan.name,
    profile: loan.profile_id,
    owed,
    payment: cents(status.monthly_payment),
    debt,
    spent,
  };
}

interface LoanPayment {
  loan: number;
  payment: number;
}

/**
 * What the loans' payments were from `first` to `today`, a loan repaid since then included. A loan
 * named after a car comes first, for one of another loan with the same payment.
 */
function paymentsSince(
  loans: CarEntriesInput['loans'],
  first: string,
  today: string
): LoanPayment[] {
  const byName = [...loans].sort(
    (a, b) => Number(namesACarLoan(b.name)) - Number(namesACarLoan(a.name))
  );
  return byName.flatMap((loan) => {
    const due = amortize(loan.terms).filter((row) => row.date >= first && row.date <= today);
    const paid = new Set(due.map((row) => cents(row.payment)));
    return [...paid]
      .filter((payment) => payment > 0)
      .map((payment) => ({ loan: loan.id, payment }));
  });
}

/** The loan `amount` is a payment of, to within `SAME_PAYMENT`: the closest one. */
function loanPaidBy(amount: number, payments: readonly LoanPayment[]): number | null {
  const off = (one: LoanPayment) => Math.abs(amount - one.payment);
  let closest: LoanPayment | null = null;
  for (const one of payments) {
    if (off(one) > one.payment * SAME_PAYMENT) continue;
    if (closest === null || off(one) < off(closest)) closest = one;
  }
  return closest?.loan ?? null;
}

export function carEntries(input: CarEntriesInput): CarEntries {
  const { today } = input;
  const thisMonth = today.slice(0, 7);
  const first = windowStart(today);
  const inWindow = input.entries.filter((entry) => {
    const day = entry.date.slice(0, 10);
    return day >= first && day.slice(0, 7) < thisMonth;
  });
  const tracked = trackedMonthsOf(inWindow.map((entry) => entry.date));
  const months = tracked.length >= MIN_MONTHS_FOR_AVERAGES ? tracked : [];
  const monthAt = new Map(months.map((month, index) => [month, index]));

  const excluded = excludedCategoryIds(input.categories);
  const lookup = categoryLookup(input.categories);
  const repaying = new Map(
    input.bills.flatMap((bill) => (bill.loan_id == null ? [] : [[bill.id, bill.loan_id] as const]))
  );
  const billOf = new Map(
    input.payments.flatMap((paid) =>
      paid.transaction_id == null ? [] : [[paid.transaction_id, paid.bill_id] as const]
    )
  );
  const loanOf = new Map(
    input.loanPayments.flatMap((paid) =>
      paid.transaction_id == null ? [] : [[paid.transaction_id, paid.loan_id] as const]
    )
  );

  const aboutCars = new Set(
    input.categories.filter((one) => broadCategory(one.name) !== null).map((one) => one.id)
  );
  const payments = paymentsSince(input.loans, first, today);
  const large = convertWithStaticRates(MAY_BE_THE_CAR * 100, 'EUR', input.currency) ?? Infinity;
  /** What an entry under a category about cars says, or that it may have bought the car. */
  const buysOrRuns = (said: Seen | null, texts: readonly string[], amount: number) => {
    if (said === null) {
      const same = loanPaidBy(amount, payments) !== null;
      if (same || texts.some(namesAnInstallment)) return 'installment';
    }
    // A dealer can have a workshop's name.
    const repair = said === null || said === 'service' || said === 'garage';
    return repair && amount >= large ? 'price' : said;
  };

  const repaid = new Map<number, number>();
  const groups = new Map<string, EntryGroup & { last: string }>();
  for (const entry of inWindow) {
    const at = monthAt.get(entry.date.slice(0, 7));
    if (at === undefined || entry.type !== 'expense') continue;
    const category = entry.category_id ?? null;
    if (category !== null && excluded.has(category)) continue;
    const amount = cents(entry.amount_local ?? entry.amount);
    const spent = category !== null && holdsTransfers(lookup(category), lookup) ? 0 : amount;
    const bill = billOf.get(entry.id) ?? null;
    const repays = loanOf.get(entry.id) ?? (bill === null ? undefined : repaying.get(bill));
    if (repays !== undefined) {
      repaid.set(repays, (repaid.get(repays) ?? 0) + spent);
      continue;
    }
    const name = payeeText(entry);
    const payee = payeeKey(name);
    const texts = [name, entry.description ?? ''];
    const paid = whatItPays(name, { payee: Boolean(entry.beneficiary?.trim()) });
    // A station named in the description settles who "Ina" is.
    const said = paid === null || paid === 'station' ? (whatItPays(texts[1]) ?? paid) : paid;
    const seen =
      category !== null && aboutCars.has(category) ? buysOrRuns(said, texts, amount) : said;
    const loan = seen === 'installment' ? loanPaidBy(amount, payments) : null;
    const key = JSON.stringify([category, payee, bill, seen, loan]);
    let group = groups.get(key);
    if (!group) {
      group = {
        category,
        payee,
        name,
        bill,
        seen,
        loan,
        entries: 0,
        cents: months.map(() => 0),
        spent: 0,
        last: '',
      };
      groups.set(key, group);
    }
    group.entries += 1;
    group.cents[at] += amount;
    group.spent += spent;
    if (entry.date >= group.last) {
      group.last = entry.date;
      group.name = name;
    }
  }

  const found = [...groups.entries()]
    .sort(([a, one], [b, two]) => yearOf(two.cents) - yearOf(one.cents) || (a < b ? -1 : 1))
    .map(([, { last: _last, ...group }]) => group);
  const bills = input.bills
    .filter((bill) => (bill.is_active ?? 1) && bill.loan_id == null)
    .map((bill) => ({
      id: bill.id,
      name: bill.name,
      profile: bill.profile_id,
      category: bill.category_id ?? null,
      frequency: bill.frequency || 'monthly',
      cents: Math.round(monthlyEquivalent(Number(bill.amount) || 0, bill.frequency) * 1200),
    }))
    .sort((a, b) => a.id - b.id);
  const flows = flowsPerMonth({ transactions: inWindow, categories: input.categories }, months);
  const used = new Set([...found, ...bills].map((one) => one.category));
  return {
    months,
    groups: found,
    categories: input.categories
      .filter((category) => used.has(category.id))
      .map(({ id, name, profile_id }) => ({ id, name, profile: profile_id }))
      .sort((a, b) => a.id - b.id),
    bills,
    loans: input.loans
      .flatMap((loan) => loanFound(loan, today, repaid.get(loan.id) ?? 0) ?? [])
      .sort((a, b) => a.id - b.id),
    pay:
      flows.income > 0
        ? { income: cents(flows.income), kept: cents(flows.income - flows.spending) }
        : null,
  };
}

const yearOf = (byMonth: readonly number[]): number =>
  byMonth.reduce((sum, amount) => sum + amount, 0);

// ── What the person ticks ────────────────────────────────────────────────────

/** Where a row of the tick list comes from. */
export const PICK_KINDS = ['category', 'rest', 'payee', 'seen', 'bill', 'loan'] as const;
export type PickKind = (typeof PICK_KINDS)[number];

/** What a pick can say: a part of the car's year, the loan that bought it, or not the car's. */
export type PickPart = RunningPart | 'loan' | null;

/**
 * One decision of the tick list. `id` is the category's, bill's or loan's id, a payee's key, or
 * what a payee's name was seen to say (`Seen`). `rest` is what is left of a broad category once its
 * payees that say something are taken out.
 */
export interface CarPick {
  from: PickKind;
  id: number | string;
  part: PickPart;
}

export interface FoundRow {
  from: PickKind;
  id: number | string;
  /** The category's, bill's, loan's or payee's name; '' for `seen` with several payees. */
  name: string;
  /** Whose it is; null for payees, who can be in several profiles. */
  profile: number | null;
  entries: number;
  payees: number;
  /** Cents in each month of the window; empty for a bill or a loan. */
  byMonth: number[];
  /** A bill's year, or a year of a loan's payments, in cents; 0 for the others. */
  yearly: number;
  frequency: string | null;
  loan: EntryLoan | null;
  /** What its entries come to over the months, as `EntryGroup.spent`: for a bill, what paid it. */
  spent: number;
  /** Of that, what is a loan's payment by its amount, under the loan's id. */
  repaid: Record<number, number>;
  /** The part the names suggest, and whether they say it plainly enough to tick beforehand. */
  part: PickPart;
  tick: boolean;
  /** What to ask when the name could mean two things. A `lease` has no car loan on record. */
  doubt: 'gas' | 'garage' | 'station' | 'transit' | 'installment' | 'lease' | 'price' | null;
}

const RUNS_ALL_YEAR: readonly PickPart[] = ['energy', 'parking', 'tolls'];

/**
 * A year of a row as the part it pays for, in cents. A window shorter than a year is stretched to
 * one for what is paid all year long, and for whatever was paid in every month of it. An insurance
 * paid once in three months is a year's already, so it stays as it is.
 */
export function rowYear(row: FoundRow, part: PickPart = row.part): number {
  if (row.byMonth.length === 0) return row.yearly;
  const sum = yearOf(row.byMonth);
  const steady = RUNS_ALL_YEAR.includes(part) || row.byMonth.every((amount) => amount !== 0);
  return steady ? Math.round((sum * WINDOW) / row.byMonth.length) : sum;
}

const keyOf = (from: PickKind, id: number | string): string => `${from}:${id}`;

/** What the person decided about a row, if they did. */
export function pickOf(
  picks: readonly CarPick[],
  row: Pick<FoundRow, 'from' | 'id'>
): CarPick | undefined {
  return picks.find((pick) => pick.from === row.from && pick.id === row.id);
}

/**
 * The rows of the tick list, dearest first within what is suggested, asked about and set aside.
 * `picks` adds the categories and payees the person chose themselves; every other pick only says
 * what a row is.
 */
export function foundRows(found: CarEntries, picks: readonly CarPick[]): FoundRow[] {
  const categories = new Map(found.categories.map((category) => [category.id, category]));
  const added = new Set(picks.map((pick) => keyOf(pick.from, pick.id)));
  const nameOf = (id: number | null) => (id === null ? '' : (categories.get(id)?.name ?? ''));
  const aboutCars = (id: number | null) => broadCategory(nameOf(id)) === 'car';

  const rows = new Map<string, FoundRow & { names: Set<string> }>();
  const row = (from: PickKind, id: number | string, make: Partial<FoundRow>) => {
    const key = keyOf(from, id);
    let made = rows.get(key);
    if (!made) {
      made = {
        from,
        id,
        name: '',
        profile: null,
        entries: 0,
        payees: 0,
        byMonth: [],
        yearly: 0,
        frequency: null,
        loan: null,
        spent: 0,
        repaid: {},
        part: null,
        tick: false,
        doubt: null,
        names: new Set(),
        ...make,
      };
      rows.set(key, made);
    }
    return made;
  };
  /** The part a name suggests, ticked when it is plain. */
  const onRecord = found.loans.some(
    (loan) => namesACarLoan(loan.name) || added.has(keyOf('loan', loan.id))
  );
  const says = (seen: Seen | null): Pick<FoundRow, 'part' | 'tick' | 'doubt'> => {
    if (seen === 'installment') {
      return { part: null, tick: false, doubt: onRecord ? 'installment' : 'lease' };
    }
    if (seen === 'price') return { part: 'service', tick: false, doubt: 'price' };
    if (seen === 'gas') return { part: 'energy', tick: false, doubt: 'gas' };
    if (seen === 'garage') return { part: 'parking', tick: false, doubt: 'garage' };
    if (seen === 'station') return { part: 'energy', tick: false, doubt: 'station' };
    if (seen === 'transit') return { part: null, tick: false, doubt: 'transit' };
    return { part: seen, tick: seen !== null, doubt: null };
  };

  for (const bill of found.bills) {
    const seen =
      whatItPays(bill.name, { aboutCars: aboutCars(bill.category), payee: true }) ??
      whatItPays(nameOf(bill.category));
    if (seen === null && !added.has(keyOf('bill', bill.id))) continue;
    row('bill', bill.id, {
      name: bill.name,
      profile: bill.profile,
      yearly: bill.cents,
      frequency: bill.frequency,
      ...says(seen),
    });
  }

  const add = (into: FoundRow, group: EntryGroup) => {
    into.entries += group.entries;
    into.spent += group.spent;
    if (group.loan !== null) {
      into.repaid[group.loan] = (into.repaid[group.loan] ?? 0) + group.spent;
    }
  };
  for (const group of found.groups) {
    const category = nameOf(group.category);
    const plain = category === '' ? null : whatItPays(category);
    const broad = category === '' ? null : broadCategory(category);
    let into: FoundRow & { names: Set<string> };
    if (group.bill !== null && rows.has(keyOf('bill', group.bill))) {
      // The bill's own amount is its cost; what it paid is only kept out of the other rows.
      add(rows.get(keyOf('bill', group.bill))!, group);
      continue;
    } else if (group.payee !== '' && added.has(keyOf('payee', group.payee))) {
      into = row('payee', group.payee, { name: group.name, ...says(group.seen) });
    } else if (group.seen === 'installment' || group.seen === 'price') {
      // Ahead of its category, even one the person added whole.
      into = row('seen', group.seen, says(group.seen));
    } else if (
      group.category !== null &&
      (plain !== null || added.has(keyOf('category', group.category)))
    ) {
      into = row('category', group.category, {
        name: category,
        profile: categories.get(group.category)?.profile ?? null,
        ...says(plain),
      });
    } else if (group.seen !== null) {
      into = row('seen', group.seen, says(group.seen));
    } else if (group.category !== null && broad !== null) {
      into = row('rest', group.category, {
        name: category,
        profile: categories.get(group.category)?.profile ?? null,
        part: broad === 'car' ? 'service' : null,
        tick: broad === 'car',
      });
    } else continue;
    add(into, group);
    into.names.add(group.name);
    into.byMonth = found.months.map((_, at) => (into.byMonth[at] ?? 0) + group.cents[at]);
  }

  for (const loan of found.loans) {
    const named = namesACarLoan(loan.name);
    if (!named && !added.has(keyOf('loan', loan.id))) continue;
    row('loan', loan.id, {
      name: loan.name,
      profile: loan.profile,
      yearly: loan.payment * WINDOW,
      loan,
      spent: loan.spent,
      part: 'loan',
      tick: named,
    });
  }

  // One car was bought with one loan: the one with the most left to repay.
  const loans = [...rows.values()].filter((one) => one.tick && one.loan !== null);
  loans.sort((a, b) => b.loan!.owed - a.loan!.owed);
  for (const one of loans.slice(1)) one.tick = false;

  // Someone with one category "Car" and no petrol station in it: most of a car's entries are fuel.
  const energy = [...rows.values()].some((one) => one.part === 'energy' && one.tick);
  for (const one of rows.values()) {
    if (one.from === 'rest' && one.part === 'service' && !energy) one.part = 'energy';
  }

  // A policy or a registration kept as a bill and paid from entries the bill never matched is one
  // cost found twice: the bill is the one ticked.
  const billed = new Set(
    [...rows.values()].filter((one) => one.from === 'bill' && one.tick).map((one) => one.part)
  );
  for (const one of rows.values()) {
    if (one.from === 'bill' || !one.tick || !billed.has(one.part)) continue;
    if (one.part === 'insurance' || one.part === 'registration') one.tick = false;
  }

  const rank = (one: FoundRow) => (one.tick ? 0 : one.doubt === 'transit' ? 2 : 1);
  return [...rows.values()]
    .map(({ names, ...one }) => ({
      ...one,
      payees: names.size,
      name: one.from === 'seen' && names.size === 1 ? [...names][0] : one.name,
    }))
    .filter((one) => one.from === 'bill' || one.from === 'loan' || rowYear(one) > 0)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        Number(a.from === 'loan') - Number(b.from === 'loan') ||
        rowYear(b) - rowYear(a) ||
        (keyOf(a.from, a.id) < keyOf(b.from, b.id) ? -1 : 1)
    );
}

/**
 * What can still be put on the list: every category, payee, bill and loan with no row of its own,
 * each as the row it would become. Dearest first.
 */
export function addable(found: CarEntries, picks: readonly CarPick[]): FoundRow[] {
  const listed = new Set(foundRows(found, picks).map((row) => keyOf(row.from, row.id)));
  const as = (from: PickKind, ids: readonly (number | string)[]): FoundRow[] =>
    foundRows(found, [...picks, ...ids.map((id) => ({ from, id, part: null }))]).filter(
      (row) => row.from === from && !listed.has(keyOf(from, row.id))
    );
  // A payee named like a category is that category's entries over again.
  const named = new Set(found.categories.map((category) => payeeKey(category.name)));
  const payees = new Set(
    found.groups.map((group) => group.payee).filter((payee) => payee !== '' && !named.has(payee))
  );
  return [
    ...as(
      'category',
      found.categories.map((category) => category.id)
    ),
    ...as('payee', [...payees]),
    ...as(
      'bill',
      found.bills.map((bill) => bill.id)
    ),
    ...as(
      'loan',
      found.loans.map((loan) => loan.id)
    ),
  ].sort((a, b) => rowYear(b) - rowYear(a) || (keyOf(a.from, a.id) < keyOf(b.from, b.id) ? -1 : 1));
}

/** What the ticked rows come to, for ./plan.ts. */
export interface FoundCosts {
  /** A year of each part something was ticked for, in cents. */
  running: Partial<Record<RunningPart, { cents: number; source: 'entries' | 'bill' }>>;
  loan: EntryLoan | null;
  /**
   * What the person's own entries hold for all of it, a month on average over the tracked months, in
   * cents: what they would keep more of without this car. Zero for a bill or a loan that no entry
   * paid, as `CarEntries.pay` never had it taken off.
   */
  held: number;
}

export function foundCosts(found: CarEntries, picks: readonly CarPick[]): FoundCosts {
  const costs: FoundCosts = { running: {}, loan: null, held: 0 };
  const rows = foundRows(found, picks);
  const partOf = (row: FoundRow) => pickOf(picks, row)?.part ?? null;
  for (const row of rows) {
    const part = partOf(row);
    if (part === null) continue;
    if (part === 'loan') {
      costs.loan ??= row.loan;
      continue;
    }
    const before = costs.running[part];
    costs.running[part] = {
      cents: (before?.cents ?? 0) + rowYear(row, part),
      source: row.from === 'bill' && before?.source !== 'entries' ? 'bill' : 'entries',
    };
  }
  // Each entry once: with its row when that is ticked, else with the loan it repaid.
  const { loan } = costs;
  let spent = 0;
  for (const row of rows) {
    const counts = row.from === 'loan' ? row.id === loan?.id : partOf(row) !== null;
    if (counts) spent += row.spent;
    else if (loan) spent += row.repaid[loan.id] ?? 0;
  }
  costs.held = Math.round(spent / Math.max(1, found.months.length));
  return costs;
}
