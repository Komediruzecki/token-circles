/**
 * `GET /api/transactions?keyset=1`, the Transactions page's list read one page at a time
 * (shared/transactionPage.ts). Both runtimes answer it: the Worker in SQL, local-first with the
 * shared selector over IndexedDB rows. These walks pin what the page relies on: every row exactly
 * once in date-then-id order, a cursor that survives rows added and removed above and below it,
 * `until` refetching a stretch, the filters, the orders, and the totals.
 */
import { addCategory, expectMoney, idsOf, transactionForm } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';

interface Page {
  keyset: true;
  rows: Json[];
  next_cursor: string | null;
  day_totals?: Record<string, { net: number; flow: boolean; transfers: number }>;
  summary?: Record<string, number>;
}

async function page(api: ContractApi, expect: Expect, query: string): Promise<Page> {
  const reply = await api.get(`/api/transactions?keyset=1&${query}`);
  expectOk(expect, reply, `GET /api/transactions?keyset=1&${query}`);
  expect(reply.body?.keyset, `a keyset answer to ${query}`).toBe(true);
  expect(Array.isArray(reply.body?.rows), `rows for ${query}`).toBe(true);
  return reply.body as Page;
}

const cursorParam = (name: string, cursor: string | null) =>
  cursor ? `&${name}=${encodeURIComponent(cursor)}` : '';

/** Every page of a list, in order, until the answer says there is no next one. */
async function walk(api: ContractApi, expect: Expect, query: string, limit: number) {
  const pages: Page[] = [];
  let cursor: string | null = null;
  do {
    const next = await page(api, expect, `${query}&limit=${limit}${cursorParam('cursor', cursor)}`);
    expect(next.rows.length, `a page holds at most ${limit} rows`).toBeLessThan(limit + 1);
    pages.push(next);
    cursor = next.next_cursor;
    if (pages.length > 40) throw new Error(`the walk over ${query} never ended`);
  } while (cursor);
  return { pages, ids: pages.flatMap((p) => idsOf(p.rows)) };
}

async function entry(api: ContractApi, expect: Expect, fields: Record<string, unknown>) {
  return added(api, expect, '/api/transactions', transactionForm(fields));
}

/** Ids by date, newest first, and within a day the one added last first. */
function newestFirst(rows: ReadonlyArray<{ id: number; date: string }>): number[] {
  return [...rows]
    .sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1))
    .map((row) => row.id);
}

