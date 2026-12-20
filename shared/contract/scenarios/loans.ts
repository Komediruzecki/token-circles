import { BANK_PARITY_LOAN } from '../../fixtures/loanParity';
import { LOAN_COST_MESSAGES as C } from '../../loanCostSchema';
import { extraPaymentSavings, loanCosts } from '../../loanCosts';
import { bankTermsOf, calculateLoan } from '../../loanSchedule';
import type { LoanInput } from '../../loanSchedule';
import {
  LOAN_MESSAGES as M,
  paidOnRangeMessage,
  periodEndMessage,
  periodStartMessage,
} from '../../loanSchema';
import { expectMoney } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';

/** The body the Loans dialog saves (features/loans/loanForm.ts, loanBody). */
export function loanForm(fields: Record<string, unknown> = {}) {
  return {
    name: 'Car',
    principal: 15000,
    interest_rate: 4.5,
    term_months: 60,
    start_date: '2026-01-15',
    rate_periods: [],
    ...fields,
  };
}

async function loan(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  return added(api, expect, '/api/loans', loanForm(fields));
}

async function loanDetail(api: ContractApi, expect: Expect, id: number): Promise<Json> {
  const reply = await api.get(`/api/loans/${id}`);
  expectOk(expect, reply, `GET /api/loans/${id}`);
  return reply.body;
}

async function loans(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/loans');
  expectOk(expect, reply, 'GET /api/loans');
  return reply.body as Json[];
}

async function schedule(api: ContractApi, expect: Expect, id: number): Promise<Json> {
  // LoanAmortizationTable posts an empty body.
  const reply = await api.post(`/api/loans/${id}/calculate`, {});
  expectOk(expect, reply, `POST /api/loans/${id}/calculate`);
  return reply.body;
}

/** A rate period as the Loans form sends it back: the fields it edits, none of the row's own. */
function asForm(period: Json) {
  return {
    rate: period.rate,
    start_month: period.start_month,
    end_month: period.end_month ?? null,
  };
}

