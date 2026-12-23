/**
 * Missed payments (shared/billMissed.ts, decision D6): GET /api/bills answers `missed_payment` on
 * every bill, a date gone by with no payment once its grace has run out and the import has reached
 * it, or `waiting` while the import has not. "Paid outside the app" and Mark paid's sheet take that
 * date (`occurrence`). Every scenario runs on both runtimes with real dates: a monthly bill first
 * due 8 days ago or just before, past its 5 days of grace. Invented names and amounts.
 */
import { addCalendarMonths, addDays, daysInMonth } from '../../calendarMonths';
import { addTransaction, isoDay } from '../helpers';
import { profileList } from './profiles';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';
import { billForm } from './bills';

/** Today on both runtimes' calendars, near enough: the bills here are days past their grace. */
const today = () => isoDay(new Date());

/**
 * The date the bills here were due: 8 days ago, or the 28th before it. Every month has that day, so
 * a bill first due the month before is due on it too: one from 30 November is due 30 December, not
 * the 31st.
 */
function due(): string {
  const day = addDays(today(), -8);
  return Number(day.slice(8)) > 28 ? `${day.slice(0, 8)}28` : day;
}

function loanPayment(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  return added(
    api,
    expect,
    '/api/bills',
    billForm({ name: 'Example Home Loan', amount: 640, dueDate: due(), ...fields })
  );
}

/** The bill as the Bills page lists it. */
async function listed(api: ContractApi, expect: Expect, id: number): Promise<Json> {
  const reply = await api.get('/api/bills');
  expectOk(expect, reply, 'GET /api/bills');
  const row = (reply.body as Json[]).find((b) => b.id === id);
  expect(row, `bill ${id} is listed`).toBeDefined();
  return row;
}

/** Rows imported as the Import page sends a file: date, text, amount, category, account, type. */
async function importRows(api: ContractApi, expect: Expect, rows: string[][]): Promise<void> {
  const reply = await api.post('/api/import/execute', {
    rows,
    mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
    categoryTypes: { Food: 'expense' },
    defaultCurrency: 'EUR',
  });
  expectOk(expect, reply, 'POST /api/import/execute');
}

/** One grocery expense on `day`, imported to the Everyday account. */
const groceries = (day: string): string[] => [
  day,
  'Greengage Market',
  '-12.40',
  'Food',
  'Everyday',
  'expense',
];

