/**
 * Loan payments: a bill that names its loan (bills.loan_id, migration 0057). The app binds a
 * charge to a loan by adding the bill, or converting one, with the loan's id, and then linking the
 * charges through Mark paid in the bill's own profile; the Loans page reads the bill's payments as
 * the loan's history (shared/loanPayments.ts). Every scenario runs on both runtimes with real
 * dates. Invented names and amounts.
 */
import { BILL_MESSAGES } from '../../billSchema';
import { addCalendarMonths } from '../../calendarMonths';
import { billDay, occurrenceOf } from '../../billSchedule';
import { billConversion, firstDueDate, paidThisMonth, paymentBillOf } from '../../loanPayments';
import { addTransaction, expectMoney, isoDay } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';
import { restoredAsIs } from './backup';
import { billForm } from './bills';
import { loanForm } from './loans';

const today = () => isoDay(new Date());
const monthsAgo = (months: number) => addCalendarMonths(today(), -months);

/** A charge from the bank's statement for the loan, `months` months back. */
function loanCharge(
  api: ContractApi,
  expect: Expect,
  months: number,
  fields: Record<string, unknown> = {}
) {
  return addTransaction(api, expect, {
    description: 'NORTHWIND BANK LOAN 0091',
    amount: 640,
    date: monthsAgo(months),
    ...fields,
  });
}

/**
 * The bill the app adds for a loan payment (features/loans/loanPaymentBinding.ts): the payment's
 * amount and day, its account and payee words, first due on the payment's day nearest the
 * earliest charge seen.
 */
function paymentBill(loanId: number, earliest: string, fields: Record<string, unknown> = {}) {
  const day = Number(today().slice(8, 10));
  return billForm({
    name: 'Car loan',
    amount: 640,
    dueDate: firstDueDate(earliest, day),
    day_of_month: day,
    payee_pattern: 'northwind bank loan',
    type: 'bill',
    frequency: 'monthly',
    loan_id: loanId,
    ...fields,
  });
}

/** Links each charge, oldest first, as the app does after adding the bill. */
async function linkAll(api: ContractApi, expect: Expect, bill: number, charges: number[]) {
  for (const transactionId of charges) {
    const linked = await api.post(`/api/bills/${bill}/mark-paid`, { transactionId });
    expectOk(expect, linked, `POST /api/bills/${bill}/mark-paid ${transactionId}`);
  }
}

