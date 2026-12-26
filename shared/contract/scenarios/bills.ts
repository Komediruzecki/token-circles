import { addCalendarMonths, addDays } from '../../calendarMonths';
import { HOUSEHOLD_ACCESS, PROFILE_GONE } from '../../householdAccess';
import { addCategory, balanceOf, expectMoney, isoDay, listTransactions } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';

/** The body the Bills form posts (features/billForm.ts, billBody). */
export function billForm(fields: Record<string, unknown> = {}) {
  return {
    name: 'Water',
    amount: 40.25,
    dueDate: '2026-03-15',
    category_id: null,
    frequency: 'monthly',
    autopay: false,
    type: 'bill',
    ...fields,
  };
}

async function bill(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  return added(api, expect, '/api/bills', billForm(fields));
}

async function billsList(api: ContractApi, expect: Expect, query = ''): Promise<Json[]> {
  const reply = await api.get(`/api/bills${query}`);
  expectOk(expect, reply, `GET /api/bills${query}`);
  return reply.body as Json[];
}

/** What an undo says when the bill has no payment it recorded. */
const NO_PAYMENT_TO_UNDO = 'This bill has no payment to undo.';
/** What an undo says when the payment its toast named is not the bill's latest any more. */
const PAYMENT_ALREADY_UNDONE = 'That payment was already undone.';

/** Today as the runtime dates a payment: UTC on the Worker, the device's day in local-first. */
function paymentDays(): string[] {
  const now = new Date();
  const local = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  return [isoDay(now), local];
}

