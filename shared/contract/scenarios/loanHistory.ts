/**
 * A loan's payment history (migration 0070, shared/loanHistory): the proposal, linking a run,
 * taking it back, "Not this loan", and the rule that a transaction pays a loan or a bill, never
 * both. The approved design's test loan (shared/contract/loanHistoryFixture.ts), entered in each of
 * the four ways, on both runtimes with real dates. Invented bank, texts and amounts.
 */
import { BILL_PAYMENT_MESSAGES } from '../../billPayments';
import { addCalendarMonths, addDays } from '../../calendarMonths';
import { LOAN_GONE, LOAN_HISTORY_MESSAGES } from '../../loanHistory/schema';
import { amortizeLoan, roundToCent } from '../../loanSchedule';
import { HOLDER } from '../holderProfile';
import { auditLoan, LOAN_TEXT, monthsOf } from '../loanHistoryFixture';
import { addTransaction, isoDay } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import type { Truth } from '../loanHistoryFixture';
import { account } from './accounts';
import { restoredAsIs } from './backup';
import { billForm } from './bills';
import { loanForm } from './loans';

const today = () => isoDay(new Date());

async function history(api: ContractApi, expect: Expect, loan: number): Promise<Json> {
  const reply = await api.get(`/api/loans/${loan}/history`);
  expectOk(expect, reply, `GET /api/loans/${loan}/history`);
  return reply.body;
}

/** The audit loan's charges in the profile, and what each really was, by its id. */
async function charges(api: ContractApi, expect: Expect) {
  const fixture = auditLoan(today());
  const everyday = await account(api, expect, 'Everyday', 0);
  const savings = await account(api, expect, 'Loan savings', 0);
  const truths = new Map<number, Truth>();
  for (const charge of fixture.charges) {
    const id = await addTransaction(api, expect, {
      description: charge.description,
      amount: charge.amount,
      date: charge.date,
      type: charge.type,
      account_id: everyday,
      ...(charge.type === 'transfer' ? { transfer_account_id: savings } : {}),
    });
    truths.set(id, charge.truth);
  }
  const dueOf = new Map(fixture.due.map((row) => [row.month, row.date]));
  const latest = fixture.due[fixture.due.length - 1]!;
  const seed = [...truths].find(
    ([, truth]) => monthsOf(truth).includes(latest.month) && 'months' in truth
  )![0];
  return { fixture, truths, dueOf, seed, everyday };
}

/** The four ways the person entered the loan, as the Loans form sends them. */
async function loans(api: ContractApi, expect: Expect, fixture: ReturnType<typeof auditLoan>) {
  const ids: Record<string, number> = {};
  for (const [way, input] of Object.entries(fixture.entered)) {
    const { prepayments, ...loan } = input;
    ids[way] = await added(
      api,
      expect,
      '/api/loans',
      loanForm({ ...loan, name: `Car loan, ${way}` })
    );
    for (const extra of prepayments ?? []) {
      expectOk(
        expect,
        await api.post(`/api/loans/${ids[way]}/prepayments`, extra),
        'POST the extra payment'
      );
    }
  }
  return ids as Record<keyof typeof fixture.entered, number>;
}

/** The bank's loan as entered exactly, its extra payment included. */
async function exactLoan(
  api: ContractApi,
  expect: Expect,
  fixture: ReturnType<typeof auditLoan>,
  name = 'Car loan'
): Promise<number> {
  const { prepayments, ...loan } = fixture.entered.exact;
  const id = await added(api, expect, '/api/loans', loanForm({ ...loan, name }));
  for (const extra of prepayments ?? []) {
    expectOk(
      expect,
      await api.post(`/api/loans/${id}/prepayments`, extra),
      'POST the extra payment'
    );
  }
  return id;
}

/** Links the latest installment by hand, as the first payment a person links. */
async function linkLatest(
  api: ContractApi,
  expect: Expect,
  loan: number,
  fixture: ReturnType<typeof auditLoan>,
  seed: number
) {
  const latest = fixture.due[fixture.due.length - 1]!;
  expectOk(
    expect,
    await api.post(`/api/loans/${loan}/payments`, {
      links: [
        {
          transaction_id: seed,
          due_date: latest.date,
          role: 'installment',
          amount: latest.payment,
        },
      ],
    }),
    'POST the first link'
  );
}

