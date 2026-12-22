import { addTransaction, dayOf, isoDay, monthEnd, monthStart } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account, accountBody } from './accounts';
import { billForm } from './bills';

async function category(
  api: ContractApi,
  expect: Expect,
  name: string,
  color: string,
  type = 'expense'
): Promise<number> {
  return added(api, expect, '/api/categories', { name, type, color, icon: 'tag' });
}

async function read(api: ContractApi, expect: Expect, path: string): Promise<Json> {
  const reply = await api.get(path);
  expectOk(expect, reply, `GET ${path}`);
  return reply.body;
}

/**
 * February and March 2025 of one profile, with an account of 1000: the pay and the rent each
 * month, and in March two Food days and one uncategorised expense. The other profile has an
 * account and a Fuel expense in March.
 */
async function februaryAndMarch(api: ContractApi, expect: Expect) {
  await account(api, expect, 'Everyday', 1000);
  const food = await category(api, expect, 'Food', '#2e7d32');
  const rent = await category(api, expect, 'Rent', '#1565c0');
  const salary = await category(api, expect, 'Salary', '#f9a825', 'income');
  const entry = (
    description: string,
    amount: number,
    date: string,
    category_id: number | null,
    type = 'expense'
  ) => addTransaction(api, expect, { description, amount, date, category_id, type });
  await entry('Rent', 700, '2025-02-01', rent);
  await entry('Salary', 2400, '2025-02-25', salary, 'income');
  await entry('Rent', 800, '2025-03-01', rent);
  await entry('Groceries', 45.5, '2025-03-10', food);
  await entry('Cash', 20, '2025-03-15', null);
  await entry('Market', 35, '2025-03-22', food);
  await entry('Salary', 2500, '2025-03-25', salary, 'income');

  await account(api.other, expect, 'Theirs', 5);
  const fuel = await category(api.other, expect, 'Fuel', '#6d4c41');
  await addTransaction(api.other, expect, {
    description: 'Fuel',
    amount: 60,
    date: '2025-03-10',
    category_id: fuel,
  });
  return { food, rent, salary };
}

/** A day `days` from today, as `YYYY-MM-DD`. */
function daysAhead(days: number): string {
  return isoDay(new Date(Date.now() + days * 86_400_000));
}

