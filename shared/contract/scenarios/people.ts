import {
  addCategory,
  addTransaction,
  balanceOf,
  expectMoney,
  listTransactions,
  rowsOf,
} from '../helpers';
import { countedInTotals, isLoanCategory } from '../../dataScope';
import { flowsOf } from '../../guidance/flows';
import { FORGIVE_MESSAGES } from '../../peopleForgive';
import { TRANSACTION_MESSAGES } from '../../transactionSchema';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';
import { profileList } from './profiles';

/** Create a loan category (`holds_loans = 1`, `exclude_from_totals = 1`) and return its id. */
async function addLoanCategory(
  api: ContractApi,
  expect: Expect,
  name: string,
  type: 'expense' | 'income'
): Promise<number> {
  return added(api, expect, '/api/categories', {
    name,
    type,
    color: type === 'expense' ? '#f59e0b' : '#10b981',
    icon: 'arrow-left-right',
    holds_loans: true,
    exclude_from_totals: true,
  });
}

/** Create a person and return their id. */
async function addPerson(
  api: ContractApi,
  expect: Expect,
  name: string,
  extra: Record<string, unknown> = {}
): Promise<number> {
  const reply = await api.post('/api/people', { name, ...extra });
  expectOk(expect, reply, `POST /api/people (${name})`);
  expect(reply.status).toBe(201);
  return reply.body.id as number;
}

/**
 * Ana borrowed 100 on 1 May 2026 and paid 60 back the next day, so she owes you 40. The profile
 * has a Gifts spending category to forgive the rest into.
 */
async function anaOwesForty(api: ContractApi, expect: Expect) {
  const acc = await account(api, expect, 'Checking', 500);
  const loanOut = await addLoanCategory(api, expect, 'Lent out', 'expense');
  const loanIn = await addLoanCategory(api, expect, 'Paid back', 'income');
  const gifts = await addCategory(api, expect, 'Gifts', 'expense');
  const ana = await addPerson(api, expect, 'Ana');
  const lent = await addTransaction(api, expect, {
    type: 'expense',
    description: 'Concert tickets for Ana',
    amount: 100,
    currency: 'EUR',
    date: '2026-05-01',
    account_id: acc,
    category_id: loanOut,
    person_id: ana,
    loan_role: 'lent',
  });
  const repaid = await addTransaction(api, expect, {
    type: 'income',
    description: 'Ana paid back',
    amount: 60,
    currency: 'EUR',
    date: '2026-05-02',
    account_id: acc,
    category_id: loanIn,
    person_id: ana,
    loan_role: 'repaid',
  });
  return { acc, loanOut, loanIn, gifts, ana, lent, repaid };
}

/** POST /api/people/:id/forgive that must work: answers the body (201). */
async function forgive(
  api: ContractApi,
  expect: Expect,
  personId: number,
  body: Record<string, unknown>
): Promise<Json> {
  const reply = await api.post(`/api/people/${personId}/forgive`, body);
  expectOk(expect, reply, 'POST /api/people/:id/forgive');
  expect(reply.status).toBe(201);
  return reply.body;
}

/** POST /api/people/:id/forgive that must be refused at `field` with `message`. */
async function forgiveRefused(
  api: ContractApi,
  expect: Expect,
  personId: number,
  body: Record<string, unknown>,
  field: string,
  message: string
): Promise<void> {
  const reply = await api.post(`/api/people/${personId}/forgive`, body);
  expect(reply.status, JSON.stringify(reply.body)).toBe(400);
  expect(reply.body.fields?.[field]).toBe(message);
}

/** The month's spending in one category on the Dashboard for May 2026 (0 when it has none). */
async function mayCategorySpending(
  api: ContractApi,
  expect: Expect,
  name: string
): Promise<number> {
  const dash = await api.get('/api/dashboard?year=2026&month=5');
  expectOk(expect, dash, 'GET /api/dashboard');
  const entry = ((dash.body.expenseByCategory ?? []) as Json[]).find(
    (c) => c.category_name === name
  );
  return Number(entry?.total ?? 0);
}

/**
 * All 11 People Ledger ("Who owes whom") contract scenarios from the design spec,
 * executed identically against both Cloudflare Worker D1 and local-first IndexedDB.
 */
