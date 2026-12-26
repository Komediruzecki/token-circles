import { HOUSEHOLD_ACCESS, PROFILE_GONE } from '../../householdAccess';
import { BILL_MESSAGES } from '../../billSchema';
import { GOAL_MESSAGES } from '../../goalSchema';
import { rowsOf } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Reply } from '../types';
import { accountBody } from './accounts';
import { billForm } from './bills';
import { goalForm } from './goals';
import { loanForm } from './loans';

const CATEGORY = { type: 'expense', color: '#aa5500', icon: 'tag' };

/** Each create a household view can name another profile for, sent as `to`. */
function creates(
  to: ContractApi,
  refs: { account: number | null; category: number | null }
): Array<[string, () => Promise<Reply>]> {
  return [
    ['account', () => to.post('/api/accounts', accountBody('Sample Joint', 50))],
    ['category', () => to.post('/api/categories', { ...CATEGORY, name: 'Sample Firewood' })],
    ['tag', () => to.post('/api/tags', { name: 'sample-trip', color: '#336699' })],
    ['person', () => to.post('/api/people', { name: 'Sample Neighbour' })],
    [
      'budget',
      () =>
        to.post('/api/budgets', {
          category_id: refs.category,
          amount: 120,
          period: 'monthly',
          start_date: '2026-03-01',
        }),
    ],
    [
      'goal',
      () =>
        to.post(
          '/api/savings-goals',
          goalForm({ name: 'Sample Boat', category_id: refs.category })
        ),
    ],
    ['loan', () => to.post('/api/loans', loanForm({ name: 'Sample Van' }))],
    [
      'bill',
      () =>
        to.post(
          '/api/bills',
          billForm({ name: 'Sample Water', account_id: refs.account, category_id: refs.category })
        ),
    ],
  ];
}

async function peopleNamed(api: ContractApi, expect: Expect, name: string): Promise<number> {
  const reply = await api.get('/api/people');
  expectOk(expect, reply, 'GET /api/people');
  const people = (reply.body as { people?: Array<{ name: unknown }> }).people ?? [];
  return people.filter((p) => p.name === name).length;
}

/**
 * A new row a household view adds for another profile (the bill editor's "+ Add category" for that
 * profile's bill, say) names that profile (X-Profile-Id), and both runtimes file it there: never on
 * the active profile, and never anywhere once that profile is gone.
 */
