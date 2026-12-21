/**
 * What the Dashboard says about months, on a pinned clock in a pinned time zone. Both runtimes run
 * these cases: worker/test/dashboard-months.test.ts with X-Time-Zone, and local-first in
 * frontend/src/core/storage/__tests__/dashboardMonths.*.test.ts with the process's own zone. Each
 * case fixes the instant, because "a month still running" and "a month that has not started" are
 * only true on a day.
 *
 * - A month still running is compared with the same days of the month before; a finished one whole
 *   with whole; a month that has not started with nothing (shared/periodComparison.ts).
 * - The chart has a bar for every month of its window, a month with no rows and a month that has
 *   not started included.
 * - "Today" is the person's date in their zone, never UTC's.
 */
import { addTransaction } from '../helpers';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json, Scenario } from '../types';

export interface PinnedScenario extends Scenario {
  /** The instant the clock is pinned at. */
  now: string;
  /** The person's time zone. */
  zone: string;
}

const pinned = (now: string, zone: string, s: Scenario): PinnedScenario => ({ ...s, now, zone });

async function read(api: ContractApi, expect: Expect, path: string): Promise<Json> {
  const reply = await api.get(path);
  expectOk(expect, reply, `GET ${path}`);
  return reply.body;
}

const spend = (api: ContractApi, expect: Expect, date: string, amount: number, type = 'expense') =>
  addTransaction(api, expect, { description: `On ${date}`, amount, date, type });

export const DASHBOARD_MONTH_CASES: PinnedScenario[] = [
  // 31 March on the person's calendar, noon in Zagreb: March is still running, and February has
  // only 28 days, so March is compared with all of February.
  pinned(
    '2027-03-31T10:00:00Z',
    'Europe/Zagreb',
    scenario('the 31st against a shorter month', async (api, expect) => {
      await spend(api, expect, '2027-02-01', 50);
      await spend(api, expect, '2027-02-28', 100);
      await spend(api, expect, '2027-03-01', 40);
      await spend(api, expect, '2027-03-31', 30);
      const march = await read(api, expect, '/api/dashboard?month=3&year=2027');
      expect(march.totalExpenses).toBe(70);
      expect(march.momExpenseDelta).toBe(-80);
      expect(march.comparedWith).toEqual({ from: '2027-02-01', to: '2027-02-28', partial: false });
    })
  ),

  // Noon on 31 December in UTC is 02:00 on 1 January on Kiritimati (UTC+14): January has begun
  // for the person, and its first day is compared with the first day of December.
  pinned(
    '2026-12-31T12:00:00Z',
    'Pacific/Kiritimati',
    scenario('January against December, fourteen hours ahead of UTC', async (api, expect) => {
      await spend(api, expect, '2026-12-01', 20);
      await spend(api, expect, '2026-12-02', 500);
      await spend(api, expect, '2027-01-01', 15);
      await spend(api, expect, '2026-12-01', 1000, 'income');
      const january = await read(api, expect, '/api/dashboard?month=1&year=2027');
      expect(january.comparedWith).toEqual({
        from: '2026-12-01',
        to: '2026-12-01',
        partial: true,
      });
      expect(january.momExpenseDelta).toBe(-5);
      expect(january.momIncomeDelta).toBe(-1000);
    })
  ),

  // 05:00 on 22 December in UTC is 18:00 on 21 December in Pago Pago (UTC-11): December runs to
  // the 21st for the person, so 22 November stays out of the comparison, and a row dated ahead in
  // December counts in its total but not in its change.
  pinned(
    '2026-12-22T05:00:00Z',
    'Pacific/Pago_Pago',
    scenario('a running month, eleven hours behind UTC', async (api, expect) => {
      await spend(api, expect, '2026-11-21', 10);
      await spend(api, expect, '2026-11-22', 1000);
      await spend(api, expect, '2026-12-21', 30);
      await spend(api, expect, '2026-12-28', 7);
      const december = await read(api, expect, '/api/dashboard?month=12&year=2026');
      expect(december.totalExpenses).toBe(37);
      expect(december.momExpenseDelta).toBe(20);
      expect(december.comparedWith).toEqual({
        from: '2026-11-01',
        to: '2026-11-21',
        partial: true,
      });
      // A finished month is compared whole with whole.
      const november = await read(api, expect, '/api/dashboard?month=11&year=2026');
      expect(november.momExpenseDelta).toBe(1010);
      expect(november.comparedWith).toEqual({
        from: '2026-10-01',
        to: '2026-10-31',
        partial: false,
      });
      // The year to date against the same days of the year before.
      const year = await read(api, expect, '/api/dashboard/summary?year=2026');
      expect(year.comparedWith).toEqual({ from: '2025-01-01', to: '2025-12-21', partial: true });
    })
  ),

  // On 21 December, January 2027 has not started: nothing to compare it with, not even the
  // balances, and its chart ends on it with an empty bar.
  pinned(
    '2026-12-21T12:00:00Z',
    'Europe/Zagreb',
    scenario('a month that has not started', async (api, expect) => {
      await spend(api, expect, '2026-12-03', 25);
      const january = await read(api, expect, '/api/dashboard?month=1&year=2027');
      expect(january).toMatchObject({
        totalIncome: 0,
        totalExpenses: 0,
        momIncomeDelta: null,
        momExpenseDelta: null,
        momBalanceDelta: null,
        comparedWith: null,
      });
      const charts = await read(
        api,
        expect,
        '/api/dashboard/charts?months=12&from=2026-02-01&to=2027-01-31'
      );
      const months = charts.monthly.map((m: Json) => m.month);
      expect(months).toHaveLength(12);
      expect(months[0]).toBe('2026-02');
      expect(months[11]).toBe('2027-01');
      expect(charts.monthly[11]).toMatchObject({ month: '2027-01', income: 0, expense: 0 });
      expect(charts.monthly[10]).toMatchObject({ month: '2026-12', expense: 25 });
      const summary = await read(api, expect, '/api/dashboard/summary?year=2027&month=1');
      expect(summary.comparedWith).toBeNull();
      expect(summary.prevSummary).toMatchObject({ income: 0, expense: 0 });
    })
  ),

  // A month with no rows between two with rows still has its bar.
  pinned(
    '2026-12-21T12:00:00Z',
    'Europe/Zagreb',
    scenario('an empty past month keeps its bar', async (api, expect) => {
      await spend(api, expect, '2026-09-10', 12);
      await spend(api, expect, '2026-11-10', 34);
      const charts = await read(
        api,
        expect,
        '/api/dashboard/charts?months=12&from=2026-09-01&to=2026-11-30'
      );
      expect(charts.monthly).toMatchObject([
        { month: '2026-09', income: 0, expense: 12 },
        { month: '2026-10', income: 0, expense: 0 },
        { month: '2026-11', income: 0, expense: 34 },
      ]);
      // The months up to today, with no window asked for: twelve, this one last.
      const recent = await read(api, expect, '/api/dashboard/charts?months=12');
      expect(recent.monthly.map((m: Json) => m.month)).toHaveLength(12);
      expect(recent.monthly[11].month).toBe('2026-12');
      expect(recent.monthly[0].month).toBe('2026-01');
    })
  ),
];