export const loanScenarios = [
  scenario('a loan is added, read back, changed and removed', async (api, expect) => {
    const id = await loan(api, expect, {
      rate_periods: [{ rate: 6, start_month: 13, end_month: 24 }],
    });

    const one = await loanDetail(api, expect, id);
    expect(one).toMatchObject({
      id,
      name: 'Car',
      interest_rate: 4.5,
      term_months: 60,
      start_date: '2026-01-15',
      prepayments: [],
    });
    expectMoney(expect, one.principal, 15000);
    expect(one.rate_periods).toHaveLength(1);
    expect(one.rate_periods[0]).toMatchObject({ rate: 6, start_month: 13, end_month: 24 });

    const listed = (await loans(api, expect)).find((l) => l.id === id);
    expect(listed).toMatchObject({ name: 'Car', prepayment_count: 0, total_prepaid: 0 });
    expectMoney(expect, listed.principal, 15000);

    expectOk(
      expect,
      await api.put(
        `/api/loans/${id}`,
        loanForm({
          name: 'Car loan',
          principal: 14000,
          interest_rate: 3.9,
          term_months: 48,
          start_date: '2026-02-01',
          rate_periods: [],
        })
      ),
      'PUT the loan'
    );
    const changed = await loanDetail(api, expect, id);
    expect(changed).toMatchObject({
      name: 'Car loan',
      interest_rate: 3.9,
      term_months: 48,
      start_date: '2026-02-01',
      rate_periods: [],
    });
    expectMoney(expect, changed.principal, 14000);

    expectOk(expect, await api.delete(`/api/loans/${id}`), 'DELETE the loan');
    expect(await loans(api, expect)).not.toContainEqual(expect.objectContaining({ id }));
    // A loan that is not there is said the same way by every route. The Worker said "Not found"
    // where local-first said "Loan not found", and the Loans dialog shows it in its notice.
    for (const reply of [
      await api.get(`/api/loans/${id}`),
      await api.put(`/api/loans/${id}`, loanForm()),
      await api.post(`/api/loans/${id}/calculate`, {}),
      await api.delete(`/api/loans/${id}`),
    ]) {
      expect(reply.status).toBe(404);
      expect(reply.body).toEqual({ error: 'Loan not found' });
    }
  }),

  scenario(
    "another profile's loan is not read, changed, extended or removed",
    async (api, expect) => {
      const id = await loan(api, expect);
      const other = api.other;

      expect((await other.get(`/api/loans/${id}`)).status).toBe(404);
      expect(await loans(other, expect)).toEqual([]);
      expect((await other.put(`/api/loans/${id}`, loanForm({ name: 'Theirs' }))).status).toBe(404);
      expect((await other.post(`/api/loans/${id}/calculate`, {})).status).toBe(404);
      expect(
        (await other.post(`/api/loans/${id}/prepayments`, { month: 3, amount: 100, note: '' }))
          .status
      ).toBe(404);
      expect(
        (await other.post(`/api/loans/${id}/rates`, { rate: 9, start_month: 1, end_month: null }))
          .status
      ).toBe(404);
      expect((await other.delete(`/api/loans/${id}`)).status).toBe(404);

      expect(await loanDetail(api, expect, id)).toMatchObject({
        name: 'Car',
        interest_rate: 4.5,
        prepayments: [],
      });
    }
  ),

  scenario(
    'a loan saved without rate periods has none, so its own rate is the one charged',
    async (api, expect) => {
      // The Loans form always sends its rate periods, an empty list when there are none.
      const id = await loan(api, expect);
      expect((await loanDetail(api, expect, id)).rate_periods).toEqual([]);

      // Editing: the form loads the loan's periods, and sends them back with the new rate.
      const loaded = (await loanDetail(api, expect, id)).rate_periods as Json[];
      expectOk(
        expect,
        await api.put(
          `/api/loans/${id}`,
          loanForm({ interest_rate: 3, rate_periods: loaded.map(asForm) })
        ),
        'PUT a new rate'
      );
      // 15000 over 60 months at 3%.
      expectMoney(expect, (await schedule(api, expect, id)).schedule[0].payment, 269.53, 'payment');
    }
  ),

  scenario('extra payments are added, listed and removed', async (api, expect) => {
    const id = await loan(api, expect);
    // The Loans page's extra payment form.
    expectOk(
      expect,
      await api.post(`/api/loans/${id}/prepayments`, { month: 12, amount: 2000, note: 'Bonus' }),
      'POST an extra payment'
    );
    expectOk(
      expect,
      await api.post(`/api/loans/${id}/prepayments`, { month: 24, amount: 500.5, note: '' }),
      'POST another'
    );

    let extras = (await loanDetail(api, expect, id)).prepayments as Json[];
    expect(extras).toEqual([
      expect.objectContaining({ month: 12, amount: 2000, note: 'Bonus' }),
      expect.objectContaining({ month: 24, amount: 500.5 }),
    ]);
    const listed = (await loans(api, expect)).find((l) => l.id === id);
    expect(listed.prepayment_count).toBe(2);
    expectMoney(expect, listed.total_prepaid, 2500.5, 'total prepaid');

    // The page deletes an extra payment by the id the loan's detail gives it.
    const removed = extras[0].id;
    expect(removed).toEqual(expect.any(Number));
    expectOk(
      expect,
      await api.delete(`/api/loans/${id}/prepayments/${removed}`),
      'DELETE the extra payment'
    );
    extras = (await loanDetail(api, expect, id)).prepayments as Json[];
    expect(extras).toEqual([expect.objectContaining({ month: 24, amount: 500.5 })]);
    expect((await api.other.delete(`/api/loans/${id}/prepayments/${extras[0].id}`)).status).toBe(
      404
    );
    // One the loan no longer has is not found. The Worker answered 200 and deleted nothing.
    const again = await api.delete(`/api/loans/${id}/prepayments/${removed}`);
    expect(again.status).toBe(404);
    expect(again.body).toEqual({ error: 'Extra payment not found' });
    expect((await loanDetail(api, expect, id)).prepayments).toEqual(extras);
  }),

  scenario('an extra payment is changed by its id, and keeps it', async (api, expect) => {
    const id = await loan(api, expect);
    for (const month of [12, 24]) {
      expectOk(
        expect,
        await api.post(`/api/loans/${id}/prepayments`, { month, amount: 1000, note: '' }),
        `POST an extra payment for month ${month}`
      );
    }
    const [first, second] = (await loanDetail(api, expect, id)).prepayments as Json[];

    // LoanDetail's updateExtra sends the edited month, amount and note.
    expectOk(
      expect,
      await api.put(`/api/loans/${id}/prepayments/${second.id}`, {
        month: 30,
        amount: 750.25,
        note: ' Bonus ',
      }),
      'PUT the second extra payment'
    );
    const changed = (await loanDetail(api, expect, id)).prepayments as Json[];
    expect(changed).toEqual([
      expect.objectContaining({ id: first.id, month: 12, amount: 1000, note: '' }),
      expect.objectContaining({ id: second.id, month: 30, amount: 750.25, note: 'Bonus' }),
    ]);

    // A change is checked for what it changes, and a refused one changes nothing.
    const refused = await api.put(`/api/loans/${id}/prepayments/${second.id}`, {
      month: 30,
      amount: 0,
      note: '',
    });
    expect(refused.status).toBe(400);
    expect(refused.body).toEqual({
      error: M.amountPositive,
      fields: { amount: M.amountPositive },
    });

    // An id the loan does not have, and the loan seen from another profile, are not found.
    const missing = await api.put(
      `/api/loans/${id}/prepayments/${Math.max(first.id, second.id) + 100}`,
      { month: 6, amount: 10, note: '' }
    );
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({ error: 'Extra payment not found' });
    const foreign = await api.other.put(`/api/loans/${id}/prepayments/${first.id}`, {
      month: 6,
      amount: 10,
      note: '',
    });
    expect(foreign.status).toBe(404);
    expect((await loanDetail(api, expect, id)).prepayments).toEqual(changed);
  }),

  scenario(
    'rate periods are added, changed and removed by their own routes',
    async (api, expect) => {
      const id = await loan(api, expect);
      expectOk(
        expect,
        await api.post(`/api/loans/${id}/rates`, { rate: 6, start_month: 13, end_month: 24 }),
        'POST a rate period'
      );
      let periods = (await loanDetail(api, expect, id)).rate_periods as Json[];
      expect(periods).toEqual([
        expect.objectContaining({ rate: 6, start_month: 13, end_month: 24 }),
      ]);
      expect(periods[0].id).toEqual(expect.any(Number));

      expectOk(
        expect,
        await api.put(`/api/loans/${id}/rates/${periods[0].id}`, {
          rate: 5.5,
          start_month: 13,
          end_month: 36,
        }),
        'PUT the rate period'
      );
      periods = (await loanDetail(api, expect, id)).rate_periods as Json[];
      expect(periods).toEqual([
        expect.objectContaining({ rate: 5.5, start_month: 13, end_month: 36 }),
      ]);

      expectOk(
        expect,
        await api.delete(`/api/loans/${id}/rates/${periods[0].id}`),
        'DELETE the rate period'
      );
      expect((await loanDetail(api, expect, id)).rate_periods).toEqual([]);

      // One the loan no longer has is not found, changed or removed. The Worker answered 200 to
      // both and wrote nothing.
      for (const reply of [
        await api.put(`/api/loans/${id}/rates/${periods[0].id}`, {
          rate: 5,
          start_month: 13,
          end_month: 36,
        }),
        await api.delete(`/api/loans/${id}/rates/${periods[0].id}`),
      ]) {
        expect(reply.status).toBe(404);
        expect(reply.body).toEqual({ error: 'Rate period not found' });
      }
      expect((await loanDetail(api, expect, id)).rate_periods).toEqual([]);
    }
  ),

  scenario('the amortization schedule, and what an extra payment saves', async (api, expect) => {
    const id = await loan(api, expect);
    let plan = await schedule(api, expect, id);
    // 15000 over 60 months at 4.5%.
    expect(plan.schedule).toHaveLength(60);
    expectMoney(expect, plan.schedule[0].payment, 279.65, 'payment');
    expect(plan.summary.totalPayments).toBe(60);
    expect(plan.summary.totalInterest).toBeCloseTo(1778.72, 0);

    expectOk(
      expect,
      await api.post(`/api/loans/${id}/prepayments`, { month: 12, amount: 2000, note: 'Bonus' }),
      'POST an extra payment'
    );
    plan = await schedule(api, expect, id);
    expect(plan.summary.totalPayments).toBe(52);
    expect(plan.summary.monthsSaved).toBe(8);
    expect(plan.summary.interestSaved).toBeCloseTo(1778.72 - 1418.42, 0);
    expect(plan.comparison.withoutPrepayments.totalPayments).toBe(60);

    // The list says where the loan stands today, from the same engine.
    const listed = (await loans(api, expect)).find((l) => l.id === id);
    expect(listed.monthly_payment).toBeGreaterThan(0);
    expect(listed.remaining_balance).toBeLessThan(15000);
  }),

  scenario('a loan is refused in the same words, at the same fields', async (api, expect) => {
    // The Worker answered 500 for a loan without a name, and saved one without a rate at 5 %.
    const { name: _name, interest_rate: _rate, ...bare } = loanForm();
    const refused = await api.post('/api/loans', bare);
    expect(refused.status).toBe(400);
    expect(refused.body).toEqual({
      error: `${M.name} ${M.rate}`,
      fields: { name: M.name, interest_rate: M.rate },
    });

    // A rate period is refused at the field of its row.
    const period = await api.post(
      '/api/loans',
      loanForm({
        rate_periods: [
          { rate: 6, start_month: 13, end_month: 24 },
          { rate: 101, start_month: 61, end_month: 70 },
        ],
      })
    );
    expect(period.status).toBe(400);
    expect(period.body.fields).toEqual({
      'rate_periods.1.rate': M.rateRange,
      'rate_periods.1.start_month': periodStartMessage(60),
      'rate_periods.1.end_month': periodEndMessage(1, 60),
    });
    expect(await loans(api, expect)).toEqual([]);

    // An extra payment says everything that is wrong with it at once.
    const id = await loan(api, expect);
    const extra = await api.post(`/api/loans/${id}/prepayments`, {
      month: 61,
      amount: 10.005,
      note: 7,
    });
    expect(extra.status).toBe(400);
    expect(extra.body).toEqual({
      error: `${M.extraMonth} ${M.extraAmountCents} ${M.note}`,
      fields: { month: M.extraMonth, amount: M.extraAmountCents, note: M.note },
    });
    expect((await loanDetail(api, expect, id)).prepayments).toEqual([]);

    // An edit is checked for what it changes: the loan's own values sent back save.
    expectOk(expect, await api.put(`/api/loans/${id}`, loanForm()), 'PUT the loan unchanged');
    const emptied = await api.put(`/api/loans/${id}`, loanForm({ principal: '' }));
    expect(emptied.status).toBe(400);
    expect(emptied.body).toEqual({ error: M.principal, fields: { principal: M.principal } });
    expectMoney(expect, (await loanDetail(api, expect, id)).principal, 15000);
  }),

  scenario('loans are listed newest first', async (api, expect) => {
    const first = await loan(api, expect, { name: 'First' });
    const second = await loan(api, expect, { name: 'Second' });
    const third = await loan(api, expect, { name: 'Third' });
    expect((await loans(api, expect)).map((l) => l.id)).toEqual([third, second, first]);
  }),

  scenario(
    'a loan keeps the bank terms it is saved with, and its schedule follows them',
    async (api, expect) => {
      // Invented: 100,000 at 3 % over 120 months with 30,000 left for the last installment. Its
      // first payment is years away, so the list's next payment is the first one.
      const id = await loan(api, expect, BANK_LOAN);
      const one = await loanDetail(api, expect, id);
      expect(one).toMatchObject({
        repayment_type: 'annuity_residual',
        interest_method: 'proportional',
        bank_rounding: 1,
        payout_date: '2040-01-08',
        interest_only_months: null,
      });
      expectMoney(expect, one.residual_amount, 30000);

      // round(annuity(70,000, 120)) + round(30,000 x 0.0025): 675.93 + 75.00.
      const listed = (await loans(api, expect)).find((l) => l.id === id);
      expect(listed).toMatchObject({ repayment_type: 'annuity_residual', bank_rounding: 1 });
      expectMoney(expect, listed.monthly_payment, 750.93);

      const plan = await schedule(api, expect, id);
      expect(plan).toEqual(calculateLoan({ ...BANK_LOAN, prepayments: [], rate_periods: [] }));
      expectMoney(expect, plan.schedule[119].payment, 30750.21);
      // 100,000 at 3 % for the 7 days from the payout to the first period.
      expect(plan.interim).toMatchObject({ from: '2040-01-08', to: '2040-01-15', days: 7 });
      expectMoney(expect, plan.interim.amount, 58.33);

      // Another type takes no residual: it goes with the change.
      expectOk(
        expect,
        await api.put(`/api/loans/${id}`, { ...BANK_LOAN, repayment_type: 'annuity' }),
        'PUT a plain annuity'
      );
      expect(await loanDetail(api, expect, id)).toMatchObject({
        repayment_type: 'annuity',
        residual_amount: null,
      });
    }
  ),

  scenario(
    'a loan saved without bank terms has none, and calculates as before',
    async (api, expect) => {
      const id = await loan(api, expect);
      expect(await loanDetail(api, expect, id)).toMatchObject({
        repayment_type: null,
        residual_amount: null,
        interest_method: null,
        bank_rounding: null,
        payout_date: null,
        interest_only_months: null,
      });
      const plan = await schedule(api, expect, id);
      expect(plan.interim).toBeUndefined();
      expect(plan.summary.interimInterest).toBeUndefined();
    }
  ),

  scenario(
    'an extra payment keeps the day it was paid, and owes interest for its days',
    async (api, expect) => {
      const id = await loan(api, expect, {
        ...BANK_LOAN,
        repayment_type: 'annuity',
        payout_date: null,
      });
      // Paid 12 days after payment 2: it goes with payment 2, whatever month is sent.
      const added = await api.post(`/api/loans/${id}/prepayments`, {
        month: 9,
        amount: 5000,
        note: 'bonus',
        paid_on: '2040-03-27',
      });
      expectOk(expect, added, 'POST a dated extra payment');
      const [saved] = (await loanDetail(api, expect, id)).prepayments;
      expect(saved).toMatchObject({ month: 2, note: 'bonus', paid_on: '2040-03-27' });
      expectMoney(expect, saved.amount, 5000);

      // 5,000 at 3 % for 12 days is 5.00, paid with payment 3. Rule 8 then picks 112 payments.
      const plan = await schedule(api, expect, id);
      expectMoney(expect, plan.schedule[2].day_interest, 5);
      expectMoney(expect, plan.schedule[2].payment, 963.87);
      expectMoney(expect, plan.schedule[3].payment, 958.87);
      expect(plan.schedule).toHaveLength(114);

      // A new day moves it to the payment that day comes after.
      expectOk(
        expect,
        await api.put(`/api/loans/${id}/prepayments/${saved.id}`, {
          month: 2,
          amount: 5000,
          note: 'bonus',
          paid_on: '2040-05-02',
        }),
        'PUT a new day'
      );
      expect((await loanDetail(api, expect, id)).prepayments[0]).toMatchObject({
        month: 3,
        paid_on: '2040-05-02',
      });

      // A day outside the loan is refused at the day, in the same words in both runtimes.
      const outside = await api.post(`/api/loans/${id}/prepayments`, {
        amount: 100,
        paid_on: '2050-01-16',
      });
      expect(outside.status).toBe(400);
      expect(outside.body.fields).toEqual({
        paid_on: paidOnRangeMessage('2040-02-15', '2050-01-15'),
      });

      // One without a day is stored without one, as before.
      expectOk(
        expect,
        await api.post(`/api/loans/${id}/prepayments`, { month: 5, amount: 100, note: '' }),
        'POST an extra payment without a day'
      );
      const undated = (await loanDetail(api, expect, id)).prepayments.find(
        (p: Json) => p.month === 5
      );
      expect(undated.paid_on ?? null).toBeNull();
    }
  ),

  scenario(
    'a loan with every bank rule calculates to the cent the engine does',
    async (api, expect) => {
      const { rate_periods: periods, prepayments, ...terms } = BANK_PARITY_LOAN;
      const id = await loan(api, expect, { ...terms, rate_periods: periods });
      for (const extra of prepayments) {
        expectOk(
          expect,
          await api.post(`/api/loans/${id}/prepayments`, extra),
          `POST the extra payment with payment ${extra.month}`
        );
      }
      const plan = await schedule(api, expect, id);
      expect(plan).toEqual(calculateLoan(BANK_PARITY_LOAN));
      expect(plan.schedule).toHaveLength(202);
      expectMoney(expect, plan.schedule[201].payment, 54908.24);
    }
  ),

  scenario(
    'the bank terms are refused in the same words, at the same fields',
    async (api, expect) => {
      const refused = await api.post(
        '/api/loans',
        loanForm({
          repayment_type: 'annuity_residual',
          interest_method: 'daily',
          payout_date: '2026-02-01',
          interest_only_months: 60,
        })
      );
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({
        interest_method: M.interestMethod,
        residual_amount: M.residual,
        payout_date: M.payoutAfterStart,
        interest_only_months: M.interestOnlyTerm,
      });
      expect(await loans(api, expect)).toEqual([]);

      // A smaller loan than its residual is refused at the residual, which the edit leaves alone.
      const id = await loan(api, expect, BANK_LOAN);
      const smaller = await api.put(`/api/loans/${id}`, { principal: 20000 });
      expect(smaller.status).toBe(400);
      expect(smaller.body.fields).toEqual({ residual_amount: M.residualBelow });
      expectMoney(expect, (await loanDetail(api, expect, id)).principal, 100000);
    }
  ),
];