export const householdCreates = [
  scenario(
    'with both profiles selected, a new row named for the other profile lands on that profile',
    async (api, expect) => {
      const other = api.other;
      const account = await added(
        other,
        expect,
        '/api/accounts',
        accountBody('Sample Current', 10)
      );
      const category = await added(other, expect, '/api/categories', {
        ...CATEGORY,
        name: 'Sample Utilities',
      });
      const before = {
        mine: await api.stored(api.profile),
        theirs: await api.stored(other.profile),
      };
      const peopleBefore = await peopleNamed(api, expect, 'Sample Neighbour');

      for (const [what, send] of creates(api.rowOf(other.profile), { account, category })) {
        const reply = await send();
        expectOk(expect, reply, `create a ${what} for the other profile`);
      }

      const mine = await api.stored(api.profile);
      const theirs = await api.stored(other.profile);
      for (const kind of [
        'accounts',
        'categories',
        'tags',
        'budgets',
        'goals',
        'loans',
        'bills',
      ] as const) {
        expect(theirs[kind], `${kind} on the other profile`).toBe(before.theirs[kind] + 1);
        expect(mine[kind], `${kind} on the active profile`).toBe(before.mine[kind]);
      }
      expect(await peopleNamed(other, expect, 'Sample Neighbour')).toBe(1);
      expect(await peopleNamed(api, expect, 'Sample Neighbour')).toBe(peopleBefore);

      // A new row of the other profile can't hang off the active profile's rows.
      const myAccount = await added(api, expect, '/api/accounts', accountBody('Sample Mine', 5));
      const myCategory = await added(api, expect, '/api/categories', {
        ...CATEGORY,
        name: 'Sample Mine',
      });
      const toTheirs = api.rowOf(other.profile);
      const bill = await toTheirs.post(
        '/api/bills',
        billForm({ name: 'Sample Gas', account_id: myAccount, category_id: category })
      );
      expect(bill.status).toBe(400);
      expect(bill.body).toMatchObject({ fields: { account_id: BILL_MESSAGES.account } });
      const goal = await toTheirs.post(
        '/api/savings-goals',
        goalForm({ name: 'Sample Sail', category_id: myCategory })
      );
      expect(goal.status).toBe(400);
      expect(goal.body).toMatchObject({ fields: { category_id: GOAL_MESSAGES.category } });
    }
  ),

  // The bill editor's "+ Add category", opened on the other profile's bill: the category is that
  // profile's, its name is checked against that profile's names, and the bill can take it.
  scenario(
    "with both profiles selected, a category added from the other profile's bill is that profile's",
    async (api, expect) => {
      const other = api.other;
      await added(api, expect, '/api/categories', { ...CATEGORY, name: 'Sample Household' });
      await added(other, expect, '/api/categories', { ...CATEGORY, name: 'Sample Market' });
      const mineParent = await added(api, expect, '/api/categories', {
        ...CATEGORY,
        name: 'Sample Home',
      });
      const bill = await added(other, expect, '/api/bills', billForm({ name: 'Sample Rent' }));
      const toTheirs = api.rowOf(other.profile);

      // A name only the active profile has is free; the owner's own name is taken.
      const made = await toTheirs.post('/api/categories', {
        ...CATEGORY,
        name: 'Sample Household',
      });
      expectOk(expect, made, 'add a category for the bill');
      const id = (made.body as { id: number }).id;
      const clash = await toTheirs.post('/api/categories', { ...CATEGORY, name: 'Sample Market' });
      expect(clash.status).toBe(400);
      const parent = await toTheirs.post('/api/categories', {
        ...CATEGORY,
        name: 'Sample Shed',
        parent_id: mineParent,
      });
      expect(parent.status).toBe(400);
      expect(parent.body).toMatchObject({ fields: { parent_id: expect.any(String) } });

      const listed = await rowsOf(api.household, expect, '/api/categories');
      expect(listed.filter((c) => c.id === id).map((c) => c.profile_id)).toEqual([other.profile]);
      expect(listed.filter((c) => c.name === 'Sample Household').length).toBe(2);

      expectOk(
        expect,
        await toTheirs.put(`/api/bills/${bill}`, { category_id: id }),
        'the bill takes the new category'
      );
      const read = await toTheirs.get(`/api/bills/${bill}`);
      expectOk(expect, read, 'GET the bill');
      expect(read.body).toMatchObject({ id: bill, category_id: id });
    }
  ),

  scenario(
    'a new row named for a deleted profile is refused, and lands on no other profile',
    async (api, expect) => {
      const made = await api.post('/api/profiles', { name: 'Sample Cabin' });
      expectOk(expect, made, 'POST /api/profiles');
      const cabin = api.as(made.body.id as number);
      const account = await added(cabin, expect, '/api/accounts', accountBody('Sample Cabin', 1));
      const category = await added(cabin, expect, '/api/categories', {
        ...CATEGORY,
        name: 'Sample Logs',
      });
      expectOk(expect, await api.delete(`/api/profiles/${cabin.profile}`), 'DELETE the profile');
      const before = await api.stored(api.profile);
      const peopleBefore = await peopleNamed(api, expect, 'Sample Neighbour');

      for (const [what, send] of creates(api.rowOf(cabin.profile), { account, category })) {
        const reply = await send();
        expect(reply.status, what).toBe(403);
        expect(reply.body, what).toEqual({
          error: HOUSEHOLD_ACCESS.profileGone,
          code: PROFILE_GONE,
        });
      }
      expect(await api.stored(api.profile)).toEqual(before);
      expect(await peopleNamed(api, expect, 'Sample Neighbour')).toBe(peopleBefore);
    }
  ),
];
