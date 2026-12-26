/**
 * Charges pay bills on their own (shared/billMatcher.ts): whenever bills are read, a charge from
 * the bill's payee near its date, for its amount, pays it with no new transaction; one that doesn't
 * quite fit waits in Payments to check (GET /api/bills/payments-to-check) for the person to say
 * Mark paid or Not this one. Every scenario runs on both runtimes with real dates. Invented names
 * and amounts.
 */
import { BILL_MESSAGES } from '../../billSchema';
import { BILL_PAYMENT_MESSAGES, CHARGE_TOO_EARLY } from '../../billPayments';
import { addCalendarMonths, addDays } from '../../calendarMonths';
import { addTransaction, balanceOf, expectMoney, isoDay, listTransactions } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';
import { restoredAsIs } from './backup';
import { billForm } from './bills';

/** Today on both runtimes' calendars, near enough: a charge window is days wide. */
const today = () => isoDay(new Date());

/** A monthly bill due today, so a charge from today is on its date on either calendar. */
function bill(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  return added(
    api,
    expect,
    '/api/bills',
    billForm({ name: 'Example Streaming', amount: 9.99, dueDate: today(), ...fields })
  );
}

/** A charge from today, as the bank's statement brings it in. */
function charge(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  return addTransaction(api, expect, {
    description: 'EXAMPLE STREAMING 4411',
    amount: 9.99,
    date: today(),
    ...fields,
  });
}

/** The bill as the Bills page reads it: GET /api/bills runs the matcher first. */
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

async function toCheck(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/bills/payments-to-check');
  expectOk(expect, reply, 'GET /api/bills/payments-to-check');
  expect(Array.isArray(reply.body.checks), JSON.stringify(reply.body)).toBe(true);
  return reply.body.checks as Json[];
}

async function paymentsOf(api: ContractApi, expect: Expect, id: number): Promise<Json[]> {
  const reply = await api.get(`/api/bills/${id}/payments`);
  expectOk(expect, reply, `GET /api/bills/${id}/payments`);
  return reply.body.payments as Json[];
}

/**
 * Gym paid outside the app for 30.00 today, then the bank's charge of 31.00 from two days ago,
 * which takes that payment's row over when bills are read.
 */
async function gymPaidOutsideThenCharged(api: ContractApi, expect: Expect) {
  const id = await bill(api, expect, { name: 'Gym', amount: 30 });
  const outside = await api.post(`/api/bills/${id}/mark-paid`, { kind: 'outside' });
  expectOk(expect, outside, 'POST mark-paid outside the app');
  const charged = await charge(api, expect, {
    description: 'GYM 7781',
    amount: 31,
    date: addDays(today(), -2),
  });
  expect((await listed(api, expect, id)).paid).toBe(true);
  return { id, paymentId: outside.body.paymentId as number, charge: charged };
}

/**
 * Gym paid outside the app for 30.00 today, then Mark paid links the bank's charge of 45.00 from
 * two days ago in that payment's place. 45.00 is too far from 30.00 for the charge to take the row
 * over on its own.
 */
async function gymPaidOutsideThenLinked(api: ContractApi, expect: Expect) {
  const id = await bill(api, expect, { name: 'Gym', amount: 30 });
  const outside = await api.post(`/api/bills/${id}/mark-paid`, { kind: 'outside' });
  expectOk(expect, outside, 'POST mark-paid outside the app');
  const charged = await charge(api, expect, {
    description: 'GYM 7781',
    amount: 45,
    date: addDays(today(), -2),
  });
  const linked = await api.post(`/api/bills/${id}/mark-paid`, {
    transactionId: charged,
    replaces: outside.body.paymentId,
  });
  expectOk(expect, linked, 'POST mark-paid with the charge, replacing the outside payment');
  expect(await paymentsOf(api, expect, id)).toEqual([
    expect.objectContaining({ kind: 'confirmed', transaction_id: charged }),
  ]);
  return { id, paymentId: linked.body.paymentId as number, charge: charged };
}

/**
 * Gym reads "Paid outside the app" again, for 30.00 today, still paid, and nothing asked. `left`:
 * the "Not this one" decisions and the transactions there are by then (an undo keeps the charge and
 * says it is not Gym's; a deleted charge leaves neither).
 */
async function expectPaidOutsideAgain(
  api: ContractApi,
  expect: Expect,
  id: number,
  paymentId: number,
  left: { decisions: number; transactions: number } = { decisions: 1, transactions: 1 }
) {
  for (let read = 0; read < 2; read++) {
    expect((await listed(api, expect, id)).paid).toBe(true);
    expect(await toCheck(api, expect)).toEqual([]);
  }
  const back = await stored(api, expect, id);
  expect(back.latest_payment).toMatchObject({
    id: paymentId,
    kind: 'outside',
    transaction_id: null,
    paid_date: today(),
  });
  expectMoney(expect, back.latest_payment.amount, 30, 'the payment made outside the app');
  expect(back.last_paid_date).toBe(today());
  expect(await paymentsOf(api, expect, id)).toHaveLength(1);
  expect((await api.stored(api.profile))['bill match decisions']).toBe(left.decisions);
  expect(await listTransactions(api, expect)).toHaveLength(left.transactions);
}

