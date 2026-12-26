import { HOUSEHOLD_ACCESS, PROFILE_GONE } from '../../householdAccess';
import { addCategory, addTransaction, expectMoney, isoDay } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';

/** The body the Goals form saves (features/goalForm.ts, goalBody), for a goal with no category. */
export function goalForm(fields: Record<string, unknown> = {}) {
  return {
    name: 'Holiday',
    target_amount: 2500.5,
    target_date: '2026-12-01',
    monthly_contribution: 150,
    category_id: null,
    ...fields,
  };
}

async function goal(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  return added(api, expect, '/api/savings-goals', goalForm(fields));
}

async function goals(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/savings-goals');
  expectOk(expect, reply, 'GET /api/savings-goals');
  return reply.body as Json[];
}

async function goalRow(api: ContractApi, expect: Expect, id: number): Promise<Json> {
  return (await goals(api, expect)).find((g) => g.id === id);
}

export const goalScenarios = [
  scenario(
    'a savings goal is added, read back, changed, paid into and removed',
    async (api, expect) => {
      const id = await goal(api, expect);
      let row = await goalRow(api, expect, id);
      expect(row).toMatchObject({ id, name: 'Holiday', deadline: '2026-12-01', category_id: null });
      expectMoney(expect, row.target_amount, 2500.5, 'target');
      expectMoney(expect, row.current_amount, 0, 'saved');
      expectMoney(expect, row.monthly_contribution, 150, 'monthly');

      // The Goals page's contribute action.
      const paid = await api.post(`/api/savings-goals/${id}/contribute`, { amount: 100.25 });
      expectOk(expect, paid, 'POST contribute');
      expect(paid.body.ok).toBe(true);
      expectMoney(expect, paid.body.current_amount, 100.25, 'saved');

      // The form's edit sends no current_amount: what was paid in stays.
      expectOk(
        expect,
        await api.put(
          `/api/savings-goals/${id}`,
          goalForm({ name: 'Summer holiday', target_amount: 3000, target_date: '2027-06-30' })
        ),
        'PUT the goal'
      );
      row = await goalRow(api, expect, id);
      expect(row).toMatchObject({ name: 'Summer holiday', deadline: '2027-06-30' });
      expectMoney(expect, row.target_amount, 3000, 'target');
      expectMoney(expect, row.current_amount, 100.25, 'saved');

      expectOk(expect, await api.delete(`/api/savings-goals/${id}`), 'DELETE the goal');
      expect(await goalRow(api, expect, id)).toBeUndefined();
      // A goal that is not there is said the same way by every route. The Worker said "Not found"
      // to an edit or a delete, where local-first said "Goal not found".
      for (const reply of [
        await api.put(`/api/savings-goals/${id}`, goalForm()),
        await api.post(`/api/savings-goals/${id}/contribute`, { amount: 5 }),
        await api.delete(`/api/savings-goals/${id}`),
      ]) {
        expect(reply.status).toBe(404);
        expect(reply.body).toEqual({ error: 'Goal not found' });
      }
    }
  ),

  scenario('a goal saved without a monthly amount', async (api, expect) => {
    // The form sends null when the monthly field is empty, and no tracking date without a category.
    const id = await goal(api, expect, { monthly_contribution: null });
    const row = await goalRow(api, expect, id);
    // Stored as no monthly amount, and counted from the day it was saved.
    expect(row).toMatchObject({
      monthly_contribution: 0,
      tracking_start_date: isoDay(new Date()),
    });
  }),

  scenario("another profile's goal is not changed, paid into or removed", async (api, expect) => {
    const id = await goal(api, expect);
    const other = api.other;

    expect(await goals(other, expect)).toEqual([]);
    for (const reply of [
      await other.put(`/api/savings-goals/${id}`, goalForm({ name: 'Theirs' })),
      await other.post(`/api/savings-goals/${id}/contribute`, { amount: 5 }),
      await other.delete(`/api/savings-goals/${id}`),
    ]) {
      expect(reply.status).toBe(404);
      expect(reply.body).toEqual({ error: 'Goal not found' });
    }

    const row = await goalRow(api, expect, id);
    expect(row).toMatchObject({ name: 'Holiday' });
    expectMoney(expect, row.current_amount, 0, 'saved');

    // A goal on another profile's category is refused at the category, added or changed.
    const theirs = await addCategory(other, expect, 'Their travel');
    const atCategory = { category_id: 'Choose a category from the list, or leave it blank.' };
    const onAdd = await api.post('/api/savings-goals', goalForm({ category_id: theirs }));
    expect(onAdd.status).toBe(400);
    expect(onAdd.body.fields).toEqual(atCategory);
    const onEdit = await api.put(`/api/savings-goals/${id}`, goalForm({ category_id: theirs }));
    expect(onEdit.status).toBe(400);
    expect(onEdit.body.fields).toEqual(atCategory);
    expect(await goals(api, expect)).toHaveLength(1);
  }),

  scenario(
    "a category goal counts the category's spending from its tracking date",
    async (api, expect) => {
      const travel = await addCategory(api, expect, 'Travel');
      await addTransaction(api, expect, { amount: 300, date: '2026-02-20', category_id: travel });
      await addTransaction(api, expect, { amount: 120.4, date: '2026-03-05', category_id: travel });
      await addTransaction(api, expect, { amount: 79.6, date: '2026-04-01', category_id: travel });
      await addTransaction(api, expect, { amount: 55, date: '2026-03-06' });
      const theirTravel = await addCategory(api.other, expect, 'Travel');
      await addTransaction(api.other, expect, {
        amount: 999,
        date: '2026-03-07',
        category_id: theirTravel,
      });

      // The form sends the category and its tracking date.
      const id = await goal(api, expect, {
        category_id: travel,
        tracking_start_date: '2026-03-01',
      });
      let row = await goalRow(api, expect, id);
      expect(row).toMatchObject({ category_id: travel, tracking_start_date: '2026-03-01' });
      expectMoney(expect, row.current_amount, 200, 'saved since March');

      expectOk(
        expect,
        await api.put(
          `/api/savings-goals/${id}`,
          goalForm({ category_id: travel, tracking_start_date: '2026-04-01' })
        ),
        'PUT a later tracking date'
      );
      expectMoney(
        expect,
        (await goalRow(api, expect, id)).current_amount,
        79.6,
        'saved since April'
      );

      // A transaction added afterwards counts on the next read of the list.
      await addTransaction(api, expect, { amount: 20.4, date: '2026-05-02', category_id: travel });
      row = await goalRow(api, expect, id);
      expectMoney(expect, row.current_amount, 100, 'saved since April');
    }
  ),
  // With both profiles selected, the Goals page lists each one's goals. A change to one goes to the
  // profile that owns it, which the app names (ContractApi.rowOf): it was sent as the active
  // profile and answered 404, which the page showed as "already deleted". Two goals of one name,
  // one in each profile, stay two: a change to one never touches the other.
  scenario(
    'with both profiles selected, a change to a goal goes to the profile that owns it',
    async (api, expect) => {
      const other = api.other;
      const mine = await goal(api, expect);
      const theirs = await goal(other, expect);
      const toTheirs = api.rowOf(other.profile);

      // The household list holds both, each with its own profile.
      const listed = await api.household.get('/api/savings-goals');
      expectOk(expect, listed, 'GET /api/savings-goals for the household');
      const both = (listed.body as Json[]).filter((g) => g.name === 'Holiday');
      expect(both.map((g) => [g.id, g.profile_id]).sort((a, b) => a[0] - b[0])).toEqual(
        [
          [mine, api.profile],
          [theirs, other.profile],
        ].sort((a, b) => a[0] - b[0])
      );

      // The form's edit, as the Goals dialog sends it: only what changed.
      expectOk(
        expect,
        await toTheirs.put(`/api/savings-goals/${theirs}`, { name: 'Their holiday' }),
        'edit'
      );
      expect((await goalRow(other, expect, theirs)).name).toBe('Their holiday');
      expect((await goalRow(api, expect, mine)).name).toBe('Holiday');

      // Add funds.
      const paid = await toTheirs.post(`/api/savings-goals/${theirs}/contribute`, { amount: 40.5 });
      expectOk(expect, paid, 'contribute');
      expectMoney(expect, paid.body.current_amount, 40.5, 'their saved');
      expectMoney(expect, (await goalRow(other, expect, theirs)).current_amount, 40.5, 'theirs');
      expectMoney(expect, (await goalRow(api, expect, mine)).current_amount, 0, 'mine');

      // A category of the goal's own profile is taken; one of the active profile is not.
      const theirTravel = await addCategory(other, expect, 'Travel');
      const myTravel = await addCategory(api, expect, 'Travel');
      expectOk(
        expect,
        await toTheirs.put(`/api/savings-goals/${theirs}`, { category_id: theirTravel }),
        'link their category'
      );
      const refused = await toTheirs.put(`/api/savings-goals/${theirs}`, {
        category_id: myTravel,
      });
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({
        category_id: 'Choose a category from the list, or leave it blank.',
      });
      expect((await goalRow(other, expect, theirs)).category_id).toBe(theirTravel);

      // Named as the active profile, the same changes still find no goal, and change none.
      for (const reply of [
        await api.household.put(`/api/savings-goals/${theirs}`, { name: 'Wrong' }),
        await api.household.post(`/api/savings-goals/${theirs}/contribute`, { amount: 5 }),
        await api.household.delete(`/api/savings-goals/${theirs}`),
      ]) {
        expect(reply.status).toBe(404);
        expect(reply.body).toEqual({ error: 'Goal not found' });
      }

      expectOk(expect, await toTheirs.delete(`/api/savings-goals/${theirs}`), 'delete');
      expect(await goalRow(other, expect, theirs)).toBeUndefined();
      const kept = await goalRow(api, expect, mine);
      expect(kept).toMatchObject({ id: mine, name: 'Holiday', category_id: null });
      expectMoney(expect, kept.current_amount, 0, 'mine');
      expect((await api.stored(api.profile)).goals).toBe(1);
      expect((await api.stored(other.profile)).goals).toBe(0);
    }
  ),

  // A page can still show a goal whose profile was deleted (in another tab, on another device).
  // A change to it is refused in the same words in both runtimes, and nothing goes to the active
  // profile instead, where a goal of the same name waits.
  scenario(
    'a change to a goal of a deleted profile is refused, and lands on no other profile',
    async (api, expect) => {
      const made = await api.post('/api/profiles', { name: 'Sample Cabin' });
      expectOk(expect, made, 'POST /api/profiles');
      const cabin = api.as(made.body.id as number);
      const theirs = await goal(cabin, expect);
      const mine = await goal(api, expect);
      expectOk(expect, await api.delete(`/api/profiles/${cabin.profile}`), 'DELETE the profile');

      const toGone = api.rowOf(cabin.profile);
      for (const reply of [
        await toGone.put(`/api/savings-goals/${theirs}`, { name: 'Renamed' }),
        await toGone.post(`/api/savings-goals/${theirs}/contribute`, { amount: 5 }),
        await toGone.delete(`/api/savings-goals/${theirs}`),
      ]) {
        expect(reply.status).toBe(403);
        expect(reply.body).toEqual({ error: HOUSEHOLD_ACCESS.profileGone, code: PROFILE_GONE });
      }
      const kept = await goalRow(api, expect, mine);
      expect(kept).toMatchObject({ id: mine, name: 'Holiday' });
      expectMoney(expect, kept.current_amount, 0, 'mine');
      expect((await api.stored(api.profile)).goals).toBe(1);
    }
  ),
];
