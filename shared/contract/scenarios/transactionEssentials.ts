import { addCategory, addTransaction } from '../helpers';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';

async function essentials(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/transactions/essentials');
  expectOk(expect, reply, 'GET /api/transactions/essentials');
  return reply.body as Json[];
}

/**
 * What the badges, the circles and Getting started read of each entry, and nothing more
 * (frontend/src/core/achievementsStore.ts): the words are what the subscription scan matches on.
 */
const FIELDS = [
  'account_id',
  'amount',
  'amount_local',
  'beneficiary',
  'category_id',
  'currency',
  'date',
  'description',
  'id',
  'notes',
  'payor',
  'profile_id',
  'reconciled',
  'transfer_account_id',
  'type',
];

export const transactionEssentials = [
  scenario(
    "the active profile's entries, with what the badges read of each",
    async (api, expect) => {
      const food = await addCategory(api, expect, 'Food');
      const later = await addTransaction(api, expect, {
        description: 'Market',
        amount: 12.5,
        date: '2026-03-04',
        category_id: food,
      });
      const earlier = await addTransaction(api, expect, {
        description: 'Salary',
        amount: 1000,
        type: 'income',
        date: '2026-03-01',
      });
      expectOk(
        expect,
        await api.patch(`/api/transactions/${String(earlier)}/reconcile`),
        'reconcile'
      );
      await addTransaction(api.other, expect, {
        description: 'Theirs',
        amount: 9,
        date: '2026-03-02',
      });

      const rows = await essentials(api, expect);
      // Oldest first, and none of another profile's.
      expect(rows.map((row) => row.id)).toEqual([earlier, later]);
      for (const row of rows) expect(Object.keys(row).sort()).toEqual(FIELDS);
      expect(rows[0]).toMatchObject({
        type: 'income',
        amount: 1000,
        reconciled: true,
        description: 'Salary',
      });
      expect(rows[1]).toMatchObject({
        type: 'expense',
        amount: 12.5,
        category_id: food,
        reconciled: false,
        description: 'Market',
      });
      // The rest of the words as the form left them, blank.
      for (const row of rows) {
        expect(row).toMatchObject({ currency: 'EUR', beneficiary: '', payor: '', notes: '' });
      }
    }
  ),
];