export const bills = [
  scenario('a bill is added, read back, changed, paused and removed', async (api, expect) => {
    const utilities = await addCategory(api, expect, 'Utilities');
    const id = await bill(api, expect, { category_id: utilities });

    const one = await api.get(`/api/bills/${id}`);
    expectOk(expect, one, 'GET the bill');
    expect(one.body).toMatchObject({
      id,
      name: 'Water',
      due_date: '2026-03-15',
      category_id: utilities,
      frequency: 'monthly',
      autopay: false,
      type: 'bill',
      is_active: 1,
      last_paid_date: null,
    });
    expectMoney(expect, one.body.amount, 40.25);
    // The form sends no day of the month, and none is stored: the due date's day is the bill's.
    expect(one.body.day_of_month).toBeNull();
    expect(await billsList(api, expect)).toContainEqual(
      expect.objectContaining({ id, name: 'Water', paid: false })
    );

    expectOk(
      expect,
      await api.put(
        `/api/bills/${id}`,
        billForm({
          name: 'Water and sewage',
          amount: 52.1,
          dueDate: '2026-03-20',
          category_id: utilities,
          frequency: 'yearly',
          autopay: true,
        })
      ),
      'PUT the bill'
    );
    const changed = (await api.get(`/api/bills/${id}`)).body;
    expect(changed).toMatchObject({
      name: 'Water and sewage',
      due_date: '2026-03-20',
      frequency: 'yearly',
      autopay: true,
      category_id: utilities,
    });
    expectMoney(expect, changed.amount, 52.1);

    // The card menu's Pause and Resume send the switch alone.
    expectOk(expect, await api.put(`/api/bills/${id}`, { is_active: 0 }), 'pause');
    expect((await api.get(`/api/bills/${id}`)).body).toMatchObject({
      is_active: 0,
      name: 'Water and sewage',
      due_date: '2026-03-20',
    });
    expectOk(expect, await api.put(`/api/bills/${id}`, { is_active: 1 }), 'resume');
    expect((await api.get(`/api/bills/${id}`)).body.is_active).toBe(1);

    expectOk(expect, await api.delete(`/api/bills/${id}`), 'DELETE the bill');
    expect(await billsList(api, expect)).not.toContainEqual(expect.objectContaining({ id }));
    // A bill that is not there is said the same way by every route. The Worker said "Not found"
    // to an edit, a payment or a delete, where local-first said "Bill not found".
    for (const reply of [
      await api.get(`/api/bills/${id}`),
      await api.put(`/api/bills/${id}`, billForm()),
      await api.post(`/api/bills/${id}/mark-paid`, {}),
      await api.delete(`/api/bills/${id}`),
    ]) {
      expect(reply.status).toBe(404);
      expect(reply.body).toEqual({ error: 'Bill not found' });
    }
  }),

  scenario('an edit writes only the fields it sends', async (api, expect) => {
    // Two tabs opened the same bill. The editor sends only what changed, so one tab's new due date
    // and the other's new amount both stay: neither save carries the other's field back.
    const id = await bill(api, expect, { amount: 40.25, dueDate: '2026-03-15' });
    expectOk(expect, await api.put(`/api/bills/${id}`, { dueDate: '2026-04-02' }), 'due date');
    expectOk(expect, await api.put(`/api/bills/${id}`, { amount: 44.5 }), 'amount');
    const stored = (await api.get(`/api/bills/${id}`)).body;
    expect(stored).toMatchObject({
      name: 'Water',
      due_date: '2026-04-02',
      frequency: 'monthly',
      autopay: false,
      type: 'bill',
      category_id: null,
    });
    expectMoney(expect, stored.amount, 44.5);
  }),

  scenario("another profile's bill is not read, changed, paid or removed", async (api, expect) => {
    const id = await bill(api, expect);
    const other = api.other;

    expect(await billsList(other, expect)).toEqual([]);
    for (const reply of [
      await other.get(`/api/bills/${id}`),
      await other.put(`/api/bills/${id}`, billForm({ name: 'Theirs' })),
      await other.post(`/api/bills/${id}/mark-paid`, {}),
      await other.delete(`/api/bills/${id}`),
    ]) {
      expect(reply.status).toBe(404);
      expect(reply.body).toEqual({ error: 'Bill not found' });
    }

    expect((await api.get(`/api/bills/${id}`)).body).toMatchObject({
      id,
      name: 'Water',
      last_paid_date: null,
    });
    expect(await listTransactions(api, expect)).toEqual([]);
    expect(await listTransactions(other, expect)).toEqual([]);

    // A bill on another profile's category is refused at the category, and so is one sent with
    // both profiles selected, as a household's subscription scan sends it: a household reads
    // both profiles' categories, and a bill still goes to the active one.
    const theirs = await addCategory(other, expect, 'Their utilities');
    for (const sender of [api, api.household]) {
      const refused = await sender.post('/api/bills', billForm({ category_id: theirs }));
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({
        category_id: 'Choose a category from the list, or leave it blank.',
      });
    }
    expect(await billsList(api, expect)).toHaveLength(1);
    expect(await billsList(other, expect)).toEqual([]);

    // On another profile's account and category both, a new bill and an edit are refused at the
    // same field in both runtimes: the account, checked first. Local-first checked the category
    // first.
    const theirAccount = await account(other, expect, 'Their giro', 0);
    const onBoth = billForm({ category_id: theirs, account_id: theirAccount });
    for (const reply of [
      await api.post('/api/bills', onBoth),
      await api.put(`/api/bills/${id}`, onBoth),
    ]) {
      expect(reply.status).toBe(400);
      expect(reply.body.fields).toEqual({
        account_id: 'Choose one of your accounts from the list, or leave it blank.',
      });
    }
    expect(await billsList(api, expect)).toHaveLength(1);
  }),

  scenario(
    'paying a bill records the expense on its account, once a period',
    async (api, expect) => {
      const utilities = await addCategory(api, expect, 'Utilities');
      const everyday = await account(api, expect, 'Everyday', 1000);
      const water = await bill(api, expect, { category_id: utilities, account_id: everyday });
      const netflix = await bill(api, expect, {
        name: 'Netflix',
        amount: 12.99,
        dueDate: '2026-03-02',
        type: 'subscription',
      });
      expect((await api.get(`/api/bills/${water}`)).body.account_id).toBe(everyday);

      const paid = await api.post(`/api/bills/${water}/mark-paid`, {});
      expectOk(expect, paid, 'POST mark-paid');
      expect(paid.body).toMatchObject({ ok: true, transactionId: expect.any(Number) });

      const rows = await listTransactions(api, expect);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: paid.body.transactionId,
        description: 'Water',
        type: 'expense',
        category_id: utilities,
        account_id: everyday,
        currency: 'EUR',
      });
      expectMoney(expect, rows[0].amount, 40.25);
      expect(paymentDays()).toContain(rows[0].date);
      expectMoney(expect, await balanceOf(api, expect, everyday), 959.75, 'Everyday');

      const read = (await api.get(`/api/bills/${water}`)).body;
      expect(read.last_paid_date).toBe(rows[0].date);
      expect((await billsList(api, expect, '?paid=true')).map((b) => b.id)).toEqual([water]);
      expect((await billsList(api, expect, '?paid=false')).map((b) => b.id)).toEqual([netflix]);
      // Housing lists the subscriptions alone.
      expect((await billsList(api, expect, '?type=subscription')).map((b) => b.id)).toEqual([
        netflix,
      ]);

      // Paid for this period: a second tap records nothing more.
      expect((await api.post(`/api/bills/${water}/mark-paid`, {})).status).toBe(409);
      expect(await listTransactions(api, expect)).toHaveLength(1);
      expectMoney(expect, await balanceOf(api, expect, everyday), 959.75, 'Everyday');
    }
  ),

  // Mark paid can be undone, from its toast or later from the bill's editor: the expense it wrote
  // goes, with what it moved on the account, and the bill is as unpaid as it was. It undoes the
  // latest payment only, once, and a toast left over from a payment since undone undoes nothing.
  scenario(
    'undoing a payment puts the bill, its account and the transactions back',
    async (api, expect) => {
      const utilities = await addCategory(api, expect, 'Utilities');
      const everyday = await account(api, expect, 'Everyday', 1000);
      const water = await bill(api, expect, { category_id: utilities, account_id: everyday });
      expect((await api.get(`/api/bills/${water}`)).body).toMatchObject({
        last_paid_date: null,
        payment_transaction_id: null,
        payment_wrote_transaction: null,
        payment_previous_paid_date: null,
      });

      const early = await api.post(`/api/bills/${water}/mark-unpaid`, {});
      expect(early.status).toBe(409);
      expect(early.body).toEqual({ error: NO_PAYMENT_TO_UNDO });

      const paid = await api.post(`/api/bills/${water}/mark-paid`, {});
      expectOk(expect, paid, 'POST mark-paid');
      const transactionId = paid.body.transactionId as number;
      const marked = (await api.get(`/api/bills/${water}`)).body;
      expect(paymentDays()).toContain(marked.last_paid_date);
      expect(marked).toMatchObject({
        payment_transaction_id: transactionId,
        payment_wrote_transaction: 1,
        payment_previous_paid_date: null,
      });
      expectMoney(expect, await balanceOf(api, expect, everyday), 959.75, 'Everyday');

      // Not another profile's to undo, and a bill that is not there is said as every route says it.
      for (const reply of [
        await api.other.post(`/api/bills/${water}/mark-unpaid`, {}),
        await api.post(`/api/bills/${water + 1000}/mark-unpaid`, {}),
      ]) {
        expect(reply.status).toBe(404);
        expect(reply.body).toEqual({ error: 'Bill not found' });
      }

      // A toast for some other payment undoes nothing.
      const stale = await api.post(`/api/bills/${water}/mark-unpaid`, {
        transactionId: transactionId + 1000,
      });
      expect(stale.status).toBe(409);
      expect(stale.body).toEqual({ error: PAYMENT_ALREADY_UNDONE });
      expect(await listTransactions(api, expect)).toHaveLength(1);

      const undone = await api.post(`/api/bills/${water}/mark-unpaid`, { transactionId });
      expectOk(expect, undone, 'POST mark-unpaid');
      expect(undone.body).toEqual({ ok: true, last_paid_date: null });
      expect((await api.get(`/api/bills/${water}`)).body).toMatchObject({
        last_paid_date: null,
        payment_transaction_id: null,
        payment_wrote_transaction: null,
        payment_previous_paid_date: null,
      });
      expect((await billsList(api, expect, '?paid=false')).map((b) => b.id)).toEqual([water]);
      expect(await listTransactions(api, expect)).toEqual([]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 1000, 'Everyday');

      // Once: the same toast tapped again finds nothing to undo.
      const again = await api.post(`/api/bills/${water}/mark-unpaid`, { transactionId });
      expect(again.status).toBe(409);
      expect(again.body).toEqual({ error: PAYMENT_ALREADY_UNDONE });

      // Unpaid again, so it can be paid again this period.
      expectOk(expect, await api.post(`/api/bills/${water}/mark-paid`, {}), 'pay again');
      expectMoney(expect, await balanceOf(api, expect, everyday), 959.75, 'Everyday');
    }
  ),

  scenario(
    'an undo takes the expense as it is now, and deleting the expense unpays the bill at once',
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 1000);
      const water = await bill(api, expect, { account_id: everyday });
      const netflix = await bill(api, expect, { name: 'Netflix', amount: 12.99 });

      // The expense was changed after the payment: the undo takes back what it moves now.
      const paid = await api.post(`/api/bills/${water}/mark-paid`, {});
      expectOk(expect, paid, 'pay Water');
      const row = (await listTransactions(api, expect))[0]!;
      expectOk(
        expect,
        await api.put(`/api/transactions/${paid.body.transactionId}`, { ...row, amount: 45 }),
        'change the expense'
      );
      expectMoney(expect, await balanceOf(api, expect, everyday), 955, 'Everyday');
      expectOk(expect, await api.post(`/api/bills/${water}/mark-unpaid`, {}), 'undo Water');
      expectMoney(expect, await balanceOf(api, expect, everyday), 1000, 'Everyday');

      // The expense was deleted after the payment: its payment went with it (bill_payments), so
      // the bill is unpaid at once and an undo finds nothing left to undo.
      const second = await api.post(`/api/bills/${netflix}/mark-paid`, {});
      expectOk(expect, second, 'pay Netflix');
      expectOk(
        expect,
        await api.delete(`/api/transactions/${second.body.transactionId}`),
        'delete the expense'
      );
      expect((await api.get(`/api/bills/${netflix}`)).body.last_paid_date).toBeNull();
      const undo = await api.post(`/api/bills/${netflix}/mark-unpaid`, {});
      expect(undo.status).toBe(409);
      expect(undo.body).toEqual({ error: NO_PAYMENT_TO_UNDO });
      expect(await listTransactions(api, expect)).toEqual([]);
    }
  ),

  // A yearly bill's year runs from one anniversary to the next and opens 30 days before each, so a
  // renewal paid 25 days early pays that anniversary: paid until the same day a year on, and a
  // second tap records nothing. Its year was the calendar year, which a December payment left on
  // 1 January, when Mark paid took a second year.
  scenario(
    'a yearly bill paid ahead of its anniversary is paid until the next one',
    async (api, expect) => {
      const due = addDays(isoDay(new Date()), 25);
      const id = await bill(api, expect, {
        name: 'Example Cloud',
        amount: 89,
        dueDate: due,
        frequency: 'yearly',
        type: 'subscription',
      });
      expect(await billsList(api, expect)).toContainEqual(
        expect.objectContaining({ id, next_due_date: due, paid: false })
      );

      expectOk(expect, await api.post(`/api/bills/${id}/mark-paid`, {}), 'POST mark-paid');
      expect(await billsList(api, expect)).toContainEqual(
        expect.objectContaining({ id, next_due_date: addCalendarMonths(due, 12), paid: true })
      );
      expect((await api.post(`/api/bills/${id}/mark-paid`, {})).status).toBe(409);
      expect(await listTransactions(api, expect)).toHaveLength(1);
    }
  ),

  // A bill has no currency: its amount is in the base currency, and the expense its payment
  // records says so. Local-first wrote in the browser's currency, not the one Settings stored.
  scenario("a paid bill's expense is in the base currency", async (api, expect) => {
    expectOk(expect, await api.put('/api/settings', { currency: 'GBP' }), 'PUT the base currency');
    const water = await bill(api, expect);
    expectOk(expect, await api.post(`/api/bills/${water}/mark-paid`, {}), 'POST mark-paid');
    const rows = await listTransactions(api, expect);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ description: 'Water', currency: 'GBP' });
  }),

  scenario("the bill list and calendar carry each bill's category", async (api, expect) => {
    const utilities = await api.post('/api/categories', {
      name: 'Utilities',
      type: 'expense',
      color: '#2266aa',
      icon: 'bolt',
    });
    expectOk(expect, utilities, 'POST the category');
    const water = await bill(api, expect, { category_id: utilities.body.id });
    await bill(api, expect, {
      name: 'Gym',
      amount: 30,
      dueDate: '2026-01-31',
      type: 'subscription',
    });
    const paused = await bill(api, expect, { name: 'Paused', dueDate: '2026-03-15' });
    expectOk(expect, await api.put(`/api/bills/${paused}`, { is_active: 0 }), 'pause');
    await bill(api.other, expect, { name: 'Theirs', dueDate: '2026-03-15' });

    // The Bill Calendar shows the category's name and colour, Housing the subscription's colour.
    expect(await billsList(api, expect)).toContainEqual(
      expect.objectContaining({
        id: water,
        category_name: 'Utilities',
        category_color: '#2266aa',
      })
    );

    const march = await api.get('/api/bills/calendar?year=2026&month=3');
    expectOk(expect, march, 'GET /api/bills/calendar');
    expect(march.body).toMatchObject({
      year: 2026,
      month: 3,
      monthLabel: 'March 2026',
      firstDow: 0,
    });
    expect(Object.keys(march.body.days)).toHaveLength(31);
    expect(march.body.days['15']).toEqual([
      expect.objectContaining({
        id: water,
        name: 'Water',
        date: '2026-03-15',
        category_id: utilities.body.id,
        category_name: 'Utilities',
        category_color: '#2266aa',
        paid: false,
        type: 'bill',
        is_overdue: true,
      }),
    ]);
    expect(march.body.days['31']).toEqual([
      expect.objectContaining({ name: 'Gym', date: '2026-03-31', type: 'subscription' }),
    ]);
    expectMoney(expect, march.body.summary.totalAmount, 70.25, 'March total');
    expect(march.body.summary).toMatchObject({ paidAmount: 0, billCount: 2 });

    // February has no 31st: the Gym, due on the 31st, falls due on its last day, the 28th.
    const february = await api.get('/api/bills/calendar?year=2026&month=2');
    expect(Object.keys(february.body.days)).toHaveLength(28);
    expect(february.body.days['28']).toEqual([
      expect.objectContaining({ name: 'Gym', date: '2026-02-28', type: 'subscription' }),
    ]);
    // Water is first due on 15 March, so February draws the Gym alone.
    expect(february.body.summary).toMatchObject({ billCount: 1 });

    expect((await api.get('/api/bills/calendar?year=2026&month=13')).status).toBe(400);
    expect((await api.get('/api/bills/calendar?year=1800&month=3')).status).toBe(400);
  }),

  // A bill is drawn on its own dates only: a yearly one in its month, a weekly or biweekly one on
  // each of its days, none before its first due date. Each was drawn once in every month, on its
  // day of the month.
  scenario('the calendar draws each bill on its own dates', async (api, expect) => {
    const insurance = await bill(api, expect, {
      name: 'Insurance',
      amount: 120,
      dueDate: '2026-06-10',
      frequency: 'yearly',
    });
    const cleaner = await bill(api, expect, {
      name: 'Cleaner',
      amount: 25,
      dueDate: '2026-03-02',
      frequency: 'weekly',
    });
    const allotment = await bill(api, expect, {
      name: 'Allotment',
      amount: 8,
      dueDate: '2026-03-04',
      frequency: 'biweekly',
    });
    const water = await bill(api, expect, { dueDate: '2026-03-15' });

    /** Each bill's days in the month, by id. */
    async function daysOf(
      month: number
    ): Promise<{ days: Record<number, number[]>; summary: Json }> {
      const reply = await api.get(`/api/bills/calendar?year=2026&month=${month}`);
      expectOk(expect, reply, `GET /api/bills/calendar for month ${month}`);
      const days: Record<number, number[]> = {};
      for (const [day, list] of Object.entries(reply.body.days as Record<string, Json[]>)) {
        for (const entry of list) {
          expect(entry.date).toBe(`2026-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`);
          (days[entry.id] ??= []).push(Number(day));
        }
      }
      for (const list of Object.values(days)) list.sort((a, b) => a - b);
      return { days, summary: reply.body.summary };
    }

    const march = await daysOf(3);
    expect(march.days).toEqual({
      [cleaner]: [2, 9, 16, 23, 30],
      [allotment]: [4, 18],
      [water]: [15],
    });
    expect(march.summary).toMatchObject({ billCount: 8 });
    expectMoney(expect, march.summary.totalAmount, 5 * 25 + 2 * 8 + 40.25, 'March total');

    // Before any of them was first due, February draws none of them.
    expect((await daysOf(2)).days).toEqual({});
    expect((await daysOf(6)).days[insurance]).toEqual([10]);
    expect((await daysOf(7)).days[insurance]).toBeUndefined();
    // 2027: the anniversary again.
    const reply = await api.get('/api/bills/calendar?year=2027&month=6');
    expectOk(expect, reply, 'GET /api/bills/calendar for June 2027');
    expect(reply.body.days['10']).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: insurance, date: '2027-06-10' })])
    );
  }),

  // Each date reads paid by the payment filed under it: paying this week's date leaves last
  // week's overdue. Every date of the bill read this week's state.
  scenario("the calendar reads each date's own payment", async (api, expect) => {
    const today = isoDay(new Date());
    const cleaner = await bill(api, expect, {
      name: 'Cleaner',
      amount: 25,
      frequency: 'weekly',
      dueDate: addDays(today, -7),
    });
    expectOk(
      expect,
      await api.post(`/api/bills/${cleaner}/mark-paid`, { kind: 'outside' }),
      'POST mark-paid outside the app'
    );

    /** The calendar's entry for the Cleaner on `date`, and its month's summary. */
    async function on(date: string): Promise<{ entry: Json; summary: Json }> {
      const reply = await api.get(
        `/api/bills/calendar?year=${date.slice(0, 4)}&month=${Number(date.slice(5, 7))}`
      );
      expectOk(expect, reply, `GET /api/bills/calendar for ${date}`);
      const entry = (reply.body.days[String(Number(date.slice(8, 10)))] as Json[]).find(
        (b) => b.id === cleaner
      );
      expect(entry, `the Cleaner on ${date}`).toBeDefined();
      return { entry, summary: reply.body.summary };
    }

    const now = await on(today);
    expect(now.entry).toMatchObject({ date: today, paid: true, is_overdue: false });
    const last = await on(addDays(today, -7));
    expect(last.entry).toMatchObject({ paid: false, is_overdue: true });
    // The month's paid amount counts the one date paid.
    expectMoney(expect, now.summary.paidAmount, 25, "this month's paid amount");
  }),

  scenario('upcoming bills', async (api, expect) => {
    const today = isoDay(new Date());
    const day = Number(today.slice(8, 10));
    const dueToday = await bill(api, expect, {
      name: 'Due today',
      dueDate: today,
      day_of_month: day,
    });
    const later = await bill(api, expect, { name: 'Paused', dueDate: today });
    expectOk(expect, await api.put(`/api/bills/${later}`, { is_active: 0 }), 'pause');

    const reply = await api.get('/api/bills/upcoming');
    expectOk(expect, reply, 'GET /api/bills/upcoming');
    const rows = reply.body as Json[];
    expect(rows.map((b) => b.id)).toEqual([dueToday]);
    // Due today, and answered as due today.
    expect(rows[0]).toMatchObject({
      next_due_date: today,
      days_until: 0,
      is_overdue: false,
      paid: false,
    });
  }),

  // With both profiles selected, every bills read a household view makes holds each one's bills:
  // the Bills list and the calendar beside it, Upcoming, and the Dashboard's card for a month not
  // begun, which reads the calendar beside household figures. The Worker's calendar answered the
  // active profile alone, where local-first answered both.
  scenario(
    "with both profiles selected, the bills list and the calendar hold each one's bills",
    async (api, expect) => {
      const today = isoDay(new Date());
      const dueDate = `${today.slice(0, 7)}-15`;
      const mine = await bill(api, expect, { name: 'Sample Water', dueDate });
      const theirs = await bill(api.other, expect, { name: 'Sample Power', dueDate });

      const list = await billsList(api.household, expect);
      expect(list.map((b) => b.id).sort()).toEqual([mine, theirs].sort());

      const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
      const calendar = await api.household.get(`/api/bills/calendar?year=${year}&month=${month}`);
      expectOk(expect, calendar, 'GET /api/bills/calendar for both profiles');
      const onThe15th = (calendar.body.days['15'] as Json[]).map((b) => b.id).sort();
      expect(onThe15th).toEqual([mine, theirs].sort());
      expect(calendar.body.summary.billCount).toBe(2);

      // The active profile alone still reads only its own.
      const own = await api.get(`/api/bills/calendar?year=${year}&month=${month}`);
      expect((own.body.days['15'] as Json[]).map((b) => b.id)).toEqual([mine]);
    }
  ),

  // With both profiles selected, the Bills list and the Dashboard's Upcoming show each one's bills.
  // A change to one goes to the profile that owns it, which the app names (ContractApi.rowOf): it
  // was sent as the active profile and answered 404 "Bill not found". Two bills of one name and
  // amount, one in each profile, stay two: a change to one never touches the other.
  scenario(
    'with both profiles selected, a change to a bill goes to the profile that owns it',
    async (api, expect) => {
      const other = api.other;
      const mine = await bill(api, expect);
      const theirAccount = await account(other, expect, 'Their everyday', 500);
      const theirs = await bill(other, expect, { account_id: theirAccount });
      const toTheirs = api.rowOf(other.profile);

      // The editor reads it in its own profile.
      const read = await toTheirs.get(`/api/bills/${theirs}`);
      expectOk(expect, read, "GET the other profile's bill");
      expect(read.body).toMatchObject({ id: theirs, name: 'Water', account_id: theirAccount });

      // An edit sends only what changed.
      expectOk(expect, await toTheirs.put(`/api/bills/${theirs}`, { amount: 44.5 }), 'edit');
      expectMoney(expect, (await other.get(`/api/bills/${theirs}`)).body.amount, 44.5, 'theirs');
      expectMoney(expect, (await api.get(`/api/bills/${mine}`)).body.amount, 40.25, 'mine');

      // Mark paid: the expense and the account it moves are the owner's.
      const paid = await toTheirs.post(`/api/bills/${theirs}/mark-paid`, {});
      expectOk(expect, paid, 'mark paid');
      expect(await listTransactions(api, expect)).toEqual([]);
      const theirRows = await listTransactions(other, expect);
      expect(theirRows).toHaveLength(1);
      expect(theirRows[0]).toMatchObject({
        id: paid.body.transactionId,
        description: 'Water',
        type: 'expense',
        account_id: theirAccount,
      });
      expectMoney(expect, theirRows[0].amount, 44.5);
      expectMoney(expect, await balanceOf(other, expect, theirAccount), 455.5, 'their account');
      expect((await other.get(`/api/bills/${theirs}`)).body.last_paid_date).toBe(theirRows[0].date);
      expect((await api.get(`/api/bills/${mine}`)).body.last_paid_date).toBeNull();

      // Its undo, from the toast that names the payment.
      const undone = await toTheirs.post(`/api/bills/${theirs}/mark-unpaid`, {
        transactionId: paid.body.transactionId,
      });
      expectOk(expect, undone, 'undo');
      expect(await listTransactions(other, expect)).toEqual([]);
      expectMoney(expect, await balanceOf(other, expect, theirAccount), 500, 'their account');
      expect((await other.get(`/api/bills/${theirs}`)).body.last_paid_date).toBeNull();

      // Pause, as the card menu sends it.
      expectOk(expect, await toTheirs.put(`/api/bills/${theirs}`, { is_active: 0 }), 'pause');
      expect((await other.get(`/api/bills/${theirs}`)).body.is_active).toBe(0);
      expect((await api.get(`/api/bills/${mine}`)).body.is_active).toBe(1);

      // Named as the active profile, the same changes still find no bill, and change none.
      for (const reply of [
        await api.household.put(`/api/bills/${theirs}`, { amount: 1 }),
        await api.household.post(`/api/bills/${theirs}/mark-paid`, {}),
        await api.household.delete(`/api/bills/${theirs}`),
      ]) {
        expect(reply.status).toBe(404);
        expect(reply.body).toEqual({ error: 'Bill not found' });
      }

      // A category or an account of the active profile is not the bill's to take.
      const myCategory = await addCategory(api, expect, 'My utilities');
      const refused = await toTheirs.put(`/api/bills/${theirs}`, { category_id: myCategory });
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({
        category_id: 'Choose a category from the list, or leave it blank.',
      });

      expectOk(expect, await toTheirs.delete(`/api/bills/${theirs}`), 'delete');
      expect((await other.get(`/api/bills/${theirs}`)).status).toBe(404);
      expect((await api.get(`/api/bills/${mine}`)).body).toMatchObject({
        id: mine,
        name: 'Water',
        is_active: 1,
        last_paid_date: null,
      });
      expect((await api.stored(api.profile)).bills).toBe(1);
      expect((await api.stored(other.profile)).bills).toBe(0);
    }
  ),

  // A page can still show a bill whose profile was deleted (in another tab, on another device).
  // A change to it is refused in the same words in both runtimes, and nothing goes to the active
  // profile instead.
  scenario(
    'a change to a bill of a deleted profile is refused, and lands on no other profile',
    async (api, expect) => {
      const made = await api.post('/api/profiles', { name: 'Sample Cabin' });
      expectOk(expect, made, 'POST /api/profiles');
      const cabin = api.as(made.body.id as number);
      const theirs = await bill(cabin, expect);
      const mine = await bill(api, expect);
      expectOk(expect, await api.delete(`/api/profiles/${cabin.profile}`), 'DELETE the profile');

      const toGone = api.rowOf(cabin.profile);
      for (const reply of [
        await toGone.put(`/api/bills/${theirs}`, { amount: 44.5 }),
        await toGone.post(`/api/bills/${theirs}/mark-paid`, {}),
        // Each way Mark paid's sheet pays, and each way an undo names its payment.
        await toGone.post(`/api/bills/${theirs}/mark-paid`, { kind: 'outside' }),
        await toGone.post(`/api/bills/${theirs}/mark-paid`, { transactionId: 1 }),
        await toGone.post(`/api/bills/${theirs}/mark-unpaid`, {}),
        await toGone.post(`/api/bills/${theirs}/mark-unpaid`, { paymentId: 1 }),
        await toGone.delete(`/api/bills/${theirs}`),
      ]) {
        expect(reply.status).toBe(403);
        expect(reply.body).toEqual({ error: HOUSEHOLD_ACCESS.profileGone, code: PROFILE_GONE });
      }
      expect((await toGone.get(`/api/bills/${theirs}`)).status).toBe(404);
      expect((await toGone.get(`/api/bills/${theirs}/payments`)).status).toBe(404);

      const kept = (await api.get(`/api/bills/${mine}`)).body;
      expect(kept).toMatchObject({ id: mine, name: 'Water', last_paid_date: null });
      expectMoney(expect, kept.amount, 40.25);
      expect(await listTransactions(api, expect)).toEqual([]);
      expect((await api.stored(api.profile)).bills).toBe(1);
    }
  ),
];
