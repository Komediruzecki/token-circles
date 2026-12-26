/**
 * Payee words that name no payee (shared/payeeWords.ts) are never learned or saved, and words saved
 * before the guard that it refuses are inert where they are read: they pay no bill, and the bill
 * still keeps them for its editor's Forget payee. Every scenario runs on both runtimes with real
 * dates. Invented names and amounts only (shared/contract/holderProfile.ts).
 */
import { addDays } from '../../calendarMonths';
import { PAYEE_WORDS_MESSAGES } from '../../payeeWords.messages';
import { addTransaction, isoDay, listTransactions } from '../helpers';
import { HOLDER, HOLDER_TOO, holderRows } from '../holderProfile';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { billForm } from './bills';

const today = () => isoDay(new Date());

/** The holder profile's 30 rows (holderRows), added as the Transactions form adds them. */
async function holderProfile(api: ContractApi, expect: Expect): Promise<void> {
  for (const row of holderRows(today())) await addTransaction(api, expect, { ...row });
}

async function listed(api: ContractApi, expect: Expect, id: number): Promise<Json> {
  const reply = await api.get('/api/bills');
  expectOk(expect, reply, 'GET /api/bills');
  const row = (reply.body as Json[]).find((b) => b.id === id);
  expect(row, `bill ${id} is listed`).toBeDefined();
  return row;
}

async function stored(api: ContractApi, expect: Expect, id: number): Promise<Json> {
  const reply = await api.get(`/api/bills/${id}`);
  expectOk(expect, reply, `GET /api/bills/${id}`);
  return reply.body;
}

async function paymentsOf(api: ContractApi, expect: Expect, id: number): Promise<Json[]> {
  const reply = await api.get(`/api/bills/${id}/payments`);
  expectOk(expect, reply, `GET /api/bills/${id}/payments`);
  return reply.body.payments as Json[];
}

async function toCheck(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/bills/payments-to-check');
  expectOk(expect, reply, 'GET /api/bills/payments-to-check');
  return reply.body.checks as Json[];
}