async function billsOf(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/bills');
  expectOk(expect, reply, 'GET /api/bills');
  return reply.body as Json[];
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

function loan(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  return added(api, expect, '/api/loans', loanForm({ name: 'Car loan', ...fields }));
}

export const loanPayments = [
  scenario(
    'a charge is bound to an existing loan: its bill names the loan, and the charges pay it',
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 3000);
      const housing = await added(api, expect, '/api/categories', {
        name: 'Car costs',
        type: 'expense',
        color: '#2266aa',
      });
      const car = await loan(api, expect);
      const charges = [
        await loanCharge(api, expect, 2, { account_id: everyday, category_id: housing }),
        await loanCharge(api, expect, 1, { account_id: everyday, category_id: housing }),
        await loanCharge(api, expect, 0, { account_id: everyday, category_id: housing }),
      ];

      const bill = await added(
        api,
        expect,
        '/api/bills',
        paymentBill(car, monthsAgo(2), { account_id: everyday })
      );
      await linkAll(api, expect, bill, charges);

      const row = await stored(api, expect, bill);
      expect(row).toMatchObject({
        loan_id: car,
        type: 'bill',
        account_id: everyday,
        payee_pattern: 'northwind bank loan',
      });
      expectMoney(expect, row.amount, 640, 'the bill');
      // Each charge pays the date it fell near, the latest this month's.
      const history = await paymentsOf(api, expect, bill);
      expect(history.map((p: Json) => p.transaction_id).sort()).toEqual([...charges].sort());
      expect(history.every((p: Json) => p.kind === 'confirmed')).toBe(true);
      const listed = await billsOf(api, expect);
      expect(paymentBillOf(listed, car)?.id).toBe(bill);
      expect(listed.find((b) => b.id === bill)?.paid).toBe(true);
      // The charges keep their own category: no People loan category, no loan role, no person.
      for (const id of charges) {
        const charge = await api.get(`/api/transactions/${id}`);
        expectOk(expect, charge, `GET charge ${id}`);
        expect(charge.body.category_id).toBe(housing);
        expect(charge.body.loan_role ?? null).toBeNull();
        expect(charge.body.person_id ?? null).toBeNull();
      }
    }
  ),

  scenario(
    'with no loan yet, the loan is added first and the payment then bound to it',
    async (api, expect) => {
      expect(await (await api.get('/api/loans')).body).toEqual([]);
      const charges = [await loanCharge(api, expect, 1), await loanCharge(api, expect, 0)];
      // The Add loan form, prefilled with the payee as the name and the earliest charge's date as
      // the first payment's; principal, rate and term the person's.
      const car = await loan(api, expect, {
        name: 'Northwind Bank Loan',
        start_date: monthsAgo(1),
        principal: 30000,
        interest_rate: 5.1,
        term_months: 60,
      });
      const bill = await added(
        api,
        expect,
        '/api/bills',
        paymentBill(car, monthsAgo(1), { name: 'Northwind Bank Loan' })
      );
      await linkAll(api, expect, bill, charges);

      expect((await stored(api, expect, bill)).loan_id).toBe(car);
      const history = await paymentsOf(api, expect, bill);
      expect(history).toHaveLength(2);
      // "Paid this month" on the Loans page, with the charge's date.
      const thisMonth = paidThisMonth(history, today());
      expect(thisMonth?.transaction_id).toBe(charges[1]);
      expect(thisMonth?.paid_date).toBe(today());
    }
  ),

  scenario(
    'an existing bill is converted into a loan payment, and keeps its payments',
    async (api, expect) => {
      const car = await loan(api, expect);
      const bill = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Northwind Bank', amount: 640, dueDate: today(), type: 'subscription' })
      );
      const charge = await loanCharge(api, expect, 0);
      await linkAll(api, expect, bill, [charge]);

      const converted = await api.put(`/api/bills/${bill}`, { loan_id: car, type: 'bill' });
      expectOk(expect, converted, 'PUT loan_id');
      expect(await stored(api, expect, bill)).toMatchObject({ loan_id: car, type: 'bill' });
      expect((await paymentsOf(api, expect, bill)).map((p: Json) => p.transaction_id)).toEqual([
        charge,
      ]);

      // And back to a plain bill.
      expectOk(expect, await api.put(`/api/bills/${bill}`, { loan_id: null }), 'PUT no loan');
      expect((await stored(api, expect, bill)).loan_id ?? null).toBeNull();
    }
  ),

  scenario(
    'a loan of another profile, or none at all, is refused at loan_id',
    async (api, expect) => {
      const theirs = await loan(api.other, expect);
      const refused = await api.post('/api/bills', paymentBill(theirs, today()));
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({ loan_id: BILL_MESSAGES.loan });

      const missing = await api.post('/api/bills', paymentBill(theirs + 1000, today()));
      expect(missing.status).toBe(400);
      expect(missing.body.fields).toEqual({ loan_id: BILL_MESSAGES.loan });

      const plain = await added(api, expect, '/api/bills', billForm({ name: 'Northwind Bank' }));
      const edit = await api.put(`/api/bills/${plain}`, { loan_id: theirs });
      expect(edit.status).toBe(400);
      expect(edit.body.fields).toEqual({ loan_id: BILL_MESSAGES.loan });
      expect((await stored(api, expect, plain)).loan_id ?? null).toBeNull();
      expect((await api.stored(api.profile)).bills).toBe(1);
    }
  ),

  scenario(
    'a loan has one payment bill: a second naming it is refused, until the first lets it go',
    async (api, expect) => {
      const car = await loan(api, expect);
      const first = await added(api, expect, '/api/bills', paymentBill(car, today()));

      const second = await api.post('/api/bills', paymentBill(car, today(), { name: 'Car again' }));
      expect(second.status).toBe(400);
      expect(second.body.fields).toEqual({ loan_id: BILL_MESSAGES.loanTaken });

      const plain = await added(api, expect, '/api/bills', billForm({ name: 'Northwind Bank' }));
      const taken = await api.put(`/api/bills/${plain}`, { loan_id: car });
      expect(taken.status).toBe(400);
      expect(taken.body.fields).toEqual({ loan_id: BILL_MESSAGES.loanTaken });
      expect((await stored(api, expect, plain)).loan_id ?? null).toBeNull();

      // The bill that names it is saved with it again.
      const again = await api.put(`/api/bills/${first}`, { loan_id: car, amount: 650 });
      expectOk(expect, again, 'PUT the payment bill with its own loan');

      // Not a loan payment: the first lets it go, and the other bill may name it.
      expectOk(expect, await api.put(`/api/bills/${first}`, { loan_id: null }), 'PUT loan_id null');
      expectOk(expect, await api.put(`/api/bills/${plain}`, { loan_id: car }), 'PUT the other');
      expect((await stored(api, expect, plain)).loan_id).toBe(car);
      expect((await stored(api, expect, first)).loan_id ?? null).toBeNull();
    }
  ),

  scenario(
    "a payment bound from another profile's charge is that profile's bill, on that profile's loan",
    async (api, expect) => {
      // As a household view sends it: the row's profile named, the active one this profile.
      const theirs = api.rowOf(api.other.profile);
      const car = await added(theirs, expect, '/api/loans', loanForm({ name: 'Their car' }));
      const charge = await loanCharge(api.other, expect, 0);
      const bill = await added(theirs, expect, '/api/bills', paymentBill(car, today()));
      await linkAll(theirs, expect, bill, [charge]);

      expect((await api.stored(api.other.profile)).bills).toBe(1);
      expect((await api.stored(api.other.profile)).loans).toBe(1);
      expect((await api.stored(api.profile)).bills).toBe(0);
      expect((await api.stored(api.profile)).loans).toBe(0);
      const row = await stored(theirs, expect, bill);
      expect(row).toMatchObject({ loan_id: car, profile_id: api.other.profile });
    }
  ),

  scenario('deleting a loan keeps its payment as a plain bill', async (api, expect) => {
    const car = await loan(api, expect);
    const other = await loan(api, expect, { name: 'Boat loan' });
    const charge = await loanCharge(api, expect, 0);
    const bill = await added(api, expect, '/api/bills', paymentBill(car, today()));
    const boat = await added(
      api,
      expect,
      '/api/bills',
      paymentBill(other, today(), { name: 'Boat loan', payee_pattern: 'harbour finance' })
    );
    await linkAll(api, expect, bill, [charge]);

    expectOk(expect, await api.delete(`/api/loans/${car}`), 'DELETE the loan');
    const row = await stored(api, expect, bill);
    expect(row.loan_id ?? null).toBeNull();
    expect(row.name).toBe('Car loan');
    expect(await paymentsOf(api, expect, bill)).toHaveLength(1);
    // Only the bill that named it.
    expect((await stored(api, expect, boat)).loan_id).toBe(other);
  }),

  scenario('a backup carries which loan each payment pays', async (api, expect) => {
    const car = await loan(api, expect);
    const theirs = await loan(api.other, expect, { name: 'Their car' });
    const charge = await loanCharge(api, expect, 0);
    const bill = await added(api, expect, '/api/bills', paymentBill(car, today()));
    await linkAll(api, expect, bill, [charge]);

    const file = (await api.unscoped.get('/api/export')).body;
    expect(file.bills).toEqual([expect.objectContaining({ id: bill, loan_id: car })]);

    const back = await restoredAsIs(api, expect);
    const loans = (await back.get('/api/loans')).body as Json[];
    expect(loans.map((l) => l.name)).toEqual(['Car loan']);
    const restored = (await billsOf(back, expect)).find((b) => b.name === 'Car loan');
    expect(restored?.loan_id).toBe(loans[0].id);
    expect(await paymentsOf(back, expect, restored.id)).toHaveLength(1);

    // A file whose bill names a loan the file lacks is refused whole, and nothing is replaced.
    // (The Worker answers 422, local-first 500, as for every file its check refuses.)
    const broken = structuredClone(file);
    broken.bills[0].loan_id = car + 1000;
    const refused = await api.unscoped.post('/api/import', broken);
    expect(refused.status).toBeGreaterThanOrEqual(400);
    // So is one whose bill names a loan of another profile in the file.
    const crossed = structuredClone(file);
    crossed.bills[0].loan_id = theirs;
    expect((await api.unscoped.post('/api/import', crossed)).status).toBeGreaterThanOrEqual(400);
    expect(((await back.get('/api/loans')).body as Json[]).map((l) => l.id)).toEqual([loans[0].id]);
  }),
  scenario('a backup with two bills naming one loan is refused whole', async (api, expect) => {
    const car = await loan(api, expect);
    const bill = await added(api, expect, '/api/bills', paymentBill(car, today()));
    const plain = await added(api, expect, '/api/bills', billForm({ name: 'Northwind Bank' }));

    const file = (await api.unscoped.get('/api/export')).body;
    const twice = structuredClone(file);
    const other = twice.bills.find((b: Json) => b.id === plain);
    other.loan_id = car;
    // A loan has one payment bill, as the database holds it (migration 0057's unique index).
    // (The Worker answers 422, local-first 500, as for every file its check refuses.)
    const refused = await api.unscoped.post('/api/import', twice);
    expect(refused.status).toBeGreaterThanOrEqual(400);

    // Nothing was replaced: the bill still names the loan, the other bill names none.
    expect((await stored(api, expect, bill)).loan_id).toBe(car);
    expect((await stored(api, expect, plain)).loan_id ?? null).toBeNull();
    expect((await api.stored(api.profile)).bills).toBe(2);
  }),
  scenario(
    'converting a bill that has payments keeps its day, so they stay on its dates',
    async (api, expect) => {
      // A mortgage due the 1st, its charges taken on the 3rd and filed under the 1st.
      const car = await loan(api, expect);
      const firstOf = (months: number) => `${monthsAgo(months).slice(0, 7)}-01`;
      const thirdOf = (months: number) => `${monthsAgo(months).slice(0, 7)}-03`;
      const mortgage = await added(
        api,
        expect,
        '/api/bills',
        billForm({
          name: 'Northwind Mortgage',
          amount: 640,
          dueDate: firstOf(3),
          day_of_month: 1,
          type: 'bill',
          frequency: 'monthly',
        })
      );
      const charges = [];
      for (const months of [2, 1]) {
        const date = thirdOf(months);
        charges.push({ id: await loanCharge(api, expect, months, { date }), date, amount: 640 });
      }
      await linkAll(
        api,
        expect,
        mortgage,
        charges.map((c) => c.id)
      );
      const before = await paymentsOf(api, expect, mortgage);
      expect(before.map((p: Json) => p.occurrence).sort()).toEqual([firstOf(2), firstOf(1)]);

      // The binding's edit: the loan, and the bank's amount, from the charges the bill holds.
      const edit = billConversion(
        await stored(api, expect, mortgage),
        car,
        charges,
        'northwind bank loan',
        before.length > 0
      );
      expectOk(expect, await api.put(`/api/bills/${mortgage}`, edit), 'PUT the conversion');

      const row = await stored(api, expect, mortgage);
      expect(row.loan_id).toBe(car);
      // Every payment is still on one of the bill's own dates: none reads missed, none twice.
      expect(billDay(row)).toBe(1);
      for (const payment of await paymentsOf(api, expect, mortgage)) {
        expect(occurrenceOf(row, payment.occurrence)).toBe(payment.occurrence);
      }
      expect(
        (await paymentsOf(api, expect, mortgage)).map((p: Json) => p.transaction_id).sort()
      ).toEqual(charges.map((c) => c.id).sort());
    }
  ),
];
