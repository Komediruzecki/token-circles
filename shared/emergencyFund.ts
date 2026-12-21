/**
 * GET /api/calculator/emergency-fund, one answer for both runtimes: the Worker and local-first
 * read the profile's rows and pass them here.
 *
 * The month's spending is the circles' (shared/guidance/facts.ts `spendingPerMonth`): full tracked
 * months before this one, the last twelve at most, without transfers or categories excluded from
 * totals. So the page and Progress average the same months.
 *
 * What it replaces: both runtimes took every expense from twelve months before today and divided
 * by the months that held one. Today minus twelve months starts eleven days into last December,
 * so those days and this month's first three weeks each counted as a whole month: thirteen months
 * on Example Mid Income, and an average of 4,403 where its twelve full months spent 4,770. Money
 * lent to a friend counted as spending. With no expense at all the Worker answered 999 months of
 * cover; it is null now, and the page reads no cover without an average.
 */
import { spendingPerMonth } from './guidance/facts';
import type { FactsEntry } from './guidance/facts';
import type { KindedCategory } from './guidance/kinds';
import type { TotalsCategory } from './dataScope';

export interface EmergencyFundInput {
  /** The person's date, YYYY-MM-DD. */
  today: string;
  /** Every entry of the profile, any type: which months are tracked counts them all. */
  transactions: readonly FactsEntry[];
  categories: readonly (KindedCategory & TotalsCategory)[];
  /** The profile's accounts: their savings accounts are the fund. */
  accounts: readonly { type?: unknown; balance?: unknown }[];
}

export interface EmergencyFundAnswer {
  /** A month's spending on average, whole; 0 with no full month. */
  avgMonthlyExpenses: number;
  totalEmergencyFund: number;
  /** The full months averaged over: 0 when there is none yet. */
  monthsWithData: number;
  coverage: Array<{
    months: number;
    label: string;
    required: number;
    current: number;
    coveragePct: number;
    status: 'complete' | 'partial' | 'low';
  }>;
  /** The fund in months of spending, to a tenth; null with no spending to measure it by. */
  monthsOfCoverage: number | null;
}

const LEVELS = [
  { months: 3, label: 'Starter' },
  { months: 6, label: 'Standard' },
  { months: 12, label: 'Conservative' },
] as const;

export function emergencyFundAnswer(input: EmergencyFundInput): EmergencyFundAnswer {
  const { months, perMonth } = spendingPerMonth(input);
  const spending = perMonth ?? 0;
  const fund = input.accounts
    .filter((a) => a.type === 'savings')
    .reduce((sum, a) => sum + (Number(a.balance) || 0), 0);
  return {
    avgMonthlyExpenses: Math.round(spending),
    totalEmergencyFund: Math.round(fund),
    monthsWithData: months.length,
    coverage: LEVELS.map((level) => {
      const required = spending * level.months;
      return {
        months: level.months,
        label: level.label,
        required: Math.round(required),
        current: Math.round(fund),
        coveragePct: required > 0 ? Math.min(100, Math.round((fund / required) * 100)) : 0,
        status: fund >= required ? 'complete' : fund >= required * 0.5 ? 'partial' : 'low',
      };
    }),
    monthsOfCoverage: spending > 0 ? Math.round((fund / spending) * 10) / 10 : null,
  };
}
