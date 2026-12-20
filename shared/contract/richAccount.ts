/**
 * A rich account for the backup round trip (worker/test/backup-every-table.test.ts and
 * frontend/src/core/storage/__tests__/backupEveryStore.test.ts): the contract's own seed,
 * fillProfile, in both profiles, and on top of it the rows fillProfile does not make. The people
 * ledger with a forgive row, a loan with bank terms, a dated extra payment, insurance and a fee, a
 * bill that pays that loan and is paid, and the key of a quick entry deleted since (a tombstone)
 * beside one still there.
 *
 * Households exist only in the Worker; `fillHousehold` there shares the first profile with one.
 */
import { addCategory, addTransaction, listTransactions, transactionForm } from './helpers';
import { added, expectOk } from './types';
import type { ContractApi, Expect, Json, Owned } from './types';
import { billForm } from './scenarios/bills';
import { BANK_LOAN } from './scenarios/loans';
import { fillProfile } from './scenarios/profiles';

export const KEPT_KEY = 'zz-backup-key-kept-0001';
export const DELETED_KEY = 'zz-backup-key-gone-0002';

/** Both profiles filled; answers what each owns, as fillProfile does. */
export async function fillRichAccount(
  api: ContractApi,
  expect: Expect
): Promise<{ mine: Owned; theirs: Owned }> {
  const mine = await fillProfile(api, expect);
  const theirs = await fillProfile(api.other, expect);
  const everyday = mine.accounts![0];

  // The people ledger: Ana borrowed 100 and paid 60 back, and the rest is forgiven as a gift.
  const loanOut = await added(api, expect, '/api/categories', {
    name: 'Lent out',
    type: 'expense',
    color: '#f59e0b',
    icon: 'arrow-left-right',
    holds_loans: true,
    exclude_from_totals: true,
  });
  const loanIn = await added(api, expect, '/api/categories', {
    name: 'Paid back',
    type: 'income',
    color: '#10b981',
    icon: 'arrow-left-right',
    holds_loans: true,
    exclude_from_totals: true,
  });
  const gifts = await addCategory(api, expect, 'Gifts');
  const person = await api.post('/api/people', { name: 'Ana Zzbackup' });
  expectOk(expect, person, 'POST /api/people');
  const ana = person.body.id as number;
  await addTransaction(api, expect, {
    description: 'Concert tickets for Ana',
    amount: 100,
    date: '2026-05-01',
    account_id: everyday,
    category_id: loanOut,
    person_id: ana,
    loan_role: 'lent',
  });
  await addTransaction(api, expect, {
    type: 'income',
    description: 'Ana paid back',
    amount: 60,
    date: '2026-05-02',
    account_id: everyday,
    category_id: loanIn,
    person_id: ana,
    loan_role: 'repaid',
  });
  expectOk(
    expect,
    await api.post(`/api/people/${ana}/forgive`, {
      currency: 'EUR',
      category_id: gifts,
      date: '2026-05-20',
    }),
    'POST /api/people/:id/forgive'
  );

  // A bank loan: annuity with a residual, its bank's interest method and rounding, a payout date,
  // six interest-only months, a dated extra payment, an insurance policy and a fee.
  const flat = await added(api, expect, '/api/loans', { ...BANK_LOAN, interest_only_months: 6 });
  expectOk(
    expect,
    await api.post(`/api/loans/${flat}/prepayments`, {
      amount: 5000,
      note: 'bonus',
      paid_on: '2040-03-27',
    }),
    'POST a dated extra payment'
  );
  expectOk(
    expect,
    await api.post(`/api/loans/${flat}/insurances`, {
      name: 'Property',
      yearly_amount: 240,
      renewal_date: '2040-01-08',
      until_loan_end: 0,
    }),
    'POST the insurance policy'
  );
  expectOk(
    expect,
    await api.post(`/api/loans/${flat}/fees`, {
      date: '2040-01-08',
      amount: 500,
      note: 'Paperwork',
    }),
    'POST the fee'
  );

  // The bill that pays it, paid with Mark paid: a bill payment naming the expense it wrote.
  const loanBill = await added(
    api,
    expect,
    '/api/bills',
    billForm({ name: 'Flat loan', amount: 640, loan_id: flat, payee_pattern: 'zz mortgage bank' })
  );
  expectOk(expect, await api.post(`/api/bills/${loanBill}/mark-paid`, {}), 'POST mark-paid');

  // Two quick entries sent with keys: one kept, one deleted since, which leaves a tombstone.
  await added(
    api,
    expect,
    '/api/transactions',
    transactionForm({
      description: 'Kept quick entry',
      amount: 4.5,
      account_id: everyday,
      client_key: KEPT_KEY,
    })
  );
  const gone = await added(
    api,
    expect,
    '/api/transactions',
    transactionForm({
      description: 'Deleted quick entry',
      amount: 6.5,
      account_id: everyday,
      client_key: DELETED_KEY,
    })
  );
  expectOk(expect, await api.delete(`/api/transactions/${gone}`), 'DELETE the keyed entry');

  const rows = await listTransactions(api, expect);
  return {
    mine: {
      loans: [...mine.loans!, flat],
      accounts: mine.accounts,
      transactions: rows.map((r: Json) => r.id as number),
    },
    theirs,
  };
}

/** The Worker's households: the first profile shared with one its owner made. */
export async function fillHousehold(api: ContractApi, expect: Expect): Promise<number> {
  const made = await api.post('/api/households', { name: 'Zz Backup House' });
  expectOk(expect, made, 'POST /api/households');
  const household = (made.body.id ?? made.body.household?.id) as number;
  expectOk(
    expect,
    await api.put(`/api/profiles/${api.profile}/visibility`, {
      visibility: 'household_shared',
      household_id: household,
    }),
    'PUT the visibility'
  );
  return household;
}
