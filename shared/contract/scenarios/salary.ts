import { latestMonthPay, salaryCategoryIds, salarySince } from '../../salary';
import { added, scenario } from '../types';
import { addTransaction, dayOf, listTransactions, monthEnd, rowsOf } from '../helpers';
import type { SalaryCategory, SalaryEntry } from '../../salary';
import type { ContractApi, Expect } from '../types';

/** What Gross to Net reads for "Your salary in ..." (features/grossNet/inApp.ts), as it asks it. */
async function payOf(api: ContractApi, expect: Expect, today: string) {
  const categories = (await rowsOf(api, expect, '/api/categories')) as SalaryCategory[];
  const ids = salaryCategoryIds(categories);
  const rows = await listTransactions(
    api,
    expect,
    `?type=income&startDate=${salarySince(today)}&endDate=${today}&category_ids=${[...ids].join()}`
  );
  return latestMonthPay(rows as SalaryEntry[], ids, today, 'EUR', 'EUR');
}

export const salary = [
  scenario('the last salary is the same from either list', async (api, expect) => {
    const category = (name: string, part: Record<string, unknown> = {}) =>
      added(api, expect, '/api/categories', {
        name,
        type: 'income',
        color: '#aa5500',
        icon: 'tag',
        ...part,
      });
    const pay = await category('Neto Plaća');
    const main = await category('Main job', { parent_id: pay });
    const kept = await category('Advance', { parent_id: pay, exclude_from_totals: true });
    const other = await category('Flat share');
    const income = (category_id: number, amount: number, date: string) =>
      addTransaction(api, expect, {
        type: 'income',
        description: 'Pay',
        category_id,
        amount,
        date,
      });

    await income(pay, 999, dayOf(-2, 10));
    await income(main, 1370.05, dayOf(-1, 10));
    await income(pay, 200, dayOf(-1, 20));
    await income(kept, 50, dayOf(-1, 10));
    await income(other, 300, dayOf(-1, 10));
    // Money going out of the same category, and somebody else's pay.
    await addTransaction(api, expect, { category_id: pay, amount: 40, date: dayOf(-1, 11) });
    const theirs = await added(api.other, expect, '/api/categories', {
      name: 'Salary',
      type: 'income',
      color: '#aa5500',
      icon: 'tag',
    });
    await addTransaction(api.other, expect, {
      type: 'income',
      description: 'Pay',
      category_id: theirs,
      amount: 7777,
      date: dayOf(-1, 10),
    });

    const month = dayOf(-1, 1).slice(0, 7);
    // On the last day of that month and all through the next, until a pay of its own is dated.
    for (const today of [monthEnd(-1), dayOf(0, 1), dayOf(0, 14)]) {
      expect(await payOf(api, expect, today), today).toEqual({ month, payments: 2, cents: 157005 });
    }
    await income(main, 1400, dayOf(0, 15));
    expect((await payOf(api, expect, dayOf(0, 14)))?.month).toBe(month);
    expect(await payOf(api, expect, dayOf(0, 15))).toEqual({
      month: dayOf(0, 1).slice(0, 7),
      payments: 1,
      cents: 140000,
    });
  }),
];