/** A loan's detail as the engine and the cost view read it, as the Loans page builds it. */
function inputOf(detail: Json): LoanInput {
  return {
    principal: detail.principal,
    interest_rate: detail.interest_rate,
    start_date: detail.start_date,
    term_months: detail.term_months,
    rate_periods: detail.rate_periods,
    prepayments: (detail.prepayments as Json[]).map((p) => ({
      id: p.id,
      month: p.month,
      amount: p.amount,
      note: p.note ?? '',
      paid_on: p.paid_on ?? null,
    })),
    ...bankTermsOf(detail),
  };
}

/**
 * A loan's costs as the Costs tab adds them (shared/loanCosts.ts): 240 a year of property
 * insurance that stops with the loan, 180 a year of life insurance to its planned end, 500 of
 * paperwork at the payout and 50 for the extra payment's.
 */
const POLICIES = [
  { name: 'Property', yearly_amount: 240, renewal_date: '2040-01-08', until_loan_end: 1 },
  { name: 'Life', yearly_amount: 180, renewal_date: '2040-03-01', until_loan_end: 0 },
];
const FEES = [
  { date: '2040-01-08', amount: 500, note: 'Paperwork' },
  { date: '2040-03-27', amount: 50, note: 'Extra payment paperwork' },
];

export const loanCostScenarios = [
  scenario(
    "a loan's insurance policies and fees are added, changed and removed",
    async (api, expect) => {
      const id = await loan(api, expect, BANK_LOAN);
      // A policy stops with the loan unless it says otherwise.
      const policy = await added(api, expect, `/api/loans/${id}/insurances`, {
        name: ' Property ',
        yearly_amount: '240',
        renewal_date: '2040-01-08',
      });
      const fee = await added(api, expect, `/api/loans/${id}/fees`, {
        date: '2040-01-08',
        amount: 500,
        note: 'Paperwork',
      });
      let detail = await loanDetail(api, expect, id);
      expect(detail.insurances).toEqual([
        expect.objectContaining({
          id: policy,
          name: 'Property',
          yearly_amount: 240,
          renewal_date: '2040-01-08',
          until_loan_end: 1,
        }),
      ]);
      expect(detail.fees).toEqual([
        expect.objectContaining({ id: fee, date: '2040-01-08', amount: 500, note: 'Paperwork' }),
      ]);

      expectOk(
        expect,
        await api.put(`/api/loans/${id}/insurances/${policy}`, {
          name: 'Property',
          yearly_amount: 260,
          renewal_date: '2040-01-08',
          until_loan_end: false,
        }),
        'PUT the policy'
      );
      expectOk(
        expect,
        await api.put(`/api/loans/${id}/fees/${fee}`, { note: 'Loan paperwork' }),
        'PUT the fee'
      );
      detail = await loanDetail(api, expect, id);
      expect(detail.insurances[0]).toMatchObject({ yearly_amount: 260, until_loan_end: 0 });
      expect(detail.fees[0]).toMatchObject({ amount: 500, note: 'Loan paperwork' });

      // Refused in the same words in both runtimes, at each field, and nothing is stored.
      const badPolicy = await api.post(`/api/loans/${id}/insurances`, {
        name: ' ',
        yearly_amount: 0,
        renewal_date: '2040-02-30',
      });
      expect(badPolicy.status).toBe(400);
      expect(badPolicy.body.fields).toEqual({
        name: C.policyName,
        yearly_amount: C.amountPositive,
        renewal_date: C.dateReal,
      });
      const badFee = await api.post(`/api/loans/${id}/fees`, { amount: 1.234 });
      expect(badFee.status).toBe(400);
      expect(badFee.body.fields).toEqual({ date: C.feeDate, amount: C.feeCents });
      // Another profile cannot reach them.
      expect((await api.other.post(`/api/loans/${id}/fees`, FEES[0])).status).toBe(404);
      expect((await api.other.delete(`/api/loans/${id}/fees/${fee}`)).status).toBe(404);

      expectOk(expect, await api.delete(`/api/loans/${id}/insurances/${policy}`), 'DELETE policy');
      expectOk(expect, await api.delete(`/api/loans/${id}/fees/${fee}`), 'DELETE fee');
      detail = await loanDetail(api, expect, id);
      expect(detail.insurances).toEqual([]);
      expect(detail.fees).toEqual([]);
      expect((await api.delete(`/api/loans/${id}/fees/${fee}`)).status).toBe(404);
    }
  ),

  scenario('what a loan costs comes out the same from either runtime', async (api, expect) => {
    const id = await loan(api, expect, BANK_LOAN);
    expectOk(
      expect,
      await api.post(`/api/loans/${id}/prepayments`, { amount: 5000, paid_on: '2040-03-27' }),
      'POST the extra payment'
    );
    for (const policy of POLICIES) await added(api, expect, `/api/loans/${id}/insurances`, policy);
    for (const fee of FEES) await added(api, expect, `/api/loans/${id}/fees`, fee);

    // The figures of frontend/src/core/__tests__/loanCosts.test.ts, from an independent reference.
    const detail = await loanDetail(api, expect, id);
    const costs = loanCosts(inputOf(detail), detail.insurances, detail.fees);
    expect(costs).toMatchObject({ insurance: 4200, fees: 550, totalPaid: 122681.65 });
    expect(costs.effectiveRate).toBeCloseTo(0.03858728, 7);
    const [saving] = extraPaymentSavings(inputOf(detail), detail.insurances, detail.fees);
    expect(saving).toMatchObject({
      monthsEarlier: 9,
      interestSaved: 2237.56,
      insuranceSaved: 240,
      feesPaid: 50,
      net: 2427.56,
    });
  }),

  scenario('deleting a loan takes its insurance policies and fees with it', async (api, expect) => {
    const id = await loan(api, expect, BANK_LOAN);
    await added(api, expect, `/api/loans/${id}/insurances`, POLICIES[0]);
    await added(api, expect, `/api/loans/${id}/fees`, FEES[0]);
    expectOk(expect, await api.delete(`/api/loans/${id}`), 'DELETE the loan');
    const left = await api.stored(api.profile, { loans: [id] });
    expect(left['loan insurances']).toBe(0);
    expect(left['loan fees']).toBe(0);
  }),
];

/** An invented loan with the bank's terms, as the Loans dialog sends one. */
export const BANK_LOAN = {
  name: 'Flat',
  principal: 100000,
  interest_rate: 3,
  term_months: 120,
  start_date: '2040-02-15',
  rate_periods: [],
  repayment_type: 'annuity_residual',
  residual_amount: 30000,
  interest_method: 'proportional',
  bank_rounding: 1,
  payout_date: '2040-01-08',
  interest_only_months: null,
} as const;
