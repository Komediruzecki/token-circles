/**
 * A payment the person added and the bank's line for it become one (shared/joinedLines.ts): the
 * line joins the person's row as one of its sources, no second row is made, and nothing of the
 * person's row changes. Separate gives the line its own row again. Every name and amount is
 * invented.
 */
import { addDays } from '../../calendarMonths';
import { ROW_GUARD_MESSAGES } from '../../rowGuard';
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

/** Date, description, amount, category, means of payment, type, notes, state, external id. */
const MAPPING = {
  date: 0,
  description: 1,
  amount: 2,
  category: 3,
  means_of_payment: 4,
  type: 5,
  notes: 6,
  state: 7,
  external_id: 8,
};

const ACCOUNTS = ['Checking', 'Jar'] as const;

const statementOf = (ref: string, accounts: string[]) => ({
  source: { kind: 'csv', ref, statement: true },
  statementAccounts: accounts,
});

async function run(
  api: ContractApi,
  expect: Expect,
  rows: string[][],
  fields: Record<string, unknown> = {}
): Promise<Json> {
  const reply = await api.post('/api/import/execute', {
    rows,
    mapping: MAPPING,
    categoryTypes: Object.fromEntries(ACCOUNTS.map((name) => [name, 'account'])),
    defaultCurrency: 'EUR',
    ...fields,
  });
  expectOk(expect, reply, 'POST /api/import/execute');
  return reply.body;
}

/** A statement of Checking's lines, each with its own account. */
function onChecking(ref: string, rows: string[][]) {
  return statementOf(
    ref,
    rows.map(() => 'Checking')
  );
}

async function transaction(api: ContractApi, expect: Expect, id: number): Promise<Json> {
  const reply = await api.get(`/api/transactions/${id}`);
  expectOk(expect, reply, `GET /api/transactions/${id}`);
  return reply.body;
}

/** What a join must leave as it was. */
const ownView = (row: Json) => ({
  type: row.type,
  date: String(row.date).slice(0, 10),
  description: row.description,
  amount: Math.abs(Number(row.amount)),
  account_id: row.account_id,
  transfer_account_id: row.transfer_account_id ?? null,
  category_id: row.category_id ?? null,
  notes: row.notes ?? '',
  beneficiary: row.beneficiary ?? '',
  person_id: row.person_id ?? null,
  loan_role: row.loan_role ?? null,
  reconciled: Number(row.reconciled ?? 0),
});

/** The lines a row holds, as its details list them. */
async function linesOf(api: ContractApi, expect: Expect, id: number): Promise<Json[]> {
  const row = await transaction(api, expect, id);
  expect(Array.isArray(row.joined_lines), JSON.stringify(row)).toBe(true);
  return (row.joined_lines as Json[]).map((line) => ({
    date: line.date,
    description: line.description,
    label: line.label,
  }));
}

async function logImport(api: ContractApi, expect: Expect, importId: string): Promise<number> {
  const logged = await api.post('/api/import-logs', {
    import_id: importId,
    source: `${importId}.csv`,
    imported: 1,
    duplicates_skipped: 0,
    accounts_created: 0,
    categories_created: 0,
  });
  expectOk(expect, logged, 'POST /api/import-logs');
  return logged.body.id as number;
}

async function undo(api: ContractApi, expect: Expect, importId: string): Promise<void> {
  const id = await logImport(api, expect, importId);
  expectOk(expect, await api.delete(`/api/import-logs/${id}`), 'DELETE /api/import-logs/:id');
}

async function separate(
  api: ContractApi,
  expect: Expect,
  id: number,
  body: Record<string, unknown> = {}
): Promise<Json> {
  const reply = await api.post(`/api/transactions/${id}/separate`, body);
  expectOk(expect, reply, `POST /api/transactions/${id}/separate`);
  return reply.body;
}

/** Kino s Anom, typed on the last day of March under Fun, with a note and a payee. */
async function kino(api: ContractApi, expect: Expect) {
  const checking = await account(api, expect, 'Checking', 1000);
  const fun = await addCategory(api, expect, 'Fun');
  const id = await addTransaction(api, expect, {
    description: 'Kino s Anom',
    amount: 12,
    date: '2026-03-31',
    account_id: checking,
    category_id: fun,
    notes: 'Row 7, seats 3 and 4',
    beneficiary: 'Example Cinema',
  });
  return { checking, fun, id };
}

/** The bank's line for it, booked on the 1st of April. */
const CINEMA = [['2026-04-01', 'CINESTAR 0042 ZAGREB', '-12.00', '', 'Checking', 'Expense', '']];