export const billMatching = [
  // The everyday case: the bank's charge comes in, the bill reads paid, and nothing was added.
  scenario(
    "a charge from the bill's payee, within 5% of its amount, pays it when bills are read",
    async (api, expect) => {
      const streaming = await bill(api, expect);
      const netflix = await charge(api, expect, { amount: 10.2 });

      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await listTransactions(api, expect)).toHaveLength(1);
      const row = await stored(api, expect, streaming);
      expect(row.latest_payment).toMatchObject({ kind: 'matched', transaction_id: netflix });
      expectMoney(expect, row.latest_payment.amount, 10.2, 'the payment');
      expect(typeof row.last_paid_date).toBe('string');
      expect(await toCheck(api, expect)).toEqual([]);

      // Reading again writes nothing more, and so does every other read that runs it.
      for (const path of ['/api/bills', '/api/bills/upcoming', '/api/bills/calendar']) {
        expectOk(expect, await api.get(path), `GET ${path}`);
      }
      expect(await paymentsOf(api, expect, streaming)).toHaveLength(1);
      expect((await api.stored(api.profile))['bill payments']).toBe(1);
      // A charge the bill already learned from teaches it nothing it names already.
      expect(row.payee_pattern).toBeNull();
    }
  ),

  // The Dashboard is often the first page read after an import: its Upcoming bills answers the
  // bills as the Bills page would, paid by the charge that came in.
  scenario(
    'the Dashboard alone lets a charge pay its bill, so Upcoming does not list it unpaid',
    async (api, expect) => {
      const streaming = await bill(api, expect);
      const netflix = await charge(api, expect);

      const dash = await api.get('/api/dashboard');
      expectOk(expect, dash, 'GET /api/dashboard');
      const listed = (dash.body.upcomingBills as Json[]).filter((b) => b.id === streaming);
      expect(listed.filter((b) => !b.paid)).toEqual([]);
      expect((await api.stored(api.profile))['bill payments']).toBe(1);
      expect((await stored(api, expect, streaming)).latest_payment).toMatchObject({
        kind: 'matched',
        transaction_id: netflix,
      });
    }
  ),

  // A weekly bill first due five days ago falls due again in two days. Today's charge pays that
  // date, whose week has not begun: linked now, it would make this week read paid. It waits, and
  // Mark paid refuses it too.
  scenario(
    'a charge before the period of the date it pays waits, and the period it came in stays open',
    async (api, expect) => {
      const cleaner = await bill(api, expect, {
        name: 'Cleaner',
        amount: 25,
        frequency: 'weekly',
        dueDate: addDays(today(), -5),
      });
      const early = await charge(api, expect, { description: 'CLEANER 0042', amount: 25 });

      expect((await listed(api, expect, cleaner)).paid).toBe(false);
      expect(await paymentsOf(api, expect, cleaner)).toEqual([]);
      expect(await toCheck(api, expect)).toEqual([]);

      const linked = await api.post(`/api/bills/${cleaner}/mark-paid`, { transactionId: early });
      expect(linked.status).toBe(409);
      expect(linked.body).toEqual({
        error: BILL_PAYMENT_MESSAGES.chargeTooEarly,
        code: CHARGE_TOO_EARLY,
      });
      expect(await paymentsOf(api, expect, cleaner)).toEqual([]);
    }
  ),

  scenario('a charge outside the amount asks first, and Mark paid pays it', async (api, expect) => {
    const streaming = await bill(api, expect);
    const pricier = await charge(api, expect, { amount: 14.99 });

    expect((await listed(api, expect, streaming)).paid).toBe(false);
    const checks = await toCheck(api, expect);
    expect(checks).toEqual([
      expect.objectContaining({
        bill_id: streaming,
        bill_name: 'Example Streaming',
        profile_id: api.profile,
        transaction_id: pricier,
        reason: 'amount',
        occurrence: today(),
        charge: expect.objectContaining({ id: pricier, description: 'EXAMPLE STREAMING 4411' }),
      }),
    ]);
    expectMoney(expect, checks[0].amount, 14.99, 'the charge');
    expectMoney(expect, checks[0].expected, 9.99, 'the bill');

    const paid = await api.post(`/api/bills/${streaming}/mark-paid`, { transactionId: pricier });
    expectOk(expect, paid, 'POST mark-paid with the charge');
    expect(paid.body).toMatchObject({ ok: true, transactionId: pricier });
    expect((await listed(api, expect, streaming)).paid).toBe(true);
    expect((await stored(api, expect, streaming)).latest_payment).toMatchObject({
      kind: 'confirmed',
      transaction_id: pricier,
    });
    expect(await toCheck(api, expect)).toEqual([]);
    expect(await listTransactions(api, expect)).toHaveLength(1);
  }),

  scenario('Not this one is remembered, and the bill stays unpaid', async (api, expect) => {
    const streaming = await bill(api, expect);
    const pricier = await charge(api, expect, { amount: 14.99 });
    expect(await toCheck(api, expect)).toHaveLength(1);

    const declined = await api.post(`/api/bills/${streaming}/not-this-one`, {
      transactionId: pricier,
    });
    expectOk(expect, declined, 'POST not-this-one');
    expect(declined.body).toEqual({ ok: true });
    // Saying it twice stores it once.
    expectOk(
      expect,
      await api.post(`/api/bills/${streaming}/not-this-one`, { transactionId: pricier }),
      'POST not-this-one again'
    );
    expect((await api.stored(api.profile))['bill match decisions']).toBe(1);

    for (let read = 0; read < 2; read++) {
      expect(await toCheck(api, expect)).toEqual([]);
      expect((await listed(api, expect, streaming)).paid).toBe(false);
    }
    expect(await paymentsOf(api, expect, streaming)).toEqual([]);

    // A charge of another profile, and a body with no charge, are refused.
    const theirs = await charge(api.other, expect);
    const notMine = await api.post(`/api/bills/${streaming}/not-this-one`, {
      transactionId: theirs,
    });
    expect(notMine.status).toBe(404);
    expect(notMine.body).toEqual({ error: BILL_PAYMENT_MESSAGES.chargeMissing });
    const none = await api.post(`/api/bills/${streaming}/not-this-one`, {});
    expect(none.status).toBe(400);
    expect(none.body).toEqual({ error: BILL_PAYMENT_MESSAGES.badChoice });
  }),

  // Paid by card before the import ran: the payment made outside the app becomes the bank's.
  scenario(
    "the bank's charge takes the place of a payment made outside the app",
    async (api, expect) => {
      const streaming = await bill(api, expect);
      const outside = await api.post(`/api/bills/${streaming}/mark-paid`, { kind: 'outside' });
      expectOk(expect, outside, 'POST mark-paid outside the app');
      const netflix = await charge(api, expect);

      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({
          id: outside.body.paymentId,
          kind: 'matched',
          transaction_id: netflix,
          occurrence: today(),
        }),
      ]);
      expect((await api.stored(api.profile))['bill payments']).toBe(1);
      expect(await toCheck(api, expect)).toEqual([]);
    }
  ),

  // Undo after the bank's charge took the row over: the charge is not the bill's, so the payment
  // made outside the app is what pays it again, as it was before the charge came.
  scenario(
    "Undo of the bank's charge on a date paid outside the app puts the outside payment back",
    async (api, expect) => {
      const gym = await gymPaidOutsideThenCharged(api, expect);
      expect((await listed(api, expect, gym.id)).paid).toBe(true);
      expect(await paymentsOf(api, expect, gym.id)).toEqual([
        expect.objectContaining({ id: gym.paymentId, kind: 'matched', transaction_id: gym.charge }),
      ]);

      const undone = await api.post(`/api/bills/${gym.id}/mark-unpaid`, {
        paymentId: gym.paymentId,
      });
      expectOk(expect, undone, 'POST mark-unpaid');
      expect(undone.body).toEqual({ ok: true, last_paid_date: today() });
      await expectPaidOutsideAgain(api, expect, gym.id, gym.paymentId);
    }
  ),

  // The bank's charge deleted on the Transactions page: the date goes back to the payment made
  // outside the app, not to unpaid.
  scenario(
    "deleting the bank's charge on a date paid outside the app puts the outside payment back",
    async (api, expect) => {
      const gym = await gymPaidOutsideThenCharged(api, expect);
      expectOk(expect, await api.delete(`/api/transactions/${gym.charge}`), 'DELETE the charge');
      await expectPaidOutsideAgain(api, expect, gym.id, gym.paymentId, {
        decisions: 0,
        transactions: 0,
      });
    }
  ),

  // Mark paid linking the charge in place of a payment made outside the app remembers it too.
  scenario(
    'Undo of a charge Mark paid linked in place of a payment made outside the app puts it back',
    async (api, expect) => {
      const gym = await gymPaidOutsideThenLinked(api, expect);
      expectOk(
        expect,
        await api.post(`/api/bills/${gym.id}/mark-unpaid`, { paymentId: gym.paymentId }),
        'POST mark-unpaid'
      );
      await expectPaidOutsideAgain(api, expect, gym.id, gym.paymentId);
    }
  ),

  scenario(
    'deleting a charge Mark paid linked in place of a payment made outside the app puts it back',
    async (api, expect) => {
      const gym = await gymPaidOutsideThenLinked(api, expect);
      expectOk(expect, await api.delete(`/api/transactions/${gym.charge}`), 'DELETE the charge');
      await expectPaidOutsideAgain(api, expect, gym.id, gym.paymentId, {
        decisions: 0,
        transactions: 0,
      });
    }
  ),

  scenario(
    "Delete all transactions puts the outside payment a bank's charge took over back",
    async (api, expect) => {
      const gym = await gymPaidOutsideThenCharged(api, expect);
      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');
      await expectPaidOutsideAgain(api, expect, gym.id, gym.paymentId, {
        decisions: 0,
        transactions: 0,
      });
    }
  ),

  scenario(
    "undoing the import that brought the bank's charge puts the outside payment back",
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 500);
      const gym = await bill(api, expect, { name: 'Gym', amount: 30 });
      const outside = await api.post(`/api/bills/${gym}/mark-paid`, { kind: 'outside' });
      expectOk(expect, outside, 'POST mark-paid outside the app');
      const importId = 'gym-statement';
      expectOk(
        expect,
        await api.post('/api/import/execute', {
          rows: [[addDays(today(), -2), 'GYM 7781', '-31.00', '', 'Everyday', 'Expense', '']],
          mapping: {
            date: 0,
            description: 1,
            amount: 2,
            category: 3,
            means_of_payment: 4,
            type: 5,
            notes: 6,
          },
          categoryTypes: { Everyday: 'account' },
          defaultCurrency: 'EUR',
          importId,
        }),
        'POST /api/import/execute'
      );
      const [imported] = await listTransactions(api, expect);
      expect(imported).toMatchObject({ account_id: everyday, type: 'expense' });
      expect((await listed(api, expect, gym)).paid).toBe(true);
      expect(await paymentsOf(api, expect, gym)).toEqual([
        expect.objectContaining({ kind: 'matched', transaction_id: imported.id }),
      ]);

      const logged = await api.post('/api/import-logs', {
        import_id: importId,
        source: `${importId}.csv`,
        imported: 1,
        duplicates_skipped: 0,
        accounts_created: 0,
        categories_created: 0,
      });
      expectOk(expect, logged, 'POST /api/import-logs');
      expectOk(
        expect,
        await api.delete(`/api/import-logs/${logged.body.id}`),
        'DELETE /api/import-logs/:id'
      );
      await expectPaidOutsideAgain(api, expect, gym, outside.body.paymentId, {
        decisions: 0,
        transactions: 0,
      });
    }
  ),

  scenario(
    "a backup keeps the outside payment a bank's charge took over, and Undo still puts it back",
    async (api, expect) => {
      await gymPaidOutsideThenCharged(api, expect);
      expect((await listTransactions(api, expect)).length).toBe(1);
      const back = await restoredAsIs(api, expect);
      const restored = ((await back.get('/api/bills')).body as Json[]).find(
        (b) => b.name === 'Gym'
      )!;
      const [payment] = await paymentsOf(back, expect, restored.id);
      expect(payment).toMatchObject({ kind: 'matched' });

      expectOk(expect, await back.post(`/api/bills/${restored.id}/mark-unpaid`, {}), 'Undo');
      await expectPaidOutsideAgain(back, expect, restored.id, payment.id);
    }
  ),

  scenario(
    "a payment the app recorded meets the bank's charge: Remove mine takes the recorded one",
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 500);
      const streaming = await bill(api, expect, { account_id: everyday });
      const recorded = await api.post(`/api/bills/${streaming}/mark-paid`, { kind: 'recorded' });
      expectOk(expect, recorded, 'POST mark-paid, recorded');
      const netflix = await charge(api, expect, { account_id: everyday });
      expectMoney(expect, await balanceOf(api, expect, everyday), 480.02, 'Everyday, twice paid');

      const checks = await toCheck(api, expect);
      expect(checks).toEqual([
        expect.objectContaining({
          bill_id: streaming,
          transaction_id: netflix,
          reason: 'replaces',
          payment_id: recorded.body.paymentId,
          paid_date: today(),
        }),
      ]);
      // The recorded one still pays the bill until the person answers.
      expect((await listed(api, expect, streaming)).paid).toBe(true);

      const removed = await api.post(`/api/bills/${streaming}/mark-paid`, {
        transactionId: netflix,
        replaces: recorded.body.paymentId,
      });
      expectOk(expect, removed, 'POST mark-paid replacing the recorded payment');
      expect((await listTransactions(api, expect)).map((t) => t.id)).toEqual([netflix]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ kind: 'confirmed', transaction_id: netflix }),
      ]);
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await toCheck(api, expect)).toEqual([]);

      // Only a payment recorded by the app or made outside the app gives way to a charge.
      const again = await api.post(`/api/bills/${streaming}/mark-paid`, {
        transactionId: netflix,
        replaces: removed.body.paymentId,
      });
      expect(again.status).toBe(409);
      expect(again.body).toEqual({ error: BILL_PAYMENT_MESSAGES.alreadyPaid });
      const bogus = await api.post(`/api/bills/${streaming}/mark-paid`, {
        kind: 'outside',
        replaces: removed.body.paymentId,
      });
      expect(bogus.status).toBe(400);
      expect(bogus.body).toEqual({ error: BILL_PAYMENT_MESSAGES.badChoice });
    }
  ),

  scenario(
    "a payment the app recorded meets the bank's charge: Keep both keeps both and asks no more",
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 500);
      const streaming = await bill(api, expect, { account_id: everyday });
      const recorded = await api.post(`/api/bills/${streaming}/mark-paid`, { kind: 'recorded' });
      expectOk(expect, recorded, 'POST mark-paid, recorded');
      const netflix = await charge(api, expect, { account_id: everyday });
      expect((await toCheck(api, expect)).map((c) => c.reason)).toEqual(['replaces']);

      // Without naming the recorded payment, the charge cannot pay its date.
      const taken = await api.post(`/api/bills/${streaming}/mark-paid`, { transactionId: netflix });
      expect(taken.status).toBe(409);
      expect(taken.body).toEqual({ error: BILL_PAYMENT_MESSAGES.alreadyPaid });

      expectOk(
        expect,
        await api.post(`/api/bills/${streaming}/not-this-one`, { transactionId: netflix }),
        'Keep both'
      );
      expect(await toCheck(api, expect)).toEqual([]);
      expect(await toCheck(api, expect)).toEqual([]);
      expect(await listTransactions(api, expect)).toHaveLength(2);
      expectMoney(expect, await balanceOf(api, expect, everyday), 480.02, 'Everyday');
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ kind: 'recorded', id: recorded.body.paymentId }),
      ]);
    }
  ),

  scenario("another profile's charge never pays or asks about a bill", async (api, expect) => {
    const streaming = await bill(api, expect);
    // Alone first, a charge outside the amount: the bill's own would be asked about.
    await charge(api.other, expect, { amount: 14.99 });
    expect(await toCheck(api, expect)).toEqual([]);
    expect(await toCheck(api.household, expect)).toEqual([]);
    // Then one that fits: the bill's own would pay it.
    const theirs = await charge(api.other, expect);

    expect((await listed(api, expect, streaming)).paid).toBe(false);
    expect(await toCheck(api, expect)).toEqual([]);
    // Read across both profiles, as the household switcher reads: still nothing.
    expectOk(expect, await api.household.get('/api/bills'), 'GET /api/bills, both profiles');
    expect(await toCheck(api.household, expect)).toEqual([]);
    expect((await api.stored(api.profile))['bill payments']).toBe(0);
    expect((await api.stored(api.other.profile))['bill payments']).toBe(0);
    // Mark paid refuses it too.
    const linked = await api.post(`/api/bills/${streaming}/mark-paid`, { transactionId: theirs });
    expect(linked.status).toBe(404);
  }),

  scenario(
    'the first charge linked to a bill teaches it the payee its name does not carry',
    async (api, expect) => {
      const rent = await bill(api, expect, { name: 'Rent', amount: 950 });
      const lettings = await charge(api, expect, {
        description: 'BRAMBLE LETTINGS 0042',
        amount: 950,
      });
      // "Rent" names no word of the charge, so it neither pays the bill nor asks about it.
      expect((await listed(api, expect, rent)).paid).toBe(false);
      expect(await toCheck(api, expect)).toEqual([]);

      expectOk(
        expect,
        await api.post(`/api/bills/${rent}/mark-paid`, { transactionId: lettings }),
        'POST mark-paid with the charge'
      );
      expect(await stored(api, expect, rent)).toMatchObject({
        payee_pattern: 'bramble lettings',
        latest_payment: expect.objectContaining({ kind: 'confirmed', transaction_id: lettings }),
      });
    }
  ),

  // A pattern leaves out a single letter and how the money moved, and still finds a charge with
  // them between its words: the next one from the same payee pays the bill.
  scenario(
    'a payee pattern learned from a charge with a middle initial pays the next one',
    async (api, expect) => {
      const previous = addCalendarMonths(today(), -1);
      const rent = await bill(api, expect, { name: 'Rent', amount: 950, dueDate: previous });
      const last = await charge(api, expect, {
        description: 'JOHN A SMITH',
        amount: 950,
        date: previous,
      });
      expectOk(
        expect,
        await api.post(`/api/bills/${rent}/mark-paid`, { transactionId: last }),
        "POST mark-paid with last month's charge"
      );
      expect((await stored(api, expect, rent)).payee_pattern).toBe('john smith');

      const next = await charge(api, expect, { description: 'JOHN A SMITH', amount: 950 });
      expect((await listed(api, expect, rent)).paid).toBe(true);
      expect((await stored(api, expect, rent)).latest_payment).toMatchObject({
        kind: 'matched',
        transaction_id: next,
      });
    }
  ),

  scenario(
    'a charge two bills fit equally well pays neither, and both ask',
    async (api, expect) => {
      const rent = await bill(api, expect, {
        name: 'Rent',
        amount: 500,
        payee_pattern: 'Bramble Lettings',
      });
      const garage = await bill(api, expect, {
        name: 'Garage',
        amount: 500,
        payee_pattern: 'BRAMBLE LETTINGS',
      });
      const lettings = await charge(api, expect, {
        description: 'BRAMBLE LETTINGS 0042',
        amount: 500,
      });

      expect((await listed(api, expect, rent)).paid).toBe(false);
      expect((await listed(api, expect, garage)).paid).toBe(false);
      const checks = await toCheck(api, expect);
      expect(checks).toHaveLength(2);
      expect(checks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ bill_id: rent, transaction_id: lettings, reason: 'tie' }),
          expect.objectContaining({ bill_id: garage, transaction_id: lettings, reason: 'tie' }),
        ])
      );
      // Not this one for one bill leaves the other's to pay on its own.
      expectOk(
        expect,
        await api.post(`/api/bills/${garage}/not-this-one`, { transactionId: lettings }),
        'POST not-this-one'
      );
      expect((await listed(api, expect, rent)).paid).toBe(true);
      expect(await toCheck(api, expect)).toEqual([]);
    }
  ),

  // Gas fits both charges better than Electric does, but its date takes the nearer one: the other
  // pays Electric, and nothing is asked "50.00 instead of 50.00".
  scenario(
    'two bills of one payee each take a charge, when one of them fits both better',
    async (api, expect) => {
      const gas = await bill(api, expect, {
        name: 'Gas',
        amount: 50,
        dueDate: addDays(today(), -5),
        payee_pattern: 'example energy',
      });
      const electric = await bill(api, expect, {
        name: 'Electric',
        amount: 50,
        payee_pattern: 'example energy',
      });
      const first = await charge(api, expect, {
        description: 'EXAMPLE ENERGY 1001',
        amount: 50,
        date: addDays(today(), -5),
      });
      const second = await charge(api, expect, {
        description: 'EXAMPLE ENERGY 1002',
        amount: 50,
        date: addDays(today(), -3),
      });

      expect(await toCheck(api, expect)).toEqual([]);
      // Gas's payment alone is looked at: on the first days of a month its date is last month's.
      expect((await listed(api, expect, electric)).paid).toBe(true);
      expect((await stored(api, expect, gas)).latest_payment).toMatchObject({
        kind: 'matched',
        transaction_id: first,
      });
      expect((await stored(api, expect, electric)).latest_payment).toMatchObject({
        kind: 'matched',
        transaction_id: second,
      });
    }
  ),

  scenario(
    'a bill keeps a payee pattern and an amount range, and a charge inside the range pays it',
    async (api, expect) => {
      const power = await bill(api, expect, {
        name: 'Power',
        amount: 50,
        payee_pattern: '  Example  Energy Co. ',
        amount_min: 40,
        amount_max: 60,
      });
      expect(await stored(api, expect, power)).toMatchObject({
        payee_pattern: 'example energy co',
        amount_min: 40,
        amount_max: 60,
      });
      // 58.00 is 16% over the amount, inside the range.
      const energy = await charge(api, expect, { description: 'EXAMPLE ENERGY CO 77', amount: 58 });
      expect((await listed(api, expect, power)).paid).toBe(true);
      expect((await stored(api, expect, power)).latest_payment).toMatchObject({
        kind: 'matched',
        transaction_id: energy,
      });

      // An edit clears the pattern with a blank, and keeps the range whole.
      expectOk(expect, await api.put(`/api/bills/${power}`, { payee_pattern: '' }), 'PUT');
      expect((await stored(api, expect, power)).payee_pattern).toBeNull();
      const half = await api.put(`/api/bills/${power}`, { amount_min: null });
      expect(half.status).toBe(400);
      expect(half.body.fields).toEqual({ amount_min: BILL_MESSAGES.rangeBoth });
      const upside = await api.put(`/api/bills/${power}`, { amount_min: 70 });
      expect(upside.status).toBe(400);
      expect(upside.body.fields).toEqual({ amount_max: BILL_MESSAGES.rangeOrder });

      const refused = await api.post(
        '/api/bills',
        billForm({ payee_pattern: 'x'.repeat(61), amount_min: 10 })
      );
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({
        payee_pattern: BILL_MESSAGES.payeePatternLength,
        amount_max: BILL_MESSAGES.rangeBoth,
      });
    }
  ),
  // The subscription scan reads which charges pay a bill, so a bill named "Rent" keeps its
  // landlord's charges out of the new finds. The read lets the matcher run first, as GET /api/bills
  // does: nothing here reads the bills before it.
  scenario(
    "the charges that pay a bill are listed, in the request's profile only",
    async (api, expect) => {
      const streaming = await bill(api, expect);
      const paid = await charge(api, expect);
      const gym = await bill(api, expect, { name: 'Example Gym', amount: 30 });
      expectOk(
        expect,
        await api.post(`/api/bills/${gym}/mark-paid`, { kind: 'outside' }),
        'POST mark-paid outside the app'
      );
      const theirBill = await bill(api.other, expect);
      const theirs = await charge(api.other, expect);
      expectOk(
        expect,
        await api.other.post(`/api/bills/${theirBill}/mark-paid`, { transactionId: theirs }),
        'POST mark-paid in the other profile'
      );

      const mine = await api.get('/api/bills/linked-transactions');
      expectOk(expect, mine, 'GET /api/bills/linked-transactions');
      expect(mine.body).toEqual({
        links: [{ bill_id: streaming, transaction_id: paid }],
        loans: [],
      });

      const other = await api.other.get('/api/bills/linked-transactions');
      expectOk(expect, other, 'GET /api/bills/linked-transactions, the other profile');
      expect(other.body).toEqual({
        links: [{ bill_id: theirBill, transaction_id: theirs }],
        loans: [],
      });
    }
  ),
  // A link from the subscription scan, undone (POST /api/bills/:id/forget-payee): the words go,
  // and so do the payments only those words let the matcher make, in one write. A date the cloud
  // charge took over from a payment made outside the app is that payment again, and the charge is
  // "Not this one", so nothing links it back.
  scenario(
    'forgetting a payee takes back the payments only its words made, and gives back what they replaced',
    async (api, expect) => {
      const streaming = await bill(api, expect);
      expectOk(
        expect,
        await api.post(`/api/bills/${streaming}/mark-paid`, { kind: 'outside' }),
        'POST mark-paid outside the app'
      );
      expectOk(
        expect,
        await api.put(`/api/bills/${streaming}`, { payee_pattern: 'nimbus cloud' }),
        'PUT the payee words'
      );
      const cloud = await charge(api, expect, { description: 'NIMBUS CLOUD 77' });
      // The Bills page's read lets the matcher pay the date with the cloud charge, by its words.
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ kind: 'matched', transaction_id: cloud }),
      ]);

      const forgot = await api.post(`/api/bills/${streaming}/forget-payee`, {});
      expectOk(expect, forgot, 'POST forget-payee');
      expect(forgot.body).toEqual({ ok: true, dropped: 1 });

      const row = await stored(api, expect, streaming);
      expect(row.payee_pattern).toBeNull();
      expect(row.latest_payment).toMatchObject({ kind: 'outside', transaction_id: null });
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ kind: 'outside', transaction_id: null }),
      ]);
      expect((await api.stored(api.profile))['bill match decisions']).toBe(1);
      expect(await toCheck(api, expect)).toEqual([]);
    }
  ),

  scenario(
    "forgetting a payee keeps a charge the bill's name finds, a charge the person linked, and other profiles' bills",
    async (api, expect) => {
      const streaming = await bill(api, expect);
      const named = await charge(api, expect);
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      const rent = await bill(api, expect, { name: 'Rent', amount: 950 });
      const lettings = await charge(api, expect, {
        description: 'BRAMBLE LETTINGS 0042',
        amount: 950,
      });
      expectOk(
        expect,
        await api.post(`/api/bills/${rent}/mark-paid`, { transactionId: lettings }),
        'POST mark-paid with the charge'
      );
      for (const id of [streaming, rent]) {
        expectOk(
          expect,
          await api.put(`/api/bills/${id}`, { payee_pattern: 'bramble lettings' }),
          `PUT the payee words on ${String(id)}`
        );
      }

      for (const id of [streaming, rent]) {
        const forgot = await api.post(`/api/bills/${id}/forget-payee`, {});
        expectOk(expect, forgot, `POST forget-payee on ${String(id)}`);
        expect(forgot.body).toEqual({ ok: true, dropped: 0 });
        expect((await stored(api, expect, id)).payee_pattern).toBeNull();
      }
      expect((await stored(api, expect, streaming)).latest_payment).toMatchObject({
        kind: 'matched',
        transaction_id: named,
      });
      expect((await stored(api, expect, rent)).latest_payment).toMatchObject({
        kind: 'confirmed',
        transaction_id: lettings,
      });
      expect((await api.stored(api.profile))['bill match decisions']).toBe(0);

      // Another profile's request finds no such bill.
      const theirs = await api.other.post(`/api/bills/${streaming}/forget-payee`, {});
      expect(theirs.status).toBe(404);
    }
  ),
  // Final review, item 8: forget-payee read the bill's current name. A bill renamed after its
  // charges paid it by its old name lost those payments, which no payee words had made.
  scenario(
    'forgetting a payee after a rename keeps the payments the old name made',
    async (api, expect) => {
      const streaming = await bill(api, expect);
      const named = await charge(api, expect);
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expectOk(
        expect,
        await api.put(`/api/bills/${streaming}`, { name: 'Evening shows' }),
        'PUT a new name'
      );
      expectOk(
        expect,
        await api.put(`/api/bills/${streaming}`, { payee_pattern: 'nimbus cloud' }),
        'PUT the payee words'
      );

      const forgot = await api.post(`/api/bills/${streaming}/forget-payee`, {});
      expectOk(expect, forgot, 'POST forget-payee');
      expect(forgot.body).toEqual({ ok: true, dropped: 0 });
      expect((await stored(api, expect, streaming)).latest_payment).toMatchObject({
        kind: 'matched',
        transaction_id: named,
      });
      expect((await api.stored(api.profile))['bill match decisions']).toBe(0);
    }
  ),
  // Which payments only the payee words made is kept on the row (by_payee_pattern), and a backup
  // carries it: a restored bill forgets the same payments as the one it came from.
  scenario('a backup keeps which payments only the payee words made', async (api, expect) => {
    const streaming = await bill(api, expect);
    expectOk(
      expect,
      await api.put(`/api/bills/${streaming}`, { payee_pattern: 'nimbus cloud' }),
      'PUT the payee words'
    );
    await charge(api, expect, { description: 'NIMBUS CLOUD 77' });
    expect((await listed(api, expect, streaming)).paid).toBe(true);

    const back = await restoredAsIs(api, expect);
    const restored = ((await back.get('/api/bills')).body as Json[]).find(
      (b) => b.name === 'Example Streaming'
    )!;
    const forgot = await back.post(`/api/bills/${String(restored.id)}/forget-payee`, {});
    expectOk(expect, forgot, 'POST forget-payee on the restored bill');
    expect(forgot.body).toEqual({ ok: true, dropped: 1 });
  }),
  // A bill's due day moved (PUT dueDate) after a payment was filed under its old day: the payment
  // still pays the date its paid day covers on the schedule as it is now. The bank's charge on the
  // new day asks whether it replaces the payment the app recorded, where it linked beside it and
  // paid the month twice. Payments are not re-filed: the unique key makes that unsafe.
  scenario(
    "a payment filed under a bill's old due day still pays the date its day covers",
    async (api, expect) => {
      const t = today();
      // An old day in the same month as today, whatever today is.
      const old = Number(t.slice(8, 10)) >= 3 ? addDays(t, -2) : addDays(t, 2);
      const streaming = await bill(api, expect, { dueDate: old });
      const recorded = await api.post(`/api/bills/${streaming}/mark-paid`, { kind: 'recorded' });
      expectOk(expect, recorded, 'POST mark-paid, recorded');
      expectOk(
        expect,
        await api.put(`/api/bills/${streaming}`, { dueDate: t }),
        'PUT the due day to today'
      );
      const bank = await charge(api, expect);

      expect(await toCheck(api, expect)).toEqual([
        expect.objectContaining({
          bill_id: streaming,
          transaction_id: bank,
          reason: 'replaces',
          payment_id: recorded.body.paymentId,
        }),
      ]);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ id: recorded.body.paymentId, kind: 'recorded' }),
      ]);
    }
  ),

  scenario(
    "the calendar reads a date paid when a payment filed under the bill's old day covers it",
    async (api, expect) => {
      const t = today();
      const old = Number(t.slice(8, 10)) >= 3 ? addDays(t, -2) : addDays(t, 2);
      const streaming = await bill(api, expect, { dueDate: old });
      expectOk(
        expect,
        await api.post(`/api/bills/${streaming}/mark-paid`, { kind: 'outside' }),
        'POST mark-paid outside the app'
      );
      expectOk(
        expect,
        await api.put(`/api/bills/${streaming}`, { dueDate: t }),
        'PUT the due day to today'
      );

      const query = `?year=${t.slice(0, 4)}&month=${String(Number(t.slice(5, 7)))}`;
      const calendar = await api.get(`/api/bills/calendar${query}`);
      expectOk(expect, calendar, 'GET /api/bills/calendar');
      const day = (calendar.body.days[String(Number(t.slice(8, 10)))] as Json[]).find(
        (entry) => entry.id === streaming
      );
      expect(day).toMatchObject({ date: t, paid: true, is_overdue: false });
    }
  ),

  // A charge early for a date whose period has not begun waits for it, and while it waits no other
  // bill takes it: two gym bills a charge fits as well, one with its date open, the other's date
  // not yet begun. The open one linked it, where it fits the other as well.
  scenario(
    "a charge waiting for one bill's date is taken by no other bill it fits as well",
    async (api, expect) => {
      const t = today();
      const gym = { name: 'Example Gym', amount: 30, frequency: 'weekly' };
      const open = await bill(api, expect, { ...gym, dueDate: addDays(t, -2) });
      // Weekly from five days ago: its next date is in two days, and its week has not begun.
      const ahead = await bill(api, expect, { ...gym, dueDate: addDays(t, -5) });
      await charge(api, expect, { description: 'EXAMPLE GYM 01', amount: 30 });

      expect((await listed(api, expect, open)).paid).toBe(false);
      expect(await paymentsOf(api, expect, open)).toEqual([]);
      expect(await paymentsOf(api, expect, ahead)).toEqual([]);
      expect(await toCheck(api, expect)).toEqual([]);
    }
  ),
];