export const dashboard = [
  scenario('the dashboard of a month, of a range and of all time', async (api, expect) => {
    await februaryAndMarch(api, expect);
    await added(api, expect, '/api/bills', billForm({ name: 'Water', dueDate: daysAhead(5) }));
    await added(api, expect, '/api/bills', billForm({ name: 'Insurance', dueDate: daysAhead(60) }));

    // The Dashboard asks for its month as month and year, unpadded.
    const march = await read(api, expect, '/api/dashboard?month=3&year=2025');
    expect(march).toMatchObject({
      totalIncome: 2500,
      totalExpenses: 900.5,
      balance: 1000,
      incomeByCategory: [],
      // Against February.
      momIncomeDelta: 100,
      momExpenseDelta: 200.5,
      // How far the balances moved in March: no entry here names an account, so none did.
      momBalanceDelta: 0,
    });
    expect(march.recentTransactions.map((t: Json) => t.description)).toEqual([
      'Salary',
      'Market',
      'Cash',
      'Groceries',
      'Rent',
    ]);
    // DIFFERENCE dashboard-uncategorised
    const none =
      api.runtime === 'worker'
        ? { category_name: null, category_color: null }
        : { category_name: 'Uncategorized', category_color: '#999' };
    expect(march.expenseByCategory).toEqual([
      { category_name: 'Rent', category_color: '#1565c0', total: 800 },
      { category_name: 'Food', category_color: '#2e7d32', total: 80.5 },
      { ...none, total: 20 },
    ]);
    expect(march.recentTransactions.map((t: Json) => t.category_name)).toEqual([
      'Salary',
      'Food',
      none.category_name,
      'Food',
      'Rent',
    ]);
    // The bills due in the next 30 days.
    expect(march.upcomingBills.map((b: Json) => b.name)).toEqual(['Water']);

    // A range, and all time. Their totals cover the window, and no window before it is summed,
    // so there is no change to report: the month before the window's first month is not one.
    // The Dashboard sends its focus month along with a range, and shows a delta only when one
    // comes back.
    const noChange = { momIncomeDelta: null, momExpenseDelta: null, momBalanceDelta: null };
    expect(
      await read(
        api,
        expect,
        '/api/dashboard?month=3&year=2025&date_from=2025-03-10&date_to=2025-03-22'
      )
    ).toMatchObject({ totalIncome: 0, totalExpenses: 100.5, ...noChange });
    expect(await read(api, expect, '/api/dashboard?month=1&year=1970&all=true')).toMatchObject({
      totalIncome: 4900,
      totalExpenses: 1600.5,
      ...noChange,
    });

    // The other profile sees its own; both profiles selected, both.
    expect(await read(api.other, expect, '/api/dashboard?month=3&year=2025')).toMatchObject({
      totalIncome: 0,
      totalExpenses: 60,
      balance: 5,
    });
    expect(await read(api.household, expect, '/api/dashboard?month=3&year=2025')).toMatchObject({
      totalIncome: 2500,
      totalExpenses: 960.5,
      balance: 1005,
    });
    expect((await read(api.household, expect, '/api/dashboard/net-worth')).totalNetWorth).toBe(
      1005
    );
  }),

  scenario(
    'the change under Net Worth is how far its balances moved that month',
    async (api, expect) => {
      // Net Worth is the sum of the balances, so its change over a month is what that month's
      // entries did to them: pay in, spending out, a transfer between two of the accounts nothing,
      // and an entry that names no account nothing. It was the month's income less spending set
      // against the month before's, a change of a change.
      const everyday = await account(api, expect, 'Everyday', 1000);
      const savings = await account(api, expect, 'Savings', 500);
      const entry = (fields: Record<string, unknown>) => addTransaction(api, expect, fields);
      await entry({ description: 'Rent', amount: 700, date: '2025-02-01', account_id: everyday });
      await entry({
        description: 'Salary',
        type: 'income',
        amount: 2400,
        date: '2025-02-25',
        account_id: everyday,
      });
      await entry({ description: 'Rent', amount: 800, date: '2025-03-01', account_id: everyday });
      await entry({
        description: 'Groceries',
        amount: 45.5,
        date: '2025-03-10',
        account_id: savings,
      });
      await entry({ description: 'Cash', amount: 20, date: '2025-03-15' });
      await entry({
        description: 'Salary',
        type: 'income',
        amount: 2500,
        date: '2025-03-25',
        account_id: everyday,
      });
      await entry({
        description: 'To savings',
        type: 'transfer',
        amount: 300,
        date: '2025-03-26',
        account_id: everyday,
        transfer_account_id: savings,
      });
      await entry({
        description: 'Groceries',
        amount: 100,
        date: '2025-04-02',
        account_id: everyday,
      });
      const theirs = await account(api.other, expect, 'Theirs', 5);
      await addTransaction(api.other, expect, {
        description: 'Fuel',
        amount: 60,
        date: '2025-03-10',
        account_id: theirs,
      });

      const month = (m: number, who: ContractApi = api) =>
        read(who, expect, `/api/dashboard?month=${m}&year=2025`);
      // Today: Everyday 4000, Savings 754.5.
      expect(await month(2)).toMatchObject({ balance: 4754.5, momBalanceDelta: 1700 });
      // 2500 in, 800 and 45.5 out. The old figure was -65.5.
      expect(await month(3)).toMatchObject({ balance: 4754.5, momBalanceDelta: 1654.5 });
      expect(await month(4)).toMatchObject({ momBalanceDelta: -100 });
      expect(await month(5)).toMatchObject({ momBalanceDelta: 0 });
      // A profile's own accounts; both profiles, all of them.
      expect(await month(3, api.other)).toMatchObject({ balance: -55, momBalanceDelta: -60 });
      expect(await month(3, api.household)).toMatchObject({
        balance: 4699.5,
        momBalanceDelta: 1594.5,
      });
      // A range has no change, like the figures beside it.
      expect(
        await read(
          api,
          expect,
          '/api/dashboard?month=3&year=2025&date_from=2025-03-01&date_to=2025-03-31'
        )
      ).toMatchObject({ momBalanceDelta: null });
    }
  ),

  scenario(
    'the change under Net Worth follows balance checks and transfer arrival dates',
    async (api, expect) => {
      const everyday = await added(api, expect, '/api/accounts', {
        ...accountBody('Everyday', 1000),
        starting_date: '2025-02-01',
      });
      const savings = await added(api, expect, '/api/accounts', {
        ...accountBody('Savings', 500),
        starting_date: '2025-02-01',
      });
      const entry = (fields: Record<string, unknown>) => addTransaction(api, expect, fields);
      const month = (m: number) => read(api, expect, `/api/dashboard?month=${m}&year=2025`);

      // Feb: -100 expense, then a linked transfer leaving Everyday on Feb 28 and arriving in
      // Savings on Mar 1 (both runtimes produce transfer_date through linked import).
      await entry({
        description: 'Groceries',
        amount: 100,
        date: '2025-02-10',
        account_id: everyday,
      });
      const linked = await api.post('/api/import/execute', {
        rows: [
          ['2025-02-28', 'Transfer out', '-200.00', 'Savings', 'Everyday', 'Expense', ''],
          ['2025-03-01', 'Transfer from Everyday', '200.00', 'Savings', 'Everyday', 'Transfer', ''],
        ],
        mapping: {
          date: 0,
          description: 1,
          amount: 2,
          category: 3,
          means_of_payment: 4,
          type: 5,
          notes: 6,
        },
        categoryTypes: { Everyday: 'account', Savings: 'account' },
        defaultCurrency: 'EUR',
      });
      expectOk(expect, linked, 'POST /api/import/execute linked transfer');
      expect(linked.body).toMatchObject({ imported: 1, linked: 1, to_check: 0 });

      // End of Feb: Everyday 700, Savings 500 -> Feb delta -300.
      // End of Mar: Everyday 700, Savings 700 -> Mar delta +200 (the transfer arrival).
      expect(await month(2)).toMatchObject({ momBalanceDelta: -300 });
      expect(await month(3)).toMatchObject({ momBalanceDelta: 200 });

      // Mar 5 expense (-50) plus Mar 20 balance check on Everyday of 600 (drift -50).
      await entry({ description: 'Market', amount: 50, date: '2025-03-05', account_id: everyday });
      expectOk(
        expect,
        await api.post(`/api/accounts/${everyday}/anchors`, {
          as_of_date: '2025-03-20',
          balance: 600,
          source: 'you',
        }),
        'POST Mar 20 anchor'
      );

      // Jan (before opening anchor): 0, no opening-balance spike.
      expect(await month(1)).toMatchObject({ momBalanceDelta: 0 });
      // Feb stays -300.
      expect(await month(2)).toMatchObject({ momBalanceDelta: -300 });
      // Mar: Everyday 700 -> 600 (-100), Savings 500 -> 700 (+200) => +100.
      expect(await month(3)).toMatchObject({ balance: 1300, momBalanceDelta: 100 });

      // A row dated on or before the Mar 20 check explains drift and does not move Mar delta.
      await entry({ description: 'Coffee', amount: 25, date: '2025-03-10', account_id: everyday });
      await entry({ description: 'Lunch', amount: 10, date: '2025-03-20', account_id: everyday });
      expect(await month(3)).toMatchObject({ balance: 1300, momBalanceDelta: 100 });

      // A row dated after the Mar 20 check moves both the balance and Mar delta.
      await entry({ description: 'Dinner', amount: 30, date: '2025-03-25', account_id: everyday });
      expect(await month(3)).toMatchObject({ balance: 1270, momBalanceDelta: 70 });

      // An account with a nonzero starting balance, no starting_date, and no transactions: its
      // first balance check reflects the move from starting_balance rather than reporting 0.
      const reserve = await account(api, expect, 'Reserve', 10000);
      expectOk(
        expect,
        await api.post(`/api/accounts/${reserve}/anchors`, {
          as_of_date: '2025-03-20',
          balance: 10500,
          source: 'you',
        }),
        'POST first Reserve anchor'
      );
      expect(await month(2)).toMatchObject({ momBalanceDelta: -300 });
      expect(await month(3)).toMatchObject({ balance: 11770, momBalanceDelta: 570 });
    }
  ),

  scenario("the dashboard's charts, and the net worth month by month", async (api, expect) => {
    // The base currency is chosen before any money is entered; after that it is locked.
    expectOk(expect, await api.put('/api/settings', { currency: 'USD' }), 'PUT the currency');
    await added(api, expect, '/api/accounts', {
      ...accountBody('Everyday', 1000),
      currency: 'USD',
    });
    const food = await category(api, expect, 'Food', '#2e7d32');
    const rent = await category(api, expect, 'Rent', '#1565c0');
    const salary = await category(api, expect, 'Salary', '#f9a825', 'income');
    const entry = (
      description: string,
      amount: number,
      date: string,
      category_id: number | null,
      type = 'expense'
    ) =>
      addTransaction(api, expect, {
        description,
        amount,
        date,
        category_id,
        type,
        currency: 'USD',
      });
    await entry('Old groceries', 30, dayOf(-24, 10), food);
    await entry('Salary', 2000, dayOf(-2, 10), salary, 'income');
    await entry('Rent', 500, dayOf(-1, 10), rent);
    await entry('Cash', 20, dayOf(-1, 12), null);
    await entry('Groceries', 100, monthStart(0), food);
    // Dated on the last day of this month: still ahead, unless today is that day.
    const later = monthEnd(0);
    await entry('Insurance', 60, later, food);
    const ahead = later > isoDay(new Date());

    const month = (offset: number) => monthStart(offset).slice(0, 7);
    const charts = await read(api, expect, '/api/dashboard/charts?months=12');
    // A bar for each of the twelve months up to today, those with no rows too, and the running
    // total.
    const thisMonth = ahead ? 100 : 160;
    const monthly = Array.from({ length: 12 }, (_, i) => ({
      month: month(i - 11),
      income: i === 9 ? 2000 : 0,
      expense: i === 10 ? 520 : i === 11 ? thisMonth : 0,
    }));
    let running = 0;
    const cumulative = monthly.map((row) => (running += row.income - row.expense));
    expect(charts.cashFlow).toEqual(
      monthly.map((row, i) => ({ ...row, cumulative: cumulative[i] }))
    );
    // DIFFERENCE dashboard-charts: the Worker's monthly rows carry the running total too.
    expect(charts.monthly).toEqual(api.runtime === 'worker' ? charts.cashFlow : monthly);
    // DIFFERENCE dashboard-charts
    expect(charts.currency).toBe(api.runtime === 'worker' ? 'EUR' : 'USD');
    // Nothing read the all-time category sums: they are gone from both runtimes.
    expect(charts.byCategory).toBeUndefined();

    // Net worth: today's balances, walked back month by month through every transaction.
    const worth = await read(api, expect, '/api/dashboard/net-worth');
    expect(worth.totalNetWorth).toBe(1000);
    expect(worth.accounts).toEqual([
      expect.objectContaining({ name: 'Everyday', type: 'giro', currency: 'USD', balance: 1000 }),
    ]);
    expect(worth.timeline).toEqual([
      { month: month(-24), balance: -320, netChange: -30 },
      { month: month(-2), balance: 1680, netChange: 2000 },
      { month: month(-1), balance: 1160, netChange: -520 },
      { month: month(0), balance: 1000, netChange: -160 },
    ]);

    // The Dashboard asks for the months it draws, counted over the months that have entries: the
    // same balances, without the older ones.
    for (const [months, shown] of [
      [1, 1],
      [3, 3],
      [4, 4],
      [12, 4],
    ] as const) {
      const lately = await read(api, expect, `/api/dashboard/net-worth?months=${months}`);
      expect(lately).toEqual({ ...worth, timeline: worth.timeline.slice(-shown) });
    }
    for (const wrong of ['0', '-1', '1.5', 'some']) {
      const reply = await api.get(`/api/dashboard/net-worth?months=${wrong}`);
      expect([wrong, reply.status, reply.body]).toEqual([
        wrong,
        400,
        { error: 'months must be a number of months' },
      ]);
    }
  }),

  scenario('the summary of a month and of a year', async (api, expect) => {
    const { food } = await februaryAndMarch(api, expect);
    await addTransaction(api, expect, {
      description: 'Groceries in April',
      amount: 99,
      date: '2025-04-02',
      category_id: food,
    });

    const march = await read(api, expect, '/api/dashboard/summary?year=2025&month=3');
    expect(march).toMatchObject({
      summary: { income: 2500, expense: 900.5, transfer: 0, balance: 1599.5 },
      prevSummary: { income: 2400, expense: 700 },
      ytd: { income: 4900, expense: 1699.5, net: 3200.5 },
      month: '2025-03',
      currency: 'EUR',
    });
    expect(march.recent.map((t: Json) => t.description)).toEqual([
      'Salary',
      'Market',
      'Cash',
      'Groceries',
      'Rent',
    ]);

    expect(await read(api, expect, '/api/dashboard/summary?year=2025')).toMatchObject({
      summary: { income: 4900, expense: 1699.5, transfer: 0, balance: 3200.5 },
      prevSummary: { income: 0, expense: 0 },
      month: '2025',
    });
  }),

  scenario(
    'excluded categories stay out of totals and charts by default while keeping balances intact',
    async (api, expect) => {
      const checking = await account(api, expect, 'Everyday', 1000);
      const groceries = await category(api, expect, 'Groceries', '#2e7d32', 'expense');
      const salary = await category(api, expect, 'Salary', '#f9a825', 'income');
      const borrowed = await added(api, expect, '/api/categories', {
        name: 'Borrowed',
        type: 'expense',
        color: '#f59e0b',
        icon: 'tag',
        exclude_from_totals: true,
      });
      const reimburse = await added(api, expect, '/api/categories', {
        name: 'Reimbursements',
        type: 'income',
        color: '#7c3aed',
        icon: 'tag',
        exclude_from_totals: true,
      });

      await addTransaction(api, expect, {
        description: 'Paycheck',
        amount: 2500,
        date: '2025-03-01',
        type: 'income',
        category_id: salary,
        account_id: checking,
      });
      await addTransaction(api, expect, {
        description: 'Market',
        amount: 150,
        date: '2025-03-05',
        type: 'expense',
        category_id: groceries,
        account_id: checking,
      });
      await addTransaction(api, expect, {
        description: 'Loan to friend',
        amount: 600,
        date: '2025-03-10',
        type: 'expense',
        category_id: borrowed,
        account_id: checking,
      });
      await addTransaction(api, expect, {
        description: 'Friend repayment',
        amount: 400,
        date: '2025-03-15',
        type: 'income',
        category_id: reimburse,
        account_id: checking,
      });

      // Default dashboard excludes Borrowed & Reimbursements from totals, keeps balance = 3150.
      const dash = await read(api, expect, '/api/dashboard?month=3&year=2025');
      expect(dash).toMatchObject({
        totalIncome: 2500,
        totalExpenses: 150,
        balance: 3150,
        momBalanceDelta: 2150,
        dataScope: {
          includeExcluded: false,
          excludedIncome: 400,
          excludedExpense: 600,
          excludedCount: 2,
        },
      });
      expect(dash.expenseByCategory).toEqual([
        { category_name: 'Groceries', category_color: '#2e7d32', total: 150 },
      ]);

      // ?include_excluded=1 restores them in totals without changing net worth / balance.
      const dashAll = await read(
        api,
        expect,
        '/api/dashboard?month=3&year=2025&include_excluded=1'
      );
      expect(dashAll).toMatchObject({
        totalIncome: 2900,
        totalExpenses: 750,
        balance: 3150,
        dataScope: { includeExcluded: true, excludedIncome: 400, excludedExpense: 600 },
      });

      // Analytics category-trends, daily-heatmap, and sankey all respect exclude_from_totals.
      const trends = await read(
        api,
        expect,
        '/api/analytics/category-trends?year=2025&type=expense'
      );
      expect(trends.datasets.map((d: Json) => d.category)).toEqual(['Groceries']);
      const trendsAll = await read(
        api,
        expect,
        '/api/analytics/category-trends?year=2025&type=expense&include_excluded=1'
      );
      expect(trendsAll.datasets.map((d: Json) => d.category)).toEqual(['Borrowed', 'Groceries']);

      const heat = await read(api, expect, '/api/analytics/daily-heatmap?year=2025&type=expense');
      expect(heat.dates).toEqual({ '2025-03-05': 150 });
      const heatAll = await read(
        api,
        expect,
        '/api/analytics/daily-heatmap?year=2025&type=expense&include_excluded=1'
      );
      expect(heatAll.dates).toEqual({ '2025-03-05': 150, '2025-03-10': 600 });

      // Net worth always reflects every transaction on accounts.
      expect((await read(api, expect, '/api/dashboard/net-worth')).totalNetWorth).toBe(3150);
    }
  ),
];