export const joinAdded = [
  scenario(
    "the bank's line joins the payment the person added: one row, all of it theirs",
    async (api, expect) => {
      const { checking, fun, id } = await kino(api, expect);
      const before = ownView(await transaction(api, expect, id));
      const statement = onChecking('april.csv', CINEMA);

      // The preview names the pair, and that nothing speaks against it.
      const preview = await run(api, expect, CINEMA, { ...statement, dry_run: true });
      expect(preview).toMatchObject({ imported: 1, joined: 0 });
      expect(preview.join_pairs).toEqual([
        {
          row: 0,
          transaction_id: id,
          sure: true,
          joined: false,
          line: {
            date: '2026-04-01',
            description: 'CINESTAR 0042 ZAGREB',
            amount: 12,
            currency: 'EUR',
          },
          transaction: {
            date: '2026-03-31',
            description: 'Kino s Anom',
            category_id: fun,
            category: 'Fun',
            filled: null,
          },
        },
      ]);
      // The same dry run with the pair joined counts no new row.
      const asked = await run(api, expect, CINEMA, {
        ...statement,
        dry_run: true,
        joins: [{ row: 0, transaction_id: id }],
      });
      expect(asked).toMatchObject({ imported: 0, joined: 1, joined_indices: [0] });
      expect(asked.imported_indices).toEqual([]);

      const done = await run(api, expect, CINEMA, {
        ...statement,
        importId: 'join-cinema',
        joins: [{ row: 0, transaction_id: id }],
      });
      expect(done).toMatchObject({ imported: 0, joined: 1, joined_indices: [0], join_lost: [] });
      expect(done.issues.map((issue: Json) => issue.kind)).toEqual(['joined']);
      expect(done.issues[0].message).toBe('1 row joined a payment you added (Kino s Anom).');

      const rows = await listTransactions(api, expect);
      expect(rows.map((row) => row.id)).toEqual([id]);
      expect(ownView(await transaction(api, expect, id))).toEqual(before);
      expect(rows[0].source_count ?? 0).toBe(0);
      expect(await linesOf(api, expect, id)).toEqual([
        { date: '2026-04-01', description: 'CINESTAR 0042 ZAGREB', label: 'Bank line' },
      ]);
      expectMoney(expect, await balanceOf(api, expect, checking), 988, 'Checking');

      // The same statement again: all of it is here, and nothing asks.
      const again = await run(api, expect, CINEMA, { ...statement, importId: 'join-again' });
      expect(again).toMatchObject({ imported: 0, duplicates: 1, joined: 0, join_pairs: [] });
      expect(again.issues).toEqual([]);
      // No transfer to check, and no linked transfer to unlink.
      const reviews = await api.get('/api/transfer-reviews');
      expectOk(expect, reviews, 'GET /api/transfer-reviews');
      expect(reviews.body.items).toEqual([]);
      expect((await api.post(`/api/transactions/${id}/unlink`, {})).status).toBe(409);
    }
  ),

  scenario(
    'a caller that sends nothing about joins gets every row, the look-alikes named',
    async (api, expect) => {
      const { checking, id } = await kino(api, expect);
      const done = await run(api, expect, CINEMA, {
        ...onChecking('april.csv', CINEMA),
        importId: 'join-none',
      });
      expect(done).toMatchObject({ imported: 1, joined: 0 });
      expect(done.join_pairs).toMatchObject([{ row: 0, transaction_id: id, joined: false }]);
      expect(done.issues.map((issue: Json) => issue.kind)).toEqual(['look_alike']);
      expect(await listTransactions(api, expect)).toHaveLength(2);
      expectMoney(expect, await balanceOf(api, expect, checking), 976, 'Checking, counted twice');
    }
  ),

  scenario(
    'a line the import would file elsewhere asks; the catch-all and no category speak against nothing',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 1000);
      const fun = await addCategory(api, expect, 'Fun');
      const health = await addCategory(api, expect, 'Health');
      const other = await addCategory(api, expect, 'Other');
      // The person files the cinema under Fun, and remembers it so.
      await added(api, expect, '/api/remembered', {
        match: 'word',
        text: 'cinestar',
        category_id: fun,
      });
      const typed = async (description: string, amount: number, category_id: number | null) =>
        addTransaction(api, expect, {
          description,
          amount,
          date: '2026-03-31',
          account_id: checking,
          category_id,
        });
      const health1 = await typed('Ljekarna', 7, health);
      const plain = await typed('Cinema tickets', 8, null);
      const odd = await typed('Cinema snacks', 9, other);
      const lines = [
        ['2026-04-01', 'CINESTAR 0042 ZAGREB', '-7.00', '', 'Checking', 'Expense', ''],
        ['2026-04-01', 'CINESTAR 0042 ZAGREB', '-8.00', '', 'Checking', 'Expense', ''],
        ['2026-04-02', 'CINESTAR 0042 ZAGREB', '-9.00', '', 'Checking', 'Expense', ''],
      ];
      const statement = onChecking('april.csv', lines);
      const preview = await run(api, expect, lines, { ...statement, dry_run: true });
      expect(
        (preview.join_pairs as Json[]).map((pair) => [pair.row, pair.transaction_id, pair.sure])
      ).toEqual([
        [0, health1, false],
        [1, plain, true],
        [2, odd, true],
      ]);

      // A Sync joins the sure ones and imports the one that asks.
      const synced = await run(api, expect, lines, {
        ...statement,
        importId: 'join-sync',
        joins: 'sure',
      });
      expect(synced).toMatchObject({ imported: 1, joined: 2, joined_indices: [1, 2] });
      expect(synced.imported_indices).toEqual([0]);
      expect(await listTransactions(api, expect)).toHaveLength(4);
      expectMoney(expect, await balanceOf(api, expect, checking), 1000 - 24 - 7, 'Checking');
    }
  ),

  scenario(
    "a typed transfer: each account's statement joins its own side, in either order, in one file or two",
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 1000);
      const jar = await account(api, expect, 'Jar', 0);
      const move = (date: string) =>
        addTransaction(api, expect, {
          type: 'transfer',
          description: 'To the jar',
          amount: 40,
          date,
          account_id: checking,
          transfer_account_id: jar,
        });
      const out = (date: string) => [
        date,
        'Card payment 4411',
        '-40.00',
        '',
        'Checking',
        'Expense',
        '',
      ];
      const into = (date: string) => [date, 'Top-up 4411', '40.00', '', 'Jar', 'Income', ''];

      // Two files, the jar's first.
      const first = await move('2026-03-30');
      const before = ownView(await transaction(api, expect, first));
      const jarFirst = await run(api, expect, [into('2026-04-01')], {
        ...statementOf('jar.csv', ['Jar']),
        importId: 'join-jar',
        joins: [{ row: 0, transaction_id: first }],
      });
      expect(jarFirst).toMatchObject({ imported: 0, joined: 1 });
      const checkingNext = await run(api, expect, [out('2026-03-31')], {
        ...statementOf('checking.csv', ['Checking']),
        importId: 'join-checking',
        joins: [{ row: 0, transaction_id: first }],
      });
      expect(checkingNext).toMatchObject({ imported: 0, joined: 1 });
      expect(ownView(await transaction(api, expect, first))).toEqual(before);
      expect((await linesOf(api, expect, first)).map((line) => line.description).sort()).toEqual([
        'Card payment 4411',
        'Top-up 4411',
      ]);

      // One file with both statements' lines.
      const second = await move('2026-04-10');
      const both = [out('2026-04-11'), into('2026-04-12')];
      const preview = await run(api, expect, both, {
        ...statementOf('both.csv', ['Checking', 'Jar']),
        dry_run: true,
      });
      expect((preview.join_pairs as Json[]).map((pair) => [pair.row, pair.transaction_id])).toEqual(
        [
          [0, second],
          [1, second],
        ]
      );
      const together = await run(api, expect, both, {
        ...statementOf('both.csv', ['Checking', 'Jar']),
        importId: 'join-both',
        joins: [
          { row: 0, transaction_id: second },
          { row: 1, transaction_id: second },
        ],
      });
      expect(together).toMatchObject({ imported: 0, joined: 2, linked: 0 });
      expect(await listTransactions(api, expect)).toHaveLength(2);
      expectMoney(expect, await balanceOf(api, expect, checking), 920, 'Checking');
      expectMoney(expect, await balanceOf(api, expect, jar), 80, 'Jar');
    }
  ),

  scenario(
    'a sheet row joined by a statement line, and the other way round, each import undone in either order',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 1000);
      const fun = await addCategory(api, expect, 'Fun');
      const sheetRow = [
        ['2026-03-31', 'Kino s Anom', '-12.00', 'Fun', 'Checking', 'Expense', 'Row 7'],
      ];
      const sheet = { source: { kind: 'sheet', ref: 'sheet-1' } };
      const sheetRun = await run(api, expect, sheetRow, { ...sheet, importId: 'join-sheet' });
      expect(sheetRun).toMatchObject({ imported: 1 });
      const [row] = await listTransactions(api, expect);
      const before = ownView(row);
      expect(before.category_id).toBe(fun);

      const statement = onChecking('april.csv', CINEMA);
      const joinIt = (importId: string) =>
        run(api, expect, CINEMA, {
          ...statement,
          importId,
          joins: [{ row: 0, transaction_id: row.id }],
        });
      expect(await joinIt('join-bank')).toMatchObject({ imported: 0, joined: 1 });
      expect(ownView(await transaction(api, expect, row.id))).toEqual(before);
      // One row from one sheet row: it is no linked transfer.
      expect((await transaction(api, expect, row.id)).source_count).toBe(1);
      expect((await api.post(`/api/transactions/${row.id}/unlink`, {})).status).toBe(409);

      // Undoing the statement takes the line away and leaves the row as it was.
      await undo(api, expect, 'join-bank');
      expect(ownView(await transaction(api, expect, row.id))).toEqual(before);
      expect(await linesOf(api, expect, row.id)).toEqual([]);
      expect(await listTransactions(api, expect)).toHaveLength(1);

      // Joined again, then the sheet undone: the line stays, as its own row.
      expect(await joinIt('join-bank-2')).toMatchObject({ imported: 0, joined: 1 });
      await undo(api, expect, 'join-sheet');
      const left = await listTransactions(api, expect);
      expect(left.map((t) => [t.description, t.date.slice(0, 10)])).toEqual([
        ['CINESTAR 0042 ZAGREB', '2026-04-01'],
      ]);
      expectMoney(expect, await balanceOf(api, expect, checking), 988, 'Checking');
      // Undone too, nothing is left.
      await undo(api, expect, 'join-bank-2');
      expect(await listTransactions(api, expect)).toEqual([]);
      expect((await api.stored(api.profile))['transaction sources']).toBe(0);
      expect((await api.stored(api.profile))['transfer reviews']).toBe(0);

      // The other way round: the statement first, then the sheet's row joins its line's row.
      expect(
        await run(api, expect, CINEMA, { ...statement, importId: 'bank-first' })
      ).toMatchObject({ imported: 1 });
      const [bankRow] = await listTransactions(api, expect);
      // The bank's row had no category: it takes the one the sheet gives it.
      const bankBefore = { ...ownView(bankRow), category_id: fun };
      const fromSheet = await run(api, expect, sheetRow, {
        ...sheet,
        importId: 'sheet-second',
        joins: [{ row: 0, transaction_id: bankRow.id }],
      });
      expect(fromSheet).toMatchObject({ imported: 0, joined: 1 });
      expect(ownView(await transaction(api, expect, bankRow.id))).toEqual(bankBefore);
      expect(await linesOf(api, expect, bankRow.id)).toEqual([
        { date: '2026-03-31', description: 'Kino s Anom', label: 'Sheet row' },
      ]);
      // The bank's own import undone: the sheet's row stays, as its own row, filed as it said.
      await undo(api, expect, 'bank-first');
      const kept = await listTransactions(api, expect);
      expect(kept.map((t) => [t.description, t.category_id])).toEqual([['Kino s Anom', fun]]);
      await undo(api, expect, 'sheet-second');
      expect(await listTransactions(api, expect)).toEqual([]);
      expectMoney(expect, await balanceOf(api, expect, checking), 1000, 'Checking');
    }
  ),

  scenario(
    'three equal coffees in the statement and one typed: one joins, two come in',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 100);
      const id = await addTransaction(api, expect, {
        description: 'Coffee with Iva',
        amount: 2.5,
        date: '2026-03-31',
        account_id: checking,
      });
      const coffees = ['2026-03-30', '2026-04-01', '2026-04-03'].map((date) => [
        date,
        'CAFFE BAR 12',
        '-2.50',
        '',
        'Checking',
        'Expense',
        '',
      ]);
      const statement = onChecking('april.csv', coffees);
      const preview = await run(api, expect, coffees, { ...statement, dry_run: true });
      expect((preview.join_pairs as Json[]).map((pair) => [pair.row, pair.transaction_id])).toEqual(
        [[0, id]]
      );
      const done = await run(api, expect, coffees, {
        ...statement,
        importId: 'join-coffee',
        joins: [{ row: 0, transaction_id: id }],
      });
      expect(done).toMatchObject({ imported: 2, joined: 1, joined_indices: [0] });
      expect(await listTransactions(api, expect)).toHaveLength(3);
      expectMoney(expect, await balanceOf(api, expect, checking), 92.5, 'Checking');
      // Asked again for the same pair, nothing changes: the line is here.
      expect(
        await run(api, expect, coffees, {
          ...statement,
          importId: 'join-coffee-2',
          joins: [{ row: 0, transaction_id: id }],
        })
      ).toMatchObject({ imported: 0, joined: 0, duplicates: 3 });
    }
  ),

  scenario(
    "a pending line joins, then books later and dearer: the person's date and words stay, the amount is the bank's",
    async (api, expect) => {
      const { checking, id } = await kino(api, expect);
      const pending = [
        [
          '2026-04-01',
          'CINESTAR 0042 ZAGREB',
          '-12.00',
          '',
          'Checking',
          'Expense',
          '',
          'pending',
          'tx-77',
        ],
      ];
      const booked = [
        [
          '2026-04-03',
          'CINESTAR 0042 ZAGREB',
          '-12.40',
          '',
          'Checking',
          'Expense',
          '',
          'booked',
          'tx-77',
        ],
      ];
      const bank = {
        source: { kind: 'bank_api', ref: 'example-bank', statement: true },
        statementAccounts: ['Checking'],
      };
      expect(
        await run(api, expect, pending, {
          ...bank,
          importId: 'pend',
          joins: [{ row: 0, transaction_id: id }],
        })
      ).toMatchObject({ imported: 0, joined: 1 });
      const after = await run(api, expect, booked, { ...bank, importId: 'booked' });
      expect(after).toMatchObject({ imported: 0, booked: 1, joined: 0 });
      const row = await transaction(api, expect, id);
      expect(String(row.date).slice(0, 10)).toBe('2026-03-31');
      expect(row.description).toBe('Kino s Anom');
      expectMoney(expect, Math.abs(row.amount), 12.4, 'the booked amount');
      expectMoney(expect, await balanceOf(api, expect, checking), 987.6, 'Checking');
      expect(await linesOf(api, expect, id)).toEqual([
        { date: '2026-04-03', description: 'CINESTAR 0042 ZAGREB', label: 'Bank line' },
      ]);
    }
  ),

  scenario(
    'a line inside a checked period joins and does not wait, and the check reads the same',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 1000);
      const early = await addTransaction(api, expect, {
        description: 'Kino s Anom',
        amount: 12,
        date: '2026-03-29',
        account_id: checking,
      });
      const late = await addTransaction(api, expect, {
        description: 'Ljekarna',
        amount: 7,
        date: '2026-04-02',
        account_id: checking,
      });
      // The check on the 31st: the typed Kino is before it, Ljekarna after.
      const saved = await api.post(`/api/accounts/${checking}/anchors`, {
        as_of_date: '2026-03-31',
        balance: 988,
      });
      expectOk(expect, saved, 'POST anchors');
      const drift = async () => {
        const reply = await api.get(`/api/accounts/${checking}/anchors`);
        expectOk(expect, reply, 'GET anchors');
        return (reply.body.anchors as Json[]).map((a) => [a.as_of_date, a.drift, a.flagged]);
      };
      const checked = await drift();
      // The bank booked Kino after the check, and Ljekarna before it.
      const lines = [
        ['2026-04-01', 'CINESTAR 0042 ZAGREB', '-12.00', '', 'Checking', 'Expense', ''],
        ['2026-03-30', 'LJEKARNA 7', '-7.00', '', 'Checking', 'Expense', ''],
      ];
      const done = await run(api, expect, lines, {
        ...onChecking('april.csv', lines),
        importId: 'join-checked',
        joins: [
          { row: 0, transaction_id: early },
          { row: 1, transaction_id: late },
        ],
      });
      expect(done).toMatchObject({ imported: 0, joined: 2, waiting_at_checks: { total: 0 } });
      expect(await drift()).toEqual(checked);
      expectMoney(expect, await balanceOf(api, expect, checking), 981, 'Checking');
      // Without the join, the line before the check would wait there.
      const reply = await api.get('/api/transfer-reviews/checked-period');
      expectOk(expect, reply, 'GET checked-period');
      expect(JSON.stringify(reply.body)).not.toContain('LJEKARNA');
    }
  ),

  scenario(
    'a bill paid with Mark paid, and one autopay recorded, each end paid once with the bank line',
    async (api, expect) => {
      const today = isoDay(new Date());
      const everyday = await account(api, expect, 'Checking', 500);
      const streaming = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Example Streaming', amount: 9.99, dueDate: today, account_id: everyday })
      );
      const recorded = await api.post(`/api/bills/${streaming}/mark-paid`, { kind: 'recorded' });
      expectOk(expect, recorded, 'POST mark-paid, recorded');
      const [expense] = await listTransactions(api, expect);
      const line = [[today, 'EXAMPLE STREAMING 4411', '-9.99', '', 'Checking', 'Expense', '']];
      const done = await run(api, expect, line, {
        ...onChecking('bill.csv', line),
        importId: 'join-bill',
        joins: [{ row: 0, transaction_id: expense.id }],
      });
      expect(done).toMatchObject({ imported: 0, joined: 1 });
      const checks = await api.get('/api/bills/payments-to-check');
      expectOk(expect, checks, 'GET payments-to-check');
      expect(checks.body.checks).toEqual([]);
      const payments = await api.get(`/api/bills/${streaming}/payments`);
      expect(payments.body.payments).toEqual([
        expect.objectContaining({ kind: 'recorded', transaction_id: expense.id }),
      ]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 490.01, 'Checking');
    }
  ),

  scenario('an autopay expense the bank line joins pays its bill once', async (api, expect) => {
    const today = isoDay(new Date());
    const everyday = await account(api, expect, 'Checking', 500);
    const gym = await added(
      api,
      expect,
      '/api/bills',
      billForm({
        name: 'Example Gym',
        amount: 30,
        dueDate: today,
        autopay: true,
        type: 'subscription',
        account_id: everyday,
      })
    );
    const bills = await api.get('/api/bills');
    expectOk(expect, bills, 'GET /api/bills');
    const [expense] = await listTransactions(api, expect);
    expect(expense).toMatchObject({ description: 'Example Gym' });
    const line = [[addDays(today, 0), 'EXAMPLE GYM 9001', '-30.00', '', 'Checking', 'Expense', '']];
    const preview = await run(api, expect, line, { ...onChecking('gym.csv', line), dry_run: true });
    expect(preview.join_pairs).toMatchObject([{ row: 0, transaction_id: expense.id }]);
    const done = await run(api, expect, line, {
      ...onChecking('gym.csv', line),
      importId: 'join-gym',
      joins: [{ row: 0, transaction_id: expense.id }],
    });
    expect(done).toMatchObject({ imported: 0, joined: 1 });
    expectOk(expect, await api.get('/api/bills'), 'GET /api/bills again');
    const payments = await api.get(`/api/bills/${gym}/payments`);
    expect(payments.body.payments).toEqual([
      expect.objectContaining({ kind: 'autopay', transaction_id: expense.id }),
    ]);
    expect(await listTransactions(api, expect)).toHaveLength(1);
    expect(await linesOf(api, expect, expense.id)).toHaveLength(1);
    expectMoney(expect, await balanceOf(api, expect, everyday), 470, 'Checking');
  }),

  scenario(
    'a loan row keeps its person and role when the bank line joins it',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 500);
      const lent = await added(api, expect, '/api/categories', {
        name: 'Lent out',
        type: 'expense',
        color: '#aa5500',
        icon: 'tag',
        holds_loans: true,
        exclude_from_totals: true,
      });
      const ana = (await api.post('/api/people', { name: 'Ana' })).body.id as number;
      const id = await addTransaction(api, expect, {
        description: 'Concert tickets for Ana',
        amount: 100,
        date: '2026-03-31',
        account_id: checking,
        category_id: lent,
        person_id: ana,
        loan_role: 'lent',
      });
      const before = ownView(await transaction(api, expect, id));
      const line = [['2026-04-01', 'TICKETS 77', '-100.00', '', 'Checking', 'Expense', '']];
      const done = await run(api, expect, line, {
        ...onChecking('april.csv', line),
        importId: 'join-loan',
        joins: [{ row: 0, transaction_id: id }],
      });
      expect(done).toMatchObject({ imported: 0, joined: 1, created_people: [] });
      expect(ownView(await transaction(api, expect, id))).toEqual(before);
      const people = await api.get('/api/people');
      expect((people.body.people as Json[]).map((p) => p.name)).toEqual(['Ana']);
    }
  ),

  scenario(
    "an import into another profile of the household joins that profile's row only",
    async (api, expect) => {
      const mine = await kino(api, expect);
      const theirs = await kino(api.other, expect);
      const preview = await run(api.other, expect, CINEMA, {
        ...onChecking('april.csv', CINEMA),
        dry_run: true,
      });
      expect(preview.join_pairs).toMatchObject([{ row: 0, transaction_id: theirs.id }]);
      // A pair naming a row of another profile never joins.
      const wrong = await run(api.other, expect, CINEMA, {
        ...onChecking('april.csv', CINEMA),
        importId: 'join-wrong',
        dry_run: true,
        joins: [{ row: 0, transaction_id: mine.id }],
      });
      expect(wrong).toMatchObject({ imported: 1, joined: 0 });
      const done = await run(api.other, expect, CINEMA, {
        ...onChecking('april.csv', CINEMA),
        importId: 'join-other',
        joins: [{ row: 0, transaction_id: theirs.id }],
      });
      expect(done).toMatchObject({ imported: 0, joined: 1 });
      expect(await linesOf(api.other, expect, theirs.id)).toHaveLength(1);
      expect(await linesOf(api, expect, mine.id)).toEqual([]);
      expect((await api.stored(api.profile))['transaction sources']).toBe(0);
    }
  ),

  scenario(
    'Separate gives the line its own row, filed as the import would file it, and the two never join again',
    async (api, expect) => {
      const { checking, fun, id } = await kino(api, expect);
      const tickets = await addCategory(api, expect, 'Tickets');
      await added(api, expect, '/api/remembered', {
        match: 'word',
        text: 'cinestar',
        category_id: tickets,
      });
      const before = ownView(await transaction(api, expect, id));
      const statement = onChecking('april.csv', CINEMA);
      await run(api, expect, CINEMA, {
        ...statement,
        importId: 'join-sep',
        joins: [{ row: 0, transaction_id: id }],
      });
      const [line] = (await transaction(api, expect, id)).joined_lines as Json[];

      const dry = await separate(api, expect, id, { source_id: line.source_id, dry_run: true });
      expect(dry).toMatchObject({
        dry_run: true,
        transaction_id: id,
        separated_transaction_id: null,
        row: { description: 'CINESTAR 0042 ZAGREB', date: '2026-04-01', category_id: tickets },
      });
      expect(await listTransactions(api, expect)).toHaveLength(1);

      const done = await separate(api, expect, id, { source_id: line.source_id });
      expect(done.separated_transaction_id).toEqual(expect.any(Number));
      const own = await transaction(api, expect, done.separated_transaction_id);
      expect(own).toMatchObject({
        description: 'CINESTAR 0042 ZAGREB',
        category_id: tickets,
        account_id: checking,
      });
      expect(String(own.date).slice(0, 10)).toBe('2026-04-01');
      expect(ownView(await transaction(api, expect, id))).toEqual({ ...before, category_id: fun });
      expect(await linesOf(api, expect, id)).toEqual([]);
      expectMoney(expect, await balanceOf(api, expect, checking), 976, 'Checking');

      // Separated, then separated again on another device: it is no longer joined.
      const twice = await api.post(`/api/transactions/${id}/separate`, {
        source_id: line.source_id,
      });
      expect(twice.status).toBe(409);
      // The statement again: the line is its own row now, and nothing asks to join it.
      const again = await run(api, expect, CINEMA, { ...statement, importId: 'join-sep-again' });
      expect(again).toMatchObject({ imported: 0, duplicates: 1, join_pairs: [] });
      // Undoing the import takes the line's row, and the person's row stays.
      await undo(api, expect, 'join-sep');
      expect((await listTransactions(api, expect)).map((t) => t.id)).toEqual([id]);
    }
  ),

  scenario(
    'two devices: a row changed or gone between the preview and the import comes in as its own',
    async (api, expect) => {
      const { checking, id } = await kino(api, expect);
      const ljekarna = await addTransaction(api, expect, {
        description: 'Ljekarna',
        amount: 7,
        date: '2026-03-31',
        account_id: checking,
      });
      const lines = [
        CINEMA[0]!,
        ['2026-04-01', 'LJEKARNA 7', '-7.00', '', 'Checking', 'Expense', ''],
      ];
      const statement = onChecking('april.csv', lines);
      const preview = await run(api, expect, lines, { ...statement, dry_run: true });
      expect(preview.join_pairs).toHaveLength(2);
      // On the other device: Kino is now 15.00, Ljekarna deleted.
      expectOk(expect, await api.put(`/api/transactions/${id}`, { amount: 15 }), 'PUT');
      expectOk(expect, await api.delete(`/api/transactions/${ljekarna}`), 'DELETE');
      const done = await run(api, expect, lines, {
        ...statement,
        importId: 'join-raced',
        joins: [
          { row: 0, transaction_id: id },
          { row: 1, transaction_id: ljekarna },
        ],
      });
      expect(done).toMatchObject({ imported: 2, joined: 0 });
      expect(done.join_lost).toEqual([
        { row: 0, transaction_id: id },
        { row: 1, transaction_id: ljekarna },
      ]);
      expect(done.issues.find((issue: Json) => issue.kind === 'join_lost')?.message).toBe(
        '2 rows came in as their own: the payments they were to join changed or are gone.'
      );

      // A row gone between opening its details and Separate.
      const third = await addTransaction(api, expect, {
        description: 'Kiosk',
        amount: 3,
        date: '2026-04-05',
        account_id: checking,
      });
      const kiosk = [['2026-04-06', 'TISAK 11', '-3.00', '', 'Checking', 'Expense', '']];
      await run(api, expect, kiosk, {
        ...onChecking('kiosk.csv', kiosk),
        importId: 'join-kiosk',
        joins: [{ row: 0, transaction_id: third }],
      });
      const [line] = (await transaction(api, expect, third)).joined_lines as Json[];
      expectOk(expect, await api.delete(`/api/transactions/${third}`), 'DELETE the joined row');
      const gone = await api.post(`/api/transactions/${third}/separate`, {
        source_id: line.source_id,
      });
      expect(gone.status).toBe(404);
      // Deleted, the joined row keeps its line out of the next import.
      const later = await run(api, expect, kiosk, {
        ...onChecking('kiosk.csv', kiosk),
        importId: 'k2',
      });
      expect(later).toMatchObject({ imported: 0, duplicates: 1 });
      expect((await api.stored(api.profile))['transfer reviews']).toBe(0);
    }
  ),

  scenario('a backup keeps a joined row joined, and Separate still works', async (api, expect) => {
    const { id } = await kino(api, expect);
    await run(api, expect, CINEMA, {
      ...onChecking('april.csv', CINEMA),
      importId: 'join-backup',
      joins: [{ row: 0, transaction_id: id }],
    });
    const taken = await api.unscoped.get('/api/export');
    expectOk(expect, taken, 'GET /api/export');
    expectOk(expect, await api.unscoped.post('/api/import', taken.body), 'POST /api/import');
    const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
    const back = api.as(me.id as number);
    const [row] = await listTransactions(back, expect);
    expect(row.description).toBe('Kino s Anom');
    const [line] = (await transaction(back, expect, row.id)).joined_lines as Json[];
    expect(line).toMatchObject({ description: 'CINESTAR 0042 ZAGREB', label: 'Bank line' });
    const done = await separate(back, expect, row.id, { source_id: line.source_id });
    expect(done.separated_transaction_id).toEqual(expect.any(Number));
    expect(await listTransactions(back, expect)).toHaveLength(2);
  }),

  scenario(
    '300 lines join 300 rows in one import, and come apart in one undo',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 10000);
      const day = (i: number) => addDays('2026-01-01', i % 300);
      const amount = (i: number) => (i + 1).toFixed(2);
      const sheetRows = Array.from({ length: 300 }, (_, i) => [
        day(i),
        `Typed ${i}`,
        `-${amount(i)}`,
        '',
        'Checking',
        'Expense',
        '',
      ]);
      await run(api, expect, sheetRows, {
        source: { kind: 'sheet', ref: 'big' },
        importId: 'big-sheet',
      });
      const typed = await listTransactions(api, expect);
      expect(typed).toHaveLength(300);
      // Every line has a payee the person taught: each row, with none of its own, takes its category.
      const tickets = await addCategory(api, expect, 'Tickets');
      await added(api, expect, '/api/remembered', {
        match: 'word',
        text: 'bank',
        category_id: tickets,
      });
      const lines = sheetRows.map((row) => [
        addDays(row[0]!, 1),
        `BANK ${row[1]}`,
        row[2]!,
        '',
        'Checking',
        'Expense',
        '',
      ]);
      const statement = statementOf(
        'big.csv',
        lines.map(() => 'Checking')
      );
      const preview = await run(api, expect, lines, { ...statement, dry_run: true });
      expect(preview.join_pairs).toHaveLength(300);
      const done = await run(api, expect, lines, {
        ...statement,
        importId: 'big-bank',
        joins: (preview.join_pairs as Json[]).map((pair) => ({
          row: pair.row,
          transaction_id: pair.transaction_id,
        })),
      });
      expect(done).toMatchObject({ imported: 0, joined: 300 });
      const filled = await listTransactions(api, expect);
      expect(filled).toHaveLength(300);
      expect(filled.filter((row) => row.category_id === tickets)).toHaveLength(300);
      expect((await api.stored(api.profile))['transaction sources']).toBe(600);
      await undo(api, expect, 'big-bank');
      expect((await api.stored(api.profile))['transaction sources']).toBe(300);
      expect((await api.stored(api.profile))['transfer reviews']).toBe(0);
      // Undone, every row has no category again.
      const undone = await listTransactions(api, expect);
      expect(undone.filter((row) => (row.category_id ?? null) === null)).toHaveLength(300);
      // Joined again, and the import that brought the rows undone: each line gets a row of its own.
      expect(
        await run(api, expect, lines, { ...statement, importId: 'big-bank-2', joins: 'sure' })
      ).toMatchObject({ imported: 0, joined: 300 });
      await undo(api, expect, 'big-sheet');
      const own = await listTransactions(api, expect);
      expect(own).toHaveLength(300);
      expect(own.filter((row) => String(row.description).startsWith('BANK Typed'))).toHaveLength(
        300
      );
      expect(own.filter((row) => row.category_id === tickets)).toHaveLength(300);
      expect((await api.stored(api.profile))['transaction sources']).toBe(300);
      expect((await api.stored(api.profile))['transfer reviews']).toBe(0);
      expectMoney(expect, await balanceOf(api, expect, checking), 10000 - 45150, 'Checking');
    }
  ),

  scenario(
    'clearing, deleting a profile or an account leaves no joined line behind',
    async (api, expect) => {
      const { checking, id } = await kino(api, expect);
      await run(api, expect, CINEMA, {
        ...onChecking('april.csv', CINEMA),
        importId: 'join-clear',
        joins: [{ row: 0, transaction_id: id }],
      });
      expect((await api.stored(api.profile))['transfer reviews']).toBe(1);
      // The row goes: its line stays out as any deleted row's, and its record goes with it.
      expectOk(expect, await api.delete(`/api/transactions/${id}`), 'DELETE /api/transactions/:id');
      expect((await api.stored(api.profile))['transfer reviews']).toBe(0);
      expect((await api.stored(api.profile))['transaction sources']).toBe(1);
      void checking;

      const other = await kino(api.other, expect);
      await run(api.other, expect, CINEMA, {
        ...onChecking('april.csv', CINEMA),
        importId: 'join-clear-2',
        joins: [{ row: 0, transaction_id: other.id }],
      });
      // Delete all transactions purges every source and record.
      expectOk(expect, await api.other.delete('/api/transactions'), 'DELETE /api/transactions');
      const left = await api.stored(api.other.profile);
      expect([left['transactions'], left['transaction sources'], left['transfer reviews']]).toEqual(
        [0, 0, 0]
      );

      // A profile deleted takes every line and record with it.
      const third = await added(api, expect, '/api/profiles', { name: 'Trip' });
      const trip = api.as(third);
      const tripRow = await kino(trip, expect);
      await run(trip, expect, CINEMA, {
        ...onChecking('april.csv', CINEMA),
        importId: 'join-trip',
        joins: [{ row: 0, transaction_id: tripRow.id }],
      });
      expect((await api.stored(third))['transfer reviews']).toBe(1);
      expectOk(expect, await api.delete(`/api/profiles/${third}`), 'DELETE /api/profiles/:id');
      const gone = await api.stored(third);
      expect([gone['transactions'], gone['transaction sources'], gone['transfer reviews']]).toEqual(
        [0, 0, 0]
      );
    }
  ),

  scenario(
    'a row edited meanwhile on another device stops Separate with the rows-changed answer',
    async (api, expect) => {
      // Separate writes only when the line is still on the row: a line moved off it answers 409.
      const { id } = await kino(api, expect);
      await run(api, expect, CINEMA, {
        ...onChecking('april.csv', CINEMA),
        importId: 'join-guard',
        joins: [{ row: 0, transaction_id: id }],
      });
      const [line] = (await transaction(api, expect, id)).joined_lines as Json[];
      expect((await separate(api, expect, id, { source_id: line.source_id })).dry_run).toBe(false);
      const late = await api.post(`/api/transactions/${id}/separate`, {
        source_id: line.source_id,
      });
      expect(late.status).toBe(409);
      expect(typeof late.body.error).toBe('string');
      void ROW_GUARD_MESSAGES.changed;
    }
  ),

  scenario(
    "a row whose category says nothing takes the line's, and gets its own back when the line goes",
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 1000);
      const tickets = await addCategory(api, expect, 'Tickets');
      const fun = await addCategory(api, expect, 'Fun');
      await added(api, expect, '/api/remembered', {
        match: 'word',
        text: 'cinestar',
        category_id: tickets,
      });
      const typed = (description: string, category_id: number | null) =>
        addTransaction(api, expect, {
          description,
          amount: 12,
          date: '2026-03-31',
          account_id: checking,
          category_id,
        });
      const mark = async (id: number) => {
        const row = await transaction(api, expect, id);
        return [row.category_id ?? null, row.filed_by ?? null];
      };
      // Typed in a hurry, with no category: the line's payee is one the person taught.
      const hurry = await typed('Kino', null);
      const statement = onChecking('april.csv', CINEMA);
      const preview = await run(api, expect, CINEMA, { ...statement, dry_run: true });
      expect(preview.join_pairs[0].transaction.filled).toEqual({
        category_id: tickets,
        category: 'Tickets',
        filed_by: 'word',
      });
      const joinIt = (importId: string, id: number) =>
        run(api, expect, CINEMA, {
          ...statement,
          importId,
          joins: [{ row: 0, transaction_id: id }],
        });
      expect(await joinIt('fill-1', hurry)).toMatchObject({ joined: 1 });
      expect(await mark(hurry)).toEqual([tickets, 'word']);
      // Undoing the line's import gives the row its own back.
      await undo(api, expect, 'fill-1');
      expect(await mark(hurry)).toEqual([null, null]);
      // Changed by hand after the join, it stays as the person left it.
      await joinIt('fill-2', hurry);
      expectOk(expect, await api.put(`/api/transactions/${hurry}`, { category_id: fun }), 'PUT');
      await undo(api, expect, 'fill-2');
      expect((await mark(hurry))[0]).toBe(fun);
      // Separate gives it back too, and a backup keeps both.
      const other = await typed('Kino again', null);
      await run(
        api,
        expect,
        [['2026-04-02', 'CINESTAR 0042 ZAGREB', '-12.00', '', 'Checking', 'Expense', '']],
        {
          ...onChecking('april-2.csv', CINEMA),
          importId: 'fill-3',
          joins: [{ row: 0, transaction_id: other }],
        }
      );
      expect(await mark(other)).toEqual([tickets, 'word']);
      // A category the person gave is never touched.
      const given = await typed('Kino with a category', fun);
      await run(
        api,
        expect,
        [['2026-04-01', 'CINESTAR 0042 ZAGREB', '-12.00', '', 'Checking', 'Expense', '']],
        {
          ...onChecking('april-3.csv', CINEMA),
          importId: 'fill-4',
          joins: [{ row: 0, transaction_id: given }],
        }
      );
      expect(await mark(given)).toEqual([fun, null]);
      const third = await typed('Kino third', null);
      await run(
        api,
        expect,
        [['2026-03-30', 'CINESTAR 0042 ZAGREB', '-12.00', '', 'Checking', 'Expense', '']],
        {
          ...onChecking('april-5.csv', CINEMA),
          importId: 'fill-5',
          joins: [{ row: 0, transaction_id: third }],
        }
      );
      expect(await mark(third)).toEqual([tickets, 'word']);
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      expectOk(expect, await api.unscoped.post('/api/import', taken.body), 'POST /api/import');
      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const back = api.as(me.id as number);
      const restored = (await listTransactions(back, expect)).find(
        (t) => t.description === 'Kino again'
      )!;
      const ticketsBack = (await back.get('/api/categories')).body.find(
        (c: Json) => c.name === 'Tickets'
      ).id;
      expect(restored.category_id).toBe(ticketsBack);
      const [line] = (await transaction(back, expect, restored.id)).joined_lines as Json[];
      const apart = await separate(back, expect, restored.id, { source_id: line.source_id });
      // The row it names is the line's own, under the category the line had.
      expect(await transaction(back, expect, apart.separated_transaction_id)).toMatchObject({
        description: 'CINESTAR 0042 ZAGREB',
        category_id: ticketsBack,
      });
      const separated = await transaction(back, expect, restored.id);
      expect([separated.category_id ?? null, separated.filed_by ?? null]).toEqual([null, null]);
      // Undoing a line's import after the restore gives its row's category back as well.
      await undo(back, expect, 'fill-5');
      const thirdBack = (await listTransactions(back, expect)).find(
        (t) => t.description === 'Kino third'
      )!;
      expect([thirdBack.category_id ?? null, thirdBack.filed_by ?? null]).toEqual([null, null]);
    }
  ),

  scenario(
    "the person's sheet after the bank's statement: the catch-all gives way",
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 1000);
      const fun = await addCategory(api, expect, 'Other');
      const tickets = await addCategory(api, expect, 'Tickets');
      // The statement first, its line under the catch-all. (A keyword guess on the stored row gives
      // way the same: frontend/src/core/__tests__/joinedLines.test.ts.)
      await run(
        api,
        expect,
        [['2026-04-01', 'NETFLIX.COM', '-12.00', 'Other', 'Checking', 'Expense', '']],
        {
          ...onChecking('april.csv', CINEMA),
          importId: 'bank-guess',
        }
      );
      const [bank] = await listTransactions(api, expect);
      const guessed = await transaction(api, expect, bank.id);
      expect([guessed.category_id, guessed.filed_by ?? null]).toEqual([fun, null]);
      // The sheet the person keeps says Tickets: that is what the row is now.
      const sheetRow = [
        ['2026-03-31', 'Kino s Anom', '-12.00', 'Tickets', 'Checking', 'Expense', ''],
      ];
      const preview = await run(api, expect, sheetRow, {
        source: { kind: 'sheet', ref: 'sheet-1' },
        dry_run: true,
      });
      expect(preview.join_pairs).toMatchObject([
        {
          row: 0,
          transaction_id: bank.id,
          sure: true,
          transaction: { filled: { category_id: tickets, filed_by: null } },
        },
      ]);
      expect(
        await run(api, expect, sheetRow, {
          source: { kind: 'sheet', ref: 'sheet-1' },
          importId: 'sheet-after',
          joins: 'sure',
        })
      ).toMatchObject({ joined: 1, imported: 0 });
      const now = await transaction(api, expect, bank.id);
      expect([now.category_id, now.filed_by ?? null, now.description]).toEqual([
        tickets,
        null,
        'NETFLIX.COM',
      ]);
      await undo(api, expect, 'sheet-after');
      const again = await transaction(api, expect, bank.id);
      expect([again.category_id, again.filed_by ?? null]).toEqual([fun, null]);
      void checking;
    }
  ),
];