export const billMissed = [
  scenario(
    'a bill past its grace with no payment, in a profile that does not import, is missed until paid outside the app for that date',
    async (api, expect) => {
      const loan = await loanPayment(api, expect);
      expect((await listed(api, expect, loan)).missed_payment).toEqual({
        state: 'missed',
        occurrence: due(),
        misses: 1,
        since: null,
        imports: false,
      });

      // Mark paid's sheet asks about that date: its window, no charges.
      const sheet = await api.get(`/api/bills/${loan}/payments?occurrence=${due()}`);
      expectOk(expect, sheet, 'GET payments for the missed date');
      expect(sheet.body).toMatchObject({
        occurrence: due(),
        window: { from: addDays(due(), -10), to: addDays(due(), 10) },
        imports: false,
        charges: [],
      });

      const paid = await api.post(`/api/bills/${loan}/mark-paid`, {
        kind: 'outside',
        occurrence: due(),
      });
      expectOk(expect, paid, 'POST mark-paid outside for the missed date');
      expect((await listed(api, expect, loan)).missed_payment).toBeNull();
      const payments = await api.get(`/api/bills/${loan}/payments?occurrence=${due()}`);
      expectOk(expect, payments, 'GET payments after');
      expect(payments.body.occurrence, 'the date is paid').toBeNull();
      expect(payments.body.payments).toEqual([
        expect.objectContaining({
          id: paid.body.paymentId,
          kind: 'outside',
          occurrence: due(),
          paid_date: due(),
          transaction_id: null,
        }),
      ]);

      // Twice is refused, and so is a day that is none of the bill's dates.
      const again = await api.post(`/api/bills/${loan}/mark-paid`, {
        kind: 'outside',
        occurrence: due(),
      });
      expect(again.status).toBe(409);
      const notADate = addDays(due(), 1);
      const refused = await api.post(`/api/bills/${loan}/mark-paid`, {
        kind: 'outside',
        occurrence: notADate,
      });
      expect(refused.status).toBe(400);
      expect(refused.body.error).toBe("That isn't a date this bill was due on.");
      const sheetRefused = await api.get(`/api/bills/${loan}/payments?occurrence=${notADate}`);
      expect(sheetRefused.status).toBe(400);
      // Only a payment made outside the app names its date.
      const recorded = await api.post(`/api/bills/${loan}/mark-paid`, {
        kind: 'recorded',
        occurrence: due(),
      });
      expect(recorded.status).toBe(400);
    }
  ),

  scenario(
    'a date the import has not reached waits, and is missed once the import is two days past it',
    async (api, expect) => {
      const loan = await loanPayment(api, expect);
      await importRows(api, expect, [groceries(addDays(due(), 1))]);
      expect((await listed(api, expect, loan)).missed_payment).toEqual({
        state: 'waiting',
        occurrence: due(),
        misses: 0,
        since: null,
        imports: true,
      });

      await importRows(api, expect, [groceries(addDays(due(), 2))]);
      expect((await listed(api, expect, loan)).missed_payment).toMatchObject({
        state: 'missed',
        occurrence: due(),
      });
    }
  ),

  scenario(
    "a bill on an account reads that account's imports, and one that never imports waits for none",
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 500);
      const card = await account(api, expect, 'Card', 0);
      await importRows(api, expect, [groceries(addDays(due(), 1))]);

      const onEveryday = await loanPayment(api, expect, { account_id: everyday });
      const onCard = await loanPayment(api, expect, { name: 'Example Car Loan', account_id: card });
      expect((await listed(api, expect, onEveryday)).missed_payment).toMatchObject({
        state: 'waiting',
      });
      expect((await listed(api, expect, onCard)).missed_payment).toMatchObject({
        state: 'missed',
      });
    }
  ),

  scenario(
    'a date with a payment is not missed, and a paused bill misses nothing',
    async (api, expect) => {
      const loan = await loanPayment(api, expect);
      // The bank's charge on the day: the matcher links it when bills are read.
      await addTransaction(api, expect, {
        description: 'EXAMPLE HOME LOAN 0042',
        amount: 640,
        date: due(),
      });
      const row = await listed(api, expect, loan);
      expect(row.missed_payment).toBeNull();

      const paused = await loanPayment(api, expect, { name: 'Example Car Loan', amount: 210 });
      expect((await listed(api, expect, paused)).missed_payment).toMatchObject({ state: 'missed' });
      expectOk(
        expect,
        await api.put(`/api/bills/${paused}`, { is_active: false }),
        'PUT is_active false'
      );
      expect((await listed(api, expect, paused)).missed_payment).toBeNull();
    }
  ),

  scenario(
    'a subscription says when it was last paid, and Stop tracking ends the question',
    async (api, expect) => {
      const monthBefore = addCalendarMonths(due(), -1);
      const streaming = await loanPayment(api, expect, {
        name: 'Example Streaming',
        amount: 9.99,
        type: 'subscription',
        dueDate: monthBefore,
      });
      expectOk(
        expect,
        await api.post(`/api/bills/${streaming}/mark-paid`, {
          kind: 'outside',
          occurrence: monthBefore,
        }),
        'POST mark-paid outside for the month before'
      );
      expect((await listed(api, expect, streaming)).missed_payment).toEqual({
        state: 'missed',
        occurrence: due(),
        misses: 1,
        since: monthBefore,
        imports: false,
      });
      expectOk(
        expect,
        await api.put(`/api/bills/${streaming}`, { is_active: false }),
        'Stop tracking'
      );
      const stopped = await listed(api, expect, streaming);
      expect(stopped.missed_payment).toBeNull();
      expect(stopped.is_active === 0 || stopped.is_active === false).toBe(true);
    }
  ),

  scenario("another profile's imports never decide whether a bill waits", async (api, expect) => {
    const loan = await loanPayment(api, expect);
    await importRows(api, expect, [groceries(addDays(due(), 1))]);
    // The other profile's import has reached today: read with the bill's, it would end the wait.
    await importRows(api.other, expect, [groceries(today())]);
    expect((await listed(api, expect, loan)).missed_payment).toMatchObject({ state: 'waiting' });
    // Read across both profiles, as the household switcher reads: the same.
    const both = await api.household.get('/api/bills');
    expectOk(expect, both, 'GET /api/bills, both profiles');
    const row = (both.body as Json[]).find((b) => b.id === loan);
    expect(row?.missed_payment).toMatchObject({ state: 'waiting' });
  }),
  scenario(
    'a late charge linked to the date before pays that date only, and the next one is still asked',
    async (api, expect) => {
      // Dates on the 28th: the latest one at least 6 days gone (past its 5 days of grace), and the
      // one before it, which the charge on the 1st after it pays, late.
      let asked = addCalendarMonths(today(), 0, 28);
      while (addDays(asked, 6) > today()) asked = addCalendarMonths(asked, -1, 28);
      const before = addCalendarMonths(asked, -1, 28);
      const lastOfBefore = `${before.slice(0, 8)}${daysInMonth(Number(before.slice(0, 4)), Number(before.slice(5, 7)))}`;
      const firstAfter = addDays(lastOfBefore, 1);
      const loan = await loanPayment(api, expect, { dueDate: before });
      // 700.00 for 640.00: too far off to link on its own, so the person links it.
      const charge = await addTransaction(api, expect, {
        description: 'EXAMPLE HOME LOAN 0042',
        amount: 700,
        date: firstAfter,
      });
      expectOk(
        expect,
        await api.post(`/api/bills/${loan}/mark-paid`, { transactionId: charge }),
        'POST mark-paid with the late charge'
      );
      const sheet = await api.get(`/api/bills/${loan}/payments`);
      expectOk(expect, sheet, 'GET payments');
      // Paid on the last day of its own month, so the month the charge landed in is still open.
      expect(sheet.body.payments).toEqual([
        expect.objectContaining({ occurrence: before, paid_date: lastOfBefore }),
      ]);
      expect((await listed(api, expect, loan)).missed_payment).toMatchObject({
        state: 'missed',
        occurrence: asked,
      });
    }
  ),

  scenario(
    'an account that stopped importing more than a period ago is kept by hand: no more waiting',
    async (api, expect) => {
      const loan = await loanPayment(api, expect);
      // The last import, 60 days ago: more than a month and its 5 days of grace.
      await importRows(api, expect, [groceries(addDays(today(), -60))]);
      expect((await listed(api, expect, loan)).missed_payment).toMatchObject({
        state: 'missed',
        occurrence: due(),
      });
    }
  ),

  scenario(
    'an autopay bill is never asked about a date autopay left alone when it started',
    async (api, expect) => {
      // Added today on an account kept by hand: autopay starts from today, so 8 days ago is no
      // date of its.
      const loan = await loanPayment(api, expect, { autopay: true });
      expect((await listed(api, expect, loan)).missed_payment).toBeNull();
    }
  ),

  scenario(
    'payments a file from before bill payments restores count as made on the day they were paid',
    async (api, expect) => {
      const monthBefore = addCalendarMonths(due(), -1);
      const loan = await loanPayment(api, expect, { dueDate: monthBefore });
      expectOk(
        expect,
        await api.post(`/api/bills/${loan}/mark-paid`, {
          kind: 'outside',
          occurrence: monthBefore,
        }),
        'POST mark-paid outside for the month before'
      );
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file = taken.body;
      // The file as it was before bill payments: the paid date on the bill, no payment rows, and a
      // bill added before that payment was due.
      delete file.billPayments;
      delete file.billMatchDecisions;
      for (const row of file.bills as Json[]) {
        if (row.name !== 'Example Home Loan') continue;
        row.last_paid_date = monthBefore;
        row.created_at = `${addDays(monthBefore, -3)} 09:00:00`;
      }
      expectOk(expect, await api.unscoped.post('/api/import', file), 'POST /api/import');
      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const back = api.as(me.id as number);
      const reply = await back.get('/api/bills');
      expectOk(expect, reply, 'GET /api/bills after the restore');
      const row = (reply.body as Json[]).find((b) => b.name === 'Example Home Loan');
      // The restored payment was made on its day, in time: this is the bill's first miss.
      expect(row?.missed_payment).toMatchObject({ state: 'missed', occurrence: due(), misses: 1 });
    }
  ),
  scenario(
    'a bill resumed after a pause is not asked about the date that went by while it was paused',
    async (api, expect) => {
      const loan = await loanPayment(api, expect);
      expect((await listed(api, expect, loan)).missed_payment).toMatchObject({ state: 'missed' });
      expectOk(expect, await api.put(`/api/bills/${loan}`, { is_active: false }), 'Pause');
      expectOk(expect, await api.put(`/api/bills/${loan}`, { is_active: true }), 'Resume');
      const row = await listed(api, expect, loan);
      // Resumed today, on the person's calendar (near enough: the runner's).
      expect(/^\d{4}-\d{2}-\d{2}$/.test(String(row.resumed_on)), 'a date').toBe(true);
      expect(row.resumed_on >= addDays(today(), -1)).toBe(true);
      expect(row.missed_payment).toBeNull();
      // An edit that doesn't resume leaves the date as it is.
      expectOk(expect, await api.put(`/api/bills/${loan}`, { amount: 650 }), 'PUT amount');
      expect((await listed(api, expect, loan)).resumed_on).toBe(row.resumed_on);
    }
  ),

  scenario(
    'a backup keeps the day a bill was resumed, and the date paused before it is no miss',
    async (api, expect) => {
      const monthBefore = addCalendarMonths(due(), -1);
      const loan = await loanPayment(api, expect, { dueDate: monthBefore });
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file = taken.body;
      // Added before the month before, and resumed the day after it: that date went by paused.
      for (const row of file.bills as Json[]) {
        if (row.id !== loan) continue;
        row.created_at = `${addDays(monthBefore, -3)} 09:00:00`;
        row.resumed_on = addDays(monthBefore, 1);
      }
      expectOk(expect, await api.unscoped.post('/api/import', file), 'POST /api/import');
      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const reply = await api.as(me.id as number).get('/api/bills');
      expectOk(expect, reply, 'GET /api/bills after the restore');
      const row = (reply.body as Json[]).find((b) => b.name === 'Example Home Loan');
      expect(row?.resumed_on).toBe(addDays(monthBefore, 1));
      // Without the resume, the month before would count too: misses 2.
      expect(row?.missed_payment).toMatchObject({ state: 'missed', occurrence: due(), misses: 1 });
    }
  ),
  scenario(
    'a bill whose due day moves stays paid for a date its payment under the old day covers',
    async (api, expect) => {
      // On the 20th: the latest one at least 6 days gone. The payment was made for the 18th.
      let asked = addCalendarMonths(today(), 0, 20);
      while (addDays(asked, 6) > today()) asked = addCalendarMonths(asked, -1, 20);
      const oldDay = addDays(asked, -2);
      const loan = await loanPayment(api, expect, { dueDate: oldDay });
      expectOk(
        expect,
        await api.post(`/api/bills/${loan}/mark-paid`, { kind: 'outside', occurrence: oldDay }),
        'POST mark-paid outside for the old day'
      );
      // The bank moves the payment to the 20th, and the bill with it.
      expectOk(expect, await api.put(`/api/bills/${loan}`, { due_date: asked }), 'PUT due_date');
      expect((await listed(api, expect, loan)).missed_payment).toBeNull();
    }
  ),
];
