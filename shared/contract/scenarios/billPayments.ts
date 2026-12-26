/**
 * A bill's payments (bill_payments, migration 0054, and local-first's store of the same name): Mark
 * paid links a charge already in the app, records a payment made outside the app, or writes the
 * expense; undo removes the payment; deleting the charge or the bill takes it with it. Every
 * scenario runs on both runtimes with real dates. Invented names and amounts.
 */
import { BILL_PAYMENT_MESSAGES, CHARGE_TAKEN } from '../../billPayments';
import { addTransaction, balanceOf, expectMoney, isoDay, listTransactions } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';
import { billForm } from './bills';

/** Today on both runtimes' calendars, near enough: the charge window is days wide. */
const today = () => isoDay(new Date());

/** A monthly bill due today, so a charge from today is inside its window on either calendar. */
function bill(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  return added(
    api,
    expect,
    '/api/bills',
    billForm({ name: 'Example Streaming', amount: 9.99, dueDate: today(), ...fields })
  );
}

/** An expense from today: the bank's charge for the bill, as an import or the form adds it. */
function charge(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  return addTransaction(api, expect, {
    description: 'EXAMPLE STREAMING 4411',
    amount: 9.99,
    date: today(),
    ...fields,
  });
}

async function sheet(api: ContractApi, expect: Expect, id: number): Promise<Json> {
  const reply = await api.get(`/api/bills/${id}/payments`);
  expectOk(expect, reply, `GET /api/bills/${id}/payments`);
  return reply.body as Json;
}

async function paid(api: ContractApi, expect: Expect, id: number): Promise<boolean> {
  const reply = await api.get('/api/bills');
  expectOk(expect, reply, 'GET /api/bills');
  return Boolean((reply.body as Json[]).find((b) => b.id === id)?.paid);
}