export const payeeWords = [
  scenario(
    "words that are the account holder's own name are refused, with why, at payee_pattern",
    async (api, expect) => {
      await holderProfile(api, expect);
      const create = await api.post(
        '/api/bills',
        billForm({ name: 'Apple', amount: 2.99, dueDate: today(), payee_pattern: 'ana primjer' })
      );
      expect(create.status).toBe(400);
      expect(create.body.fields).toEqual({ payee_pattern: PAYEE_WORDS_MESSAGES.holder });

      const apple = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Apple', amount: 2.99, dueDate: today() })
      );
      // The other spelling, in the other order, is the holder's too.
      const edit = await api.put(`/api/bills/${apple}`, { payee_pattern: HOLDER_TOO });
      expect(edit.status).toBe(400);
      expect(edit.body.fields).toEqual({ payee_pattern: PAYEE_WORDS_MESSAGES.holder });
      expect((await stored(api, expect, apple)).payee_pattern).toBeNull();
      // A payee's own words are kept.
      expectOk(
        expect,
        await api.put(`/api/bills/${apple}`, { payee_pattern: 'apple com bill' }),
        'PUT the payee words'
      );
      expect(await stored(api, expect, apple)).toMatchObject({
        payee_pattern: 'apple com bill',
        payee_words_inert: false,
      });
    }
  ),

  // An Apple bill that learned the holder's name before the guard: every charge carrying it,
  // YouTube Premium's among them, would be Apple's.
  scenario(
    "words saved before the rows showed they are the holder's go inert, pay nothing and stay saved",
    async (api, expect) => {
      // Saved while the profile had no rows: nothing said the words were anyone's but a payee's.
      const apple = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Apple', amount: 13.99, dueDate: today(), payee_pattern: 'ana primjer' })
      );
      expect(await stored(api, expect, apple)).toMatchObject({
        payee_pattern: 'ana primjer',
        payee_words_inert: false,
      });
      // Then the sheet came in. Today's YouTube Premium charge, of the bill's amount, carries the
      // holder's name.
      await holderProfile(api, expect);

      for (let read = 0; read < 2; read++) {
        const row = await listed(api, expect, apple);
        expect(row).toMatchObject({ paid: false, payee_words_inert: true });
        expect(await toCheck(api, expect)).toEqual([]);
      }
      expect(await paymentsOf(api, expect, apple)).toEqual([]);
      // The rows that carried the name go (a December statement written without it does the same
      // to the newest rows): the words stay inert. Only the person saving words wakes them.
      for (const row of await listTransactions(api, expect)) {
        expectOk(expect, await api.delete(`/api/transactions/${row.id}`), 'DELETE a row');
      }
      await addTransaction(api, expect, {
        description: 'YouTube Premium',
        beneficiary: HOLDER,
        amount: 13.99,
        date: today(),
      });
      expect(await listed(api, expect, apple)).toMatchObject({
        paid: false,
        payee_words_inert: true,
      });
      // Nothing was rewritten: the editor still shows the words, and Forget payee takes them.
      expect(await stored(api, expect, apple)).toMatchObject({
        payee_pattern: 'ana primjer',
        payee_words_inert: true,
      });
      expectOk(expect, await api.post(`/api/bills/${apple}/forget-payee`, {}), 'Forget payee');
      expect(await stored(api, expect, apple)).toMatchObject({
        payee_pattern: null,
        payee_words_inert: false,
      });
    }
  ),

  scenario(
    "the first charge linked teaches the bill its payee, not the holder's name beside it",
    async (api, expect) => {
      await holderProfile(api, expect);
      const climbing = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Training', amount: 35, dueDate: today() })
      );
      const charge = await addTransaction(api, expect, {
        description: 'NORTHSIDE CLIMBING 0042',
        beneficiary: HOLDER,
        payor: HOLDER_TOO,
        amount: 35,
        date: today(),
      });
      expectOk(
        expect,
        await api.post(`/api/bills/${climbing}/mark-paid`, { transactionId: charge }),
        'POST mark-paid with the charge'
      );
      expect((await stored(api, expect, climbing)).payee_pattern).toBe('northside climbing');
    }
  ),

  // A bank fee bill whose charge carries the name of a person the holder moves money to.
  scenario(
    'words on transfers between accounts are neither learned nor saved',
    async (api, expect) => {
      const moved = await added(api, expect, '/api/categories', {
        name: 'Transfers',
        type: 'expense',
        color: '#557788',
      });
      for (let i = 1; i <= 3; i++) {
        await addTransaction(api, expect, {
          description: 'Savings',
          beneficiary: 'EXAMPLE PERSON',
          amount: 100,
          date: addDays(today(), -7 * i),
          category_id: moved,
        });
      }
      const fee = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Account fee', amount: 3, dueDate: today() })
      );
      const charged = await addTransaction(api, expect, {
        description: 'Monthly',
        beneficiary: 'EXAMPLE PERSON',
        amount: 3,
        date: today(),
      });
      expectOk(
        expect,
        await api.post(`/api/bills/${fee}/mark-paid`, { transactionId: charged }),
        'POST mark-paid with the fee'
      );
      expect((await stored(api, expect, fee)).payee_pattern).toBeNull();
      const edit = await api.put(`/api/bills/${fee}`, { payee_pattern: 'example person' });
      expect(edit.status).toBe(400);
      expect(edit.body.fields).toEqual({ payee_pattern: PAYEE_WORDS_MESSAGES.transfers });
    }
  ),

  // A marketplace's charges are filed under many categories and still name the marketplace: its
  // words are a payee's, and the amount tells its bills apart.
  scenario(
    "a payee whose charges are filed under five categories keeps its words, and its bill's charge pays it",
    async (api, expect) => {
      const names = ['Books', 'Garden', 'Kitchen', 'Toys', 'Electronics'];
      for (const [i, name] of names.entries()) {
        const category = await added(api, expect, '/api/categories', {
          name,
          type: 'expense',
          color: '#336699',
        });
        await addTransaction(api, expect, {
          description: 'EXAMPLE MARKETPLACE EU',
          amount: 12 + i * 9,
          date: addDays(today(), -5 - i * 6),
          category_id: category,
        });
      }
      const video = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Video plan', amount: 7.99, dueDate: today() })
      );
      expectOk(
        expect,
        await api.put(`/api/bills/${video}`, { payee_pattern: 'example marketplace' }),
        "PUT the marketplace's words"
      );
      const charge = await addTransaction(api, expect, {
        description: 'EXAMPLE MARKETPLACE EU',
        amount: 7.99,
        date: today(),
      });
      expect(await listed(api, expect, video)).toMatchObject({
        paid: true,
        payee_words_inert: false,
      });
      expect(await paymentsOf(api, expect, video)).toEqual([
        expect.objectContaining({ kind: 'matched', transaction_id: charge }),
      ]);
    }
  ),

  // A landlord who is also a friend: the rents say the month, and dinners carry the same name.
  // The bill keeps its words, and both rents stay its payments however often the matcher runs.
  scenario(
    "a rent bill keeps its landlord's words beside dinners with the same name",
    async (api, expect) => {
      // The same day of last month and of this one, today or before it: a payment counts once the
      // month it pays for has begun, and thirty days before a 31st is this month too.
      const month = `${today().slice(0, 7)}-01`;
      const day = today().slice(8) > '28' ? '28' : today().slice(8);
      const rent = `${month.slice(0, 7)}-${day}`;
      const last = `${addDays(month, -1).slice(0, 7)}-${day}`;
      const flat = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Flat', amount: 500, dueDate: last, payee_pattern: 'ana stanodavac' })
      );
      const rents = [];
      for (const [date, note] of [
        [last, 'Rent November'],
        [rent, 'Rent December'],
      ]) {
        rents.push(
          await addTransaction(api, expect, {
            description: note,
            beneficiary: 'ANA STANODAVAC',
            amount: 500,
            date,
          })
        );
      }
      for (let i = 0; i < 12; i++) {
        await addTransaction(api, expect, {
          description: ['Dinner', 'Cinema', 'Taxi', 'Gift', 'Tickets', 'Lunch'][i % 6],
          beneficiary: 'ANA STANODAVAC',
          amount: 12 + i * 3,
          date: addDays(today(), -2 - i * 4),
        });
      }
      for (let read = 0; read < 3; read++) {
        expect(await listed(api, expect, flat)).toMatchObject({ payee_words_inert: false });
      }
      const paid = (await paymentsOf(api, expect, flat)).map((p) => p.transaction_id).sort();
      expect(paid).toEqual([...rents].sort());
    }
  ),
];
