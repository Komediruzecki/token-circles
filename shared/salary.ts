/**
 * Which of a person's entries are their pay, and what arrived in a month.
 *
 * No category says it holds a salary: the app knows one by its name only. A category under one of
 * them counts too, whatever it is called ("Main job" under "Salary"). One kept out of totals never
 * does, nor does anything under it, and neither does an income entry filed under spending: that is
 * money back.
 *
 * Shared, so both runtimes' lists are read by one rule (the contract runs it on both).
 */
import { shiftMonth } from './calendarMonths';
import { isExcludedCategory } from './dataScope';

/** The names, without accents, capitals and extra spaces. "Plaća" and "Neto plaća" are here. */
export const SALARY_NAMES: readonly string[] = [
  'salary',
  'salaries',
  'salary eur',
  'wage',
  'wages',
  'paycheck',
  'payroll',
  'placa',
  'place',
  'neto placa',
];

/** A name as SALARY_NAMES writes it. */
export function plainName(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

export interface SalaryCategory {
  id: number;
  name: string;
  type?: string | null;
  parent_id?: number | null;
  exclude_from_totals?: unknown;
}

/** The categories whose income is pay. */
export function salaryCategoryIds(categories: readonly SalaryCategory[]): Set<number> {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const isPay = (category: SalaryCategory): boolean => {
    let named = false;
    // Up to the top, once each: a stored loop of parents ends the walk.
    const seen = new Set<number>();
    for (
      let at: SalaryCategory | undefined = category;
      at && !seen.has(at.id);
      at = at.parent_id ? byId.get(at.parent_id) : undefined
    ) {
      if (isExcludedCategory(at)) return false;
      seen.add(at.id);
      if (at.type === 'income' && SALARY_NAMES.includes(plainName(at.name))) named = true;
    }
    return named;
  };
  return new Set(
    categories.filter((category) => category.type === 'income' && isPay(category)).map((c) => c.id)
  );
}

export interface SalaryEntry {
  /** `YYYY-MM-DD`, the person's calendar. */
  date: string;
  type?: string | null;
  category_id?: number | null;
  amount: number;
  /** The amount in the app's currency, when the entry is in another one. */
  amount_local?: number | null;
  currency?: string | null;
}

export interface MonthPay {
  /** `YYYY-MM`. */
  month: string;
  payments: number;
  /** What they add up to in `currency`, in cents. */
  cents: number;
}

/** The first day that can count on `today`: the start of the month before. */
export const salarySince = (today: string): string => `${shiftMonth(today.slice(0, 7), -1)}-01`;

/**
 * The pay of this month, up to today, or of the month before when this one has none yet. Null when
 * neither has any, or when an entry is worth nothing known in `currency`: the app keeps no exchange
 * rates of its own, only what each entry was worth in `base`, the app's currency.
 */
export function latestMonthPay(
  entries: readonly SalaryEntry[],
  categories: ReadonlySet<number>,
  today: string,
  currency: string,
  base: string
): MonthPay | null {
  const pay = entries.filter(
    (entry) =>
      entry.type === 'income' &&
      typeof entry.category_id === 'number' &&
      categories.has(entry.category_id) &&
      entry.date >= salarySince(today) &&
      entry.date <= today
  );
  const thisMonth = today.slice(0, 7);
  const now = pay.filter((entry) => entry.date.startsWith(thisMonth));
  const counted = now.length > 0 ? now : pay;
  const first = counted[0];
  if (!first) return null;
  let cents = 0;
  for (const entry of counted) {
    const worth =
      base === currency
        ? (entry.amount_local ?? entry.amount)
        : entry.currency === currency
          ? entry.amount
          : null;
    if (worth === null) return null;
    cents += Math.round(worth * 100);
  }
  return { month: first.date.slice(0, 7), payments: counted.length, cents };
}
