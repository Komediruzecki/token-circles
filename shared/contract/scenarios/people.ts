import { addCategory, addTransaction, expectMoney, listTransactions } from '../helpers';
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
];
