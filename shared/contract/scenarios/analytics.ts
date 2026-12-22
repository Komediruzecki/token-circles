import { addTransaction, dayOf, isoDay, monthEnd, monthStart } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';

/** A category with its own colour, as the Categories form adds it. */
async function category(
  api: ContractApi,
  expect: Expect,
  name: string,
  color: string,
  type = 'expense'
): Promise<number> {
  return added(api, expect, '/api/categories', { name, type, color, icon: 'tag' });
}

/**
 * A year of one profile, 2025: Rent and three Food days in March (two Food rows on the 22nd),
 * a Food day in July, one uncategorised expense and the March pay. The other profile spends on
 * Fuel in March, and must count only when both profiles are selected.
 */
async function year2025(api: ContractApi, expect: Expect): Promise<{ food: number }> {
  const food = await category(api, expect, 'Food', '#2e7d32');
  const rent = await category(api, expect, 'Rent', '#1565c0');
  const salary = await category(api, expect, 'Salary', '#f9a825', 'income');
  const spend = (description: string, amount: number, date: string, category_id: number | null) =>
    addTransaction(api, expect, { description, amount, date, category_id });
  await spend('Rent', 800, '2025-03-01', rent);
  await spend('Groceries', 45.5, '2025-03-10', food);
  await spend('Cash', 20, '2025-03-15', null);
  await spend('Market', 30.25, '2025-03-22', food);
  await spend('Bakery', 4.75, '2025-03-22', food);
  await spend('Picnic', 12, '2025-07-04', food);
  await addTransaction(api, expect, {
    description: 'Salary',
    amount: 2500,
    date: '2025-03-25',
    type: 'income',
    category_id: salary,
  });

  const fuel = await category(api.other, expect, 'Fuel', '#6d4c41');
  await addTransaction(api.other, expect, {
    description: 'Fuel',
    amount: 60,
    date: '2025-03-10',
    category_id: fuel,
  });
  await addTransaction(api.other, expect, {
    description: 'Old fuel',
    amount: 55,
    date: '2023-05-02',
    category_id: fuel,
  });
  return { food };
}

async function read(api: ContractApi, expect: Expect, path: string): Promise<Json> {
  const reply = await api.get(path);
  expectOk(expect, reply, `GET ${path}`);
  return reply.body;
}

/** Twelve zeros with the given months filled in, `{ 3: 800 }` being March. */
function months(filled: Record<number, number>): number[] {
  return Array.from({ length: 12 }, (_, i) => filled[i + 1] ?? 0);
}

/** A month's days, zero but for those given, `{ 10: 45.5 }` being the 10th. */
function days(length: number, filled: Record<number, number>): number[] {
  return Array.from({ length }, (_, i) => filled[i + 1] ?? 0);
}

/** A link of the budget flow, each end named with its kind as both runtimes name them. */
function link(source: string, target: string, value: number) {
  const kind = (name: string) =>
    ({ 'Total Budget': 'budget', 'Total Actual': 'actual', 'Unused Budget': 'savings' })[name] ??
    'category';
  return { source, target, value, sourceCategory: kind(source), targetCategory: kind(target) };
}

/** The flow's nodes and links in one order: each runtime adds them in its own. */
function sorted(flow: Json) {
  const key = (x: Json) => `${x.source ?? ''}>${x.target ?? x.name}`;
  const byKey = (a: Json, b: Json) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
  return {
    nodes: [...flow.nodes].sort(byKey),
    links: [...flow.links].sort(byKey),
    hasBudgets: flow.hasBudgets,
  };
}

