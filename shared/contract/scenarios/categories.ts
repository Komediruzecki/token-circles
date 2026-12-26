import { HOUSEHOLD_ACCESS, PROFILE_GONE } from '../../householdAccess';
import { addTransaction, listTransactions, rowsOf, transactionForm } from '../helpers';
import { CATEGORY_MAPPING_MESSAGES } from '../../categoryMappingSchema';
import { CATEGORY_MESSAGES } from '../../categorySchema';
import { kindForName } from '../../guidance/kinds';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { billForm } from './bills';
import { goalForm } from './goals';
import { ruleForm } from './recurring';

async function uncategorised(api: ContractApi, expect: Expect, description: string) {
  return added(api, expect, '/api/transactions', transactionForm({ description, amount: 15.99 }));
}

export const categories = [
  scenario('a category is added, read back, changed and removed', async (api, expect) => {
    const id = await added(api, expect, '/api/categories', {
      name: 'Coffee',
      type: 'expense',
      color: '#aa5500',
      icon: 'coffee',
    });
    const one = await api.get(`/api/categories/${id}`);
    expectOk(expect, one, 'GET the category');
    expect(one.body).toMatchObject({ id, name: 'Coffee', type: 'expense', color: '#aa5500' });
    expect((await api.get('/api/categories')).body).toContainEqual(
      expect.objectContaining({ id, name: 'Coffee' })
    );

    expectOk(
      expect,
      await api.put(`/api/categories/${id}`, {
        name: 'Coffee out',
        type: 'expense',
        color: '#225588',
        icon: 'coffee',
      }),
      'PUT the category'
    );
    expect((await api.get(`/api/categories/${id}`)).body).toMatchObject({
      id,
      name: 'Coffee out',
      color: '#225588',
    });

    expectOk(expect, await api.delete(`/api/categories/${id}`), 'DELETE the category');
    expect((await api.get(`/api/categories/${id}`)).status).toBe(404);
    expect(await rowsOf(api, expect, '/api/categories')).not.toContainEqual(
      expect.objectContaining({ id })
    );
  }),

  scenario(
    'a category in use is removed: what used it keeps going without it',
    async (api, expect) => {
      const food = await added(api, expect, '/api/categories', {
        name: 'Food',
        type: 'expense',
        color: '#aa5500',
        icon: 'tag',
      });
      const bakery = await added(api, expect, '/api/categories', {
        name: 'Bakery',
        type: 'expense',
        color: '#bb7733',
        icon: 'tag',
        parent_id: food,
      });
      const groceries = await addTransaction(api, expect, {
        description: 'Groceries',
        amount: 45.5,
        category_id: food,
      });
      const goal = await added(api, expect, '/api/savings-goals', goalForm({ category_id: food }));
      const bill = await added(api, expect, '/api/bills', billForm({ category_id: food }));
      const rule = await added(api, expect, '/api/recurring', ruleForm({ category_id: food }));
      await added(api, expect, '/api/budgets', {
        category_id: food,
        amount: 300,
        period: 'monthly',
        start_date: '2026-03-01',
      });
      await added(api, expect, '/api/categories/mappings', { pattern: 'lidl', category_id: food });
      // The other profile's own Food, budgeted and spent on, is not this one.
      const theirFood = await added(api.other, expect, '/api/categories', {
        name: 'Food',
        type: 'expense',
        color: '#aa5500',
        icon: 'tag',
      });
      await addTransaction(api.other, expect, { description: 'Theirs', category_id: theirFood });
      await added(api.other, expect, '/api/budgets', {
        category_id: theirFood,
        amount: 200,
        period: 'monthly',
        start_date: '2026-03-01',
      });
      const theirsBefore = await api.stored(api.other.profile);

      expectOk(expect, await api.delete(`/api/categories/${food}`), 'DELETE the category');

      // A transaction, a goal, a bill and a recurring rule lose the category and stay.
      expect((await api.get(`/api/transactions/${groceries}`)).body).toMatchObject({
        id: groceries,
        amount: 45.5,
        category_id: null,
      });
      const listed = async (path: string, id: number) =>
        ((await api.get(path)).body as Json[]).find((row) => row.id === id);
      expect(await listed('/api/savings-goals', goal)).toMatchObject({ category_id: null });
      expect(await listed('/api/bills', bill)).toMatchObject({ category_id: null });
      expect(await listed('/api/recurring', rule)).toMatchObject({ category_id: null });
      // A budget and a mapping need the category, and go with it.
      expect((await api.get('/api/budgets')).body).toEqual([]);
      expect((await api.get('/api/categories/mappings')).body).toEqual([]);
      // A child category moves to the top.
      expect((await api.get(`/api/categories/${bakery}`)).body).toMatchObject({
        id: bakery,
        parent_id: null,
      });
      expect(await api.stored(api.other.profile)).toEqual(theirsBefore);
    }
  ),

  scenario("another profile's category is not read, changed or removed", async (api, expect) => {
    const id = await added(api, expect, '/api/categories', {
      name: 'Mine',
      type: 'expense',
      color: '#aa5500',
    });
    const other = api.other;
    expect((await other.get(`/api/categories/${id}`)).status).toBe(404);
    expect(await rowsOf(other, expect, '/api/categories')).not.toContainEqual(
      expect.objectContaining({ id })
    );
    expect(
      (
        await other.put(`/api/categories/${id}`, {
          name: 'Theirs',
          type: 'expense',
          color: '#aa5500',
        })
      ).status
    ).toBe(404);
    expect((await other.delete(`/api/categories/${id}`)).status).toBe(404);
    expect((await api.get(`/api/categories/${id}`)).body).toMatchObject({ id, name: 'Mine' });
  }),

  scenario(
    'resetting the categories removes the ones added and leaves the defaults',
    async (api, expect) => {
      const id = await added(api, expect, '/api/categories', {
        name: 'Coffee',
        type: 'expense',
        color: '#aa5500',
      });
      const theirs = await added(api.other, expect, '/api/categories', {
        name: 'Kept',
        type: 'expense',
        color: '#225588',
      });
      expectOk(expect, await api.delete('/api/categories'), 'DELETE /api/categories');
      const list = (await api.get('/api/categories')).body as { id: number; name: string }[];
      expect(list).not.toContainEqual(expect.objectContaining({ id }));
      expect(list.length).toBeGreaterThan(0);
      expect((await api.other.get(`/api/categories/${theirs}`)).body).toMatchObject({
        name: 'Kept',
      });
    }
  ),
  scenario(
    'resetting the categories renames Food to Groceries with its entries, and gives each default its kind',
    async (api, expect) => {
      // Food, as the defaults made it before Groceries and Eating out, filed and budgeted under.
      const food = await added(api, expect, '/api/categories', {
        name: 'Food',
        type: 'expense',
        color: '#aa5500',
        icon: 'utensils',
      });
      const lunch = await addTransaction(api, expect, { description: 'Lunch', category_id: food });
      await added(api, expect, '/api/budgets', {
        category_id: food,
        amount: 300,
        period: 'monthly',
        start_date: '2026-03-01',
      });

      expectOk(expect, await api.delete('/api/categories'), 'DELETE /api/categories');

      const list = (await api.get('/api/categories')).body as Json[];
      const named = (name: string) => list.find((row) => row.name === name);
      expect(named('Food')).toBeUndefined();
      // The same category, renamed: its entries and its budget stay with it. Its icon was the old
      // default's, so it takes the new one's.
      expect(named('Groceries')).toMatchObject({
        id: food,
        kind: 'groceries',
        essential: null,
        icon: 'shopping-cart',
      });
      expect((await api.get(`/api/transactions/${lunch}`)).body).toMatchObject({
        category_id: food,
      });
      expect((await api.get('/api/budgets')).body).toEqual([
        expect.objectContaining({ category_id: food }),
      ]);
      expect(named('Eating out')).toMatchObject({ type: 'expense', kind: 'eating_out' });
      // Every default: an expense one with the kind its name gives, an income one with none.
      for (const row of list) {
        expect(row.kind, row.name).toBe(row.type === 'expense' ? kindForName(row.name) : null);
      }
      expect(named('Salary')).toMatchObject({ type: 'income', kind: null });
      expect(named('Housing')).toMatchObject({ kind: 'housing' });
    }
  ),

  scenario(
    'resetting the categories keeps the icon you gave Food as it becomes Groceries',
    async (api, expect) => {
      const food = await added(api, expect, '/api/categories', {
        name: 'Food',
        type: 'expense',
        color: '#aa5500',
        icon: 'coffee',
      });
      expectOk(expect, await api.delete('/api/categories'), 'DELETE /api/categories');
      const list = (await api.get('/api/categories')).body as Json[];
      expect(list.find((row) => row.name === 'Groceries')).toMatchObject({
        id: food,
        icon: 'coffee',
      });
      // A default matched by its own name is set back to the default's icon.
      expect(list.find((row) => row.name === 'Eating out')).toMatchObject({ icon: 'utensils' });
    }
  ),

  scenario(
    'resetting the categories matches each default by name and type',
    async (api, expect) => {
      const list = async () => (await api.get('/api/categories')).body as Json[];
      // The income Gifts every new profile starts with, and an expense Gifts an import made beside
      // it for a present bought (shared/importCategories.ts).
      if (!(await list()).some((row) => row.name === 'Gifts' && row.type === 'income')) {
        await added(api, expect, '/api/categories', {
          name: 'Gifts',
          type: 'income',
          color: '#86efac',
        });
      }
      const ran = await api.post('/api/import/execute', {
        rows: [['2026-07-01', 'Birthday present', '-50', 'Gifts']],
        mapping: { date: 0, description: 1, amount: 2, category: 3 },
        defaultCurrency: 'EUR',
      });
      expectOk(expect, ran, 'POST /api/import/execute');
      const expenseGifts = (await list()).find(
        (row) => row.name === 'Gifts' && row.type === 'expense'
      );
      expect(expenseGifts).toBeDefined();
      const present = await listTransactions(api, expect);
      const presentId = present.find((row) => row?.description === 'Birthday present')?.id;
      expect(presentId).toEqual(expect.any(Number));
      // Salary, a default, made an expense category, with an entry in it.
      const salary = (await list()).find((row) => row.name === 'Salary');
      const salaryId =
        salary === undefined
          ? await added(api, expect, '/api/categories', {
              name: 'Salary',
              type: 'expense',
              color: '#22c55e',
            })
          : (salary.id as number);
      if (salary !== undefined) {
        expectOk(
          expect,
          await api.put(`/api/categories/${salaryId}`, { type: 'expense' }),
          'PUT /api/categories/:id'
        );
      }
      const pay = await addTransaction(api, expect, {
        description: 'Pay',
        category_id: salaryId,
      });

      expectOk(expect, await api.delete('/api/categories'), 'DELETE /api/categories');

      const after = await list();
      // The present is in no income category: the expense Gifts was no default, so it went, and
      // its entry with no category, as any other category's does.
      const moved = (await api.get(`/api/transactions/${presentId}`)).body as Json;
      const filed = after.find((row) => row.id === moved.category_id);
      expect(filed?.type).not.toBe('income');
      expect(moved.category_id ?? null).toBeNull();
      expect(after.filter((row) => row.name === 'Gifts')).toEqual([
        expect.objectContaining({ type: 'income' }),
      ]);
      // Salary, whose type was changed, is set back to income, the same category, entry and all.
      expect(after.find((row) => row.name === 'Salary')).toMatchObject({
        id: salaryId,
        type: 'income',
      });
      expect((await api.get(`/api/transactions/${pay}`)).body).toMatchObject({
        category_id: salaryId,
      });
    }
  ),

  scenario(
    'resetting the categories folds a Groceries of your own into Food, budgets added together',
    async (api, expect) => {
      // Food from the old defaults, and a Groceries the person made beside it, each budgeted for
      // March; their own Groceries for April too.
      const food = await added(api, expect, '/api/categories', {
        name: 'Food',
        type: 'expense',
        color: '#aa5500',
      });
      const own = await added(api, expect, '/api/categories', {
        name: 'Groceries',
        type: 'expense',
        color: '#225588',
      });
      const market = await addTransaction(api, expect, { description: 'Market', category_id: own });
      const budget = (category_id: number, amount: number, start_date: string) =>
        added(api, expect, '/api/budgets', { category_id, amount, period: 'monthly', start_date });
      const march = await budget(food, 300, '2026-03-01');
      await budget(own, 200, '2026-03-01');
      const april = await budget(own, 50, '2026-04-01');

      expectOk(expect, await api.delete('/api/categories'), 'DELETE /api/categories');

      const list = (await api.get('/api/categories')).body as Json[];
      // Food is the Groceries kept; the person's own is folded into it, entries and all. Food had
      // no icon of its own, so it takes the cart.
      expect(list.filter((row) => row.name === 'Groceries')).toEqual([
        expect.objectContaining({ id: food, icon: 'shopping-cart' }),
      ]);
      expect(list.find((row) => row.id === own)).toBeUndefined();
      expect((await api.get(`/api/transactions/${market}`)).body).toMatchObject({
        category_id: food,
      });
      // March's two budgets are one, added together; April's moves as it is.
      const budgets = ((await api.get('/api/budgets')).body as Json[])
        .map((row) => ({
          id: row.id,
          category_id: row.category_id,
          amount: row.amount,
          start_date: row.start_date,
        }))
        .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
      expect(budgets).toEqual([
        { id: march, category_id: food, amount: 500, start_date: '2026-03-01' },
        { id: april, category_id: food, amount: 50, start_date: '2026-04-01' },
      ]);
    }
  ),

  scenario(
    'a category keeps its kind and whether it is needed every month, and changes them on an edit',
    async (api, expect) => {
      const id = await added(api, expect, '/api/categories', {
        name: 'Market',
        type: 'expense',
        color: '#aa5500',
        kind: 'groceries',
        essential: false,
      });
      const read = async () => (await api.get(`/api/categories/${id}`)).body as Json;
      const listed = async () =>
        ((await api.get('/api/categories')).body as Json[]).find((row) => row.id === id);
      expect(await read()).toMatchObject({ kind: 'groceries', essential: 0 });
      expect(await listed()).toMatchObject({ kind: 'groceries', essential: 0 });

      // An edit that leaves them out keeps them; one that sends them changes them.
      expectOk(expect, await api.put(`/api/categories/${id}`, { color: '#225588' }), 'PUT');
      expect(await read()).toMatchObject({ kind: 'groceries', essential: 0 });
      expectOk(
        expect,
        await api.put(`/api/categories/${id}`, { kind: 'Eating_Out', essential: null }),
        'PUT kind'
      );
      expect(await listed()).toMatchObject({ kind: 'eating_out', essential: null });

      // A kind the app does not have, and a kind on an income category, are refused.
      const unknown = await api.put(`/api/categories/${id}`, { kind: 'pets' });
      expect(unknown.status).toBe(400);
      expect(unknown.body.fields).toEqual({ kind: CATEGORY_MESSAGES.kind });
      const income = await api.post('/api/categories', {
        name: 'Bonus',
        type: 'income',
        kind: 'other',
        essential: true,
      });
      expect(income.status).toBe(400);
      expect(income.body.fields).toEqual({
        kind: CATEGORY_MESSAGES.kindOnExpense,
        essential: CATEGORY_MESSAGES.essentialOnExpense,
      });
      expect(await listed()).toMatchObject({ kind: 'eating_out', essential: null });

      // Made an income category, it has neither.
      expectOk(
        expect,
        await api.put(`/api/categories/${id}`, { essential: true }),
        'PUT needed every month'
      );
      expectOk(expect, await api.put(`/api/categories/${id}`, { type: 'income' }), 'PUT type');
      expect(await read()).toMatchObject({ type: 'income', kind: null, essential: null });

      // A category made without either has neither, and a kind sent blank is none.
      const plain = await added(api, expect, '/api/categories', {
        name: 'Pets',
        type: 'expense',
        kind: '',
      });
      expect((await api.get(`/api/categories/${plain}`)).body).toMatchObject({
        kind: null,
        essential: null,
      });
    }
  ),

  scenario(
    'a learned mapping is saved, listed, applied to a transaction and removed',
    async (api, expect) => {
      const streaming = await added(api, expect, '/api/categories', {
        name: 'Streaming',
        type: 'expense',
        color: '#225588',
        icon: 'tag',
      });
      const tx = await uncategorised(api, expect, 'Netflix monthly');

      const saved = await api.post('/api/categories/mappings', {
        pattern: 'netflix',
        category_id: streaming,
        confidence: 0.8,
      });
      expectOk(expect, saved, 'POST the mapping');
      expect(saved.body).toEqual({ ok: true, id: expect.any(Number), use_count: 1 });
      const mapping = saved.body.id as number;
      const listed = await api.get('/api/categories/mappings');
      expectOk(expect, listed, 'GET the mappings');
      expect(listed.body).toEqual([
        expect.objectContaining({
          id: mapping,
          pattern: 'netflix',
          category_id: streaming,
          confidence: 0.8,
          use_count: 1,
          category_name: 'Streaming',
          category_color: '#225588',
        }),
      ]);
      expect((await api.other.get('/api/categories/mappings')).body).toEqual([]);
      expect((await api.other.delete(`/api/categories/mappings/${mapping}`)).status).toBe(404);

      const applied = await api.post('/api/categories/apply-mappings', {
        mappings: [{ transaction_id: tx, category_id: streaming, pattern: 'Netflix monthly' }],
      });
      expectOk(expect, applied, 'POST apply-mappings');
      expect(applied.body).toEqual({ ok: true, updated: 1 });
      expect((await api.get(`/api/transactions/${tx}`)).body).toMatchObject({
        category_id: streaming,
      });
      // The pattern it was sent is learned in its matching form, beside the one saved above, and
      // listed first: the list runs from the most used, then the most sure.
      expect((await api.get('/api/categories/mappings')).body).toEqual([
        expect.objectContaining({
          pattern: 'netflixmonthly',
          category_id: streaming,
          confidence: 0.9,
          use_count: 1,
        }),
        expect.objectContaining({ id: mapping, pattern: 'netflix', confidence: 0.8 }),
      ]);

      expectOk(
        expect,
        await api.delete(`/api/categories/mappings/${mapping}`),
        'DELETE the mapping'
      );
      expect((await api.get('/api/categories/mappings')).body).toEqual([
        expect.objectContaining({ pattern: 'netflixmonthly' }),
      ]);
    }
  ),

  scenario('the same pattern saved twice is one mapping, counted twice', async (api, expect) => {
    const food = await added(api, expect, '/api/categories', {
      name: 'Food',
      type: 'expense',
      color: '#aa5500',
      icon: 'tag',
    });
    const first = await api.post('/api/categories/mappings', {
      pattern: 'lidl',
      category_id: food,
    });
    const second = await api.post('/api/categories/mappings', {
      pattern: '  lidl ',
      category_id: food,
    });
    expectOk(expect, first, 'POST the mapping');
    expectOk(expect, second, 'POST it again');
    expect(second.body).toEqual({ ok: true, id: first.body.id, use_count: 2 });
    expect((await api.get('/api/categories/mappings')).body).toEqual([
      expect.objectContaining({
        id: first.body.id,
        pattern: 'lidl',
        use_count: 2,
        category_name: 'Food',
      }),
    ]);
  }),

  scenario(
    'a mapping or an apply that cannot be stored is refused at its field',
    async (api, expect) => {
      const theirs = await added(api.other, expect, '/api/categories', {
        name: 'Theirs',
        type: 'expense',
        color: '#225588',
      });
      const mine = await added(api, expect, '/api/categories', {
        name: 'Mine',
        type: 'expense',
        color: '#aa5500',
      });
      const tx = await uncategorised(api, expect, 'Corner shop');

      const blank = await api.post('/api/categories/mappings', { pattern: '  ', category_id: 0 });
      expect(blank.status).toBe(400);
      expect(blank.body.fields).toEqual({
        pattern: CATEGORY_MAPPING_MESSAGES.pattern,
        category_id: CATEGORY_MAPPING_MESSAGES.category,
      });
      const foreign = await api.post('/api/categories/mappings', {
        pattern: 'corner',
        category_id: theirs,
      });
      expect(foreign.status).toBe(400);
      expect(foreign.body.fields).toEqual({ category_id: CATEGORY_MAPPING_MESSAGES.category });
      const sure = await api.post('/api/categories/mappings', {
        pattern: 'corner',
        category_id: mine,
        confidence: 2,
      });
      expect(sure.status).toBe(400);
      expect(sure.body.fields).toEqual({ confidence: CATEGORY_MAPPING_MESSAGES.confidence });

      const notAList = await api.post('/api/categories/apply-mappings', { mapping_ids: [1] });
      expect(notAList.status).toBe(400);
      expect(notAList.body.fields).toEqual({ mappings: CATEGORY_MAPPING_MESSAGES.mappings });
      const misfiled = await api.post('/api/categories/apply-mappings', {
        mappings: [
          { transaction_id: tx, category_id: mine },
          { transaction_id: tx, category_id: theirs },
        ],
      });
      expect(misfiled.status).toBe(400);
      expect(misfiled.body.fields).toEqual({
        'mappings.1.category_id': CATEGORY_MAPPING_MESSAGES.category,
      });

      // Nothing was stored or filed by any of them.
      expect((await api.get('/api/categories/mappings')).body).toEqual([]);
      expect((await api.get(`/api/transactions/${tx}`)).body).toMatchObject({ category_id: null });
    }
  ),

  scenario(
    'auto-map suggests a category for each transaction, and files none',
    async (api, expect) => {
      const streaming = await added(api, expect, '/api/categories', {
        name: 'Streaming',
        type: 'expense',
        color: '#225588',
        icon: 'tag',
      });
      expectOk(
        expect,
        await api.post('/api/categories/mappings', { pattern: 'netflix', category_id: streaming }),
        'POST the mapping'
      );
      const tx = await uncategorised(api, expect, 'Netflix monthly');
      const other = await uncategorised(api, expect, 'Zq 4417');

      const reply = await api.post('/api/categories/auto-map', { transaction_ids: [tx, other] });
      expectOk(expect, reply, 'POST auto-map');
      expect(reply.body).toEqual({
        total: 2,
        mapped: 1,
        mappings: [
          {
            transaction_id: tx,
            description: 'Netflix monthly',
            proposed_category_id: streaming,
            proposed_category_name: 'Streaming',
            proposed_category_color: '#225588',
            confidence: expect.any(Number),
          },
        ],
      });
      // A learned mapping's confidence, raised by its one use: 0.9 x (1 + log10(2) x 0.2).
      expect(reply.body.mappings[0].confidence).toBeCloseTo(0.9542, 4);
      expect((await api.get(`/api/transactions/${tx}`)).body).toMatchObject({ category_id: null });

      const refused = await api.post('/api/categories/auto-map', { transaction_ids: 'all' });
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({
        transaction_ids: CATEGORY_MAPPING_MESSAGES.transactionIds,
      });
    }
  ),
  scenario(
    'auto-map matches merchant words, and gives an expense no income category',
    async (api, expect) => {
      const housing = await added(api, expect, '/api/categories', {
        name: 'Housing',
        type: 'expense',
        color: '#883322',
        icon: 'tag',
      });
      const salary = await added(api, expect, '/api/categories', {
        name: 'Salary',
        type: 'income',
        color: '#228833',
        icon: 'tag',
      });
      // 'rent' inside Current is no rent; money out in salary words is no salary.
      const current = await uncategorised(api, expect, 'Current account fee test');
      const advance = await uncategorised(api, expect, 'Salary advance repayment test');
      const rent = await uncategorised(api, expect, 'Monthly rent test');
      const paid = await added(
        api,
        expect,
        '/api/transactions',
        transactionForm({ type: 'income', description: 'Salary test employer', amount: 900 })
      );

      const reply = await api.post('/api/categories/auto-map', {
        transaction_ids: [current, advance, rent, paid],
      });
      expectOk(expect, reply, 'POST auto-map');
      const proposed = Object.fromEntries(
        (reply.body.mappings as Json[]).map((m) => [m.transaction_id, m.proposed_category_id])
      );
      expect(proposed).toEqual({ [rent]: housing, [paid]: salary });
    }
  ),
  // Auto-map by a description narrows to the entries whose description or beneficiary holds it,
  // in the form auto-map looks for it (autoMapDescription: lower case letters and digits). The
  // Worker matched with LIKE '%description%', which D1 refuses past 50 bytes: a description of 49
  // such characters or more answered 500.
  scenario(
    'auto-map by a description finds the entries that hold it, however long it is',
    async (api, expect) => {
      const long = 'Monthlysubscriptionpaymentforstreamingservicenumber12345';
      await uncategorised(api, expect, `Card ${long} ref 7`);
      await uncategorised(api, expect, 'Netflix monthly');
      await uncategorised(api, expect, 'Zq 4417');

      const byLong = await api.post('/api/categories/auto-map', {
        description: long,
        amount: 15.99,
      });
      expectOk(expect, byLong, 'POST auto-map by a long description');
      expect(byLong.body).toMatchObject({ total: 1 });

      const byShort = await api.post('/api/categories/auto-map', {
        description: 'NETFLIX',
        amount: 15.99,
      });
      expectOk(expect, byShort, 'POST auto-map by a short description');
      expect(byShort.body).toMatchObject({ total: 1 });

      // Without an amount it is not narrowed: every uncategorised entry.
      const unnarrowed = await api.post('/api/categories/auto-map', { description: long });
      expectOk(expect, unnarrowed, 'POST auto-map without an amount');
      expect(unnarrowed.body).toMatchObject({ total: 3 });
    }
  ),
  // With both profiles selected, the Categories page lists each one's categories. A change to one
  // goes to the profile that owns it, which the app names (ContractApi.rowOf): it was sent as the
  // active profile and answered 404. Two categories of one name, one in each profile, stay two: a
  // change to one never touches the other, and a name is taken or free within its own profile.
  scenario(
    'with both profiles selected, a change to a category goes to the profile that owns it',
    async (api, expect) => {
      const other = api.other;
      const form = { type: 'expense', color: '#aa5500', icon: 'tag' };
      const mine = await added(api, expect, '/api/categories', { ...form, name: 'Groceries' });
      const theirs = await added(other, expect, '/api/categories', { ...form, name: 'Groceries' });
      await added(api, expect, '/api/categories', { ...form, name: 'Dining' });
      await added(other, expect, '/api/categories', { ...form, name: 'Market' });
      const myRow = await addTransaction(api, expect, { amount: 12.5, category_id: mine });
      const theirRow = await addTransaction(other, expect, { amount: 7.25, category_id: theirs });
      const toTheirs = api.rowOf(other.profile);

      const listed = await rowsOf(api.household, expect, '/api/categories');
      expect(
        listed
          .filter((c) => c.name === 'Groceries')
          .map((c) => [c.id, c.profile_id])
          .sort((a, b) => a[0] - b[0])
      ).toEqual(
        [
          [mine, api.profile],
          [theirs, other.profile],
        ].sort((a, b) => a[0] - b[0])
      );

      // The editor reads it, and asks how many rows name a person, in its own profile.
      const read = await toTheirs.get(`/api/categories/${theirs}`);
      expectOk(expect, read, "GET the other profile's category");
      expect(read.body).toMatchObject({ id: theirs, name: 'Groceries' });
      const counted = await toTheirs.get(`/api/categories/${theirs}/person-rows`);
      expectOk(expect, counted, 'GET person-rows');
      expect(counted.body).toEqual({ count: 0 });

      // A name is checked against the owner's categories: the active profile's "Dining" does not
      // stand in the way, the owner's own "Market" does.
      expectOk(
        expect,
        await toTheirs.put(`/api/categories/${theirs}`, { name: 'Dining', color: '#225588' }),
        'rename to a name only the active profile has'
      );
      const clash = await toTheirs.put(`/api/categories/${theirs}`, { name: 'Market' });
      expect(clash.status).toBe(400);
      expect(Object.keys(clash.body.fields)).toEqual(['name']);
      expect((await other.get(`/api/categories/${theirs}`)).body).toMatchObject({
        name: 'Dining',
        color: '#225588',
      });
      expect((await api.get(`/api/categories/${mine}`)).body).toMatchObject({
        name: 'Groceries',
        color: '#aa5500',
      });

      // A parent of the active profile is not the category's to take.
      const parent = await toTheirs.put(`/api/categories/${theirs}`, { parent_id: mine });
      expect(parent.status).toBe(400);
      expect(parent.body.fields).toEqual({ parent_id: CATEGORY_MESSAGES.parent });

      // Named as the active profile, the same changes still find no category, and change none.
      for (const reply of [
        await api.household.put(`/api/categories/${theirs}`, { name: 'Wrong' }),
        await api.household.delete(`/api/categories/${theirs}`),
      ]) {
        expect(reply.status).toBe(404);
      }

      expectOk(expect, await toTheirs.delete(`/api/categories/${theirs}`), 'delete');
      expect((await other.get(`/api/categories/${theirs}`)).status).toBe(404);
      // The owner's row is uncategorised; the active profile's twin and its row are untouched.
      const theirRows = await listTransactions(other, expect);
      expect(theirRows.find((t) => t.id === theirRow)?.category_id ?? null).toBeNull();
      const myRows = await listTransactions(api, expect);
      expect(myRows.find((t) => t.id === myRow)?.category_id).toBe(mine);
      expect((await api.get(`/api/categories/${mine}`)).body).toMatchObject({
        id: mine,
        name: 'Groceries',
      });
    }
  ),

  // A page can still show a category whose profile was deleted (in another tab, on another
  // device). A change to it is refused in the same words in both runtimes, and nothing goes to the
  // active profile instead, where a category of the same name waits.
  scenario(
    'a change to a category of a deleted profile is refused, and lands on no other profile',
    async (api, expect) => {
      const made = await api.post('/api/profiles', { name: 'Sample Cabin' });
      expectOk(expect, made, 'POST /api/profiles');
      const cabin = api.as(made.body.id as number);
      const form = { name: 'Firewood', type: 'expense', color: '#aa5500', icon: 'tag' };
      const theirs = await added(cabin, expect, '/api/categories', form);
      const mine = await added(api, expect, '/api/categories', form);
      expectOk(expect, await api.delete(`/api/profiles/${cabin.profile}`), 'DELETE the profile');

      const toGone = api.rowOf(cabin.profile);
      for (const reply of [
        await toGone.put(`/api/categories/${theirs}`, { name: 'Renamed' }),
        await toGone.delete(`/api/categories/${theirs}`),
      ]) {
        expect(reply.status).toBe(403);
        expect(reply.body).toEqual({ error: HOUSEHOLD_ACCESS.profileGone, code: PROFILE_GONE });
      }
      expect((await toGone.get(`/api/categories/${theirs}`)).status).toBe(404);
      expect((await api.get(`/api/categories/${mine}`)).body).toMatchObject({
        id: mine,
        name: 'Firewood',
      });
    }
  ),
];
