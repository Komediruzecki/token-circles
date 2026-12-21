/**
 * Where a category's spending ends the month: one forecast for the Budgets page's month-end
 * forecast and its flagged category, and for Progress's "running hot" advice.
 *
 *   forecast = spent so far + its bills still due this month + the pace of the rest
 *
 * The rest is what the category spent apart from its bills' payments this month
 * (shared/billsDue.ts `billsByCategory`), and its pace is that over the days gone, or over
 * PACE_MIN_DAYS while fewer have, carried over the days left. Over the days gone alone, one 120
 * shop on the 1st forecast 3,720; over a week it is about a month of weekly shops. A bill is paid once, so it is never carried forward: rent paid on the 1st at
 * exactly its budget finishes the month at its budget, whatever the category is called.
 *
 * What it replaces: both pages carried the whole of what was spent forward at the month's pace,
 * bills included, and Budgets left out only categories whose name matched housing, rent or
 * mortgage. Rent filed under "Najam" was carried forward, and money given to "Parents" never was.
 */
import type { CategoryBills } from './billsDue';

/** The fewest days a pace is measured over: a week, so one shop is not read as a daily habit. */
export const PACE_MIN_DAYS = 7;

/** To the cent: the charges and the bills are added in different orders. */
const cents = (amount: number): number => Math.round(amount * 100) / 100;

export interface ForecastInput {
  /** What the category spent this month so far. */
  spent: number;
  /** Its bills this month (billsByCategory); none when it has no bills. */
  bills?: CategoryBills | null;
  /** The day the month is read on: today in this month, its last day for a month gone by. */
  day: number;
  daysInMonth: number;
}

export interface Forecast {
  /** Spending by the month's end. */
  projected: number;
  /** Of `spent`, what was not a bill's payment: the part carried forward at its pace. */
  rest: number;
  /** The category's bills still due this month. */
  billsLeft: number;
  /**
   * Nothing more is expected: its bills are paid, none is left and nothing else was spent. A
   * category like that is done for the month, however close to its limit it is.
   */
  settled: boolean;
}

export function forecastSpending(input: ForecastInput): Forecast {
  const billsLeft = input.bills?.left ?? 0;
  const billsPaid = input.bills?.paid ?? 0;
  const rest = Math.max(0, cents(input.spent - billsPaid));
  const day = Math.max(1, Math.min(input.day, input.daysInMonth));
  const daysLeft = Math.max(0, input.daysInMonth - day);
  return {
    projected: input.spent + billsLeft + (rest / Math.max(day, PACE_MIN_DAYS)) * daysLeft,
    rest,
    billsLeft,
    settled: billsPaid > 0 && billsLeft === 0 && rest === 0,
  };
}