export const analytics = [
  scenario('a year of spending, by category, by month and by week', async (api, expect) => {
    const { food } = await year2025(api, expect);

    // The stacked chart's year view: one dataset per category with spending, largest first.
    // Uncategorised spending and the other profile's count nowhere.
    expect(
      await read(api, expect, '/api/analytics/category-trends?year=2025&type=expense')
    ).toEqual({
      labels: [
        'Jan 2025',
        'Feb 2025',
        'Mar 2025',
        'Apr 2025',
        'May 2025',
        'Jun 2025',
        'Jul 2025',
        'Aug 2025',
        'Sep 2025',
        'Oct 2025',
        'Nov 2025',
        'Dec 2025',
      ],
      datasets: [
        { category: 'Rent', color: '#1565c0', data: months({ 3: 800 }) },
        { category: 'Food', color: '#2e7d32', data: months({ 3: 80.5, 7: 12 }) },
      ],
      numDays: 365,
    });
    expect(await read(api, expect, '/api/analytics/category-trends?type=income&year=2025')).toEqual(
      {
        labels: expect.any(Array),
        datasets: [{ category: 'Salary', color: '#f9a825', data: months({ 3: 2500 }) }],
        numDays: 365,
      }
    );

    // The month view, as the page sends it: the month unpadded.
    const march = await read(
      api,
      expect,
      '/api/analytics/category-trends?year=2025&type=expense&month=3'
    );
    expect(march.labels).toHaveLength(31);
    expect([march.labels[0], march.labels[30]]).toEqual(['March 1', 'March 31']);
    expect(march.numDays).toBe(31);
    expect(march.datasets).toEqual([
      { category: 'Rent', color: '#1565c0', data: days(31, { 1: 800 }) },
      { category: 'Food', color: '#2e7d32', data: days(31, { 10: 45.5, 22: 35 }) },
    ]);

    // Its weeks, Sunday to Saturday, and each week of it in the days its label names. Monday the
    // 31st starts the sixth week: the list used to end at the week of the 29th, so 30 and 31 March
    // were in no week, and week 2 of the trends answered 8 to 14 March under the label 2 to 8.
    // The first and last weeks reach into February and April, and carry those days too.
    await addTransaction(api, expect, {
      description: 'Late groceries',
      amount: 9.5,
      date: '2025-03-31',
      category_id: food,
    });
    await addTransaction(api, expect, {
      description: 'February groceries',
      amount: 6.25,
      date: '2025-02-24',
      category_id: food,
    });
    await addTransaction(api, expect, {
      description: 'April groceries',
      amount: 3.75,
      date: '2025-04-02',
      category_id: food,
    });
    expect(await read(api, expect, '/api/analytics/weeks?year=2025&month=3')).toEqual({
      weeks: [
        { week: 1, label: 'Week 1 (2025-02-23 - 2025-03-01)' },
        { week: 2, label: 'Week 2 (2025-03-02 - 2025-03-08)' },
        { week: 3, label: 'Week 3 (2025-03-09 - 2025-03-15)' },
        { week: 4, label: 'Week 4 (2025-03-16 - 2025-03-22)' },
        { week: 5, label: 'Week 5 (2025-03-23 - 2025-03-29)' },
        { week: 6, label: 'Week 6 (2025-03-30 - 2025-04-05)' },
      ],
    });
    // No year, no weeks. A month asked for that is not 1 to 12 has none either, as a year that
    // cannot be read has none: local-first read month=0 as no month and listed the year's 53.
    expect(await read(api, expect, '/api/analytics/weeks')).toEqual({ weeks: [] });
    for (const month of ['0', '13', 'abc', '']) {
      expect(
        await read(api, expect, `/api/analytics/weeks?year=2025&month=${month}`),
        `month=${month}`
      ).toEqual({ weeks: [] });
    }
    // No month asked for: the year's weeks, from the one that holds 1 January.
    const year = (await read(api, expect, '/api/analytics/weeks?year=2025')).weeks;
    expect(year).toHaveLength(53);
    expect([year[0], year[52]]).toEqual([
      { week: 1, label: 'Week 1 (2024-12-29 - 2025-01-04)' },
      { week: 53, label: 'Week 53 (2025-12-28 - 2026-01-03)' },
    ]);
    const week = (n: number) =>
      read(api, expect, `/api/analytics/category-trends?year=2025&type=expense&month=3&week=${n}`);
    const sundayToSaturday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    // Week 1, 23 February to 1 March: the groceries of Monday 24 February, and the rent on
    // Saturday 1 March.
    expect(await week(1)).toEqual({
      labels: sundayToSaturday,
      datasets: [
        { category: 'Rent', color: '#1565c0', data: [0, 0, 0, 0, 0, 0, 800] },
        { category: 'Food', color: '#2e7d32', data: [0, 6.25, 0, 0, 0, 0, 0] },
      ],
      numDays: 7,
    });
    // Week 2, 2 to 8 March, as its label says: nothing was spent.
    expect(await week(2)).toEqual({ labels: sundayToSaturday, datasets: [], numDays: 7 });
    // Week 3, 9 to 15 March: the groceries of Monday the 10th.
    expect(await week(3)).toEqual({
      labels: sundayToSaturday,
      datasets: [{ category: 'Food', color: '#2e7d32', data: [0, 45.5, 0, 0, 0, 0, 0] }],
      numDays: 7,
    });
    // Week 6, 30 March to 5 April: the groceries of Monday the 31st and of Wednesday 2 April.
    expect(await week(6)).toEqual({
      labels: sundayToSaturday,
      datasets: [{ category: 'Food', color: '#2e7d32', data: [0, 9.5, 0, 3.75, 0, 0, 0] }],
      numDays: 7,
    });
    // A week the month does not have names no days, so it answers none: the whole month under a
    // week's label would be wrong data. February 2025 has five weeks.
    const none = { labels: [], datasets: [], numDays: 0 };
    expect(await week(7)).toEqual(none);
    expect(
      await read(
        api,
        expect,
        '/api/analytics/category-trends?year=2025&type=expense&month=2&week=6'
      )
    ).toEqual(none);

    // The other profile sees only its own.
    expect(
      (await read(api.other, expect, '/api/analytics/category-trends?year=2025&type=expense'))
        .datasets
    ).toEqual([{ category: 'Fuel', color: '#6d4c41', data: months({ 3: 60 }) }]);

    // Both profiles selected: both spend.
    expect(
      (
        await read(
          api.household,
          expect,
          '/api/analytics/category-trends?year=2025&type=expense&month=3'
        )
      ).datasets
    ).toEqual([
      { category: 'Rent', color: '#1565c0', data: days(31, { 1: 800 }) },
      { category: 'Food', color: '#2e7d32', data: days(31, { 10: 45.5, 22: 35, 31: 9.5 }) },
      { category: 'Fuel', color: '#6d4c41', data: days(31, { 10: 60 }) },
    ]);
  }),

  scenario(
    'a year of spending, day by day, and the years there is data for',
    async (api, expect) => {
      await year2025(api, expect);

      // The heatmap sums each day, uncategorised spending included.
      expect(
        await read(api, expect, '/api/analytics/daily-heatmap?year=2025&type=expense')
      ).toEqual({
        dates: {
          '2025-03-01': 800,
          '2025-03-10': 45.5,
          '2025-03-15': 20,
          '2025-03-22': 35,
          '2025-07-04': 12,
        },
        year: 2025,
        type: 'expense',
      });
      expect(await read(api, expect, '/api/analytics/daily-heatmap?year=2025&type=income')).toEqual(
        {
          dates: { '2025-03-25': 2500 },
          year: 2025,
          type: 'income',
        }
      );
      expect(
        (await read(api.household, expect, '/api/analytics/daily-heatmap?year=2025&type=expense'))
          .dates['2025-03-10']
      ).toBe(105.5);
      expect((await api.get('/api/analytics/daily-heatmap?type=expense')).status).toBe(400);

      // The year pickers: the years with transactions, newest first, and this year always.
      const thisYear = new Date().getUTCFullYear();
      expect(await read(api, expect, '/api/analytics/distinct-years')).toEqual({
        years: [thisYear, 2025],
      });
      expect(await read(api.other, expect, '/api/analytics/distinct-years')).toEqual({
        years: [thisYear, 2025, 2023],
      });
    }
  ),

  scenario('the heatmap holds a year from its first day to its last', async (api, expect) => {
    // A coffee on each side of both New Years: one press on 2025 shows two of the four.
    for (const [amount, date] of [
      [1, '2024-12-31'],
      [2, '2025-01-01'],
      [4, '2025-12-31'],
      [8, '2026-01-01'],
    ] as const) {
      await addTransaction(api, expect, { description: 'Coffee', amount, date });
    }
    const days = async (year: number) =>
      (await read(api, expect, `/api/analytics/daily-heatmap?year=${year}&type=expense`)).dates;
    expect(await days(2024)).toEqual({ '2024-12-31': 1 });
    expect(await days(2025)).toEqual({ '2025-01-01': 2, '2025-12-31': 4 });
    expect(await days(2026)).toEqual({ '2026-01-01': 8 });
  }),

  scenario("a month's budgets against its spending", async (api, expect) => {
    const food = await category(api, expect, 'Food', '#2e7d32');
    const rent = await category(api, expect, 'Rent', '#1565c0');
    const fun = await category(api, expect, 'Fun', '#8e24aa');
    // The Budgets page keeps one row per category and month.
    for (const [start, amount] of [
      ['2025-02-01', 90],
      ['2025-03-01', 100],
      ['2025-04-01', 110],
    ] as const) {
      await added(api, expect, '/api/budgets', {
        category_id: food,
        amount,
        period: 'monthly',
        start_date: start,
      });
    }
    await added(api, expect, '/api/budgets', {
      category_id: fun,
      amount: 50,
      period: 'monthly',
      start_date: '2025-03-01',
    });
    const spend = (description: string, amount: number, date: string, category_id: number) =>
      addTransaction(api, expect, { description, amount, date, category_id });
    await spend('Rent', 800, '2025-03-01', rent);
    await spend('Groceries', 45.5, '2025-03-10', food);
    await spend('Market', 35, '2025-03-22', food);
    await spend('Groceries in April', 99, '2025-04-02', food);
    await addTransaction(api, expect, { description: 'Cash', amount: 20, date: '2025-03-15' });
    const fuel = await category(api.other, expect, 'Fuel', '#6d4c41');
    await addTransaction(api.other, expect, {
      description: 'Fuel',
      amount: 60,
      date: '2025-03-10',
      category_id: fuel,
    });

    // March: Food has its March budget, Fun a budget and no spending, Rent spending and no
    // budget, which the flow counts as budgeted at what was spent, and so is the spending with no
    // category.
    const flow = await read(api, expect, '/api/analytics/sankey?year=2025&month=3');
    expect(sorted(flow)).toEqual(
      sorted({
        nodes: [
          { name: 'Total Budget', category: 'budget' },
          { name: 'Food', category: 'category', color: '#2e7d32' },
          { name: 'Fun', category: 'category', color: '#8e24aa' },
          { name: 'Rent', category: 'category', color: '#1565c0' },
          { name: 'Uncategorized', category: 'category' },
          { name: 'Total Actual', category: 'actual' },
          { name: 'Unused Budget', category: 'savings' },
        ],
        links: [
          link('Total Budget', 'Food', 100),
          link('Total Budget', 'Fun', 50),
          link('Total Budget', 'Rent', 800),
          link('Food', 'Total Actual', 80.5),
          link('Rent', 'Total Actual', 800),
          link('Total Budget', 'Uncategorized', 20),
          link('Uncategorized', 'Total Actual', 20),
          link('Total Budget', 'Unused Budget', 69.5),
        ],
        hasBudgets: true,
      })
    );

    // No month asked for, or a month with nothing in it.
    expect(await read(api, expect, '/api/analytics/sankey?year=2025')).toEqual({
      nodes: [],
      links: [],
    });
    expect(await read(api, expect, '/api/analytics/sankey?year=2024&month=3')).toEqual({
      nodes: [],
      links: [],
      hasBudgets: false,
    });
  }),

  scenario(
    'the cash flow of a period, by category, adding up to its totals',
    async (api, expect) => {
      // March 2025 of the year above: Rent, Food on three days, 20 with no category, the pay.
      await year2025(api, expect);
      const groceries = await category(api, expect, 'Groceries', '#43a047');
      const lent = await added(api, expect, '/api/categories', {
        name: 'Lent out',
        type: 'expense',
        color: '#f59e0b',
        icon: 'tag',
        exclude_from_totals: true,
      });
      // An expense filed under an income category still counts as spending, under its own name.
      const bonus = await category(api, expect, 'Bonus', '#00897b', 'income');
      await addTransaction(api, expect, {
        description: 'Lent to a friend',
        amount: 300,
        date: '2025-03-12',
        category_id: lent,
      });
      await addTransaction(api, expect, {
        description: 'Odd one',
        amount: 0.1,
        date: '2025-03-30',
        category_id: bonus,
      });
      await addTransaction(api, expect, {
        description: 'Odd two',
        amount: 0.2,
        date: '2025-03-31',
        category_id: bonus,
      });
      // The other profile's Groceries: one row with this profile's when both are selected.
      const theirGroceries = await category(api.other, expect, 'Groceries', '#43a047');
      await addTransaction(api.other, expect, {
        description: 'Their market',
        amount: 19.5,
        date: '2025-03-20',
        category_id: theirGroceries,
      });
      await addTransaction(api, expect, {
        description: 'Market',
        amount: 10.5,
        date: '2025-03-21',
        category_id: groceries,
      });

      const march = '/api/analytics/cash-flow?from=2025-03-01&to=2025-03-31';
      expect(await read(api, expect, march)).toEqual({
        income: 2500,
        expense: 911.3,
        incomeCategories: [{ name: 'Salary', amount: 2500 }],
        expenseCategories: [
          { name: 'Rent', amount: 800 },
          { name: 'Food', amount: 80.5 },
          { name: 'Uncategorized', amount: 20, uncategorised: true },
          { name: 'Groceries', amount: 10.5 },
          { name: 'Bonus', amount: 0.3 },
        ],
      });
      // The same days as the monthly figures count, to the cent.
      const stats = (await read(
        api,
        expect,
        '/api/stats/monthly?from=2025-03-01&to=2025-03-31'
      )) as Json[];
      expect(stats.find((r) => r.month === '2025-03')).toMatchObject({ income: 2500 });
      expect(Number(stats.find((r) => r.month === '2025-03')!.expense.toFixed(2))).toBe(911.3);

      // Excluded from totals, unless asked for.
      const withExcluded = await read(api, expect, `${march}&include_excluded=1`);
      expect(withExcluded.expense).toBe(1211.3);
      expect(withExcluded.expenseCategories[1]).toEqual({ name: 'Lent out', amount: 300 });

      // Both profiles: one Groceries, and the other profile's Fuel.
      const both = await read(api.household, expect, march);
      expect(both.expense).toBe(990.8);
      expect(both.expenseCategories).toContainEqual({ name: 'Groceries', amount: 30 });
      expect(both.expenseCategories).toContainEqual({ name: 'Fuel', amount: 60 });
      expect(both.expenseCategories.filter((c: Json) => c.name === 'Groceries')).toHaveLength(1);

      // A range's days, and nothing on the days around them.
      expect(
        (await read(api, expect, '/api/analytics/cash-flow?from=2025-03-22&to=2025-07-04'))
          .expenseCategories
      ).toEqual([
        { name: 'Food', amount: 47 },
        { name: 'Bonus', amount: 0.3 },
      ]);
      expect(
        await read(api, expect, '/api/analytics/cash-flow?from=2024-03-01&to=2024-03-31')
      ).toEqual({ income: 0, expense: 0, incomeCategories: [], expenseCategories: [] });

      // No days asked for: refused, not guessed.
      const bare = await api.get('/api/analytics/cash-flow');
      expect(bare.status).toBe(400);
      const reversed = await api.get('/api/analytics/cash-flow?from=2025-03-31&to=2025-03-01');
      expect(reversed.status).toBe(400);
    }
  ),

  scenario('income and expense, month by month', async (api, expect) => {
    const lastMonth = monthStart(-1).slice(0, 7);
    const thisMonth = monthStart(0).slice(0, 7);
    const today = isoDay(new Date());
    const salary = await category(api, expect, 'Salary', '#f9a825', 'income');
    const food = await category(api, expect, 'Food', '#2e7d32');
    const entry = (description: string, amount: number, date: string, type = 'expense') =>
      addTransaction(api, expect, {
        description,
        amount,
        date,
        type,
        category_id: type === 'income' ? salary : food,
      });
    await entry('Salary', 2000, dayOf(-1, 10), 'income');
    await entry('Groceries', 150.25, dayOf(-1, 12));
    await entry('Salary', 2100, monthStart(0), 'income');
    await entry('Groceries', 40, monthStart(0));
    // Dated on the last day of this month: still ahead, unless today is that day.
    const later = monthEnd(0);
    await entry('Insurance', 60, later);
    await addTransaction(api.other, expect, {
      description: 'Their salary',
      amount: 1800,
      date: monthStart(0),
      type: 'income',
    });

    const stats = (await read(api, expect, '/api/stats/monthly?months=24')) as Json[];
    const month = (key: string) => stats.find((row) => row.month === key);
    expect(month(lastMonth)).toMatchObject({ income: 2000, expense: 150.25 });
    // DIFFERENCE analytics-month-to-date
    const counted = api.runtime === 'local' || later <= today;
    expect(month(thisMonth)).toMatchObject({ income: 2100, expense: counted ? 100 : 40 });

    // DIFFERENCE stats-monthly-shape
    if (api.runtime === 'worker') {
      expect(stats.map((row) => row.month)).toEqual([lastMonth, thisMonth]);
      expect(month(lastMonth).net).toBe(1849.75);
    } else {
      expect(stats).toHaveLength(24);
      expect(stats[23].month).toBe(thisMonth);
      expect(stats[0]).toEqual({ month: monthStart(-23).slice(0, 7), income: 0, expense: 0 });
    }

    // Both profiles selected: the other one's pay counts too.
    const both = (await read(api.household, expect, '/api/stats/monthly?months=24')) as Json[];
    expect(both.find((row) => row.month === thisMonth)).toMatchObject({ income: 3900 });
  }),

  scenario(
    'dashboard and analytics endpoints filter by ?tagId= for one-click tag P&L views',
    async (api, expect) => {
      const software = await category(api, expect, 'Software', '#6366f1', 'expense');
      const food = await category(api, expect, 'Food', '#2e7d32', 'expense');
      const clientPay = await category(api, expect, 'Client Pay', '#10b981', 'income');
      const tagId = await added(api, expect, '/api/tags', { name: 'Company', color: '#3b82f6' });
      const foreignTagId = await added(api.other, expect, '/api/tags', {
        name: 'OtherCo',
        color: '#ef4444',
      });

      const txPay = await addTransaction(api, expect, {
        description: 'Client invoice',
        amount: 1500,
        date: '2025-03-05',
        type: 'income',
        category_id: clientPay,
      });
      const txTool = await addTransaction(api, expect, {
        description: 'SaaS subscription',
        amount: 80,
        date: '2025-03-10',
        type: 'expense',
        category_id: software,
      });
      await addTransaction(api, expect, {
        description: 'Supermarket',
        amount: 220,
        date: '2025-03-15',
        type: 'expense',
        category_id: food,
      });

      expectOk(
        expect,
        await api.post(`/api/transactions/${txPay}/tags`, { tagIds: [tagId] }),
        'tag income'
      );
      expectOk(
        expect,
        await api.post(`/api/transactions/${txTool}/tags`, { tagIds: [tagId] }),
        'tag expense'
      );

      // Dashboard filtered by tagId shows only tagged income & expense.
      const dash = await read(api, expect, `/api/dashboard?month=3&year=2025&tagId=${tagId}`);
      expect(dash).toMatchObject({ totalIncome: 1500, totalExpenses: 80 });
      expect(dash.expenseByCategory).toEqual([
        { category_name: 'Software', category_color: '#6366f1', total: 80 },
      ]);

      // Category trends, daily heatmap, and sankey narrow to tagged rows.
      const trends = await read(
        api,
        expect,
        `/api/analytics/category-trends?year=2025&type=expense&tagId=${tagId}`
      );
      expect(trends.datasets.map((d: Json) => d.category)).toEqual(['Software']);

      const heat = await read(
        api,
        expect,
        `/api/analytics/daily-heatmap?year=2025&type=expense&tagId=${tagId}`
      );
      expect(heat.dates).toEqual({ '2025-03-10': 80 });

      const sankey = await read(
        api,
        expect,
        `/api/analytics/sankey?year=2025&month=3&tagId=${tagId}`
      );
      expect(sankey.nodes.map((n: Json) => n.name)).toContain('Software');
      expect(sankey.nodes.map((n: Json) => n.name)).not.toContain('Food');

      // Foreign profile tagId matches nothing.
      const foreign = await read(
        api,
        expect,
        `/api/dashboard?month=3&year=2025&tagId=${foreignTagId}`
      );
      expect(foreign).toMatchObject({ totalIncome: 0, totalExpenses: 0 });
    }
  ),
];