/** Whether a link pairs its charge with what the charge really was. */
function right(link: Json, truths: Map<number, Truth>, dueOf: Map<number, string>): boolean {
  const truth = truths.get(link.transaction_id);
  if (!truth) return false;
  if ('other' in truth) return truth.other === link.role;
  return link.role === 'installment' && truth.months.some((m) => dueOf.get(m) === link.due_date);
}

export const loanHistory = [
  scenario(
    "a loan that is gone says so with a code, not like a route that isn't there",
    async (api, expect) => {
      const id = await added(api, expect, '/api/loans', loanForm());
      expectOk(expect, await api.delete(`/api/loans/${id}`), 'DELETE the loan');
      const gone = await api.get(`/api/loans/${id}/history`);
      expect(gone.status).toBe(404);
      expect(gone.body).toEqual({ error: 'Loan not found', code: LOAN_GONE });
    }
  ),

  scenario(
    'a loan finds its older payments whichever way it was entered, and links nothing wrong',
    async (api, expect) => {
      const { fixture, truths, dueOf, seed } = await charges(api, expect);
      const ids = await loans(api, expect, fixture);
      // Three have a bill that names them, with the bank's words, as binding a loan to its payment
      // leaves them; the exact one has its latest installment linked by hand, after the others
      // are read, since a charge linked to one loan is no other loan's.
      for (const way of ['today rate', 'first rate', 'from balance'] as const) {
        await added(
          api,
          expect,
          '/api/bills',
          billForm({
            name: `Car loan, ${way}`,
            dueDate: fixture.due[fixture.due.length - 1]!.date,
            loan_id: ids[way],
            payee_pattern: 'banka primjer kredit test a',
          })
        );
      }
      const check = async (way: keyof typeof ids) => {
        const proposal = await history(api, expect, ids[way]);
        const offered = [...proposal.found, ...proposal.questions.flatMap((q: Json) => q.links)];
        expect(
          proposal.found.filter((l: Json) => !right(l, truths, dueOf)),
          `${way}: nothing found is wrong`
        ).toEqual([]);
        const months = new Set<number>();
        for (const link of [
          ...offered.filter((l: Json) => right(l, truths, dueOf)),
          ...proposal.linked,
        ]) {
          for (const [m, date] of dueOf) if (date === link.due_date) months.add(m);
        }
        expect(
          [...dueOf.keys()].filter((m) => !months.has(m)),
          `${way}: every installment is found or asked about`
        ).toEqual([]);
        expect(proposal.counts.due, `${way}: installments due`).toBe(43);
        return proposal;
      };
      for (const way of ['today rate', 'first rate', 'from balance'] as const) await check(way);
      await linkLatest(api, expect, ids.exact, fixture, seed);
      // Stored extra payments shorten the loan (no mode is kept), so the stored plan has the
      // installment before the extra payment from then on: what the plan has is ticked, the rest asked.
      const exact = await check('exact');
      expect(exact.counts).toMatchObject({ due: 43, linked: 1, not_found: 0 });
      expect(exact.counts.found).toBeGreaterThan(10);
    }
  ),

  scenario(
    'linking a run writes link rows only, and taking it back leaves everything as it was',
    async (api, expect) => {
      const { fixture, seed } = await charges(api, expect);
      const loan = await exactLoan(api, expect, fixture);
      await linkLatest(api, expect, loan, fixture, seed);
      const before = {
        history: await history(api, expect, loan),
        transactions: (await api.get('/api/transactions?limit=500')).body,
        stored: await api.stored(api.profile, { loans: [loan] }),
      };
      const found = before.history.found as Json[];
      expect(found.length).toBeGreaterThan(10);
      const linked = await api.post(`/api/loans/${loan}/payments`, {
        links: found.map((l) => ({ ...l, found_by: 'matcher' })),
      });
      expectOk(expect, linked, 'POST the run');
      expect(linked.body).toMatchObject({ run_id: expect.any(String), linked: found.length });
      const after = await history(api, expect, loan);
      expect(after.counts.linked).toBe(before.history.counts.linked + found.length);
      expect(after.found).toEqual([]);
      // Linking changed no transaction.
      expect((await api.get('/api/transactions?limit=500')).body).toEqual(before.transactions);

      // The same charge again, for this loan or another, is refused.
      const again = await api.post(`/api/loans/${loan}/payments`, { links: [found[0]] });
      expect(again.status).toBe(409);
      const other = await added(api, expect, '/api/loans', loanForm({ name: 'Second loan' }));
      expect((await api.post(`/api/loans/${other}/payments`, { links: [found[0]] })).status).toBe(
        409
      );

      const back = await api.delete(`/api/loans/${loan}/payments/runs/${linked.body.run_id}`);
      expectOk(expect, back, 'DELETE the run');
      expect(back.body).toMatchObject({ removed: found.length });
      expect(await history(api, expect, loan)).toEqual(before.history);
      expect((await api.get('/api/transactions?limit=500')).body).toEqual(before.transactions);
      expect(await api.stored(api.profile, { loans: [loan] })).toEqual({
        ...before.stored,
        loans: before.stored.loans + 1,
      });
      expect(
        (await api.delete(`/api/loans/${loan}/payments/runs/${linked.body.run_id}`)).status
      ).toBe(404);
    }
  ),

  scenario(
    '"Not this loan" is not offered again, and a charge pays a loan or a bill, never both',
    async (api, expect) => {
      const { fixture, seed } = await charges(api, expect);
      const loan = await exactLoan(api, expect, fixture);
      await linkLatest(api, expect, loan, fixture, seed);
      const proposal = await history(api, expect, loan);
      const doubt = proposal.found[0].transaction_id as number;
      expectOk(
        expect,
        await api.post(`/api/loans/${loan}/not-this-loan`, { transaction_ids: [doubt] }),
        'POST not-this-loan'
      );
      const offered = (p: Json) =>
        [...p.found, ...p.questions.flatMap((q: Json) => q.links)].map(
          (l: Json) => l.transaction_id
        );
      expect(offered(await history(api, expect, loan))).not.toContain(doubt);
      // The proposal cannot bring it back; only the person, by taking the answer back or by
      // picking the charge themselves.
      expect(
        (
          await api.post(`/api/loans/${loan}/payments`, {
            links: [{ ...proposal.found[0], found_by: 'matcher' }],
          })
        ).status
      ).toBe(409);
      expect((await api.stored(api.profile, { loans: [loan] }))['loan match decisions']).toBe(1);
      const undone = await api.delete(`/api/loans/${loan}/not-this-loan`, {
        transaction_ids: [doubt],
      });
      expectOk(expect, undone, 'DELETE not-this-loan');
      expect(undone.body).toMatchObject({ removed: 1 });
      expect(offered(await history(api, expect, loan))).toContain(doubt);
      expectOk(
        expect,
        await api.post(`/api/loans/${loan}/not-this-loan`, { transaction_ids: [doubt] }),
        'POST not-this-loan again'
      );
      const picked = await api.post(`/api/loans/${loan}/payments`, {
        links: [{ ...proposal.found[0], found_by: 'person' }],
      });
      expectOk(expect, picked, 'POST the charge picked by hand');
      expect((await api.stored(api.profile, { loans: [loan] }))['loan match decisions']).toBe(0);
      expectOk(
        expect,
        await api.delete(`/api/loans/${loan}/payments/runs/${picked.body.run_id}`),
        'DELETE the picked run'
      );

      // "Not this loan" on a linked charge takes its link back.
      const unlinked = await api.post(`/api/loans/${loan}/not-this-loan`, { transaction_id: seed });
      expectOk(expect, unlinked, 'POST not-this-loan on a linked charge');
      expect(unlinked.body).toMatchObject({ unlinked: 1 });

      // A charge linked to a loan pays no bill: Mark paid refuses it, and the reverse is refused too.
      const next = proposal.found[1] as Json;
      expectOk(
        expect,
        await api.post(`/api/loans/${loan}/payments`, { links: [next] }),
        'POST a link'
      );
      const bill = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Car loan bill', amount: next.amount, dueDate: next.charge.date })
      );
      const marked = await api.post(`/api/bills/${bill}/mark-paid`, {
        transactionId: next.transaction_id,
      });
      expect(marked.status, JSON.stringify(marked.body)).toBe(409);
      expect(marked.body.error).toBe(BILL_PAYMENT_MESSAGES.chargeTakenByLoan);
      const billed = proposal.found[2] as Json;
      const paid = await api.post(`/api/bills/${bill}/mark-paid`, {
        transactionId: billed.transaction_id,
      });
      expectOk(expect, paid, 'POST mark-paid with a charge');
      const refused = await api.post(`/api/loans/${loan}/payments`, { links: [billed] });
      expect(refused.status).toBe(409);
      expect(refused.body.error).toBe(LOAN_HISTORY_MESSAGES.chargeTakenByBill);
      // Another profile's transaction is not this loan's.
      const theirs = await addTransaction(api.other, expect, {
        description: LOAN_TEXT,
        amount: 311.51,
        date: today(),
      });
      expect(
        (
          await api.post(`/api/loans/${loan}/payments`, {
            links: [{ ...next, transaction_id: theirs }],
          })
        ).status
      ).toBe(404);
    }
  ),

  // The subscription scan offered a loan's installments as a new regular payment when the loan has no
  // bill of its own: only the charges that pay a bill were known to it.
  scenario(
    "a loan's charges are listed with the ones that pay a bill, once each, by the loan's name",
    async (api, expect) => {
      const { fixture, seed } = await charges(api, expect);
      const loan = await exactLoan(api, expect, fixture);
      const listed = async (profile: ContractApi) => {
        const reply = await profile.get('/api/bills/linked-transactions');
        expectOk(expect, reply, 'GET /api/bills/linked-transactions');
        return reply.body;
      };
      expect(await listed(api)).toEqual({ links: [], loans: [] });
      await linkLatest(api, expect, loan, fixture, seed);
      expect(await listed(api)).toEqual({
        links: [],
        loans: [{ loan_id: loan, name: 'Car loan', transaction_id: seed }],
      });

      // One payment for two months is two links and one charge.
      const proposal = await history(api, expect, loan);
      const double = proposal.questions.find((q: Json) => q.kind === 'double')!;
      const both = double.links[0].transaction_id as number;
      const run = await api.post(`/api/loans/${loan}/payments`, { links: double.links });
      expectOk(expect, run, 'POST one payment for two months');
      const { loans } = await listed(api);
      expect(loans.map((row: Json) => row.transaction_id).sort()).toEqual([seed, both].sort());

      // Taken back, it is nobody's again; and none of it is another profile's.
      expectOk(
        expect,
        await api.delete(`/api/loans/${loan}/payments/runs/${run.body.run_id}`),
        'DELETE the run'
      );
      expect((await listed(api)).loans).toHaveLength(1);
      expect(await listed(api.other)).toEqual({ links: [], loans: [] });
    }
  ),

  scenario(
    "one month's links go back together: both parts, both months of one payment for two, all or none",
    async (api, expect) => {
      const { fixture, seed } = await charges(api, expect);
      const loan = await exactLoan(api, expect, fixture);
      await linkLatest(api, expect, loan, fixture, seed);
      const proposal = await history(api, expect, loan);
      const split = proposal.questions.find((q: Json) => q.kind === 'split')!;
      const double = proposal.questions.find((q: Json) => q.kind === 'double')!;
      for (const q of [split, double]) {
        expectOk(
          expect,
          await api.post(`/api/loans/${loan}/payments`, { links: q.links }),
          `POST the ${String(q.kind)}`
        );
      }
      const linked = (await history(api, expect, loan)).linked as Json[];
      const rowsOf = (q: Json) =>
        linked.filter(
          (l) =>
            l.source === 'loan' && q.links.some((p: Json) => p.transaction_id === l.transaction_id)
        );
      expect(rowsOf(split)).toHaveLength(2);
      expect(rowsOf(double)).toHaveLength(2);

      // One id that is not the loan's (another loan's, or gone) leaves every row as it was.
      const other = await added(api, expect, '/api/loans', loanForm({ name: 'Second loan' }));
      const theirs = await api.post(`/api/loans/${other}/payments`, {
        // A due date of its plan (loanForm starts it on 15 January 2026), whatever the day is now.
        links: [
          { transaction_id: null, due_date: '2026-03-15', role: 'installment', amount: 150.4 },
        ],
      });
      expectOk(expect, theirs, 'POST paid another way on the second loan');
      const theirId = ((await history(api, expect, other)).linked as Json[])[0]!.id as number;
      const ids = rowsOf(split).map((l) => l.id as number);
      for (const extra of [theirId, 987654]) {
        const refused = await api.delete(`/api/loans/${loan}/payments`, {
          payment_ids: [...ids, extra],
        });
        expect(refused.status).toBe(404);
        expect(refused.body.error).toBe(LOAN_HISTORY_MESSAGES.runMissing);
      }
      expect((await history(api, expect, loan)).counts.linked).toBe(1 + 1 + 2);
      expect((await api.delete(`/api/loans/${loan}/payments`, { payment_ids: [] })).status).toBe(
        400
      );

      const back = await api.delete(`/api/loans/${loan}/payments`, { payment_ids: ids });
      expectOk(expect, back, 'DELETE the split month');
      expect(back.body).toMatchObject({ removed: 2 });
      const twice = await api.delete(`/api/loans/${loan}/payments`, {
        payment_ids: rowsOf(double).map((l) => l.id as number),
      });
      expectOk(expect, twice, 'DELETE both months of the double');
      expect(twice.body).toMatchObject({ removed: 2 });
      const after = await history(api, expect, loan);
      expect(after.counts.linked).toBe(1);
      expect(after.questions.map((q: Json) => q.key)).toEqual(
        expect.arrayContaining([split.key, double.key])
      );
      expect((await history(api, expect, other)).counts.linked).toBe(1);
    }
  ),

  scenario("the bill matcher leaves a loan's charge alone", async (api, expect) => {
    const day = today();
    const charge = await addTransaction(api, expect, {
      description: LOAN_TEXT,
      amount: 311.51,
      date: day,
    });
    const loan = await added(
      api,
      expect,
      '/api/loans',
      loanForm({ name: 'Car loan', start_date: day })
    );
    expectOk(
      expect,
      await api.post(`/api/loans/${loan}/payments`, {
        links: [{ transaction_id: charge, due_date: day, role: 'installment', amount: 311.51 }],
      }),
      'POST the link'
    );
    // A bill whose words and amount fit the charge, due today: the matcher would link it.
    const bill = await added(
      api,
      expect,
      '/api/bills',
      billForm({
        name: 'Car loan',
        amount: 311.51,
        dueDate: day,
        payee_pattern: 'banka primjer kredit test a',
      })
    );
    // And a bill it does link in the same run: one charge a loan holds stops no other link.
    const water = await added(
      api,
      expect,
      '/api/bills',
      billForm({ name: 'Water', amount: 40.25, dueDate: day, payee_pattern: 'river water works' })
    );
    const bottled = await addTransaction(api, expect, {
      description: 'RIVER WATER WORKS',
      amount: 40.25,
      date: day,
    });
    expectOk(expect, await api.get('/api/bills'), 'GET /api/bills');
    const payments = await api.get(`/api/bills/${bill}/payments`);
    expectOk(expect, payments, 'GET the payments');
    expect(payments.body.payments).toEqual([]);
    const watered = await api.get(`/api/bills/${water}/payments`);
    expectOk(expect, watered, 'GET the payments');
    expect(watered.body.payments).toEqual([expect.objectContaining({ transaction_id: bottled })]);
    expect((await api.stored(api.profile))['bill payments']).toBe(1);
  }),

  scenario(
    '"Not this loan" for all the review offers leaves nothing to ask, and one can be linked by hand',
    async (api, expect) => {
      const { fixture, seed } = await charges(api, expect);
      const loan = await exactLoan(api, expect, fixture);
      await linkLatest(api, expect, loan, fixture, seed);
      const before = await history(api, expect, loan);
      const links = [...before.found, ...before.questions.flatMap((q: Json) => q.links)] as Json[];
      const ids = [...new Set(links.map((link) => link.transaction_id as number))];
      expect(before.questions.length).toBeGreaterThan(1);
      expect(before.found.length).toBeGreaterThan(1);
      expectOk(
        expect,
        await api.post(`/api/loans/${loan}/not-this-loan`, { transaction_ids: ids }),
        'POST not-this-loan for all of them'
      );
      // Nothing else takes their place.
      const after = await history(api, expect, loan);
      expect(after.counts).toMatchObject({ linked: 1, found: 0, asked: 0 });
      expect(after.not_found).toHaveLength(after.counts.due - 1);

      const one = before.found[0] as Json;
      const picked = await api.post(`/api/loans/${loan}/payments`, {
        links: [{ ...one, found_by: 'person' }],
      });
      expectOk(expect, picked, 'POST one of them picked by hand');
      expect((await history(api, expect, loan)).counts).toMatchObject({ linked: 2, asked: 0 });
      expectOk(
        expect,
        await api.delete(`/api/loans/${loan}/payments/runs/${picked.body.run_id}`),
        'DELETE the picked run'
      );

      expectOk(
        expect,
        await api.delete(`/api/loans/${loan}/not-this-loan`, { transaction_ids: ids }),
        'DELETE not-this-loan for all of them'
      );
      expect((await history(api, expect, loan)).counts).toEqual(before.counts);
    }
  ),
  scenario(
    "a loan's history names the plan's next installment, and none once the plan has ended",
    async (api, expect) => {
      const start = addCalendarMonths(today(), -2);
      const add = async (term_months: number) => {
        const form = {
          name: `Plan of ${term_months}`,
          principal: 1200,
          interest_rate: 0,
          term_months,
        };
        const loan = await added(
          api,
          expect,
          '/api/loans',
          loanForm({ ...form, start_date: start })
        );
        const { due, next } = await history(api, expect, loan);
        return { due: due.length, next };
      };
      expect(await add(4)).toEqual({
        due: 3,
        next: {
          due_date: amortizeLoan({
            principal: 1200,
            interest_rate: 0,
            term_months: 4,
            start_date: start,
          }).rows[3]!.date,
          expected: 300,
        },
      });
      expect(await add(3)).toEqual({ due: 3, next: null });
    }
  ),
  scenario(
    "a loan learns no payee from the account holder's name, which a sheet writes on every row",
    async (api, expect) => {
      const now = today();
      const start = addCalendarMonths(now, -10);
      const form = { principal: 96000, interest_rate: 3.1, term_months: 240, start_date: start };
      const loan = await added(api, expect, '/api/loans', loanForm({ ...form, name: 'Flat' }));
      // A bill that learned the name before the rows said whose it is.
      const bill = { name: 'Flat loan', dueDate: now, loan_id: loan, payee_pattern: 'ana primjer' };
      await added(api, expect, '/api/bills', billForm(bill));
      const everyday = await account(api, expect, 'Everyday', 0);
      const add = (date: string, description: string, amount: number, type = 'expense') =>
        addTransaction(api, expect, {
          account_id: everyday,
          beneficiary: HOLDER,
          description,
          amount,
          date,
          type,
        });
      const due = amortizeLoan(form).rows.filter((row) => row.date <= now);
      const links: Json[] = [];
      const things = ['Market', 'Bakery', 'Cinema', 'Books', 'Petrol', 'Pharmacy', 'Parking'];
      for (const row of due) {
        // One payment in three says nothing but the name.
        const text = row.month % 3 === 0 ? '' : 'Flat credit';
        const amount = roundToCent(row.payment);
        links.push({
          transaction_id: await add(row.date, text, amount),
          due_date: row.date,
          role: 'installment',
          amount,
        });
        for (let i = 0; i < 4; i++) {
          const day = addDays(row.date, -3 - i * 6);
          await add(day, things[(row.month + i) % things.length]!, 12 + row.month * 3 + i);
        }
        await add(addDays(row.date, -9), 'Salary', 2000, 'income');
      }
      // One of the loan's own fees, in the payments' words.
      const fee = await add(addDays(due[3]!.date, 4), 'Flat credit reminder', 24);
      const offered = (proposal: Json) =>
        [...proposal.found, ...proposal.questions.flatMap((q: Json) => q.links)].map(
          (link: Json) => link.transaction_id
        );
      const own = links.map((link) => link.transaction_id);
      const before = await history(api, expect, loan);
      expect(before.counts.due).toBe(due.length);
      expect(offered(before).filter((id) => !own.includes(id))).toEqual([]);
      expectOk(
        expect,
        await api.post(`/api/loans/${loan}/payments`, { links }),
        'POST every payment'
      );
      const after = await history(api, expect, loan);
      expect(after.counts).toMatchObject({ due: due.length, linked: due.length });
      expect(offered(after)).toEqual([fee]);
      expect(after.questions[0].links[0].role).toBe('fee');
    }
  ),
  scenario(
    "a loan's history comes back from a backup, and goes with its loan and its transactions",
    async (api, expect) => {
      const { fixture, seed } = await charges(api, expect);
      const loan = await exactLoan(api, expect, fixture);
      await linkLatest(api, expect, loan, fixture, seed);
      const proposal = await history(api, expect, loan);
      expectOk(
        expect,
        await api.post(`/api/loans/${loan}/payments`, { links: proposal.found }),
        'POST the run'
      );
      expectOk(
        expect,
        await api.post(`/api/loans/${loan}/payments`, {
          links: [
            {
              transaction_id: null,
              due_date: fixture.due[19]!.date,
              role: 'installment',
              amount: 317.78,
            },
          ],
        }),
        'POST paid another way'
      );
      const kept = await history(api, expect, loan);
      // Each run says when it was linked, and each charge its category, for the review to show.
      const runs = kept.linked.filter((l: Json) => l.source === 'loan');
      expect(runs.length).toBeGreaterThan(0);
      expect(runs.every((l: Json) => typeof l.created_at === 'string' && l.created_at !== '')).toBe(
        true
      );
      expect(
        kept.linked
          .filter((l: Json) => l.charge !== null)
          .every((l: Json) => 'category_id' in l.charge)
      ).toBe(true);

      const restored = await restoredAsIs(api, expect);
      const list = (await restored.get('/api/loans')).body as Json[];
      const again = list.find((l) => l.name === 'Car loan')!;
      const back = await history(restored, expect, again.id);
      expect(back.counts).toEqual(kept.counts);
      expect(
        back.linked.map((l: Json) => [l.due_date, l.role, l.amount, l.transaction_id === null])
      ).toEqual(
        kept.linked.map((l: Json) => [l.due_date, l.role, l.amount, l.transaction_id === null])
      );

      // A deleted transaction takes its link; a deleted loan takes the rest.
      const gone = back.linked.find((l: Json) => l.transaction_id !== null)!;
      expectOk(
        expect,
        await restored.delete(`/api/transactions/${gone.transaction_id}`),
        'DELETE a linked charge'
      );
      expect((await history(restored, expect, again.id)).counts.linked).toBe(
        kept.counts.linked - 1
      );
      expectOk(expect, await restored.delete(`/api/loans/${again.id}`), 'DELETE the loan');
      expect(
        (await restored.stored(restored.profile, { loans: [again.id] }))['loan payments']
      ).toBe(0);
    }
  ),
  scenario(
    'a backup that marks one month of a loan as paid another way twice is refused whole',
    async (api, expect) => {
      const fixture = auditLoan(today());
      const loan = await exactLoan(api, expect, fixture);
      const month = fixture.due[3]!;
      expectOk(
        expect,
        await api.post(`/api/loans/${loan}/payments`, {
          links: [{ transaction_id: null, due_date: month.date, role: 'installment', amount: 300 }],
        }),
        'POST paid another way'
      );
      const file = (await api.unscoped.get('/api/export')).body;
      const twice = structuredClone(file);
      const row = twice.loanPayments.find((r: Json) => r.loan_id === loan)!;
      twice.loanPayments.push({ ...row, id: Number(row.id) + 1000, run_id: 'another-run' });
      // Refused before anything is replaced, naming the row, as the other unique keys are.
      // (The Worker answers 422, local-first 500, as for every file its check refuses.)
      const refused = await api.unscoped.post('/api/import', twice);
      if (api.runtime === 'worker') {
        expect(refused.status).toBe(422);
        expect(
          /^loanPayments\[\d+\] marks \d{4}-\d{2}-\d{2} of loan \d+ as paid another way twice$/.test(
            String(refused.body?.error)
          ),
          String(refused.body?.error)
        ).toBe(true);
      } else {
        expect(refused.status).toBeGreaterThanOrEqual(400);
      }
      const kept = await history(api, expect, loan);
      expect(kept.linked.filter((l: Json) => l.transaction_id === null)).toHaveLength(1);
      expect((await api.stored(api.profile))['loan payments']).toBe(1);
    }
  ),
];
