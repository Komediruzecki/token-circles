import { addCategory, addTransaction, expectMoney, isoDay } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { Json } from '../types';
import { account } from './accounts';
import { loanForm } from './loans';

/**
 * With both profiles selected, the reads a household view makes hold each one's rows: the
 * accounts (Net worth's panel, Wealth, Transactions' filters), the loans (Loans) and the budget
 * alerts (Activity). The Worker answered the active profile's alone, where local-first answered
 * both. Each answers in one order in both runtimes (shared/householdOrder.ts).
 */
export const householdReads = [
  scenario(
    "with both profiles selected, accounts, loans and budget alerts hold each one's rows",
    async (api, expect) => {
      const other = api.other;
      const mine = await account(api, expect, 'Sample Purse', 120);
      const theirs = await account(other, expect, 'Sample Current', 900);
      const myLoan = await added(api, expect, '/api/loans', loanForm({ name: 'Sample Bike' }));
      const theirLoan = await added(other, expect, '/api/loans', loanForm({ name: 'Sample Van' }));

      // A budget in each profile, spent past 80% this month.
      const today = isoDay(new Date());
      const start = `${today.slice(0, 7)}-01`;
      for (const [who, name, spent] of [
        [api, 'Sample Fun', 90],
        [other, 'Sample Fuel', 95],
      ] as const) {
        const category = await addCategory(who, expect, name);
        await added(who, expect, '/api/budgets', {
          category_id: category,
          amount: 100,
          period: 'monthly',
          start_date: start,
        });
        await addTransaction(who, expect, { amount: spent, date: start, category_id: category });
      }

      const accounts = await api.household.get('/api/accounts');
      expectOk(expect, accounts, 'GET /api/accounts for both profiles');
      // Profile by profile as selected, then by name.
      expect((accounts.body as Json[]).map((a) => a.id)).toEqual([mine, theirs]);
      expectMoney(expect, (accounts.body as Json[])[1].balance, 900, 'their balance');

      const loans = await api.household.get('/api/loans');
      expectOk(expect, loans, 'GET /api/loans for both profiles');
      // Newest first.
      expect((loans.body as Json[]).map((l) => l.id)).toEqual([theirLoan, myLoan]);

      const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
      const alerts = await api.household.get(
        `/api/budgets/alerts?threshold=80&year=${year}&month=${month}`
      );
      expectOk(expect, alerts, 'GET /api/budgets/alerts for both profiles');
      // The most used first.
      expect((alerts.body.alerts as Json[]).map((a) => [a.categoryName, a.percentage])).toEqual([
        ['Sample Fuel', 95],
        ['Sample Fun', 90],
      ]);
      expect(alerts.body.totals).toBeUndefined();

      // The active profile alone still reads only its own.
      const own = await api.get('/api/accounts');
      expect((own.body as Json[]).map((a) => a.id)).toEqual([mine]);
      const ownLoans = await api.get('/api/loans');
      expect((ownLoans.body as Json[]).map((l) => l.id)).toEqual([myLoan]);
    }
  ),
];
