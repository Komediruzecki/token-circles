/**
 * Autopay records the payment (shared/billAutopay.ts, decision D4): whenever bills are read, a
 * bill with autopay on whose date has come gets the expense Mark paid would write, dated on the
 * due date, with an `autopay` payment. The bank's charge takes its place when it comes: on its own
 * within the bill's tolerance, after a question outside it. Every scenario runs on both runtimes
 * with real dates. Invented names and amounts.
 */
import { addCalendarMonths, addDays } from '../../calendarMonths';
import {
  addCategory,
  addTransaction,
  balanceOf,
  expectMoney,
  isoDay,
  listTransactions,
} from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';
import { billForm } from './bills';
import { profileList } from './profiles';

/** Today on both runtimes' calendars, near enough: a charge window is days wide. */
const today = () => isoDay(new Date());

/** A day `days` from today. */
const fromToday = (days: number) => addDays(today(), days);

/** A monthly bill with autopay on, due today unless `fields` say otherwise. */
function autopayBill(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  return added(
    api,
    expect,
    '/api/bills',
    billForm({
      name: 'Example Streaming',
      amount: 9.99,
      dueDate: today(),
      autopay: true,
      type: 'subscription',
      ...fields,
    })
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

/** Rows imported as the Import page sends a file: date, text, amount, category, account, type. */
async function importRows(api: ContractApi, expect: Expect, rows: string[][]): Promise<void> {
  const reply = await api.post('/api/import/execute', {
    rows,
    mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
    categoryTypes: { Food: 'expense', Streaming: 'expense' },
    defaultCurrency: 'EUR',
  });
  expectOk(expect, reply, 'POST /api/import/execute');
}

/**
 * A profile that imports (a row today on Everyday) with an autopay bill that names no account,
 * restored from a backup with autopay started long ago: nothing covers its dates, so autopay asks
 * about each one whose month is over (shared/billAutopay.ts importedThrough). Answers the restored
 * profile's api and the bill.
 */
async function askingBill(
  api: ContractApi,
  expect: Expect,
  fields: Record<string, unknown> = {},
  /** What the backup carries instead: a schedule the form does not offer, a later start. */
  file: { frequency?: string; autopay_through?: string } = {}
) {
  await account(api, expect, 'Everyday', 500);
  await importRows(api, expect, [[today(), 'Bakery 12', '-4.50', 'Food', 'Everyday', 'expense']]);
  await autopayBill(api, expect, {
    name: 'Example Gym',
    dueDate: addCalendarMonths(`${today().slice(0, 7)}-01`, -6, 1),
    ...fields,
  });
  const taken = await api.unscoped.get('/api/export');
  expectOk(expect, taken, 'GET /api/export');
  const backup = taken.body;
  for (const bill of backup.bills as Json[]) {
    bill.autopay_through = file.autopay_through ?? '2000-01-01';
    if (file.frequency !== undefined) bill.frequency = file.frequency;
  }
  expectOk(expect, await api.unscoped.post('/api/import', backup), 'POST /api/import');
  const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
  const back = api.as(me.id as number);
  const bill = ((await back.get('/api/bills')).body as Json[]).find(
    (b) => b.name === 'Example Gym'
  )!;
  return { back, bill: bill.id as number };
}

/** Autopay's questions, as GET /api/bills/payments-to-check lists them. */
async function autopayAsks(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/bills/payments-to-check');
  expectOk(expect, reply, 'GET /api/bills/payments-to-check');
  return reply.body.autopay as Json[];
}

/** The bill as the Bills page reads it: GET /api/bills runs the matcher and autopay first. */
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
  return reply.body.checks as Json[];
}

async function paymentsOf(api: ContractApi, expect: Expect, id: number): Promise<Json[]> {
  const reply = await api.get(`/api/bills/${id}/payments`);
  expectOk(expect, reply, `GET /api/bills/${id}/payments`);
  return reply.body.payments as Json[];
}

/** The transaction `id` as GET /api/transactions/:id reads it. */
async function transaction(api: ContractApi, expect: Expect, id: number): Promise<Json> {
  const reply = await api.get(`/api/transactions/${id}`);
  expectOk(expect, reply, `GET /api/transactions/${id}`);
  return reply.body;
}

/**
 * A bill on the Everyday account (500.00) that autopay recorded today, read once: answers the
 * bill, the account, the expense and its payment.
 */
async function recordedToday(
  api: ContractApi,
  expect: Expect,
  fields: Record<string, unknown> = {}
) {
  const everyday = await account(api, expect, 'Everyday', 500);
  const streaming = await autopayBill(api, expect, { account_id: everyday, ...fields });
  expect((await listed(api, expect, streaming)).paid).toBe(true);
  const [payment] = await paymentsOf(api, expect, streaming);
  expect(payment, 'autopay recorded a payment').toMatchObject({
    kind: 'autopay',
    occurrence: today(),
  });
  return {
    streaming,
    everyday,
    expense: payment.transaction_id as number,
    payment: payment.id as number,
  };
}

export const billAutopay = [
  scenario(
    'autopay records the payment on its due date when bills are read, with an expense, once',
    async (api, expect) => {
      const music = await addCategory(api, expect, 'Streaming');
      const { streaming, everyday, expense } = await recordedToday(api, expect, {
        category_id: music,
        notes: 'Family plan',
      });

      const [row] = await listTransactions(api, expect);
      expect(row).toMatchObject({
        id: expense,
        type: 'expense',
        description: 'Example Streaming',
        account_id: everyday,
        category_id: music,
        notes: 'Family plan',
      });
      expect(String(row.date).slice(0, 10)).toBe(today());
      expectMoney(expect, Math.abs(row.amount), 9.99, 'the expense');
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');
      const bill = await stored(api, expect, streaming);
      expect(bill).toMatchObject({
        autopay_through: today(),
        latest_payment: expect.objectContaining({ kind: 'autopay', transaction_id: expense }),
      });

      // Reading again, by every read that runs it, records nothing more.
      for (const path of [
        '/api/bills',
        '/api/bills/upcoming',
        '/api/bills/calendar',
        '/api/bills/payments-to-check',
        '/api/bills',
      ]) {
        expectOk(expect, await api.get(path), `GET ${path}`);
      }
      expect(await listTransactions(api, expect)).toHaveLength(1);
      expect(await paymentsOf(api, expect, streaming)).toHaveLength(1);
      expect((await api.stored(api.profile))['bill payments']).toBe(1);
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');
      expect(await toCheck(api, expect)).toEqual([]);
    }
  ),

  scenario(
    'autopay records no date that passed before it was on: added, or turned on, for an overdue bill',
    async (api, expect) => {
      // A weekly bill due yesterday, inside its three-day window, added with autopay on.
      const gym = await autopayBill(api, expect, {
        name: 'Example Gym',
        amount: 12.5,
        frequency: 'weekly',
        dueDate: fromToday(-1),
      });
      expect((await listed(api, expect, gym)).paid).toBe(false);
      expect((await stored(api, expect, gym)).autopay_through).toBe(fromToday(-1));
      // A monthly bill three days overdue, with autopay turned on after.
      const paper = await autopayBill(api, expect, {
        name: 'Example Paper',
        dueDate: fromToday(-3),
        autopay: false,
      });
      expect((await listed(api, expect, paper)).paid).toBe(false);
      expectOk(expect, await api.put(`/api/bills/${paper}`, { autopay: true }), 'autopay on');
      expect((await listed(api, expect, paper)).paid).toBe(false);
      expect((await stored(api, expect, paper)).autopay_through).toBe(fromToday(-1));
      expect(await listTransactions(api, expect)).toEqual([]);
      expect((await api.stored(api.profile))['bill payments']).toBe(0);
    }
  ),

  scenario(
    'the Dashboard alone shows what autopay recorded, in its totals and recent rows as in Upcoming',
    async (api, expect) => {
      // Due today on an account kept by hand, and no bills read before the Dashboard.
      const everyday = await account(api, expect, 'Everyday', 500);
      const streaming = await autopayBill(api, expect, { account_id: everyday });
      const dash = await api.get('/api/dashboard');
      expectOk(expect, dash, 'GET /api/dashboard');
      const recent = dash.body.recentTransactions as Json[];
      expect(recent.map((t) => t.description)).toContain('Example Streaming');
      expectMoney(expect, dash.body.totalExpenses, 9.99, 'the month');
      // Upcoming reads the same bill paid: it is no longer due today.
      const upcoming = (dash.body.upcomingBills as Json[]).find((b) => b.id === streaming);
      expect(upcoming?.next_due_date ?? null).not.toBe(today());
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');
    }
  ),

  scenario(
    'autopay records nothing before the due date, or with autopay off',
    async (api, expect) => {
      const later = await autopayBill(api, expect, { dueDate: fromToday(2) });
      const manual = await autopayBill(api, expect, { name: 'Example Music', autopay: false });
      expect((await listed(api, expect, later)).paid).toBe(false);
      expect((await listed(api, expect, manual)).paid).toBe(false);
      expect(await listTransactions(api, expect)).toEqual([]);
      expect((await api.stored(api.profile))['bill payments']).toBe(0);
    }
  ),

  scenario('autopay records no date older than the charge window', async (api, expect) => {
    // A weekly bill's window is three days either side: five days ago is outside it.
    const gym = await autopayBill(api, expect, {
      name: 'Example Gym',
      frequency: 'weekly',
      dueDate: fromToday(-5),
    });
    expect((await listed(api, expect, gym)).paid).toBe(false);
    expect(await listTransactions(api, expect)).toEqual([]);
    expect((await api.stored(api.profile))['bill payments']).toBe(0);
  }),

  scenario(
    'an autopay payment undone, or its expense deleted, is not recorded again',
    async (api, expect) => {
      const { streaming, everyday, payment } = await recordedToday(api, expect);
      const undone = await api.post(`/api/bills/${streaming}/mark-unpaid`, { paymentId: payment });
      expectOk(expect, undone, 'POST mark-unpaid');
      // The undo takes the expense away with what it moved.
      expect(await listTransactions(api, expect)).toEqual([]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 500, 'Everyday');
      for (let read = 0; read < 2; read++) {
        expect((await listed(api, expect, streaming)).paid).toBe(false);
      }
      expect(await paymentsOf(api, expect, streaming)).toEqual([]);
      expect(await listTransactions(api, expect)).toEqual([]);

      const music = await autopayBill(api, expect, { name: 'Example Music', amount: 5.49 });
      expect((await listed(api, expect, music)).paid).toBe(true);
      const [expense] = await listTransactions(api, expect);
      expectOk(expect, await api.delete(`/api/transactions/${expense.id}`), 'DELETE the expense');
      for (let read = 0; read < 2; read++) {
        expect((await listed(api, expect, music)).paid).toBe(false);
      }
      expect(await listTransactions(api, expect)).toEqual([]);
      expect((await api.stored(api.profile))['bill payments']).toBe(0);
    }
  ),

  scenario(
    "the bank's charge within the tolerance takes the autopay payment's place, with its note and category",
    async (api, expect) => {
      const music = await addCategory(api, expect, 'Streaming');
      const { streaming, everyday, expense, payment } = await recordedToday(api, expect, {
        category_id: music,
      });
      // The person adds a note to the expense autopay wrote.
      expectOk(
        expect,
        await api.put(`/api/transactions/${expense}`, { notes: 'Shared with Robin' }),
        'PUT the note'
      );
      const bank = await charge(api, expect, { amount: 10.2, account_id: everyday });
      expectMoney(expect, await balanceOf(api, expect, everyday), 479.81, 'Everyday, twice paid');

      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ id: payment, kind: 'matched', transaction_id: bank }),
      ]);
      expect((await listTransactions(api, expect)).map((t) => t.id)).toEqual([bank]);
      expect(await transaction(api, expect, bank)).toMatchObject({
        notes: 'Shared with Robin',
        category_id: music,
      });
      expectMoney(expect, await balanceOf(api, expect, everyday), 489.8, 'Everyday');
      expect(await toCheck(api, expect)).toEqual([]);
      // Nothing is recorded again for the date.
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await listTransactions(api, expect)).toHaveLength(1);

      // A charge with a note and a category of its own keeps them.
      const other = await addCategory(api, expect, 'Subscriptions');
      const gym = await autopayBill(api, expect, {
        name: 'Example Gym',
        amount: 30,
        category_id: music,
        notes: 'From the bill',
      });
      expect((await listed(api, expect, gym)).paid).toBe(true);
      const gymBank = await charge(api, expect, {
        description: 'EXAMPLE GYM 77',
        amount: 30,
        notes: 'Bank says hi',
        category_id: other,
      });
      expect((await listed(api, expect, gym)).paid).toBe(true);
      expect(await transaction(api, expect, gymBank)).toMatchObject({
        notes: 'Bank says hi',
        category_id: other,
      });
      expect(await paymentsOf(api, expect, gym)).toEqual([
        expect.objectContaining({ kind: 'matched', transaction_id: gymBank }),
      ]);
    }
  ),

  scenario(
    "after the due day moves, the bank's charge on the new day takes the autopay payment's place",
    async (api, expect) => {
      // Autopay recorded today's date; then the bill moves to a day two away, in the same month.
      const { streaming, everyday, payment } = await recordedToday(api, expect);
      const t = today();
      const moved = Number(t.slice(8, 10)) >= 3 ? addDays(t, -2) : addDays(t, 2);
      expectOk(
        expect,
        await api.put(`/api/bills/${streaming}`, { dueDate: moved }),
        'PUT the due day'
      );
      // The payment filed under the old day covers the new day's date (paymentCovers), so the
      // charge takes its place there, rather than linking beside it and paying the month twice.
      const bank = await charge(api, expect, { amount: 10.2, account_id: everyday });
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({
          id: payment,
          kind: 'matched',
          transaction_id: bank,
          // Never filed again under the new date.
          occurrence: t,
        }),
      ]);
      expect((await listTransactions(api, expect)).map((row) => row.id)).toEqual([bank]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 489.8, 'Everyday');
    }
  ),

  scenario(
    "the bank's charge outside the tolerance asks, and Replace takes the autopay payment's place",
    async (api, expect) => {
      const { streaming, everyday, expense, payment } = await recordedToday(api, expect, {
        notes: 'Family plan',
      });
      const bank = await charge(api, expect, { amount: 12.49, account_id: everyday });
      const checks = await toCheck(api, expect);
      expect(checks).toEqual([
        expect.objectContaining({
          bill_id: streaming,
          transaction_id: bank,
          reason: 'replaces',
          payment_kind: 'autopay',
          payment_id: payment,
          paid_date: today(),
        }),
      ]);
      expectMoney(expect, checks[0].amount, 12.49, 'the charge');
      expectMoney(expect, checks[0].expected, 9.99, 'the bill');
      // Until the person answers, the autopay payment pays the bill, and both expenses stand.
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await listTransactions(api, expect)).toHaveLength(2);

      const replaced = await api.post(`/api/bills/${streaming}/mark-paid`, {
        transactionId: bank,
        replaces: payment,
      });
      expectOk(expect, replaced, 'POST mark-paid replacing the autopay payment');
      expect((await listTransactions(api, expect)).map((t) => t.id)).toEqual([bank]);
      expect(await transaction(api, expect, bank)).toMatchObject({ notes: 'Family plan' });
      expectMoney(expect, await balanceOf(api, expect, everyday), 487.51, 'Everyday');
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ kind: 'confirmed', transaction_id: bank }),
      ]);
      expect(await toCheck(api, expect)).toEqual([]);
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await listTransactions(api, expect)).toHaveLength(1);
      expect(expense).not.toBe(bank);
    }
  ),

  scenario(
    "on an account the person imports, autopay writes no expense, and the bank's line pays the bill",
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 500);
      await importRows(api, expect, [
        [fromToday(-1), 'Bakery 12', '-4.50', 'Food', 'Everyday', 'expense'],
      ]);
      const streaming = await autopayBill(api, expect, { account_id: everyday });
      // Due today, and no statement covers today yet: the app waits for the bank's line.
      expect((await listed(api, expect, streaming)).paid).toBe(false);
      expect(await paymentsOf(api, expect, streaming)).toEqual([]);
      expect(await listTransactions(api, expect)).toHaveLength(1);

      await importRows(api, expect, [
        [today(), 'EXAMPLE STREAMING 4411', '-9.99', 'Streaming', 'Everyday', 'expense'],
      ]);
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      const [payment] = await paymentsOf(api, expect, streaming);
      expect(payment).toMatchObject({ kind: 'matched' });
      expect(await listTransactions(api, expect)).toHaveLength(2);
      expectMoney(expect, await balanceOf(api, expect, everyday), 485.51, 'Everyday');
      expect(await autopayAsks(api, expect)).toEqual([]);
    }
  ),

  scenario(
    'on an account kept by hand, autopay writes the expense, though another account imports',
    async (api, expect) => {
      await account(api, expect, 'Savings', 100);
      await importRows(api, expect, [
        [fromToday(-1), 'Bakery 12', '-4.50', 'Food', 'Savings', 'expense'],
      ]);
      const { streaming, everyday } = await recordedToday(api, expect);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ kind: 'autopay' }),
      ]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');
    }
  ),

  scenario(
    'when no import covers the date by the end of its month, autopay asks, and one tap adds the payment',
    async (api, expect) => {
      // A yearly bill due on the first of the month two months back: its month is over. The
      // account's imports stop a month before it.
      const due = addCalendarMonths(`${today().slice(0, 7)}-01`, -2, 1);
      await account(api, expect, 'Everyday', 500);
      await importRows(api, expect, [
        [addDays(due, -30), 'Bakery 12', '-4.50', 'Food', 'Everyday', 'expense'],
      ]);
      const everydayId = (await api.get('/api/accounts')).body.find(
        (a: Json) => a.name === 'Everyday'
      ).id as number;
      for (const name of ['Example Insurance', 'Example Domain']) {
        await autopayBill(api, expect, {
          name,
          frequency: 'yearly',
          dueDate: due,
          account_id: everydayId,
        });
      }
      // Added today, autopay starts from today: no question here. A backup from before the date,
      // restored, starts it from long before.
      expect(await autopayAsks(api, expect)).toEqual([]);
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file = taken.body;
      for (const bill of file.bills as Json[]) bill.autopay_through = '2000-01-01';
      expectOk(expect, await api.unscoped.post('/api/import', file), 'POST /api/import');
      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const back = api.as(me.id as number);

      const asks = await autopayAsks(back, expect);
      expect(asks).toEqual([
        expect.objectContaining({ bill_name: 'Example Insurance', occurrence: due, amount: 9.99 }),
        expect.objectContaining({ bill_name: 'Example Domain', occurrence: due, amount: 9.99 }),
      ]);
      const [insurance, domain] = asks;
      expectOk(
        expect,
        await back.post(`/api/bills/${insurance.bill_id}/autopay`, { occurrence: due }),
        'Add the payment'
      );
      expectOk(
        expect,
        await back.post(`/api/bills/${domain.bill_id}/autopay`, { occurrence: due, add: false }),
        'Not paid'
      );
      expect(await autopayAsks(back, expect)).toEqual([]);
      const [added] = await paymentsOf(back, expect, insurance.bill_id as number);
      expect(added).toMatchObject({ kind: 'autopay', occurrence: due });
      expect(
        String((await transaction(back, expect, added.transaction_id as number)).date).slice(0, 10)
      ).toBe(due);
      expect(await paymentsOf(back, expect, domain.bill_id as number)).toEqual([]);
      // Answered twice: the question no longer stands.
      const again = await back.post(`/api/bills/${insurance.bill_id}/autopay`, { occurrence: due });
      expect(again.status).toBe(409);
    }
  ),

  scenario(
    'autopay asks about each unpaid month nothing covers, and takes the answers oldest first',
    async (api, expect) => {
      // A monthly bill due on the 1st that names no account. Of the last three months' dates, the
      // two whose month is over are asked about.
      const months = (n: number) => addCalendarMonths(`${today().slice(0, 7)}-01`, n, 1);
      const { back, bill } = await askingBill(api, expect);
      expect((await autopayAsks(back, expect)).map((a) => a.occurrence)).toEqual([
        months(-2),
        months(-1),
      ]);
      // The later one first is refused: answering it would leave the earlier one asked no more.
      const later = await back.post(`/api/bills/${bill}/autopay`, { occurrence: months(-1) });
      expect(later.status).toBe(409);
      expect(await paymentsOf(back, expect, bill)).toEqual([]);
      // The older one is answered, and the later one is still asked.
      expectOk(
        expect,
        await back.post(`/api/bills/${bill}/autopay`, { occurrence: months(-2) }),
        'Add the older payment'
      );
      expect((await autopayAsks(back, expect)).map((a) => a.occurrence)).toEqual([months(-1)]);
      expectOk(
        expect,
        await back.post(`/api/bills/${bill}/autopay`, { occurrence: months(-1), add: false }),
        'Not paid'
      );
      expect(await autopayAsks(back, expect)).toEqual([]);
      expect(await paymentsOf(back, expect, bill)).toEqual([
        expect.objectContaining({ kind: 'autopay', occurrence: months(-2) }),
      ]);
    }
  ),

  scenario(
    "autopay asks about no date older than the bill's latest payment, and an answer that writes nothing is refused",
    async (api, expect) => {
      const months = (n: number) => addCalendarMonths(`${today().slice(0, 7)}-01`, n, 1);
      const { back, bill } = await askingBill(api, expect);
      expect((await autopayAsks(back, expect)).map((a) => a.occurrence)).toEqual([
        months(-2),
        months(-1),
      ]);
      // This month's date is paid outside the app: the older dates are history, not questions.
      expectOk(
        expect,
        await back.post(`/api/bills/${bill}/mark-paid`, { kind: 'outside' }),
        'Paid outside the app'
      );
      expect(await autopayAsks(back, expect)).toEqual([]);
      const answer = await back.post(`/api/bills/${bill}/autopay`, { occurrence: months(-1) });
      expect(answer.status).toBe(409);
      expect(await paymentsOf(back, expect, bill)).toEqual([
        expect.objectContaining({ kind: 'outside', occurrence: months(0) }),
      ]);
      expect(await listTransactions(back, expect)).toHaveLength(1);
    }
  ),

  scenario(
    'an import older than a period and its grace no longer counts: autopay records on that account',
    async (api, expect) => {
      // Everyday's last import is three months old: it is kept by hand now, as missed payments
      // read it, so autopay writes the expense on the due date.
      const everyday = await account(api, expect, 'Everyday', 500);
      await importRows(api, expect, [
        [addCalendarMonths(today(), -3), 'Bakery 12', '-4.50', 'Food', 'Everyday', 'expense'],
      ]);
      const streaming = await autopayBill(api, expect, { account_id: everyday });
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ kind: 'autopay', occurrence: today() }),
      ]);
    }
  ),

  scenario(
    'autopay asks about the latest three open dates, counts the rest, and refuses an answer for one past them',
    async (api, expect) => {
      // A daily bill that names no account, recorded up to ten days before last month's end: the
      // last ten days of last month are open. The bills form offers no daily schedule, so the
      // backup makes it daily.
      const months = (n: number) => addCalendarMonths(`${today().slice(0, 7)}-01`, n, 1);
      const lastDay = addDays(months(0), -1);
      const { back } = await askingBill(
        api,
        expect,
        { amount: 2, frequency: 'weekly' },
        { frequency: 'daily', autopay_through: addDays(lastDay, -10) }
      );
      const asks = await autopayAsks(back, expect);
      expect(asks.map((a) => a.occurrence)).toEqual([
        addDays(lastDay, -2),
        addDays(lastDay, -1),
        lastDay,
      ]);
      expect(asks.find((a) => a.occurrence === lastDay)).toMatchObject({ more: 7 });
      expect(asks.filter((a) => a.more !== undefined)).toHaveLength(1);
      // A date past the three is not asked, so an answer for it is refused.
      const refused = await back.post(`/api/bills/${asks[0].bill_id}/autopay`, {
        occurrence: addDays(lastDay, -5),
      });
      expect(refused.status).toBe(409);
      expect(await listTransactions(back, expect)).toHaveLength(1);
    }
  ),

  scenario(
    'on a profile that imports, a bill naming no account asks about each month nothing paid',
    async (api, expect) => {
      const months = (n: number) => addCalendarMonths(`${today().slice(0, 7)}-01`, n, 1);
      await account(api, expect, 'Everyday', 500);
      // The profile imports, up to today, but the bill names no account.
      await importRows(api, expect, [
        [today(), 'Bakery 12', '-4.50', 'Food', 'Everyday', 'expense'],
      ]);
      await autopayBill(api, expect, { name: 'Example Gym', dueDate: months(-6) });
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file = taken.body;
      for (const bill of file.bills as Json[]) bill.autopay_through = '2000-01-01';
      expectOk(expect, await api.unscoped.post('/api/import', file), 'POST /api/import');
      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const back = api.as(me.id as number);

      expect((await autopayAsks(back, expect)).map((a) => a.occurrence)).toEqual([
        months(-2),
        months(-1),
      ]);
      expect(await listTransactions(back, expect)).toHaveLength(1);
    }
  ),

  scenario(
    "the bank's charge takes the place of an autopay payment older than the matcher's reach",
    async (api, expect) => {
      // Autopay recorded a date two months back on an account kept by hand, and nothing since:
      // a backup puts it there. Then the bank's line for that date comes in.
      const { streaming } = await recordedToday(api, expect);
      const old = addCalendarMonths(today(), -2);
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file = taken.body;
      const [row] = file.billPayments as Json[];
      expect(row).toMatchObject({ bill_id: streaming, kind: 'autopay' });
      row.occurrence = old;
      row.paid_date = old;
      const expense = (file.transactions as Json[]).find((t) => t.id === row.transaction_id)!;
      expense.date = old;
      // The bill was first due long before.
      const kept = (file.bills as Json[]).find((b) => b.id === streaming)!;
      kept.due_date = addCalendarMonths(today(), -6);
      expectOk(expect, await api.unscoped.post('/api/import', file), 'POST /api/import');
      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const back = api.as(me.id as number);
      const bill = ((await back.get('/api/bills')).body as Json[]).find(
        (b) => b.name === 'Example Streaming'
      )!;
      const everyday = ((await back.get('/api/accounts')).body as Json[]).find(
        (a) => a.name === 'Everyday'
      )!.id as number;
      const [held] = await paymentsOf(back, expect, bill.id as number);
      expect(held).toMatchObject({ kind: 'autopay', occurrence: old });

      const bank = await charge(back, expect, { amount: 10.2, account_id: everyday, date: old });
      await listed(back, expect, bill.id as number);
      expect(await paymentsOf(back, expect, bill.id as number)).toEqual([
        expect.objectContaining({ id: held.id, kind: 'matched', transaction_id: bank }),
      ]);
      expect((await listTransactions(back, expect)).map((t) => t.id)).toEqual([bank]);
    }
  ),

  scenario(
    'an autopay payment put back with no expense gets it again whatever its age, on both runtimes',
    async (api, expect) => {
      const { streaming } = await recordedToday(api, expect);
      const old = addCalendarMonths(today(), -4);
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file = taken.body;
      // Its charge was deleted after taking its place: the row is autopay's again, with no expense.
      const [row] = file.billPayments as Json[];
      expect(row).toMatchObject({ bill_id: streaming, kind: 'autopay' });
      file.transactions = (file.transactions as Json[]).filter((t) => t.id !== row.transaction_id);
      row.transaction_id = null;
      row.occurrence = old;
      row.paid_date = old;
      expectOk(expect, await api.unscoped.post('/api/import', file), 'POST /api/import');
      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const back = api.as(me.id as number);
      const bill = ((await back.get('/api/bills')).body as Json[]).find(
        (b) => b.name === 'Example Streaming'
      )!;
      const [refilled] = await paymentsOf(back, expect, bill.id as number);
      expect(refilled).toMatchObject({ kind: 'autopay', occurrence: old });
      expect(refilled.transaction_id).not.toBeNull();
      const [expense] = await listTransactions(back, expect);
      expect(String(expense.date).slice(0, 10)).toBe(old);
    }
  ),

  scenario(
    'a paused autopay bill, resumed, records no date that passed while it was paused',
    async (api, expect) => {
      // Due three days ago, inside the charge window, and paused before any read recorded it.
      const late = await autopayBill(api, expect, {
        name: 'Example Paper',
        dueDate: fromToday(-3),
      });
      const now = await autopayBill(api, expect, { name: 'Example Radio' });
      for (const id of [late, now]) {
        expectOk(expect, await api.put(`/api/bills/${id}`, { is_active: false }), 'pause');
      }
      expect(await listTransactions(api, expect)).toEqual([]);
      for (const id of [late, now]) {
        expectOk(expect, await api.put(`/api/bills/${id}`, { is_active: true }), 'resume');
      }
      await listed(api, expect, late);
      expect(await paymentsOf(api, expect, late)).toEqual([]);
      // Today's date comes after the resume: autopay records it.
      expect(await paymentsOf(api, expect, now)).toEqual([
        expect.objectContaining({ kind: 'autopay', occurrence: today() }),
      ]);
      expect(await listTransactions(api, expect)).toHaveLength(1);
      expect((await stored(api, expect, late)).autopay_through).toBe(fromToday(-1));

      // Undone, then paused and resumed: the date autopay already recorded stays its own, and is
      // not recorded again.
      const [recorded] = await paymentsOf(api, expect, now);
      expectOk(
        expect,
        await api.post(`/api/bills/${now}/mark-unpaid`, { paymentId: recorded.id }),
        'undo'
      );
      expectOk(expect, await api.put(`/api/bills/${now}`, { is_active: false }), 'pause');
      expectOk(expect, await api.put(`/api/bills/${now}`, { is_active: true }), 'resume');
      await listed(api, expect, now);
      expect(await paymentsOf(api, expect, now)).toEqual([]);
      expect(await listTransactions(api, expect)).toEqual([]);
      expect((await stored(api, expect, now)).autopay_through).toBe(today());
    }
  ),

  scenario(
    'a bill whose account was deleted still reads, and its payment is written with no account',
    async (api, expect) => {
      const card = await account(api, expect, 'Old card', 200);
      const streaming = await autopayBill(api, expect, { account_id: card });
      const water = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Example Water', dueDate: today(), account_id: card })
      );
      expectOk(expect, await api.delete(`/api/accounts/${card}`), 'DELETE the account');

      // Autopay records it, on no account.
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      const [recorded] = await paymentsOf(api, expect, streaming);
      expect(recorded).toMatchObject({ kind: 'autopay' });
      expect(await transaction(api, expect, recorded.transaction_id as number)).toMatchObject({
        account_id: null,
      });
      // So does Mark paid, adding the expense.
      expectOk(
        expect,
        await api.post(`/api/bills/${water}/mark-paid`, { kind: 'recorded' }),
        'POST mark-paid'
      );
      const [paid] = await paymentsOf(api, expect, water);
      expect(paid).toMatchObject({ kind: 'recorded' });
      expect(await transaction(api, expect, paid.transaction_id as number)).toMatchObject({
        account_id: null,
      });
      expect(await listTransactions(api, expect)).toHaveLength(2);
    }
  ),

  scenario(
    "a charge with no account asks before it takes the place of an autopay payment on the bill's account",
    async (api, expect) => {
      const { streaming, everyday, expense, payment } = await recordedToday(api, expect);
      // The amount fits, but the charge names no account: taking the payment's place would give
      // Everyday back the 9.99 the expense took, with nothing taking it again.
      const bank = await charge(api, expect, { account_id: null });
      expect(await toCheck(api, expect)).toEqual([
        expect.objectContaining({
          bill_id: streaming,
          transaction_id: bank,
          reason: 'replaces',
          payment_kind: 'autopay',
          payment_id: payment,
        }),
      ]);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ id: payment, kind: 'autopay', transaction_id: expense }),
      ]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');
    }
  ),

  scenario(
    "the bank's charge outside the tolerance asks, and Keep both keeps both",
    async (api, expect) => {
      const { streaming, everyday, expense, payment } = await recordedToday(api, expect);
      const bank = await charge(api, expect, { amount: 12.49, account_id: everyday });
      expect((await toCheck(api, expect)).map((c) => c.payment_kind)).toEqual(['autopay']);

      expectOk(
        expect,
        await api.post(`/api/bills/${streaming}/not-this-one`, { transactionId: bank }),
        'Keep both'
      );
      expect(await toCheck(api, expect)).toEqual([]);
      expect((await listTransactions(api, expect)).map((t) => t.id).sort()).toEqual(
        [expense, bank].sort()
      );
      expectMoney(expect, await balanceOf(api, expect, everyday), 477.52, 'Everyday');
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ id: payment, kind: 'autopay', transaction_id: expense }),
      ]);
    }
  ),

  scenario(
    "another profile's charge never takes an autopay payment's place",
    async (api, expect) => {
      const { streaming, expense, payment } = await recordedToday(api, expect);
      // Alone first, a charge outside the amount: the bill's own would be asked about.
      await charge(api.other, expect, { amount: 12.49 });
      expect(await toCheck(api, expect)).toEqual([]);
      expect(await toCheck(api.household, expect)).toEqual([]);
      // Then one that fits: the bill's own would take the payment's place.
      await charge(api.other, expect);

      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expectOk(expect, await api.household.get('/api/bills'), 'GET /api/bills, both profiles');
      expect(await toCheck(api, expect)).toEqual([]);
      expect(await toCheck(api.household, expect)).toEqual([]);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ id: payment, kind: 'autopay', transaction_id: expense }),
      ]);
      expect((await api.stored(api.other.profile))['bill payments']).toBe(0);
    }
  ),

  scenario(
    "undoing the bank's charge that took an autopay payment's place brings the payment back, with its expense",
    async (api, expect) => {
      const music = await addCategory(api, expect, 'Streaming');
      const { streaming, everyday, payment } = await recordedToday(api, expect, {
        category_id: music,
      });
      const bank = await charge(api, expect, { amount: 10.2, account_id: everyday });
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ id: payment, kind: 'matched', transaction_id: bank }),
      ]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 489.8, 'Everyday, the charge');

      expectOk(
        expect,
        await api.post(`/api/bills/${streaming}/mark-unpaid`, { paymentId: payment }),
        'undo the link'
      );
      // The undo itself writes the expense again: the account has it before any bills read.
      expect(await listTransactions(api, expect)).toHaveLength(2);
      expectMoney(expect, await balanceOf(api, expect, everyday), 479.81, 'Everyday, at once');
      // The bill is paid by autopay again, with a new expense, and the charge stays the bank's.
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      const [back] = await paymentsOf(api, expect, streaming);
      expect(back).toMatchObject({ id: payment, kind: 'autopay', occurrence: today() });
      expect(back.transaction_id).not.toBe(bank);
      expect(await transaction(api, expect, back.transaction_id as number)).toMatchObject({
        description: 'Example Streaming',
        account_id: everyday,
        category_id: music,
      });
      expect(await listTransactions(api, expect)).toHaveLength(2);
      expectMoney(expect, await balanceOf(api, expect, everyday), 479.81, 'Everyday, both');
      expect(await toCheck(api, expect)).toEqual([]);
    }
  ),

  scenario(
    "deleting the bank's charge that took an autopay payment's place brings the payment back, with its expense",
    async (api, expect) => {
      const { streaming, everyday, payment } = await recordedToday(api, expect);
      const bank = await charge(api, expect, { amount: 10.2, account_id: everyday });
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await listTransactions(api, expect)).toHaveLength(1);

      expectOk(expect, await api.delete(`/api/transactions/${bank}`), 'DELETE the charge');
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      const [back] = await paymentsOf(api, expect, streaming);
      expect(back).toMatchObject({ id: payment, kind: 'autopay', occurrence: today() });
      expect(back.transaction_id).not.toBeNull();
      const [expense] = await listTransactions(api, expect);
      expect(expense).toMatchObject({ id: back.transaction_id, description: 'Example Streaming' });
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');
      // Read again, nothing more is written.
      await listed(api, expect, streaming);
      expect(await listTransactions(api, expect)).toHaveLength(1);
    }
  ),

  scenario(
    'an autopay payment brought back is written again as it was, though the bill changed since',
    async (api, expect) => {
      const { streaming, everyday, payment } = await recordedToday(api, expect);
      const savings = await account(api, expect, 'Savings', 300);
      const bank = await charge(api, expect, { amount: 10.2, account_id: everyday });
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      // The bill moves to another account at another amount; then the charge is deleted.
      expectOk(
        expect,
        await api.put(`/api/bills/${streaming}`, { amount: 12.5, account_id: savings }),
        'edit the bill'
      );
      expectOk(expect, await api.delete(`/api/transactions/${bank}`), 'DELETE the charge');
      await listed(api, expect, streaming);
      const [back] = await paymentsOf(api, expect, streaming);
      expect(back).toMatchObject({ id: payment, kind: 'autopay' });
      expectMoney(expect, back.amount, 9.99, 'the payment');
      const expense = await transaction(api, expect, back.transaction_id as number);
      expect(expense).toMatchObject({ account_id: everyday });
      expectMoney(expect, Math.abs(expense.amount), 9.99, 'the expense');
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Everyday');
      expectMoney(expect, await balanceOf(api, expect, savings), 300, 'Savings');
    }
  ),

  scenario(
    'Forget payee brings back the autopay payment a charge with those words took the place of',
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 500);
      // First due on today's day of a month that has it: from 30 November, 31 January is no date
      // of the bill's.
      let first = 2;
      while (addCalendarMonths(today(), -first).slice(8) !== today().slice(8)) first += 1;
      const rent = await autopayBill(api, expect, {
        name: 'Rent',
        amount: 40,
        dueDate: addCalendarMonths(today(), -first),
        account_id: everyday,
      });
      // Autopay records today's date on the account kept by hand.
      expect((await listed(api, expect, rent)).paid).toBe(true);
      const [recorded] = await paymentsOf(api, expect, rent);
      expect(recorded).toMatchObject({ kind: 'autopay', occurrence: today() });
      // Last month's charge, linked by hand, teaches the bill the payee's words.
      const lastMonth = await charge(api, expect, {
        description: 'BRAMBLE LETTINGS 0042',
        amount: 40,
        account_id: everyday,
        date: addCalendarMonths(today(), -1),
      });
      expectOk(
        expect,
        await api.post(`/api/bills/${rent}/mark-paid`, { transactionId: lastMonth }),
        'Link last month'
      );
      expect(typeof (await stored(api, expect, rent)).payee_pattern).toBe('string');
      // This month's charge says those words: it takes autopay's payment over.
      const bank = await charge(api, expect, {
        description: 'BRAMBLE LETTINGS 0043',
        amount: 40.2,
        account_id: everyday,
      });
      await listed(api, expect, rent);
      expect(await paymentsOf(api, expect, rent)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: recorded.id, kind: 'matched', transaction_id: bank }),
        ])
      );
      expectMoney(expect, await balanceOf(api, expect, everyday), 419.8, 'Everyday, taken over');

      expectOk(expect, await api.post(`/api/bills/${rent}/forget-payee`, {}), 'Forget payee');
      // In the same write: autopay's payment is back, with an expense of its own.
      expectMoney(expect, await balanceOf(api, expect, everyday), 379.8, 'Everyday, at once');
      const back = (await paymentsOf(api, expect, rent)).find((p) => p.id === recorded.id)!;
      expect(back).toMatchObject({ kind: 'autopay', occurrence: today() });
      expect([null, bank, lastMonth]).not.toContain(back.transaction_id);
      expect(await transaction(api, expect, back.transaction_id as number)).toMatchObject({
        description: 'Rent',
        account_id: everyday,
      });
      expect((await listed(api, expect, rent)).paid).toBe(true);
      expect((await stored(api, expect, rent)).latest_payment).toMatchObject({
        kind: 'autopay',
        transaction_id: back.transaction_id,
      });
      // The charge is "Not this one" for the bill now.
      expect((await api.stored(api.profile))['bill match decisions']).toBe(1);
      expect(await listTransactions(api, expect)).toHaveLength(3);
    }
  ),

  scenario(
    'Delete all transactions leaves no autopay payment to bring back, and writes no expense after',
    async (api, expect) => {
      const { streaming, everyday } = await recordedToday(api, expect);
      await charge(api, expect, { amount: 10.2, account_id: everyday });
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      expect(await paymentsOf(api, expect, streaming)).toEqual([
        expect.objectContaining({ kind: 'matched' }),
      ]);

      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');
      await listed(api, expect, streaming);
      expect(await listTransactions(api, expect)).toEqual([]);
      expect(await paymentsOf(api, expect, streaming)).toEqual([]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 500, 'Everyday');
    }
  ),

  scenario(
    'Replace, then undo, brings the autopay payment back, with its expense',
    async (api, expect) => {
      const { streaming, everyday, payment } = await recordedToday(api, expect);
      const bank = await charge(api, expect, { amount: 12.49, account_id: everyday });
      expectOk(
        expect,
        await api.post(`/api/bills/${streaming}/mark-paid`, {
          transactionId: bank,
          replaces: payment,
        }),
        'Replace'
      );
      const [confirmed] = await paymentsOf(api, expect, streaming);
      expect(confirmed).toMatchObject({ kind: 'confirmed', transaction_id: bank });
      expectOk(
        expect,
        await api.post(`/api/bills/${streaming}/mark-unpaid`, { paymentId: confirmed.id }),
        'undo'
      );
      expect((await listed(api, expect, streaming)).paid).toBe(true);
      const [back] = await paymentsOf(api, expect, streaming);
      expect(back).toMatchObject({ kind: 'autopay', occurrence: today() });
      expect(back.transaction_id).not.toBe(bank);
      expect(back.transaction_id).not.toBeNull();
      expect(await listTransactions(api, expect)).toHaveLength(2);
      expectMoney(expect, await balanceOf(api, expect, everyday), 477.52, 'Everyday, both');
    }
  ),

  scenario(
    'a backup keeps what autopay recorded, and one made before autopay records no date past',
    async (api, expect) => {
      await recordedToday(api, expect);
      // A weekly bill due yesterday, inside its window, that a file from before autopay recorded
      // payments carries with autopay on and no autopay_through.
      await autopayBill(api, expect, {
        name: 'Example Gym',
        frequency: 'weekly',
        dueDate: fromToday(-1),
        autopay: false,
      });

      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file = taken.body;
      const streamingRow = file.bills.find((b: Json) => b.name === 'Example Streaming');
      expect(streamingRow.autopay_through).toBe(today());
      const gymRow = file.bills.find((b: Json) => b.name === 'Example Gym');
      delete gymRow.autopay_through;
      gymRow.autopay = 1;
      expectOk(expect, await api.unscoped.post('/api/import', file), 'POST /api/import');

      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const back = api.as(me.id as number);
      const bills = (await back.get('/api/bills')).body as Json[];
      const streaming = bills.find((b) => b.name === 'Example Streaming');
      const gym = bills.find((b) => b.name === 'Example Gym');
      expect(streaming).toMatchObject({ paid: true, autopay_through: today() });
      expect(gym).toMatchObject({ paid: false, autopay: true });
      expect(await paymentsOf(back, expect, streaming.id)).toEqual([
        expect.objectContaining({ kind: 'autopay', occurrence: today() }),
      ]);
      expect(await paymentsOf(back, expect, gym.id)).toEqual([]);
      expect(await listTransactions(back, expect)).toHaveLength(1);
    }
  ),
];
