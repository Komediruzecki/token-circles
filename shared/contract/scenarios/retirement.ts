import { RETIREMENT_GOAL_MESSAGES as M } from '../../retirementGoalSchema';
import { RETIREMENT_PLAN_MESSAGES as P } from '../../retirementPlanSchema';
import { addTransaction, dayOf, expectMoney } from '../helpers';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';

/** The body the Retirement page saves (features/retirementGoalForm.ts, retirementGoalBody). */
export function retirementForm(fields: Record<string, unknown> = {}) {
  return {
    name: 'Retire at 60',
    target_amount: 750000,
    current_amount: 42000.5,
    target_date: '2050-01-01',
    monthly_contribution: 1200,
    expected_return_rate: 6.5,
    current_age: 38,
    retirement_age: 60,
    ...fields,
  };
}

async function addGoal(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  const reply = await api.post('/api/retirement-goals', retirementForm(fields));
  expectOk(expect, reply, 'POST /api/retirement-goals');
  return reply.body;
}

async function listed(
  api: ContractApi,
  expect: Expect
): Promise<{ goals: Json[]; settings: Json }> {
  const reply = await api.get('/api/retirement-goals');
  expectOk(expect, reply, 'GET /api/retirement-goals');
  return reply.body;
}

async function settingsOf(api: ContractApi, expect: Expect): Promise<Json> {
  const reply = await api.get('/api/retirement/settings');
  expectOk(expect, reply, 'GET /api/retirement/settings');
  return reply.body;
}

/** `YYYY-MM` for this month, in UTC, as both runtimes start a projection. */
function thisMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

/** `YYYY-MM` some whole months before this one. */
function monthsAgo(months: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1))
    .toISOString()
    .slice(0, 7);
}