export const people = [
  // Scenario 1: Lent 100, repaid 60, repaid 40: open 40, then settled. A further 10 in,
  // marked repaid, reads You owe Ana 10.00 (-10) and carries the role-disagreement flag.
  scenario(
    'lent 100, repaid 60, repaid 40 reaches settled; an extra 10 in marked repaid flags without rewriting',
    async (api, expect) => {
      const acc = await account(api, expect, 'Checking', 500);
      const loanOut = await addLoanCategory(api, expect, 'Borrowed Out', 'expense');
      const loanIn = await addLoanCategory(api, expect, 'Borrowed In', 'income');
      const ana = await addPerson(api, expect, 'Ana');

      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Concert tickets',
        amount: 100,
        currency: 'EUR',
        date: '2026-05-01',
        account_id: acc,
        category_id: loanOut,
        person_id: ana,
        loan_role: 'lent',
      });
      await addTransaction(api, expect, {
        type: 'income',
        description: 'First repayment',
        amount: 60,
        currency: 'EUR',
        date: '2026-05-02',
        account_id: acc,
        category_id: loanIn,
        person_id: ana,
        loan_role: 'repaid',
      });

      const mid = await api.get(`/api/people/${ana}/rows`);
      expectOk(expect, mid, 'GET /api/people/:id/rows (mid)');
      expect(mid.body.balances).toEqual([expect.objectContaining({ currency: 'EUR', open: 40 })]);
      expect(mid.body.flag_count).toBe(0);

      await addTransaction(api, expect, {
        type: 'income',
        description: 'Second repayment',
        amount: 40,
        currency: 'EUR',
        date: '2026-05-02',
        account_id: acc,
        category_id: loanIn,
        person_id: ana,
        loan_role: 'repaid',
      });

      const settled = await api.get(`/api/people/${ana}/rows`);
      expectOk(expect, settled, 'GET /api/people/:id/rows (settled)');
      expect(settled.body.balances).toEqual([]);
      expect(settled.body.flag_count).toBe(0);

      await addTransaction(api, expect, {
        type: 'income',
        description: 'Extra 10 marked repaid',
        amount: 10,
        currency: 'EUR',
        date: '2026-05-03',
        account_id: acc,
        category_id: loanIn,
        person_id: ana,
        loan_role: 'repaid',
      });

      const after = await api.get(`/api/people/${ana}/rows`);
      expectOk(expect, after, 'GET /api/people/:id/rows (after extra 10)');
      expect(after.body.balances).toEqual([
        expect.objectContaining({ currency: 'EUR', open: -10 }),
      ]);
      expect(after.body.flag_count).toBe(1);
      const lastRow = after.body.rows[after.body.rows.length - 1];
      expect(lastRow.loan_role).toBe('repaid');
      expect(lastRow.open_after).toBe(-10);
      expect(String(lastRow.flag)).toContain('nothing was open with Ana');
    }
  ),

  // Scenario 2: Two currencies give two separate figures (never converted).
  scenario(
    'two currencies with the same person give two separate open figures',
    async (api, expect) => {
      const acc = await account(api, expect, 'Wallet', 1000);
      const loanOut = await addLoanCategory(api, expect, 'Loans Out', 'expense');
      const loanIn = await addLoanCategory(api, expect, 'Loans In', 'income');
      const ben = await addPerson(api, expect, 'Ben');

      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Trip hotel EUR',
        amount: 120,
        currency: 'EUR',
        date: '2026-05-01',
        account_id: acc,
        category_id: loanOut,
        person_id: ben,
        loan_role: 'lent',
      });
      await addTransaction(api, expect, {
        type: 'income',
        description: 'Cash borrowed USD',
        amount: 50,
        currency: 'USD',
        date: '2026-05-02',
        account_id: acc,
        category_id: loanIn,
        person_id: ben,
        loan_role: 'borrowed',
      });

      const list = await api.get('/api/people');
      expectOk(expect, list, 'GET /api/people');
      const entry = (list.body.people as Json[]).find((p) => p.id === ben);
      expect(entry).toBeDefined();
      expect(entry.balances).toHaveLength(2);
      expect(entry.balances).toContainEqual(
        expect.objectContaining({ currency: 'EUR', open: 120 })
      );
      expect(entry.balances).toContainEqual(
        expect.objectContaining({ currency: 'USD', open: -50 })
      );
    }
  ),

  // Scenario 3: Two loan rows on two own accounts link as a transfer and change no one's line.
  scenario(
    'two loan rows on two own accounts link as a transfer and change no one in Who owes whom',
    async (api, expect) => {
      await account(api, expect, 'Checking', 500);
      await account(api, expect, 'Savings', 200);

      const res = await api.post('/api/import/execute', {
        rows: [
          ['2026-05-05', 'Move to savings', '-80.00', 'Borrowed', 'Checking', 'Expense', 'Ana', ''],
          ['2026-05-05', 'From checking', '80.00', 'Borrowed', 'Savings', 'Income', '', 'Ana'],
        ],
        mapping: {
          date: 0,
          description: 1,
          amount: 2,
          category: 3,
          means_of_payment: 4,
          type: 5,
          beneficiary: 6,
          payor: 7,
        },
        categoryTypes: {
          Checking: 'account',
          Savings: 'account',
          Borrowed: 'loan',
        },
        pickedCategoryTypes: ['Borrowed'],
        defaultCurrency: 'EUR',
      });
      expectOk(expect, res, 'POST /api/import/execute (two loan rows on own accounts)');
      expect(res.body.imported).toBe(1);

      const txs = await listTransactions(api, expect);
      expect(txs).toHaveLength(1);
      expect(txs[0].type).toBe('transfer');
      expect(txs[0].person_id ?? null).toBeNull();
      expect(txs[0].loan_role ?? null).toBeNull();

      const summary = await api.get('/api/people');
      expectOk(expect, summary, 'GET /api/people');
      expect(summary.body.people).toEqual([]);
      expect(summary.body.unnamed.count).toBe(0);
    }
  ),

  // Scenario 4: Import with names in Payor/Beneficiary makes each person once regardless of case;
  // blank names land under "Not named yet"; reimporting adds 0 rows and 0 people.
  scenario(
    'import creates each person once case-insensitively, routes blank names to Not named yet, and reimport adds 0',
    async (api, expect) => {
      await account(api, expect, 'Checking', 1000);

      const payload = {
        rows: [
          ['2026-05-01', 'Dinner split', '-50.00', 'Borrowed', 'Checking', 'Expense', 'Ana', ''],
          [
            '2026-05-03',
            'Dinner payback',
            '20.00',
            'Borrowed',
            'Checking',
            'Income',
            '',
            '  ANA  ',
          ],
          ['2026-05-04', 'Cash loan', '-30.00', 'Borrowed', 'Checking', 'Expense', '', ''],
        ],
        mapping: {
          date: 0,
          description: 1,
          amount: 2,
          category: 3,
          means_of_payment: 4,
          type: 5,
          beneficiary: 6,
          payor: 7,
        },
        categoryTypes: {
          Checking: 'account',
          Borrowed: 'loan',
        },
        pickedCategoryTypes: ['Borrowed'],
        defaultCurrency: 'EUR',
      };

      const first = await api.post('/api/import/execute', payload);
      expectOk(expect, first, 'POST /api/import/execute (first)');
      expect(first.body.imported).toBe(3);

      const summary = await api.get('/api/people');
      expectOk(expect, summary, 'GET /api/people after first import');
      expect(summary.body.people).toHaveLength(1);
      expect(summary.body.people[0].name).toBe('Ana');
      expect(summary.body.people[0].balances).toEqual([
        expect.objectContaining({ currency: 'EUR', open: 30 }),
      ]);
      expect(summary.body.unnamed.count).toBe(1);

      const unnamed = await api.get('/api/people/unnamed/rows');
      expectOk(expect, unnamed, 'GET /api/people/unnamed/rows');
      expect(unnamed.body.count).toBe(1);
      expect(unnamed.body.rows[0].description).toBe('Cash loan');

      // Reimporting the same file adds 0 rows and 0 people.
      const second = await api.post('/api/import/execute', payload);
      expectOk(expect, second, 'POST /api/import/execute (second)');
      expect(second.body.imported).toBe(0);

      const summaryAfter = await api.get('/api/people');
      expectOk(expect, summaryAfter, 'GET /api/people after second import');
      expect(summaryAfter.body.people).toHaveLength(1);
      expect(summaryAfter.body.unnamed.count).toBe(1);
    }
  ),

  // Scenario 5: Deleting a person with rows answers 409; merging moves rows & adds open amounts;
  // editing and deleting an unused person work cleanly.
  scenario(
    'deleting a person with rows returns 409; merging combines balances and removes the source',
    async (api, expect) => {
      const acc = await account(api, expect, 'Checking', 1000);
      const loanOut = await addLoanCategory(api, expect, 'Loans Out', 'expense');
      const ana = await addPerson(api, expect, 'Ana', { note: 'Flatmate' });
      const anaK = await addPerson(api, expect, 'Ana K', { note: 'From bank import' });
      const unused = await addPerson(api, expect, 'Temporary Person');

      // Edit unused person and delete them cleanly (0 rows).
      const edited = await api.put(`/api/people/${unused}`, {
        name: 'Unused Contact',
        note: 'No rows',
      });
      expectOk(expect, edited, 'PUT /api/people/:id');
      expect(edited.body.person.name).toBe('Unused Contact');
      expectOk(expect, await api.delete(`/api/people/${unused}`), 'DELETE unused person');

      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Rent share',
        amount: 40,
        currency: 'EUR',
        date: '2026-05-01',
        account_id: acc,
        category_id: loanOut,
        person_id: ana,
        loan_role: 'lent',
      });
      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Utilities share',
        amount: 25,
        currency: 'EUR',
        date: '2026-05-02',
        account_id: acc,
        category_id: loanOut,
        person_id: anaK,
        loan_role: 'lent',
      });

      // Deleting a person with rows is refused with 409.
      const refusedDelete = await api.delete(`/api/people/${anaK}`);
      expect(refusedDelete.status).toBe(409);

      // Merge Ana K into Ana.
      const merged = await api.post(`/api/people/${anaK}/merge`, { into_person_id: ana });
      expectOk(expect, merged, 'POST /api/people/:id/merge');
      expect(merged.body.merged_rows).toBe(1);
      expect(merged.body.into_person_id).toBe(ana);

      const summary = await api.get('/api/people');
      expectOk(expect, summary, 'GET /api/people after merge');
      expect(summary.body.people).toHaveLength(1);
      expect(summary.body.people[0].id).toBe(ana);
      expect(summary.body.people[0].balances).toEqual([
        expect.objectContaining({ currency: 'EUR', open: 65 }),
      ]);
    }
  ),

  // Scenario 6: Moving a loan row to Groceries clears person & role and spending grows by its amount;
  // plus bulk mark-loan moves ordinary rows into loans and assigns chronological roles.
  scenario(
    'moving a loan row to Groceries clears person and role and adds it to spending; mark-loan moves rows into loans',
    async (api, expect) => {
      const acc = await account(api, expect, 'Checking', 1000);
      const groceries = await addCategory(api, expect, 'Groceries', 'expense');
      const loanOut = await addLoanCategory(api, expect, 'Borrowed', 'expense');
      const nora = await addPerson(api, expect, 'Nora');

      const txId = await addTransaction(api, expect, {
        type: 'expense',
        description: 'Supermarket run',
        amount: 55,
        currency: 'EUR',
        date: '2026-05-10',
        account_id: acc,
        category_id: loanOut,
        person_id: nora,
        loan_role: 'lent',
      });

      const dashBefore = await api.get('/api/dashboard?year=2026&month=5');
      expectOk(expect, dashBefore, 'GET dashboard before recategorize');
      expectMoney(expect, dashBefore.body.totalExpenses, 0, 'expenses before move');

      // Move row out of loans to Groceries.
      expectOk(
        expect,
        await api.put(`/api/transactions/${txId}`, { category_id: groceries }),
        'PUT move loan row to Groceries'
      );

      const updated = await api.get(`/api/transactions/${txId}`);
      expectOk(expect, updated, 'GET moved transaction');
      expect(updated.body.person_id ?? null).toBeNull();
      expect(updated.body.loan_role ?? null).toBeNull();

      const dashAfter = await api.get('/api/dashboard?year=2026&month=5');
      expectOk(expect, dashAfter, 'GET dashboard after recategorize');
      expectMoney(expect, dashAfter.body.totalExpenses, 55, 'expenses after move');

      // Bulk mark-loan moves it back into a loan category with a person and chronological role.
      const marked = await api.post('/api/transactions/mark-loan', {
        ids: [txId],
        person_id: nora,
      });
      expectOk(expect, marked, 'POST /api/transactions/mark-loan');
      expect(marked.body.updated).toBe(1);
      expect(marked.body.person_id).toBe(nora);

      const dashBack = await api.get('/api/dashboard?year=2026&month=5');
      expectOk(expect, dashBack, 'GET dashboard after mark-loan');
      expectMoney(expect, dashBack.body.totalExpenses, 0, 'expenses after mark-loan');

      const ledger = await api.get(`/api/people/${nora}/rows`);
      expectOk(expect, ledger, 'GET /api/people/:id/rows after mark-loan');
      expect(ledger.body.balances).toEqual([
        expect.objectContaining({ currency: 'EUR', open: 55 }),
      ]);
      expect(ledger.body.rows[0].loan_role).toBe('lent');
    }
  ),

  // Scenario 7: Dashboard, reports and budgets leave loan rows out; excluded summary names their category.
  scenario(
    'dashboard, reports, and budgets exclude loan rows while excluded summary names their category',
    async (api, expect) => {
      const acc = await account(api, expect, 'Checking', 2000);
      const food = await addCategory(api, expect, 'Food', 'expense');
      const salary = await addCategory(api, expect, 'Salary', 'income');
      const loanOut = await addLoanCategory(api, expect, 'Friend Loans', 'expense');
      const ivo = await addPerson(api, expect, 'Ivo');

      // Budget for Food (200) and a budget on Friend Loans (to prove budgets exclude loan spending).
      expectOk(
        expect,
        await api.post('/api/budgets', {
          category_id: food,
          amount: 200,
          period: 'monthly',
          start_date: '2026-05-01',
        }),
        'POST budget Food'
      );
      expectOk(
        expect,
        await api.post('/api/budgets', {
          category_id: loanOut,
          amount: 500,
          period: 'monthly',
          start_date: '2026-05-01',
        }),
        'POST budget Friend Loans'
      );

      await addTransaction(api, expect, {
        type: 'income',
        description: 'May salary',
        amount: 1500,
        currency: 'EUR',
        date: '2026-05-01',
        account_id: acc,
        category_id: salary,
      });
      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Groceries',
        amount: 75,
        currency: 'EUR',
        date: '2026-05-05',
        account_id: acc,
        category_id: food,
      });
      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Lent to Ivo',
        amount: 300,
        currency: 'EUR',
        date: '2026-05-06',
        account_id: acc,
        category_id: loanOut,
        person_id: ivo,
        loan_role: 'lent',
      });

      const dash = await api.get('/api/dashboard?year=2026&month=5');
      expectOk(expect, dash, 'GET /api/dashboard');
      expectMoney(expect, dash.body.totalIncome, 1500, 'dashboard income');
      expectMoney(expect, dash.body.totalExpenses, 75, 'dashboard expenses');
      const excludedNames = ((dash.body.dataScope?.excludedCategories ?? []) as Json[]).map((c) =>
        typeof c === 'string' ? c : c?.name
      );
      expect(excludedNames).toContain('Friend Loans');
      expect(dash.body.peopleLoans).toMatchObject({ owedToYou: 300, youOwe: 0, net: 300 });

      const report = await api.get('/api/reports/pl-summary?year=2026');
      expectOk(expect, report, 'GET /api/reports/pl-summary');
      expectMoney(expect, report.body.expenses?.total, 75, 'report expenses');

      const budgetSum = await api.get('/api/budgets/summary?year=2026&month=5');
      expectOk(expect, budgetSum, 'GET /api/budgets/summary');
      const budgetRows = budgetSum.body as Json[];
      const foodBudget = budgetRows.find((r) => Number(r.category_id) === food);
      const loanBudget = budgetRows.find((r) => Number(r.category_id) === loanOut);
      expectMoney(expect, foodBudget?.spent, 75, 'Food budget spent');
      expectMoney(expect, loanBudget?.spent ?? 0, 0, 'Loan category budget spent stays 0');

      const zb = await api.get('/api/budgets/zero-based?month=2026-05');
      expectOk(expect, zb, 'GET /api/budgets/zero-based');
      expectMoney(expect, zb.body.remaining_income, 1500, 'zero-based remaining_income');

      const zbSum = await api.get('/api/budgets/zero-based/summary?month=2026-05');
      expectOk(expect, zbSum, 'GET /api/budgets/zero-based/summary');
      expectMoney(expect, zbSum.body.income, 1500, 'zero-based summary income');
      expectMoney(expect, zbSum.body.total_spent, 75, 'zero-based summary total_spent');
    }
  ),

  // Scenario 8: Deleting a loan row changes what is open, and the next import skips it (F3).
  scenario(
    'deleting an imported loan row updates open balance and next import skips it',
    async (api, expect) => {
      await account(api, expect, 'Checking', 1000);

      const payload = {
        rows: [
          ['2026-05-01', 'Loan A', '-100.00', 'Borrowed', 'Checking', 'Expense', 'Ana', ''],
          ['2026-05-02', 'Loan B', '-40.00', 'Borrowed', 'Checking', 'Expense', 'Ana', ''],
        ],
        mapping: {
          date: 0,
          description: 1,
          amount: 2,
          category: 3,
          means_of_payment: 4,
          type: 5,
          beneficiary: 6,
          payor: 7,
        },
        categoryTypes: { Checking: 'account', Borrowed: 'loan' },
        pickedCategoryTypes: ['Borrowed'],
        defaultCurrency: 'EUR',
        source: { kind: 'csv', ref: 'loans.csv' },
      };

      const first = await api.post('/api/import/execute', payload);
      expectOk(expect, first, 'POST first import');
      expect(first.body.imported).toBe(2);

      const txs = await listTransactions(api, expect);
      const loanB = txs.find((t) => t.description === 'Loan B');
      expect(loanB).toBeDefined();
      expectOk(expect, await api.delete(`/api/transactions/${loanB.id}`), 'DELETE Loan B');

      const afterDelete = await api.get('/api/people');
      expectOk(expect, afterDelete, 'GET /api/people after delete');
      expect(afterDelete.body.people[0].balances).toEqual([
        expect.objectContaining({ currency: 'EUR', open: 100 }),
      ]);

      // Re-importing the same file skips the deleted row (F3).
      const second = await api.post('/api/import/execute', payload);
      expectOk(expect, second, 'POST second import');
      expect(second.body.imported).toBe(0);

      const afterReimport = await api.get('/api/people');
      expectOk(expect, afterReimport, 'GET /api/people after reimport');
      expect(afterReimport.body.people[0].balances).toEqual([
        expect.objectContaining({ currency: 'EUR', open: 100 }),
      ]);
    }
  ),

  // Scenario 9: A household member's line adds their cross-profile transfers and one-sided rows.
  scenario(
    'linking a person to a household profile combines cross-profile transfers with one-sided loan rows',
    async (api, expect) => {
      const primaryId = api.profile;
      const partnerId = api.other.profile;
      const primaryAcc = await account(api, expect, 'My Checking', 1000);
      const partnerAcc = await account(api.other, expect, 'Partner Checking', 500);
      const loanOut = await addLoanCategory(api, expect, 'Shared Loans', 'expense');

      const partnerPerson = await addPerson(api, expect, 'Partner', {
        linked_profile_id: partnerId,
      });

      // Cross-profile transfer: Primary lends 200 to Partner.
      const xfer = await api.post('/api/transfers/cross-profile', {
        from_profile_id: primaryId,
        from_account_id: primaryAcc,
        to_profile_id: partnerId,
        to_account_id: partnerAcc,
        amount: 200,
        date: '2026-05-01',
        description: 'Rent advance',
        role: 'borrowed',
      });
      expectOk(expect, xfer, 'POST cross-profile transfer');

      // One-sided cash loan of 35 naming the linked Partner person.
      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Cash for dinner',
        amount: 35,
        currency: 'EUR',
        date: '2026-05-03',
        account_id: primaryAcc,
        category_id: loanOut,
        person_id: partnerPerson,
        loan_role: 'lent',
      });

      const summary = await api.get('/api/people');
      expectOk(expect, summary, 'GET /api/people');
      expect(summary.body.household_members).toEqual([]);
      const partnerEntry = (summary.body.people as Json[]).find((p) => p.id === partnerPerson);
      expect(partnerEntry).toBeDefined();
      expect(partnerEntry.balances).toEqual([
        expect.objectContaining({ currency: 'EUR', open: 235 }),
      ]);

      const ledger = await api.get(`/api/people/${partnerPerson}/rows`);
      expectOk(expect, ledger, 'GET /api/people/:id/rows');
      expect(ledger.body.rows).toHaveLength(2);
      expect(ledger.body.balances).toEqual([
        expect.objectContaining({ currency: 'EUR', open: 235 }),
      ]);
    }
  ),

  // Scenario 10: Backup and restore keep people and links; Delete All Transactions keeps people;
  // profile reset removes them.
  scenario(
    'backup and restore preserve people and loan links; delete-all transactions keeps people; profile reset removes them',
    async (api, expect) => {
      const acc = await account(api, expect, 'Everyday', 500);
      const loanOut = await addLoanCategory(api, expect, 'Loans', 'expense');
      const ana = await addPerson(api, expect, 'Ana', {
        note: 'Friend',
        linked_profile_id: api.other.profile,
      });

      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Train ticket',
        amount: 45,
        currency: 'EUR',
        date: '2026-05-01',
        account_id: acc,
        category_id: loanOut,
        person_id: ana,
        loan_role: 'lent',
      });

      // Export and restore.
      const exported = await api.unscoped.get('/api/export');
      expectOk(expect, exported, 'GET /api/export');
      expect(Array.isArray(exported.body.people)).toBe(true);
      expect(exported.body.people).toHaveLength(1);

      const restored = await api.unscoped.post('/api/import', exported.body);
      expectOk(expect, restored, 'POST /api/import');

      const profiles = await profileList(api.unscoped, expect);
      const me = profiles.find((p) => p.name === 'Me')!;
      const partner = profiles.find((p) => p.name === 'Partner')!;
      const back = api.as(me.id as number);

      const peopleAfter = await back.get('/api/people');
      expectOk(expect, peopleAfter, 'GET /api/people after restore');
      expect(peopleAfter.body.people).toHaveLength(1);
      expect(peopleAfter.body.people[0].name).toBe('Ana');
      expect(peopleAfter.body.people[0].note).toBe('Friend');
      expect(peopleAfter.body.people[0].linked_profile_id).toBe(partner.id);
      expect(peopleAfter.body.people[0].balances).toEqual([
        expect.objectContaining({ currency: 'EUR', open: 45 }),
      ]);

      // Delete All Transactions keeps people (like categories), clearing only amounts.
      expectOk(expect, await back.delete('/api/transactions'), 'DELETE /api/transactions');
      const afterClearTx = await back.get('/api/people');
      expectOk(expect, afterClearTx, 'GET /api/people after DELETE /api/transactions');
      expect(afterClearTx.body.people).toHaveLength(1);
      expect(afterClearTx.body.people[0].balances).toEqual([]);

      // Profile reset removes people too.
      expectOk(expect, await back.delete('/api/profile/data'), 'DELETE /api/profile/data');
      const afterReset = await back.get('/api/people');
      expectOk(expect, afterReset, 'GET /api/people after reset');
      expect(afterReset.body.people).toEqual([]);
    }
  ),

  // Scenario 11: A profile whose own Reimbursements category nets expenses receives a cross-profile
  // reimbursement: the leg files under a holds_loans = 1 category, and Reimbursements stays in spending.
  scenario(
    'a cross-profile reimbursement uses a loan category without mutating an ordinary Reimbursements category',
    async (api, expect) => {
      const primaryId = api.profile;
      const partnerId = api.other.profile;
      const primaryAcc = await account(api, expect, 'Primary Checking', 1000);
      const partnerAcc = await account(api.other, expect, 'Partner Checking', 500);

      // Ordinary Reimbursements income category (NOT holds_loans, NOT excluded).
      const ordinaryReimb = await addCategory(api, expect, 'Reimbursements', 'income');
      await addTransaction(api, expect, {
        type: 'income',
        description: 'Work travel refund',
        amount: 60,
        currency: 'EUR',
        date: '2026-05-02',
        account_id: primaryAcc,
        category_id: ordinaryReimb,
      });

      // Cross-profile reimbursement from Partner -> Primary (Primary receives income leg).
      const xfer = await api.post('/api/transfers/cross-profile', {
        from_profile_id: partnerId,
        from_account_id: partnerAcc,
        to_profile_id: primaryId,
        to_account_id: primaryAcc,
        amount: 150,
        date: '2026-05-04',
        description: 'Shared bill payback',
        role: 'reimbursement',
      });
      expectOk(expect, xfer, 'POST cross-profile reimbursement');

      // Ordinary Reimbursements category MUST stay holds_loans = 0 and exclude_from_totals = 0.
      const cats = await api.get('/api/categories');
      expectOk(expect, cats, 'GET /api/categories');
      const reimbCat = (cats.body as Json[]).find((c) => c.id === ordinaryReimb);
      expect(reimbCat).toBeDefined();
      expect(Boolean(reimbCat.holds_loans)).toBe(false);
      expect(Boolean(reimbCat.exclude_from_totals)).toBe(false);

      // The incoming cross-profile leg MUST sit in a separate holds_loans = 1 category.
      const txs = await listTransactions(api, expect);
      const leg = txs.find((t) => t.description === 'Shared bill payback');
      expect(leg).toBeDefined();
      expect(leg.category_id).not.toBe(ordinaryReimb);
      const legCat = (cats.body as Json[]).find((c) => c.id === leg.category_id);
      expect(Boolean(legCat?.holds_loans)).toBe(true);
      expect(Boolean(legCat?.exclude_from_totals)).toBe(true);

      // Ordinary Reimbursements row still counts in Dashboard income (60), while the 150 loan leg stays excluded.
      const dash = await api.get('/api/dashboard?year=2026&month=5');
      expectOk(expect, dash, 'GET /api/dashboard');
      expectMoney(expect, dash.body.totalIncome, 60, 'ordinary Reimbursements stays in income');
    }
  ),

  // C1 regression: marking mixed expense + income rows on a profile with no loan categories creates
  // two distinct non-clashing category names (never duplicate 'Borrowed').
  scenario(
    'marking mixed expense and income rows as a loan creates distinct non-clashing loan categories',
    async (api, expect) => {
      const acc = await account(api, expect, 'Checking', 1000);
      const food = await addCategory(api, expect, 'Dining', 'expense');
      const misc = await addCategory(api, expect, 'Misc Income', 'income');

      const outTx = await addTransaction(api, expect, {
        type: 'expense',
        description: 'Lent dinner',
        amount: 60,
        currency: 'EUR',
        date: '2026-05-01',
        account_id: acc,
        category_id: food,
      });
      const inTx = await addTransaction(api, expect, {
        type: 'income',
        description: 'Repaid dinner',
        amount: 25,
        currency: 'EUR',
        date: '2026-05-03',
        account_id: acc,
        category_id: misc,
      });

      const marked = await api.post('/api/transactions/mark-loan', {
        ids: [outTx, inTx],
        person_name: 'Nora',
      });
      expectOk(expect, marked, 'POST /api/transactions/mark-loan (mixed expense + income)');
      expect(marked.body.updated).toBe(2);

      const cats = await api.get('/api/categories');
      expectOk(expect, cats, 'GET /api/categories');
      const loanCats = (cats.body as Json[]).filter((c) => Boolean(c.holds_loans));
      expect(loanCats).toHaveLength(2);
      const names = loanCats.map((c) => String(c.name).trim().toLowerCase());
      expect(new Set(names).size).toBe(2);
      expect(loanCats.every((c) => Boolean(c.exclude_from_totals))).toBe(true);
    }
  ),

  // C2 regression: two unrelated loan rows on two own accounts (different loan categories or
  // distinct people, same amount and same date) are never auto-linked into an own-account transfer.
  scenario(
    'unrelated loan rows for distinct people across own accounts do not auto-link as a transfer',
    async (api, expect) => {
      await account(api, expect, 'Checking', 1000);
      await account(api, expect, 'Savings', 1000);

      const res = await api.post('/api/import/execute', {
        rows: [
          [
            '2026-05-05',
            'Transfer to Alice',
            '-80.00',
            'Loans Out',
            'Checking',
            'Expense',
            'Alice',
            '',
          ],
          ['2026-05-05', 'Transfer from Bob', '80.00', 'Loans In', 'Savings', 'Income', '', 'Bob'],
        ],
        mapping: {
          date: 0,
          description: 1,
          amount: 2,
          category: 3,
          means_of_payment: 4,
          type: 5,
          beneficiary: 6,
          payor: 7,
        },
        categoryTypes: {
          Checking: 'account',
          Savings: 'account',
          'Loans Out': 'loan',
          'Loans In': 'loan',
        },
        pickedCategoryTypes: ['Loans Out', 'Loans In'],
        defaultCurrency: 'EUR',
      });
      expectOk(expect, res, 'POST /api/import/execute (distinct people loan rows)');
      expect(res.body.imported).toBe(2);

      const txs = await listTransactions(api, expect);
      expect(txs).toHaveLength(2);
      expect(txs.every((t) => t.type !== 'transfer')).toBe(true);

      const summary = await api.get('/api/people');
      expectOk(expect, summary, 'GET /api/people');
      const people = summary.body.people as Json[];
      expect(people).toHaveLength(2);
      const alice = people.find((p) => p.name === 'Alice');
      const bob = people.find((p) => p.name === 'Bob');
      expect(alice?.balances).toEqual([expect.objectContaining({ currency: 'EUR', open: 80 })]);
      expect(bob?.balances).toEqual([expect.objectContaining({ currency: 'EUR', open: -80 })]);
    }
  ),

  // M1 regression: bulk-changing type flips clear incompatible loan_role so single-row edits work.
  scenario(
    'bulk-changing transaction type clears incompatible loan roles on loan rows',
    async (api, expect) => {
      const acc = await account(api, expect, 'Checking', 1000);
      const loanCat = await addLoanCategory(api, expect, 'Friend Loans', 'expense');
      const person = await api.post('/api/people', { name: 'Luka' });
      expectOk(expect, person, 'POST /api/people');
      const lukaId = Number(person.body.id);

      const lentTx = await addTransaction(api, expect, {
        type: 'expense',
        description: 'Lent cash',
        amount: 40,
        currency: 'EUR',
        date: '2026-05-02',
        account_id: acc,
        category_id: loanCat,
        person_id: lukaId,
        loan_role: 'lent',
      });

      const bulkToIncome = await api.put('/api/transactions/bulk', {
        action: 'update',
        ids: [lentTx],
        data: { type: 'income' },
      });
      expectOk(expect, bulkToIncome, 'PUT /api/transactions/bulk (expense -> income)');

      const afterFlip = await api.get(`/api/transactions/${lentTx}`);
      expectOk(expect, afterFlip, 'GET /api/transactions/:id after bulk flip');
      expect(afterFlip.body.type).toBe('income');
      expect(afterFlip.body.loan_role ?? null).toBeNull();

      // Subsequent single-row edit must succeed (not fail 400 on stale 'lent' role).
      const singleEdit = await api.put(`/api/transactions/${lentTx}`, {
        notes: 'Verified direction',
      });
      expectOk(expect, singleEdit, 'PUT /api/transactions/:id after bulk flip');

      // Now set borrowed and bulk-flip back to expense -> 'borrowed' is cleared too.
      expectOk(
        expect,
        await api.put(`/api/transactions/${lentTx}`, { loan_role: 'borrowed' }),
        'set borrowed'
      );
      expectOk(
        expect,
        await api.put('/api/transactions/bulk', {
          action: 'update',
          ids: [lentTx],
          data: { type: 'expense' },
        }),
        'PUT /api/transactions/bulk (income -> expense)'
      );
      const afterSecondFlip = await api.get(`/api/transactions/${lentTx}`);
      expectOk(expect, afterSecondFlip, 'GET /api/transactions/:id after second flip');
      expect(afterSecondFlip.body.loan_role ?? null).toBeNull();
    }
  ),

  // M3 regression: importing an older historical loan after a later repayment interleaves
  // chronologically so the earlier expense infers 'lent' rather than 'repaid'.
  scenario(
    'importing an older loan after a later repayment infers lent chronologically',
    async (api, expect) => {
      const acc = await account(api, expect, 'Checking', 1000);
      const loanCat = await addLoanCategory(api, expect, 'Borrowed', 'income');
      const anaRes = await api.post('/api/people', { name: 'Ana' });
      expectOk(expect, anaRes, 'POST /api/people');
      const anaId = Number(anaRes.body.id);

      // Later repayment already stored on May 10.
      await addTransaction(api, expect, {
        type: 'income',
        description: 'Payback from Ana',
        amount: 50,
        currency: 'EUR',
        date: '2026-05-10',
        account_id: acc,
        category_id: loanCat,
        person_id: anaId,
        loan_role: 'repaid',
      });

      // Now import the older May 1 original loan of €50 out to Ana.
      const res = await api.post('/api/import/execute', {
        rows: [
          [
            '2026-05-01',
            'Original loan to Ana',
            '-50.00',
            'Borrowed',
            'Checking',
            'Expense',
            'Ana',
            '',
          ],
        ],
        mapping: {
          date: 0,
          description: 1,
          amount: 2,
          category: 3,
          means_of_payment: 4,
          type: 5,
          beneficiary: 6,
          payor: 7,
        },
        categoryTypes: { Checking: 'account', Borrowed: 'loan' },
        pickedCategoryTypes: ['Borrowed'],
        defaultCurrency: 'EUR',
      });
      expectOk(expect, res, 'POST /api/import/execute (historical earlier loan)');
      expect(res.body.imported).toBe(1);

      const ledger = await api.get(`/api/people/${anaId}/rows`);
      expectOk(expect, ledger, 'GET /api/people/:id/rows');
      const rows = ledger.body.rows as Json[];
      expect(rows).toHaveLength(2);
      expect(rows[0].date).toBe('2026-05-01');
      expect(rows[0].loan_role).toBe('lent');
      expect(rows[0].flag).toBeNull();
      expect(rows[1].date).toBe('2026-05-10');
      expect(rows[1].loan_role).toBe('repaid');
      expect(rows[1].flag).toBeNull();
      expect(ledger.body.balances).toEqual([]);
    }
  ),
  // Turning off "Holds money lent or borrowed" clears the person on the category's rows. The
  // Categories page asks first, with the count of rows that name a person: the same in both
  // runtimes, 0 for a category with none, and 0 once the switch is off.
  scenario(
    'person-rows counts the rows that name a person, and turning off the loan switch clears them',
    async (api, expect) => {
      const acc = await account(api, expect, 'Checking', 800);
      const loanOut = await addLoanCategory(api, expect, 'Lent out', 'expense');
      const food = await addCategory(api, expect, 'Food', 'expense');
      const ivo = await addPerson(api, expect, 'Ivo');
      const row = (description: string, fields: Record<string, unknown>) =>
        addTransaction(api, expect, {
          type: 'expense',
          description,
          amount: 30,
          currency: 'EUR',
          date: '2026-05-04',
          account_id: acc,
          category_id: loanOut,
          ...fields,
        });
      const named = [
        await row('Cinema for Ivo', { person_id: ivo, loan_role: 'lent' }),
        await row('Train ticket for Ivo', { person_id: ivo, loan_role: 'lent' }),
      ];
      // A role with no person, and a plain row: neither names a person.
      const roleOnly = await row('Lent to someone', { loan_role: 'lent' });
      await row('Unnamed loan', {});
      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Groceries',
        amount: 12,
        currency: 'EUR',
        date: '2026-05-04',
        account_id: acc,
        category_id: food,
      });

      const before = await api.get(`/api/categories/${loanOut}/person-rows`);
      expectOk(expect, before, 'GET /api/categories/:id/person-rows');
      expect(before.body).toEqual({ count: 2 });
      expect((await api.get(`/api/categories/${food}/person-rows`)).body).toEqual({ count: 0 });
      expect((await api.other.get(`/api/categories/${loanOut}/person-rows`)).status).toBe(404);
      expect((await api.get('/api/categories/999999/person-rows')).status).toBe(404);

      expectOk(
        expect,
        await api.put(`/api/categories/${loanOut}`, { holds_loans: false }),
        'PUT holds_loans false'
      );
      expect((await api.get(`/api/categories/${loanOut}/person-rows`)).body).toEqual({
        count: 0,
      });
      for (const id of [...named, roleOnly]) {
        const tx = await api.get(`/api/transactions/${id}`);
        expectOk(expect, tx, 'GET a cleared row');
        expect(tx.body.person_id ?? null).toBeNull();
        expect(tx.body.loan_role ?? null).toBeNull();
      }
    }
  ),

  // Forgive the rest 1: Ana owes 40 of 100. Forgiving it with Gifts adds one expense of 40 in Gifts
  // on no account, dated the day given and naming Ana; she is settled, May's spending grows by 40
  // in Gifts, the account balance stays, and the Dashboard's owed-to-you line drops by 40.
  scenario(
    'forgiving the rest turns what is open into spending in the picked category and settles the person',
    async (api, expect) => {
      const { acc, gifts, ana, loanOut } = await anaOwesForty(api, expect);
      const ben = await addPerson(api, expect, 'Ben');
      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Bus pass for Ben',
        amount: 25,
        currency: 'EUR',
        date: '2026-05-03',
        account_id: acc,
        category_id: loanOut,
        person_id: ben,
        loan_role: 'lent',
      });

      const dashBefore = await api.get('/api/dashboard?year=2026&month=5');
      expectOk(expect, dashBefore, 'GET /api/dashboard before forgiving');
      expectMoney(expect, dashBefore.body.totalExpenses, 0, 'May expenses before');
      expect(dashBefore.body.peopleLoans).toMatchObject({ owedToYou: 65, youOwe: 0 });
      expectMoney(expect, await balanceOf(api, expect, acc), 435, 'balance before');

      const done = await forgive(api, expect, ana, {
        currency: 'EUR',
        category_id: gifts,
        date: '2026-05-20',
      });
      expect(done.transaction).toMatchObject({
        type: 'expense',
        amount: 40,
        currency: 'EUR',
        category_id: gifts,
        date: '2026-05-20',
        forgives_person_id: ana,
        description: "Forgave the rest of Ana's loan",
      });
      expect(done.transaction.account_id ?? null).toBeNull();
      expect(done.transaction.person_id ?? null).toBeNull();
      expect(done.transaction.loan_role ?? null).toBeNull();
      expect(done.balances).toEqual([]);

      const stored = await api.get(`/api/transactions/${done.transaction.id}`);
      expectOk(expect, stored, 'GET the forgive row');
      expect(stored.body.forgives_person_id).toBe(ana);

      const ledger = await api.get(`/api/people/${ana}/rows`);
      expectOk(expect, ledger, 'GET /api/people/:id/rows after forgiving');
      expect(ledger.body.balances).toEqual([]);
      expect(ledger.body.flag_count).toBe(0);
      const last = (ledger.body.rows as Json[])[ledger.body.rows.length - 1];
      expect(last).toMatchObject({
        source: 'forgiven',
        category_name: 'Gifts',
        open_before: 40,
        open_after: 0,
        loan_role: null,
        flag: null,
      });

      const list = await api.get('/api/people');
      expectOk(expect, list, 'GET /api/people after forgiving');
      const entry = (list.body.people as Json[]).find((p) => p.id === ana);
      expect(entry).toMatchObject({ is_open: false, balances: [], row_count: 3 });

      const dashAfter = await api.get('/api/dashboard?year=2026&month=5');
      expectOk(expect, dashAfter, 'GET /api/dashboard after forgiving');
      expectMoney(expect, dashAfter.body.totalExpenses, 40, 'May expenses after');
      expect(dashAfter.body.peopleLoans).toMatchObject({ owedToYou: 25, youOwe: 0 });
      expectMoney(expect, await mayCategorySpending(api, expect, 'Gifts'), 40, 'Gifts in May');
      expectMoney(expect, await balanceOf(api, expect, acc), 435, 'balance after');
    }
  ),

  // Forgive the rest 2: deleting the forgive row opens the 40 again, and spending drops back.
  scenario(
    'deleting a forgive row opens the loan again and takes it out of spending',
    async (api, expect) => {
      const { acc, gifts, ana } = await anaOwesForty(api, expect);
      const done = await forgive(api, expect, ana, { currency: 'EUR', category_id: gifts });
      expectMoney(expect, await mayCategorySpending(api, expect, 'Gifts'), 0, 'Gifts in May');

      expectOk(
        expect,
        await api.delete(`/api/transactions/${done.transaction.id}`),
        'DELETE the forgive row'
      );
      const ledger = await api.get(`/api/people/${ana}/rows`);
      expectOk(expect, ledger, 'GET /api/people/:id/rows after removing');
      expect(ledger.body.balances).toEqual([
        expect.objectContaining({ currency: 'EUR', open: 40 }),
      ]);
      const list = await api.get('/api/people');
      expectOk(expect, list, 'GET /api/people after removing');
      expect((list.body.people as Json[]).find((p) => p.id === ana)?.is_open).toBe(true);
      expectMoney(expect, await balanceOf(api, expect, acc), 460, 'balance after removing');

      // Forgiven on 20 May, removed: May has no spending in Gifts.
      const again = await forgive(api, expect, ana, {
        currency: 'EUR',
        category_id: gifts,
        date: '2026-05-20',
      });
      expectMoney(expect, await mayCategorySpending(api, expect, 'Gifts'), 40, 'Gifts with it');
      expectOk(
        expect,
        await api.delete(`/api/transactions/${again.transaction.id}`),
        'DELETE it again'
      );
      expectMoney(expect, await mayCategorySpending(api, expect, 'Gifts'), 0, 'Gifts without it');
    }
  ),

  // Forgive the rest 3: refused when nothing is owed to you in that currency (settled, or you owe
  // them), for a loan or income category, and for a date that is not one; unknown people are 404.
  scenario('forgiving refuses what cannot be forgiven, field by field', async (api, expect) => {
    const { acc, gifts, ana, loanOut, loanIn } = await anaOwesForty(api, expect);
    const salary = await addCategory(api, expect, 'Salary', 'income');
    const cleo = await addPerson(api, expect, 'Cleo');
    const dino = await addPerson(api, expect, 'Dino');
    await addTransaction(api, expect, {
      type: 'income',
      description: 'Borrowed from Dino',
      amount: 30,
      currency: 'EUR',
      date: '2026-05-04',
      account_id: acc,
      category_id: loanIn,
      person_id: dino,
      loan_role: 'borrowed',
    });
    const rowsBefore = (await listTransactions(api, expect)).length;

    await forgiveRefused(
      api,
      expect,
      cleo,
      { currency: 'EUR', category_id: gifts },
      'currency',
      FORGIVE_MESSAGES.nothingOwed({ currency: 'EUR' })
    );
    await forgiveRefused(
      api,
      expect,
      dino,
      { currency: 'EUR', category_id: gifts },
      'currency',
      FORGIVE_MESSAGES.nothingOwed({ currency: 'EUR' })
    );
    await forgiveRefused(
      api,
      expect,
      ana,
      { currency: 'USD', category_id: gifts },
      'currency',
      FORGIVE_MESSAGES.nothingOwed({ currency: 'USD' })
    );
    await forgiveRefused(
      api,
      expect,
      ana,
      { category_id: gifts },
      'currency',
      FORGIVE_MESSAGES.currency
    );
    await forgiveRefused(
      api,
      expect,
      ana,
      { currency: 'EUR', category_id: loanOut },
      'category_id',
      FORGIVE_MESSAGES.category
    );
    await forgiveRefused(
      api,
      expect,
      ana,
      { currency: 'EUR', category_id: salary },
      'category_id',
      FORGIVE_MESSAGES.category
    );
    await forgiveRefused(
      api,
      expect,
      ana,
      { currency: 'EUR' },
      'category_id',
      FORGIVE_MESSAGES.category
    );
    await forgiveRefused(
      api,
      expect,
      ana,
      { currency: 'EUR', category_id: gifts, date: '2026-02-30' },
      'date',
      TRANSACTION_MESSAGES.date
    );
    const theirGifts = await addCategory(api.other, expect, 'Their gifts', 'expense');
    await forgiveRefused(
      api,
      expect,
      ana,
      { currency: 'EUR', category_id: theirGifts },
      'category_id',
      FORGIVE_MESSAGES.category
    );

    expect((await api.post('/api/people/999999/forgive', { currency: 'EUR' })).status).toBe(404);
    expect(
      (await api.other.post(`/api/people/${ana}/forgive`, { currency: 'EUR', category_id: gifts }))
        .status
    ).toBe(404);

    expect(await listTransactions(api, expect)).toHaveLength(rowsBefore);
    const ledger = await api.get(`/api/people/${ana}/rows`);
    expect(ledger.body.balances).toEqual([expect.objectContaining({ currency: 'EUR', open: 40 })]);
  }),

  // Forgive the rest 4: two currencies stay apart. Forgiving EUR leaves USD open, and the USD row
  // carries the base-currency value the ledger had.
  scenario('forgiving one currency leaves the other open', async (api, expect) => {
    expectOk(expect, await api.put('/api/settings', { currency: 'EUR' }), 'PUT base currency');
    const { acc, gifts, ana, loanOut } = await anaOwesForty(api, expect);
    await addTransaction(api, expect, {
      type: 'expense',
      description: 'Museum tickets for Ana',
      amount: 50,
      currency: 'USD',
      amount_local: 46.25,
      exchange_rate: 0.925,
      date: '2026-05-05',
      account_id: acc,
      category_id: loanOut,
      person_id: ana,
      loan_role: 'lent',
    });

    const eur = await forgive(api, expect, ana, {
      currency: 'eur',
      category_id: gifts,
      date: '2026-05-21',
    });
    expect(eur.transaction).toMatchObject({ amount: 40, currency: 'EUR', amount_local: 40 });
    expect(eur.balances).toEqual([expect.objectContaining({ currency: 'USD', open: 50 })]);
    const list = await api.get('/api/people');
    expectOk(expect, list, 'GET /api/people after forgiving EUR');
    expect((list.body.people as Json[]).find((p) => p.id === ana)).toMatchObject({
      is_open: true,
      balances: [expect.objectContaining({ currency: 'USD', open: 50, open_local: 46.25 })],
    });

    const usd = await forgive(api, expect, ana, {
      currency: 'USD',
      category_id: gifts,
      date: '2026-05-21',
    });
    expect(usd.transaction).toMatchObject({ amount: 50, currency: 'USD', amount_local: 46.25 });
    expect(usd.balances).toEqual([]);
    expectMoney(expect, await mayCategorySpending(api, expect, 'Gifts'), 86.25, 'Gifts in May');
  }),

  // Forgive the rest 5: a person whose only row is a forgive row cannot be deleted (409); merging
  // moves the forgive row to the other person, and their open amounts add up.
  scenario(
    'a forgive row keeps its person from being deleted, and merging moves it',
    async (api, expect) => {
      const { acc, gifts, ana, loanOut, lent, repaid } = await anaOwesForty(api, expect);
      const ben = await addPerson(api, expect, 'Ben');
      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Rent share for Ben',
        amount: 70,
        currency: 'EUR',
        date: '2026-05-06',
        account_id: acc,
        category_id: loanOut,
        person_id: ben,
        loan_role: 'lent',
      });
      const done = await forgive(api, expect, ana, { currency: 'EUR', category_id: gifts });
      // Take Ana's loan rows away, so the forgive row is the only row that names her.
      expectOk(expect, await api.delete(`/api/transactions/${lent}`), 'DELETE the lent row');
      expectOk(expect, await api.delete(`/api/transactions/${repaid}`), 'DELETE the repaid row');

      const refused = await api.delete(`/api/people/${ana}`);
      expect(refused.status).toBe(409);

      const merged = await api.post(`/api/people/${ana}/merge`, { into_person_id: ben });
      expectOk(expect, merged, 'POST /api/people/:id/merge');
      expect(merged.body.merged_rows).toBe(1);

      const moved = await api.get(`/api/transactions/${done.transaction.id}`);
      expectOk(expect, moved, 'GET the moved forgive row');
      expect(moved.body.forgives_person_id).toBe(ben);
      const list = await api.get('/api/people');
      expectOk(expect, list, 'GET /api/people after merge');
      expect(list.body.people).toHaveLength(1);
      // Ana: -40 (her loan rows are gone, the forgive row stays); Ben: 70. Together: 30.
      expect(list.body.people[0]).toMatchObject({
        id: ben,
        balances: [expect.objectContaining({ currency: 'EUR', open: 30 })],
      });
      const ledger = await api.get(`/api/people/${ben}/rows`);
      expect((ledger.body.rows as Json[]).map((r) => r.source)).toEqual(['loan', 'forgiven']);
    }
  ),

  // Forgive the rest 6: an edit cannot turn a forgive row into a loan row or into money in; editing
  // its notes, or moving it to another spending category, keeps the link to the person.
  scenario(
    'a forgive row stays spending through edits and keeps its person',
    async (api, expect) => {
      const { acc, gifts, ana, loanOut } = await anaOwesForty(api, expect);
      const treats = await addCategory(api, expect, 'Treats', 'expense');
      const done = await forgive(api, expect, ana, { currency: 'EUR', category_id: gifts });
      const id = done.transaction.id as number;
      const balanceBefore = await balanceOf(api, expect, acc);

      const intoLoans = await api.put(`/api/transactions/${id}`, { category_id: loanOut });
      expect(intoLoans.status).toBe(400);
      expect(intoLoans.body.fields?.category_id).toBe(FORGIVE_MESSAGES.rowForgives);
      const toIncome = await api.put(`/api/transactions/${id}`, { type: 'income' });
      expect(toIncome.status).toBe(400);
      expect(toIncome.body.fields?.type).toBe(FORGIVE_MESSAGES.rowForgives);
      // On an account it would spend the lent money a second time: the balance must not move.
      const onAccount = await api.put(`/api/transactions/${id}`, { account_id: acc });
      expect(onAccount.status).toBe(400);
      expect(onAccount.body.fields?.account_id).toBe(FORGIVE_MESSAGES.rowOffAccounts);
      expect(await balanceOf(api, expect, acc)).toBe(balanceBefore);
      const bulk = await api.put('/api/transactions/bulk', {
        action: 'update',
        ids: [id],
        data: { category_id: loanOut },
      });
      expect(bulk.status).toBe(400);
      const marked = await api.post('/api/transactions/mark-loan', { ids: [id], person_id: ana });
      expect(marked.status).toBe(400);

      // The Transactions form sends person_id and loan_role as null with every save of a row
      // outside a loan category: the link is a column of its own, so it stays.
      expectOk(
        expect,
        await api.put(`/api/transactions/${id}`, {
          notes: 'Birthday',
          category_id: treats,
          amount: 40,
          person_id: null,
          loan_role: null,
        }),
        'PUT notes and another spending category'
      );
      const stored = await api.get(`/api/transactions/${id}`);
      expectOk(expect, stored, 'GET the edited forgive row');
      expect(stored.body).toMatchObject({
        notes: 'Birthday',
        category_id: treats,
        type: 'expense',
        forgives_person_id: ana,
      });
      const ledger = await api.get(`/api/people/${ana}/rows`);
      expect(ledger.body.balances).toEqual([]);
    }
  ),

  // Forgive the rest 7: a forgive row sits in an ordinary category, so it still counts when the
  // profile has no loan category left. Switching both off takes Ana off her loan rows; the row that
  // forgave the rest still names her, so the summary and the Dashboard read 40 the other way.
  scenario('a forgive row counts when the profile has no loan category', async (api, expect) => {
    const { gifts, ana, loanOut, loanIn } = await anaOwesForty(api, expect);
    await forgive(api, expect, ana, { currency: 'EUR', category_id: gifts, date: '2026-05-20' });
    for (const id of [loanOut, loanIn]) {
      expectOk(
        expect,
        await api.put(`/api/categories/${id}`, { holds_loans: false }),
        'PUT holds_loans false'
      );
    }

    const list = await api.get('/api/people');
    expectOk(expect, list, 'GET /api/people with no loan category');
    expect(list.body.people).toEqual([
      expect.objectContaining({
        id: ana,
        row_count: 1,
        balances: [expect.objectContaining({ currency: 'EUR', open: -40 })],
      }),
    ]);
    const dash = await api.get('/api/dashboard?year=2026&month=5');
    expectOk(expect, dash, 'GET /api/dashboard with no loan category');
    expect(dash.body.peopleLoans).toMatchObject({ owedToYou: 0, youOwe: 40 });
    expect((await api.delete(`/api/people/${ana}`)).status).toBe(409);
  }),

  // Forgive the rest 8: a forgive row is on no account. It still shows up wherever rows are listed
  // (the CSV export, the transaction search, the rows a PDF report reads, the P&L report), never
  // as on an account, and an account's own list leaves it out.
  scenario(
    'a forgive row on no account shows up in exports, search and reports, and on no account',
    async (api, expect) => {
      const { acc, gifts, ana } = await anaOwesForty(api, expect);
      await forgive(api, expect, ana, { currency: 'EUR', category_id: gifts, date: '2026-05-20' });

      const csv = await api.get('/api/export/transactions?format=csv');
      expectOk(expect, csv, 'GET /api/export/transactions as CSV');
      const lines = String(csv.body).split('\n');
      expect(lines[0]).toBe(
        'date,description,amount,type,currency,means_of_payment,beneficiary,payor,notes,category'
      );
      expect(lines).toContain("2026-05-20,Forgave the rest of Ana's loan,40,expense,EUR,,,,,Gifts");
      const exported = await api.get('/api/export/transactions?format=json');
      expectOk(expect, exported, 'GET /api/export/transactions as JSON');
      const exportedRow = (exported.body as Json[]).find(
        (r) => r.description === "Forgave the rest of Ana's loan"
      );
      expect(exportedRow).toMatchObject({ amount: 40, type: 'expense', category: 'Gifts' });
      expect(Object.keys(exportedRow!)).not.toContain('account');

      // The transaction search, as the Transactions page and the Dashboard search panel ask it.
      const found = await api.get('/api/transactions?search=Forgave');
      expectOk(expect, found, 'GET /api/transactions?search=');
      const foundRows = (Array.isArray(found.body) ? found.body : found.body.rows) as Json[];
      expect(foundRows).toHaveLength(1);
      expect(foundRows[0]).toMatchObject({
        description: "Forgave the rest of Ana's loan",
        account_id: null,
        transfer_account_id: null,
        category_name: 'Gifts',
        forgives_person_id: ana,
      });
      const recent = await api.get('/api/transactions?limit=500');
      expectOk(expect, recent, 'GET /api/transactions?limit=500');
      const recentRows = (Array.isArray(recent.body) ? recent.body : recent.body.rows) as Json[];
      expect(recentRows.map((r) => r.description)).toContain("Forgave the rest of Ana's loan");

      // An account's own rows leave it out.
      const onChecking = await api.get(`/api/transactions?account_id=${acc}`);
      expectOk(expect, onChecking, 'GET /api/transactions?account_id=');
      const checkingRows = (
        Array.isArray(onChecking.body) ? onChecking.body : onChecking.body.rows
      ) as Json[];
      expect(checkingRows.map((r) => r.description)).not.toContain(
        "Forgave the rest of Ana's loan"
      );
      expect(checkingRows).toHaveLength(2);

      // The rows a PDF report reads (Settings draws the PDFs in the browser from this range),
      // the P&L figures, and the PDFs the API answers.
      const range = await api.get('/api/transactions?startDate=2026-05-01&endDate=2026-05-31');
      expectOk(expect, range, 'GET /api/transactions for a report range');
      const rangeRows = (Array.isArray(range.body) ? range.body : range.body.rows) as Json[];
      expect(rangeRows.find((r) => r.forgives_person_id === ana)).toMatchObject({
        amount: 40,
        account_id: null,
      });
      const pl = await api.get('/api/reports/pl-summary?year=2026');
      expectOk(expect, pl, 'GET /api/reports/pl-summary');
      expectMoney(expect, pl.body.expenses?.total, 40, 'P&L expenses are the forgiven 40');
      for (const path of [
        '/api/reports/annual-pdf?year=2026',
        '/api/reports/pl-summary-pdf?year=2026',
        '/api/reports/tax-summary-pdf?year=2026',
      ]) {
        const reply = await api.get(path);
        expectOk(expect, reply, `GET ${path}`);
        expect(String(reply.body).slice(0, 5), `GET ${path} answers a PDF`).toBe('%PDF-');
      }
    }
  ),
  // Forgive the rest 9: a backup and restore keep the forgive row's link to its person.
  scenario('backup and restore keep a forgive row on its person', async (api, expect) => {
    const { gifts, ana } = await anaOwesForty(api, expect);
    await forgive(api, expect, ana, { currency: 'EUR', category_id: gifts, date: '2026-05-20' });

    const exported = await api.unscoped.get('/api/export');
    expectOk(expect, exported, 'GET /api/export');
    const restored = await api.unscoped.post('/api/import', exported.body);
    expectOk(expect, restored, 'POST /api/import');

    const profiles = await profileList(api.unscoped, expect);
    const me = profiles.find((p) => p.name === 'Me')!;
    const back = api.as(me.id as number);
    const people = await back.get('/api/people');
    expectOk(expect, people, 'GET /api/people after restore');
    expect(people.body.people).toHaveLength(1);
    const anaAgain = people.body.people[0];
    expect(anaAgain).toMatchObject({ name: 'Ana', is_open: false, balances: [] });

    const rows = await listTransactions(back, expect);
    const forgiven = rows.find((r) => r.description === "Forgave the rest of Ana's loan");
    expect(forgiven).toBeDefined();
    expect(forgiven!.forgives_person_id).toBe(anaAgain.id);
    const ledger = await back.get(`/api/people/${anaAgain.id}/rows`);
    expectOk(expect, ledger, 'GET /api/people/:id/rows after restore');
    expect((ledger.body.rows as Json[]).map((r) => r.source)).toEqual(['loan', 'loan', 'forgiven']);
  }),
  // Money lent and paid back is not spending or income anywhere. The badges, the prints and the
  // circles read the rows and categories each runtime answers, through the helper the Dashboard's
  // local-first totals use (shared/dataScope.ts), and must reach the Dashboard's own totals.
  scenario(
    'money lent and paid back counts in no total the badges and prints read, as on the Dashboard',
    async (api, expect) => {
      const { acc, gifts, ana } = await anaOwesForty(api, expect);
      const salary = await addCategory(api, expect, 'Salary', 'income');
      const groceries = await addCategory(api, expect, 'Groceries', 'expense');
      await addTransaction(api, expect, {
        type: 'income',
        description: 'Pay',
        amount: 2000,
        currency: 'EUR',
        date: '2026-05-01',
        account_id: acc,
        category_id: salary,
      });
      await addTransaction(api, expect, {
        type: 'expense',
        description: 'Market',
        amount: 150,
        currency: 'EUR',
        date: '2026-05-03',
        account_id: acc,
        category_id: groceries,
      });

      /** May 2026 as the badges add it up, from what this runtime answers. */
      const mayAsBadgesRead = async () => {
        const rows = (await listTransactions(api, expect)).filter((r) =>
          String(r.date).startsWith('2026-05')
        );
        const categories = await rowsOf(api, expect, '/api/categories');
        const amount = (r: Json) => Math.abs(Number(r.amount_local ?? r.amount));
        return {
          counted: flowsOf(countedInTotals(rows, categories), amount),
          all: flowsOf(rows, amount),
          loanCategories: categories
            .filter((c) => isLoanCategory(c))
            .map((c) => c.name as string)
            .sort(),
        };
      };
      const mayOnDashboard = async () => {
        const dash = await api.get('/api/dashboard?year=2026&month=5');
        expectOk(expect, dash, 'GET /api/dashboard');
        return { income: Number(dash.body.totalIncome), spending: Number(dash.body.totalExpenses) };
      };

      const before = await mayAsBadgesRead();
      // The loan rows are in the list (100 lent, 60 paid back), and the Dashboard leaves them out.
      expectMoney(expect, before.all.spending, 250, 'every expense row');
      expectMoney(expect, before.all.income, 2060, 'every income row');
      expect(await mayOnDashboard()).toEqual({ income: 2000, spending: 150 });
      expectMoney(expect, before.counted.spending, 150, 'spending as the badges read it');
      expectMoney(expect, before.counted.income, 2000, 'income as the badges read it');
      // The scan reads the same flag off the same rows, stored as 1 or as true.
      expect(before.loanCategories).toEqual(['Lent out', 'Paid back']);

      // Forgiving the rest is spending, in a category that holds no loans: both count it.
      await forgive(api, expect, ana, { currency: 'EUR', category_id: gifts, date: '2026-05-20' });
      const after = await mayAsBadgesRead();
      expect(await mayOnDashboard()).toEqual({ income: 2000, spending: 190 });
      expectMoney(expect, after.counted.spending, 190, 'spending with the forgive row');
      expectMoney(expect, after.counted.income, 2000, 'income with the forgive row');
    }
  ),
];