export const transactionPages = [
  scenario(
    'a keyset walk visits every row once, newest first, across days with several rows',
    async (api, expect) => {
      const acct = await account(api, expect, 'Everyday', 0);
      const savings = await account(api, expect, 'Savings', 0);
      const made: Array<{ id: number; date: string }> = [];
      const add = async (date: string, fields: Record<string, unknown> = {}) => {
        const id = await entry(api, expect, { date, account_id: acct, amount: 10, ...fields });
        made.push({ id, date });
        return id;
      };
      await add('2026-04-10', { description: 'Lunch', amount: 10 });
      await add('2026-04-10', { description: 'Refund', type: 'income', amount: 100 });
      await add('2026-04-10', { description: 'Coffee', amount: 5 });
      await add('2026-04-09', {
        description: 'To savings',
        type: 'transfer',
        amount: 50,
        transfer_account_id: savings,
      });
      for (const amount of [1, 2, 3, 4, 6]) await add('2026-04-08', { amount });
      await add('2026-04-07');
      await add('2026-04-05');
      await add('2026-04-05');
      await add('2026-04-01');
      const theirs = await entry(api.other, expect, { date: '2026-04-08', description: 'Theirs' });
      const expected = newestFirst(made);

      for (const limit of [4, 12, 13, 50]) {
        const { pages, ids } = await walk(api, expect, 'sort=date', limit);
        expect(ids, `pages of ${limit}`).toEqual(expected);
        expect(pages, `pages of ${limit}`).toHaveLength(Math.max(1, Math.ceil(13 / limit)));
        expect(ids).not.toContain(theirs);
      }

      // Each page carries its days' totals over the whole day, wherever the day was cut.
      const { pages } = await walk(api, expect, '', 4);
      expect(idsOf(pages[2]!.rows)[0]).toBe(expected[8]);
      expect(pages[2]!.day_totals?.['2026-04-08']).toMatchObject({ flow: true, transfers: 0 });
      expectMoney(expect, pages[2]!.day_totals?.['2026-04-08']?.net, -16, 'net of 8 April');
      expectMoney(expect, pages[1]!.day_totals?.['2026-04-08']?.net, -16, 'net of 8 April');
      expectMoney(expect, pages[0]!.day_totals?.['2026-04-10']?.net, 85, 'net of 10 April');
      expect(pages[0]!.day_totals?.['2026-04-09']).toEqual({ net: 0, flow: false, transfers: 1 });
      expect(Object.keys(pages[0]!.day_totals ?? {}).sort()).toEqual(['2026-04-09', '2026-04-10']);
    }
  ),

  scenario(
    'rows added and removed during a walk leave the rest of it whole',
    async (api, expect) => {
      const acct = await account(api, expect, 'Everyday', 0);
      const made: Array<{ id: number; date: string }> = [];
      const add = async (date: string) => {
        const id = await entry(api, expect, { date, account_id: acct });
        made.push({ id, date });
        return id;
      };
      for (const date of ['2026-05-09', '2026-05-08', '2026-05-07', '2026-05-07', '2026-05-06']) {
        await add(date);
      }
      for (const date of ['2026-05-05', '2026-05-04', '2026-05-03', '2026-05-02']) await add(date);
      const order = newestFirst(made);

      const first = await page(api, expect, 'limit=3');
      expect(idsOf(first.rows)).toEqual(order.slice(0, 3));
      const atCursor = order[2]!;
      const below = order[4]!;

      // Above the cursor: newer than everything, and a later entry on the cursor row's own day.
      const newest = await entry(api, expect, { date: '2026-06-01', account_id: acct });
      const sameDay = await entry(api, expect, { date: '2026-05-07', account_id: acct });
      // Below it: a row in the stretch still to come.
      const older = await entry(api, expect, { date: '2026-05-04', account_id: acct });
      // The row the cursor names, and one still to come, are deleted.
      expectOk(expect, await api.delete(`/api/transactions/${atCursor}`), 'delete the cursor row');
      expectOk(expect, await api.delete(`/api/transactions/${below}`), 'delete a row below');

      const rest: number[] = [];
      let cursor = first.next_cursor;
      while (cursor) {
        const next = await page(api, expect, `limit=3${cursorParam('cursor', cursor)}`);
        rest.push(...idsOf(next.rows));
        cursor = next.next_cursor;
      }
      const remaining = made.filter(
        (row) => !order.slice(0, 3).includes(row.id) && row.id !== below
      );
      expect(rest).toEqual(newestFirst([...remaining, { id: older, date: '2026-05-04' }]));
      expect(rest).not.toContain(newest);
      expect(rest).not.toContain(sameDay);
      expect(new Set(rest).size).toBe(rest.length);
    }
  ),

  scenario('until refetches a stretch of the list, ends included', async (api, expect) => {
    const acct = await account(api, expect, 'Everyday', 0);
    const made: Array<{ id: number; date: string }> = [];
    for (const date of ['2026-07-07', '2026-07-06', '2026-07-05', '2026-07-04', '2026-07-03']) {
      made.push({ id: await entry(api, expect, { date, account_id: acct }), date });
    }
    made.push({
      id: await entry(api, expect, { date: '2026-07-02', account_id: acct }),
      date: '2026-07-02',
    });
    made.push({
      id: await entry(api, expect, { date: '2026-07-01', account_id: acct }),
      date: '2026-07-01',
    });
    const order = newestFirst(made);
    const one = await page(api, expect, 'limit=3');
    const two = await page(api, expect, `limit=3${cursorParam('cursor', one.next_cursor)}`);
    expect(idsOf(two.rows)).toEqual(order.slice(3, 6));
    const endOfTwo = two.next_cursor;

    const stretch = await page(api, expect, `limit=500${cursorParam('until', endOfTwo)}`);
    expect(idsOf(stretch.rows)).toEqual(order.slice(0, 6));
    expect(stretch.next_cursor).toBeNull();
    const second = await page(
      api,
      expect,
      `limit=500${cursorParam('cursor', one.next_cursor)}${cursorParam('until', endOfTwo)}`
    );
    expect(idsOf(second.rows)).toEqual(order.slice(3, 6));
    const cut = await page(api, expect, `limit=4${cursorParam('until', endOfTwo)}`);
    expect(idsOf(cut.rows)).toEqual(order.slice(0, 4));
    expect(cut.next_cursor).not.toBeNull();

    // A row added inside the stretch is in it the next time it is fetched.
    const inside = await entry(api, expect, { date: '2026-07-05', account_id: acct });
    const again = await page(api, expect, `limit=500${cursorParam('until', endOfTwo)}`);
    expect(idsOf(again.rows)).toHaveLength(7);
    expect(idsOf(again.rows)).toContain(inside);
  }),

  scenario(
    "the keyset list filters as the page's pills, chips and search do",
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 0);
      const savings = await account(api, expect, 'Savings', 0);
      const food = await addCategory(api, expect, 'Food');
      const pay = await addCategory(api, expect, 'Pay', 'income');
      const lent = await added(api, expect, '/api/categories', {
        name: 'Lent out',
        type: 'expense',
        color: '#f59e0b',
        icon: 'tag',
        exclude_from_totals: true,
      });
      const row = (fields: Record<string, unknown>) =>
        entry(api, expect, { account_id: everyday, ...fields });
      const market = await row({ description: 'Market', date: '2026-02-27', category_id: food });
      const sweets = await row({
        description: 'ČOKOLADA fina',
        amount: 4.5,
        date: '2026-03-03',
        category_id: food,
      });
      const bakery = await row({
        description: 'Bakery',
        amount: 20,
        date: '2026-03-05',
        category_id: food,
        notes: 'birthday cake',
      });
      const big = await row({
        description: 'Big bakery order',
        amount: 30,
        date: '2026-03-05',
        category_id: food,
        account_id: savings,
      });
      const salary = await row({
        description: 'Salary',
        type: 'income',
        amount: 1000,
        date: '2026-03-01',
        category_id: pay,
        payor: 'Payroll office',
      });
      const move = await row({
        description: 'To savings',
        type: 'transfer',
        amount: 50,
        date: '2026-03-15',
        transfer_account_id: savings,
      });
      const parking = await row({ description: 'Parking [zone 2]', amount: 7, date: '2026-03-20' });
      const loan = await row({
        description: 'Loan to a friend',
        amount: 40,
        date: '2026-03-21',
        category_id: lent,
      });
      const trip = await added(api, expect, '/api/tags', { name: 'Trip', color: '#225588' });
      for (const id of [bakery, move]) {
        expectOk(
          expect,
          await api.post(`/api/transactions/${id}/tags`, { tagIds: [trip] }),
          'tag a row'
        );
      }
      expectOk(expect, await api.patch(`/api/transactions/${bakery}/reconcile`), 'reconcile');
      const theirs = await entry(api.other, expect, { description: 'Market', date: '2026-03-02' });

      const list = async (query: string) => (await walk(api, expect, query, 3)).ids;
      expect(await list('')).toEqual([loan, parking, move, big, bakery, sweets, salary, market]);
      expect(await list('type=expense')).toEqual([loan, parking, big, bakery, sweets, market]);
      expect(await list('startDate=2026-03-01&endDate=2026-03-15')).toEqual([
        move,
        big,
        bakery,
        sweets,
        salary,
      ]);
      expect(await list(`category_ids=${food}`)).toEqual([big, bakery, sweets, market]);
      expect(await list(`account_ids=${savings}`)).toEqual([move, big]);
      expect(await list(`tag_ids=${trip}`)).toEqual([move, bakery]);
      expect(await list('reconciled=1')).toEqual([bakery]);
      expect(await list('reconciled=0')).not.toContain(bakery);
      expect(await list('uncategorised=1')).toEqual([parking]);
      expect(await list('exclude_excluded=1')).not.toContain(loan);
      expect(await list(`ids=${bakery},${salary},${theirs}`)).toEqual([bakery, salary]);
      // Search: any case, letters beyond ASCII, and the words around a row as well as its own.
      expect(await list(`q=${encodeURIComponent('čokolada')}`)).toEqual([sweets]);
      expect(await list(`q=${encodeURIComponent('ČOKO')}`)).toEqual([sweets]);
      expect(await list('q=CAKE')).toEqual([bakery]);
      expect(await list('q=food')).toEqual([big, bakery, sweets, market]);
      expect(await list('q=savings')).toEqual([move, big]);
      expect(await list('q=trip')).toEqual([move, bakery]);
      expect(await list('q=payroll')).toEqual([salary]);
      expect(await list(`q=${encodeURIComponent('[zone')}`)).toEqual([parking]);
      expect(await list(`q=${encodeURIComponent('*')}`)).toEqual([]);
      // As long as a person types: past a dozen letters a case-folding pattern outgrew D1's
      // 50-byte GLOB limit and the Worker answered 500.
      expect(await list(`q=${encodeURIComponent('ČOKOLADA FINA')}`)).toEqual([sweets]);
      expect(await list(`q=${encodeURIComponent('Birthday Cake')}`)).toEqual([bakery]);
      expect(await list(`q=${'x'.repeat(60)}`)).toEqual([]);
      expect((await walk(api.other, expect, '', 3)).ids).toEqual([theirs]);
    }
  ),

  scenario('each order walks without a gap or a repeat, ties broken by id', async (api, expect) => {
    const acct = await account(api, expect, 'Everyday', 0);
    const alpha = await addCategory(api, expect, 'alpha');
    const beta = await addCategory(api, expect, 'Beta');
    const row = (description: string, amount: number, category: number | null) =>
      entry(api, expect, { description, amount, category_id: category, account_id: acct });
    const apple = await row('apple', 5, alpha);
    const appleUpper = await row('Apple', 12.5, beta);
    const banana = await row('banana', 5, null);
    const zebra = await row('Zebra', 12.5, alpha);
    const zebraLower = await row('zebra', 0.99, beta);
    const accent = await row('Čaj', 5, null);

    const walked = async (query: string) => {
      const { ids } = await walk(api, expect, query, 2);
      const whole = await page(api, expect, `${query}&limit=500`);
      expect(ids, `${query} walked in pages of 2 and read at once`).toEqual(idsOf(whole.rows));
      expect(whole.day_totals, `${query} carries no day totals`).toBeUndefined();
      return ids;
    };
    // Letters compare without case, then by code point, as SQLite's NOCASE does.
    expect(await walked('sort=description&order=asc')).toEqual([
      apple,
      appleUpper,
      banana,
      zebra,
      zebraLower,
      accent,
    ]);
    expect(await walked('sort=description&order=desc')).toEqual([
      accent,
      zebraLower,
      zebra,
      banana,
      appleUpper,
      apple,
    ]);
    expect(await walked('sort=amount_abs&order=desc')).toEqual([
      zebra,
      appleUpper,
      accent,
      banana,
      apple,
      zebraLower,
    ]);
    expect(await walked('sort=amount_abs&order=asc')).toEqual([
      zebraLower,
      apple,
      banana,
      accent,
      appleUpper,
      zebra,
    ]);
    // No category sorts first, as an empty name.
    expect(await walked('sort=category_name&order=asc')).toEqual([
      banana,
      accent,
      apple,
      zebra,
      appleUpper,
      zebraLower,
    ]);
  }),

  scenario('a cursor from another order, or none at all, is refused', async (api, expect) => {
    const acct = await account(api, expect, 'Everyday', 0);
    for (const date of ['2026-08-03', '2026-08-02', '2026-08-01']) {
      await entry(api, expect, { date, account_id: acct });
    }
    const first = await page(api, expect, 'limit=1');
    expect(first.next_cursor).toEqual(expect.any(String));
    const foreign = await api.get(
      `/api/transactions?keyset=1&sort=description&limit=1${cursorParam('cursor', first.next_cursor)}`
    );
    expect(foreign.status).toBe(400);
    expect((await api.get('/api/transactions?keyset=1&cursor=garbage')).status).toBe(400);
    expect((await api.get('/api/transactions?keyset=1&until=date.desc.x.2026')).status).toBe(400);
  }),

  scenario(
    'an entry set back to Uncategorized is stored so, and Auto-categorize finds it',
    async (api, expect) => {
      const body = transactionForm({
        description: 'Coffee beans',
        date: '2026-04-10',
        category_id: await addCategory(api, expect, 'Food'),
        account_id: await account(api, expect, 'Everyday', 100),
      });
      const id = await added(api, expect, '/api/transactions', body);
      const uncategorised = async () => (await walk(api, expect, 'uncategorised=1', 50)).ids;
      expect(await uncategorised()).toEqual([]);

      // The form sends its whole body, and no category in it.
      const edit = { ...body, category_id: null };
      expectOk(expect, await api.put(`/api/transactions/${id}`, edit), 'PUT the transaction');
      expect((await api.get(`/api/transactions/${id}`)).body.category_id).toBeNull();
      expect(await uncategorised()).toEqual([id]);
    }
  ),

  scenario(
    'the summary counts what the strip, the pills and the filter sheet show',
    async (api, expect) => {
      const acct = await account(api, expect, 'Everyday', 0);
      const savings = await account(api, expect, 'Savings', 0);
      const food = await addCategory(api, expect, 'Food');
      const row = (fields: Record<string, unknown>) =>
        entry(api, expect, { account_id: acct, ...fields });
      await row({ description: 'Market', amount: 12.25, date: '2026-09-02', category_id: food });
      const loose = await row({ description: 'Kiosk', amount: 3, date: '2026-09-03' });
      await row({ description: 'Old kiosk', amount: 2, date: '2026-08-15' });
      await row({ description: 'Pay', type: 'income', amount: 900, date: '2026-09-01' });
      await row({
        description: 'To savings',
        type: 'transfer',
        amount: 100,
        date: '2026-09-04',
        transfer_account_id: savings,
      });
      expectOk(expect, await api.patch(`/api/transactions/${loose}/reconcile`), 'reconcile');
      await entry(api.other, expect, { description: 'Theirs', date: '2026-09-02' });

      const september = await page(
        api,
        expect,
        'startDate=2026-09-01&endDate=2026-09-30&with_summary=1&base=EUR'
      );
      expect(september.summary).toMatchObject({
        count: 4,
        income_count: 1,
        expense_count: 2,
        transfer_count: 1,
        // The pill counts September's; the filter sheet counts all time.
        uncategorised: 2,
        uncategorised_all: 3,
        reconciled: 1,
        scope_count: 5,
      });
      expectMoney(expect, september.summary?.income, 900, 'income');
      expectMoney(expect, september.summary?.expense, 15.25, 'spending');

      // The summary follows the filters; the counts beside them do not.
      const expenses = await page(
        api,
        expect,
        'startDate=2026-09-01&endDate=2026-09-30&type=expense&with_summary=1&base=EUR'
      );
      expect(expenses.summary).toMatchObject({ count: 2, income_count: 0, uncategorised: 2 });
      expectMoney(expect, expenses.summary?.income, 0, 'income');
      expect((await page(api, expect, 'limit=2')).summary).toBeUndefined();
    }
  ),

  scenario(
    'a household reads every selected profile, and only its own uncategorised',
    async (api, expect) => {
      const mine = await account(api, expect, 'Everyday', 0);
      const theirsAccount = await account(api.other, expect, 'Joint', 0);
      const own = await entry(api, expect, { date: '2026-10-02', account_id: mine });
      const theirs = await entry(api.other, expect, {
        date: '2026-10-03',
        account_id: theirsAccount,
      });
      const both = await page(api.household, expect, 'with_summary=1&base=EUR');
      expect(idsOf(both.rows)).toEqual([theirs, own]);
      expect(both.summary).toMatchObject({ count: 2, scope_count: 2, uncategorised_all: 1 });
      expect((await walk(api.household, expect, 'q=joint', 1)).ids).toEqual([theirs]);
    }
  ),
];