export const billPayments = [
  // The charge was already in the app (imported, or typed in): Mark paid links it and writes no
  // second expense, so the money counts once. Undo removes the link and keeps the charge.
  scenario(
    'Mark paid links a charge already in the app and writes no second expense',
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 500);
      const streaming = await bill(api, expect, { account_id: everyday });
      const netflix = await charge(api, expect, { account_id: everyday });
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');

      const before = await sheet(api, expect, streaming);
      expect(typeof before.occurrence).toBe('string');
      expect((before.charges as Json[]).map((c) => c.id)).toContain(netflix);
      expect(before.payments).toEqual([]);

      const linked = await api.post(`/api/bills/${streaming}/mark-paid`, {
        transactionId: netflix,
      });
      expectOk(expect, linked, 'POST mark-paid with a charge');
      expect(linked.body).toMatchObject({ ok: true, transactionId: netflix });
      expect(typeof linked.body.paymentId).toBe('number');

      expect(await paid(api, expect, streaming)).toBe(true);
      expect(await listTransactions(api, expect)).toHaveLength(1);
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');
      const after = await sheet(api, expect, streaming);
      expect(after).toMatchObject({ occurrence: null, window: null, charges: [] });
      expect(after.payments).toEqual([
        expect.objectContaining({
          id: linked.body.paymentId,
          bill_id: streaming,
          transaction_id: netflix,
          kind: 'confirmed',
          occurrence: before.occurrence,
        }),
      ]);
      expectMoney(expect, (after.payments as Json[])[0]!.amount, 9.99, 'the payment');
      expect((await api.get(`/api/bills/${streaming}`)).body).toMatchObject({
        latest_payment: expect.objectContaining({ kind: 'confirmed', transaction_id: netflix }),
        // What an editor from before bill_payments reads to offer Mark unpaid.
        payment_transaction_id: netflix,
        payment_wrote_transaction: 0,
      });

      // A second Mark paid for the date is refused, whatever it asks.
      for (const body of [{}, { kind: 'outside' }, { transactionId: netflix }]) {
        const again = await api.post(`/api/bills/${streaming}/mark-paid`, body);
        expect(again.status, JSON.stringify(body)).toBe(409);
        expect(again.body).toEqual({ error: BILL_PAYMENT_MESSAGES.alreadyPaid });
      }

      const undone = await api.post(`/api/bills/${streaming}/mark-unpaid`, {
        paymentId: linked.body.paymentId,
      });
      expectOk(expect, undone, 'POST mark-unpaid');
      expect(await paid(api, expect, streaming)).toBe(false);
      expect(await listTransactions(api, expect)).toHaveLength(1);
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');
      expect((await sheet(api, expect, streaming)).payments).toEqual([]);
    }
  ),

  // Paid by cash, or from an account the app doesn't see: a payment with no transaction.
  scenario('Paid outside the app records the payment with no transaction', async (api, expect) => {
    const streaming = await bill(api, expect);
    const outside = await api.post(`/api/bills/${streaming}/mark-paid`, { kind: 'outside' });
    expectOk(expect, outside, 'POST mark-paid outside the app');
    expect(outside.body.transactionId).toBeUndefined();
    expect(await paid(api, expect, streaming)).toBe(true);
    expect(await listTransactions(api, expect)).toEqual([]);
    expect((await sheet(api, expect, streaming)).payments).toEqual([
      expect.objectContaining({ kind: 'outside', transaction_id: null }),
    ]);
    const stored = (await api.get(`/api/bills/${streaming}`)).body;
    expect(typeof stored.last_paid_date).toBe('string');
    expect(stored.latest_payment).toMatchObject({ kind: 'outside', transaction_id: null });

    // The editor's Mark unpaid names no payment: it undoes the latest.
    expectOk(expect, await api.post(`/api/bills/${streaming}/mark-unpaid`, {}), 'undo');
    expect(await paid(api, expect, streaming)).toBe(false);
    expect((await api.get(`/api/bills/${streaming}`)).body).toMatchObject({
      last_paid_date: null,
      latest_payment: null,
    });
  }),

  // "Also add it to my transactions": the expense Mark paid always wrote, as a payment of its own.
  scenario(
    'a recorded payment writes the expense, and its undo deletes it',
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 500);
      const streaming = await bill(api, expect, { account_id: everyday });
      const recorded = await api.post(`/api/bills/${streaming}/mark-paid`, { kind: 'recorded' });
      expectOk(expect, recorded, 'POST mark-paid, recorded');
      expect(await listTransactions(api, expect)).toEqual([
        expect.objectContaining({
          id: recorded.body.transactionId,
          description: 'Example Streaming',
        }),
      ]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');
      expect((await sheet(api, expect, streaming)).payments).toEqual([
        expect.objectContaining({
          id: recorded.body.paymentId,
          kind: 'recorded',
          transaction_id: recorded.body.transactionId,
        }),
      ]);

      expectOk(
        expect,
        await api.post(`/api/bills/${streaming}/mark-unpaid`, {
          paymentId: recorded.body.paymentId,
        }),
        'undo'
      );
      expect(await listTransactions(api, expect)).toEqual([]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 500, 'Everyday');
      // The same toast again finds the payment gone.
      const again = await api.post(`/api/bills/${streaming}/mark-unpaid`, {
        paymentId: recorded.body.paymentId,
      });
      expect(again.status).toBe(409);
      expect(again.body).toEqual({ error: BILL_PAYMENT_MESSAGES.paymentAlreadyUndone });
    }
  ),

  scenario('a charge pays one bill, once', async (api, expect) => {
    const streaming = await bill(api, expect);
    const music = await bill(api, expect, { name: 'Example Music' });
    const netflix = await charge(api, expect);
    expectOk(
      expect,
      await api.post(`/api/bills/${streaming}/mark-paid`, { transactionId: netflix }),
      'link to the first bill'
    );
    expect((await sheet(api, expect, music)).charges).toEqual([]);
    const second = await api.post(`/api/bills/${music}/mark-paid`, { transactionId: netflix });
    expect(second.status).toBe(409);
    expect(second.body).toEqual({
      error: BILL_PAYMENT_MESSAGES.chargeTaken,
      code: CHARGE_TAKEN,
    });
    expect(await paid(api, expect, music)).toBe(false);
  }),

  scenario(
    "Mark paid links only an expense of the bill's own profile, near one of its dates",
    async (api, expect) => {
      // First due 45 days ago, so its dates fall 28 to 31 days apart from then on. A charge 30
      // days ago is 13 to 16 days from each of the two around it: outside both windows (10 days).
      const daysAgo = (days: number) => isoDay(new Date(Date.now() - days * 86_400_000));
      const streaming = await bill(api, expect, { dueDate: daysAgo(45) });
      const theirs = await charge(api.other, expect);
      const refund = await charge(api, expect, { type: 'income', description: 'EXAMPLE REFUND' });
      const old = await charge(api, expect, { date: daysAgo(30) });

      const notMine = await api.post(`/api/bills/${streaming}/mark-paid`, {
        transactionId: theirs,
      });
      expect(notMine.status).toBe(404);
      expect(notMine.body).toEqual({ error: BILL_PAYMENT_MESSAGES.chargeMissing });
      const income = await api.post(`/api/bills/${streaming}/mark-paid`, { transactionId: refund });
      expect(income.status).toBe(409);
      expect(income.body).toEqual({ error: BILL_PAYMENT_MESSAGES.chargeNotExpense });
      const tooFar = await api.post(`/api/bills/${streaming}/mark-paid`, { transactionId: old });
      expect(tooFar.status).toBe(409);
      expect(tooFar.body).toEqual({ error: BILL_PAYMENT_MESSAGES.chargeTooFar });
      const bogus = await api.post(`/api/bills/${streaming}/mark-paid`, { kind: 'someday' });
      expect(bogus.status).toBe(400);
      expect(bogus.body).toEqual({ error: BILL_PAYMENT_MESSAGES.badChoice });

      expect(await paid(api, expect, streaming)).toBe(false);
      const offered = ((await sheet(api, expect, streaming)).charges as Json[]).map((c) => c.id);
      expect(offered).not.toContain(theirs);
      expect(offered).not.toContain(refund);
      expect(offered).not.toContain(old);
      // Another profile's sheet for this bill is a 404, as the bill is.
      expect((await api.other.get(`/api/bills/${streaming}/payments`)).status).toBe(404);
    }
  ),

  // Deleting the charge opens the date again: the bill is unpaid, and the charge's place is free.
  scenario('deleting the charge, or the bill, takes its payment with it', async (api, expect) => {
    const streaming = await bill(api, expect);
    const netflix = await charge(api, expect);
    expectOk(
      expect,
      await api.post(`/api/bills/${streaming}/mark-paid`, { transactionId: netflix }),
      'link'
    );
    expectOk(expect, await api.delete(`/api/transactions/${netflix}`), 'delete the charge');
    expect(await paid(api, expect, streaming)).toBe(false);
    expect((await sheet(api, expect, streaming)).payments).toEqual([]);
    expect((await api.get(`/api/bills/${streaming}`)).body.last_paid_date).toBeNull();

    expectOk(
      expect,
      await api.post(`/api/bills/${streaming}/mark-paid`, { kind: 'outside' }),
      'paid outside the app'
    );
    expect((await api.stored(api.profile))['bill payments']).toBe(1);
    expectOk(expect, await api.delete(`/api/bills/${streaming}`), 'delete the bill');
    expect((await api.stored(api.profile))['bill payments']).toBe(0);
  }),
];
