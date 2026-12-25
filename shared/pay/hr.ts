/**
 * Croatian pay rules, one entry a year. Every number names its law in docs/pay-rules.md, which also
 * says how to add a year. Read on 22 December 2026.
 *
 * The year is the one the pay arrives in: tax follows the rules on the day of payment (Income Tax
 * Act, article 24).
 */
import type { Cents, PayRules } from './types';

/** The highest monthly pension base is six average gross pays (Contributions Act, article 205). */
const capFrom = (averagePay: Cents): Cents => averagePay * 6;

interface YearNumbers {
  averagePay: Cents;
  capIsDerived: boolean;
  minimumWage: Cents;
}

const YEARS: Record<number, YearNumbers> = {
  // NN 150/25 no. 2237 states the base itself: 11,958.00. Minimum wage: NN 132/25 no. 1931.
  2026: { averagePay: 199300, capIsDerived: false, minimumWage: 105000 },
  // Average gross pay January to August 2026: NN 136/26 no. 1684. The order that states the base is
  // due in January 2027; until it is read, 12,996.00 is worked out. Minimum wage: NN 124/26 no. 1481.
  2027: { averagePay: 216600, capIsDerived: true, minimumWage: 113000 },
};

/** The years these rules cover, oldest first. */
export const HR_PAY_YEARS: readonly number[] = Object.keys(YEARS)
  .map(Number)
  .sort((a, b) => a - b);

function rulesOf(year: number, numbers: YearNumbers): PayRules {
  const cap = capFrom(numbers.averagePay);
  // Relief for low pay, article 21.a: on the first pillar's base only.
  const relief = { full: 30000, fullTo: 70000, to: 130000 };
  return {
    country: 'HR',
    currency: 'EUR',
    year,
    kinds: {
      salary: {
        withheld: {
          both: [
            { id: 'pillar1', rate: 1500, cap, relief },
            { id: 'pillar2', rate: 500, cap },
          ],
          first: [{ id: 'pillar1', rate: 2000, cap, relief }],
        },
        onTop: [{ id: 'health', rate: 1650 }],
        allowance: true,
        bands: 2,
        placeCut: true,
      },
      // A contract for work is "other income": half the rates, no allowance, the lower rate only.
      contract: {
        withheld: {
          both: [
            { id: 'pillar1', rate: 750 },
            { id: 'pillar2', rate: 250 },
          ],
          first: [{ id: 'pillar1', rate: 1000 }],
        },
        onTop: [{ id: 'health', rate: 750 }],
        allowance: false,
        bands: 1,
        placeCut: false,
      },
    },
    bands: [
      { month: 500000, year: 6000000 },
      { month: Infinity, year: Infinity },
    ],
    allowance: {
      month: 60000,
      children: [5, 7, 10, 14, 19, 25, 32, 40, 49],
      dependant: 5,
      disability: { none: 0, partial: 3, full: 10 },
    },
    settlement: { to25: 10000, to30: 5000, over30: 0 },
    minimumWage: numbers.minimumWage,
    capIsDerived: numbers.capIsDerived,
  };
}

/**
 * The rules for a year. A year past the last one known is counted with the last one, and
 * `rules.year` then differs from the year asked for: the page has to say so.
 */
export function hrPayRules(year: number): PayRules {
  const known = HR_PAY_YEARS.filter((y) => y <= year).at(-1) ?? HR_PAY_YEARS[0];
  return rulesOf(known, YEARS[known]);
}

/** What an employer may add to a salary without tax or contributions, up to a limit. */
export interface UntaxedExtra {
  id: 'award' | 'bonus' | 'meals' | 'holiday' | 'home' | 'gift';
  limit: Cents;
  /** What the limit is for: the whole year, each month paid, or each child up to 15. */
  per: 'year' | 'month' | 'child';
}

/**
 * The untaxed extras with a limit of their own (income tax rulebook, article 7: NN 143/23 and
 * 16/25). One-off payments and costs paid back against a receipt are not here. No new amounts were
 * published for 2027; the rulebook follows the changed act within 90 days, so look again then.
 */
export const HR_UNTAXED_EXTRAS: readonly UntaxedExtra[] = [
  { id: 'award', limit: 120000, per: 'year' },
  { id: 'bonus', limit: 70000, per: 'year' },
  { id: 'meals', limit: 120000, per: 'year' },
  { id: 'holiday', limit: 40000, per: 'year' },
  { id: 'home', limit: 7000, per: 'month' },
  { id: 'gift', limit: 14000, per: 'child' },
];

/** What a dependant may earn in a year and still count as one (Income Tax Act, article 17). */
export const HR_DEPENDANT_INCOME: Cents = 360000;

/** The highest monthly base pension contributions are charged on. */
export function pensionCap(rules: PayRules): Cents {
  return rules.kinds.salary.withheld.both[0].cap ?? Infinity;
}