export const retirement = [
  scenario('a retirement goal is added, read back, changed and removed', async (api, expect) => {
    const answer = await addGoal(api, expect);
    // Both answer the fields they stored, not the whole row.
    expect(answer).toEqual({
      id: expect.any(Number),
      name: 'Retire at 60',
      target_amount: 750000,
      current_amount: 42000.5,
      deadline: '2050-01-01',
      notes: '',
      profile_id: expect.any(Number),
    });
    const id = answer.id as number;

    let row = (await listed(api, expect)).goals.find((g) => g.id === id);
    expect(row).toMatchObject({
      name: 'Retire at 60',
      deadline: '2050-01-01',
      current_age: 38,
      retirement_age: 60,
      expected_return_rate: 6.5,
      notes: '',
    });
    expectMoney(expect, row.target_amount, 750000, 'target');
    expectMoney(expect, row.current_amount, 42000.5, 'saved');
    expectMoney(expect, row.monthly_contribution, 1200, 'monthly');

    expectOk(
      expect,
      await api.put(
        `/api/retirement-goals/${id}`,
        retirementForm({
          name: 'Retire at 58',
          current_amount: 50000,
          target_date: '2048-06-30',
          retirement_age: 58,
          monthly_contribution: 1500.25,
        })
      ),
      'PUT the goal'
    );
    row = (await listed(api, expect)).goals.find((g) => g.id === id);
    expect(row).toMatchObject({ name: 'Retire at 58', deadline: '2048-06-30', retirement_age: 58 });
    expectMoney(expect, row.current_amount, 50000, 'saved');
    expectMoney(expect, row.monthly_contribution, 1500.25, 'monthly');

    expectOk(expect, await api.delete(`/api/retirement-goals/${id}`), 'DELETE the goal');
    expect((await listed(api, expect)).goals).toEqual([]);
    // A goal that is not there is said the same way by both. The Worker said "Not found" where
    // local-first said "Retirement goal not found", and the goal dialog shows it in its notice.
    for (const reply of [
      await api.put(`/api/retirement-goals/${id}`, retirementForm()),
      await api.delete(`/api/retirement-goals/${id}`),
    ]) {
      expect(reply.status).toBe(404);
      expect(reply.body).toEqual({ error: 'Retirement goal not found' });
    }
  }),

  scenario(
    'a retirement goal is refused in the same words, at the same fields',
    async (api, expect) => {
      // Both used to save a goal sent without ages or a return as a 30-year-old retiring at 65 at
      // 7 %, and store a target sent as text.
      const refused = await api.post(
        '/api/retirement-goals',
        retirementForm({
          target_amount: 'lots',
          current_age: null,
          retirement_age: 140,
          expected_return_rate: null,
        })
      );
      expect(refused.status).toBe(400);
      expect(refused.body).toEqual({
        error: [M.targetNumber, M.currentAge, M.retirementAge, M.returnRate].join(' '),
        fields: {
          target_amount: M.targetNumber,
          current_age: M.currentAge,
          retirement_age: M.retirementAge,
          expected_return_rate: M.returnRate,
        },
      });
      expect((await listed(api, expect)).goals).toEqual([]);

      // A 0 % return is 0 %, where both saved it as 7 %; an edit refuses what it changes wrongly,
      // and leaves the rest as it was.
      const { id } = await addGoal(api, expect, { expected_return_rate: 0 });
      const edit = await api.put(
        `/api/retirement-goals/${id}`,
        retirementForm({ expected_return_rate: 0, name: '', current_age: 17 })
      );
      expect(edit.status).toBe(400);
      expect(edit.body.fields).toEqual({ name: M.name, current_age: M.currentAge });
      expect((await listed(api, expect)).goals).toEqual([
        expect.objectContaining({
          id,
          name: 'Retire at 60',
          current_age: 38,
          expected_return_rate: 0,
        }),
      ]);
    }
  ),

  scenario("another profile's retirement goal is not changed or removed", async (api, expect) => {
    const { id } = await addGoal(api, expect);
    const other = api.other;

    expect((await listed(other, expect)).goals).toEqual([]);
    expect(
      (await other.put(`/api/retirement-goals/${id}`, retirementForm({ name: 'Theirs' }))).status
    ).toBe(404);
    expect((await other.delete(`/api/retirement-goals/${id}`)).status).toBe(404);
    expect((await listed(api, expect)).goals).toEqual([
      expect.objectContaining({ id, name: 'Retire at 60', current_age: 38 }),
    ]);
  }),

  scenario('retirement goals are listed newest first', async (api, expect) => {
    const first = (await addGoal(api, expect, { name: 'First' })).id;
    const second = (await addGoal(api, expect, { name: 'Second' })).id;
    const third = (await addGoal(api, expect, { name: 'Third' })).id;
    expect((await listed(api, expect)).goals.map((g) => g.id)).toEqual([third, second, first]);
  }),

  scenario(
    "the retirement plan fills what was not set from the profile's own data, until it is saved",
    async (api, expect) => {
      await account(api, expect, 'Everyday', 5000.5);
      await account(api, expect, 'Savings', 20000);
      for (const [offset, spent] of [
        [-1, 1000.25],
        [-2, 1200],
        [-3, 799.75],
      ] as const) {
        await addTransaction(api, expect, {
          description: 'Salary',
          type: 'income',
          amount: 3000,
          date: dayOf(offset, 5),
        });
        await addTransaction(api, expect, { amount: spent, date: dayOf(offset, 12) });
      }
      // Older than the twelve months the plan looks back over.
      await addTransaction(api, expect, { amount: 9999, date: dayOf(-14, 12) });
      // The age on the newest goal is the one the plan takes, however close together they were saved.
      await addGoal(api, expect, { name: 'Earlier plan', current_age: 35 });
      await addGoal(api, expect, { current_age: 40 });
      // Another profile's data is not this profile's.
      await account(api.other, expect, 'Theirs', 1000000);

      const derived = await settingsOf(api, expect);
      expect(derived.startMonth).toBe(thisMonth());
      expect(derived.facts).toEqual({
        netWorth: 25000.5,
        monthlyIncome: 3000,
        monthlyExpenses: 1000,
        monthsObserved: 3,
        currentAge: 40,
      });
      expect(derived.settings).toMatchObject({
        netWorth: 25000.5,
        monthlyIncome: 3000,
        monthlyExpenses: 1000,
        monthlyContribution: 2000,
        birthMonth: monthsAgo(480),
        lifestyles: [expect.objectContaining({ monthlySpendToday: 1000 })],
      });
      expect(derived.filled.map((f: Json) => f.field).sort()).toEqual([
        'birthMonth',
        'lifestyles',
        'monthlyContribution',
        'monthlyExpenses',
        'monthlyIncome',
        'netWorth',
      ]);
      expect(derived.missing).toEqual([]);

      // The planner saves the whole settings object, edited.
      const edited = {
        ...derived.settings,
        netWorth: 30000,
        monthlyContribution: 1500,
        birthMonth: '1986-04',
        lifestyles: [{ id: 'default', label: 'Modest', monthlySpendToday: 1250 }],
      };
      const saved = await api.put('/api/retirement/settings', edited);
      expectOk(expect, saved, 'PUT /api/retirement/settings');
      expect(saved.body.settings).toMatchObject({
        netWorth: 30000,
        monthlyContribution: 1500,
        birthMonth: '1986-04',
        monthlyIncome: 3000,
      });
      expect(saved.body.filled).toEqual([]);
      expect(saved.body.missing).toEqual([]);

      const reread = await settingsOf(api, expect);
      expect(reread.settings).toEqual(saved.body.settings);
      expect(reread.filled).toEqual([]);
      // The goals list carries what was saved, too.
      expect((await listed(api, expect)).settings).toEqual(saved.body.settings);

      const projected = await api.get('/api/retirement/projection');
      expectOk(expect, projected, 'GET /api/retirement/projection');
      expect(projected.body.settings).toEqual(saved.body.settings);
      expect(projected.body.filled).toEqual([]);
      const projection = projected.body.projection;
      expect(projection.rows[0]).toMatchObject({ month: thisMonth(), index: 0, netWorth: 30000 });
      // 1,250 a month at a 4% withdrawal rate.
      expect(projection.lifestyles).toEqual([
        expect.objectContaining({ label: 'Modest', targetToday: 375000 }),
      ]);
      expect(projection.rows.length).toBeGreaterThan(12);

      // The other profile has saved nothing, and its data is its own.
      const theirs = await settingsOf(api.other, expect);
      expect(theirs.facts).toMatchObject({
        netWorth: 1000000,
        monthsObserved: 0,
        currentAge: null,
      });
      expect(theirs.settings.birthMonth).toBeNull();
      expect(theirs.missing).toEqual(expect.arrayContaining(['birthMonth', 'monthlyIncome']));
      expect((await listed(api.other, expect)).settings).toEqual({});
    }
  ),

  scenario(
    'a plan that starts in debt projects the debt without investment growth',
    async (api, expect) => {
      const before = await settingsOf(api, expect);
      const saved = await api.put('/api/retirement/settings', {
        ...before.settings,
        mode: 'simple',
        netWorth: -12000,
        monthlyContribution: 0,
        annualReturnPct: 6,
        useAllocation: false,
        adjustForInflation: false,
        birthMonth: '1986-04',
        lifestyles: [{ id: 'default', label: 'Modest', monthlySpendToday: 1250 }],
      });
      expectOk(expect, saved, 'PUT /api/retirement/settings');

      const projected = await api.get('/api/retirement/projection');
      expectOk(expect, projected, 'GET /api/retirement/projection');
      const rows: { netWorth: number }[] = projected.body.projection.rows;
      expect(rows.length).toBeGreaterThan(12);
      // A debt has no rate in the plan, so it neither earns the 6% return nor grows by it:
      // both runtimes used to compound it at 6% a year.
      expect(rows[0].netWorth).toBe(-12000);
      expect(rows[12].netWorth).toBe(-12000);
      expect(rows[rows.length - 1].netWorth).toBe(-12000);
      expect(projected.body.projection.totalGrowth).toBe(0);
    }
  ),

  scenario(
    'a retirement plan is refused at each field that does not fit, and nothing is saved',
    async (api, expect) => {
      const before = await settingsOf(api, expect);
      // A save used to move each of these into range or drop it, without a word.
      const refused = await api.put('/api/retirement/settings', {
        ...before.settings,
        lifeExpectancyAge: 30,
        annualReturnPct: 9000,
        safeWithdrawalRatePct: 0,
        incomeSteps: [{ fromMonth: 'whenever', monthlyAmount: 1 }],
        expensePeriods: [{ fromMonth: '2030-05', toMonth: '2030-01', monthlyAmount: 300 }],
        lifestyles: [{ id: 'default', label: 'Modest', monthlySpendToday: 0 }],
      });
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({
        lifeExpectancyAge: P.lifeExpectancyAge,
        annualReturnPct: P.annualReturnPct,
        safeWithdrawalRatePct: P.safeWithdrawalRatePct,
        'incomeSteps.0.fromMonth': P.stepMonth,
        'expensePeriods.0.toMonth': P.periodEnd,
        'lifestyles.0.monthlySpendToday': P.lifestyleSpend,
      });
      expect(refused.body.error).toBe(Object.values(refused.body.fields).join(' '));
      expect(await settingsOf(api, expect)).toEqual(before);
      expect((await listed(api, expect)).settings).toEqual({});

      // At the ends of each range, it saves.
      const edges = await api.put('/api/retirement/settings', {
        ...before.settings,
        lifeExpectancyAge: 40,
        annualReturnPct: 50,
        safeWithdrawalRatePct: 0.1,
      });
      expectOk(expect, edges, 'PUT /api/retirement/settings');
      expect(edges.body.settings).toMatchObject({
        lifeExpectancyAge: 40,
        annualReturnPct: 50,
        safeWithdrawalRatePct: 0.1,
      });
    }
  ),

  scenario(
    'one figure of a plan is changed by itself, and put back as it was',
    async (api, expect) => {
      const path = '/api/retirement/settings';
      const change = (monthlyIncome: unknown) => api.patch(path, { monthlyIncome });
      for (const offset of [-1, -2, -3]) {
        await addTransaction(api, expect, {
          description: 'Pay',
          type: 'income',
          amount: 1500,
          date: dayOf(offset, 5),
        });
        await addTransaction(api, expect, { amount: 900, date: dayOf(offset, 12) });
      }
      const untouched = await settingsOf(api, expect);
      expect(untouched.settings.monthlyIncome).toBe(1500);

      // Nothing was saved: only the income is now, and the rest still follows the entries.
      const first = await change(1370.05);
      expectOk(expect, first, `PATCH ${path}`);
      expect(first.body.before).toEqual({ monthlyIncome: null });
      expect(first.body.settings).toEqual({ ...untouched.settings, monthlyIncome: 1370.05 });
      expect((await listed(api, expect)).settings).toEqual({ monthlyIncome: 1370.05 });
      const after = await settingsOf(api, expect);
      expect(after.settings).toEqual(first.body.settings);
      expect(after.filled.map((f: Json) => f.field).sort()).toEqual([
        'lifestyles',
        'monthlyContribution',
        'monthlyExpenses',
      ]);

      // Back to nothing saved, not to a plan that holds today's figures.
      const undone = await change(null);
      expectOk(expect, undone, `PATCH ${path}`);
      expect(undone.body.before).toEqual({ monthlyIncome: 1370.05 });
      expect(await settingsOf(api, expect)).toEqual(untouched);
      expect((await listed(api, expect)).settings).toEqual({});

      // In a saved plan nothing but the income moves, there and back.
      const plan = { ...untouched.settings, mode: 'advanced', netWorth: 7000, monthlyIncome: 0 };
      const saved = await api.put(path, plan);
      expectOk(expect, saved, `PUT ${path}`);
      const changed = await change(1800);
      expect(changed.body.before).toEqual({ monthlyIncome: 0 });
      expect(changed.body.settings).toEqual({ ...saved.body.settings, monthlyIncome: 1800 });
      await change(changed.body.before.monthlyIncome);
      expect((await settingsOf(api, expect)).settings).toEqual(saved.body.settings);

      // Refused as a whole plan is, at its field, and what it does not know is not stored.
      for (const [wrong, words] of [
        [-1, P.monthlyIncome],
        ['a lot', P.monthlyIncome],
        [1.005, P.cents],
      ] as const) {
        const refused = await change(wrong);
        expect(refused.status).toBe(400);
        expect(refused.body.fields).toEqual({ monthlyIncome: words });
      }
      const nothing = await api.patch(path, { somethingElse: 1 });
      expectOk(expect, nothing, `PATCH ${path}`);
      expect(nothing.body.before).toEqual({});
      expect((await listed(api, expect)).settings).toEqual(saved.body.settings);
      // Another profile's plan is not touched by any of it.
      expect((await listed(api.other, expect)).settings).toEqual({});
    }
  ),
];
