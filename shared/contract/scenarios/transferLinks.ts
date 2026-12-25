import {
  addTransaction,
  balanceOf,
  expectMoney,
  listTransactions,
  transactionForm,
} from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';
import { profileList } from './profiles';

// Linked transfers (shared/transferLinks.ts, shared/transferReviews.ts): a move recorded by both
// accounts imports as one transfer that keeps both rows' sources; a pair the import is not sure of
// waits in the transfers to check, both rows imported; a person links, keeps apart or dismisses it,
// and can split a linked transfer again. Every name and amount is invented.

/** Date, description, amount, category, means of payment, type, notes. */
const MAPPING = {
  date: 0,
  description: 1,
  amount: 2,
  category: 3,
  means_of_payment: 4,
  type: 5,
  notes: 6,
};

const ACCOUNTS = ['Checking', 'Jar', 'Savings', 'Shared', 'Pocket'] as const;
type AccountName = (typeof ACCOUNTS)[number];

/** The accounts a scenario uses, each named in the Map columns step as an account. */
async function accountsFor(
  api: ContractApi,
  expect: Expect,
  names: readonly AccountName[]
): Promise<Record<AccountName, number>> {
  const ids = {} as Record<AccountName, number>;
  for (const name of names)
    ids[name] = await account(api, expect, name, name === 'Checking' ? 1000 : 0);
  return ids;
}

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

async function toCheck(api: ContractApi, expect: Expect): Promise<Json> {
  const reply = await api.get('/api/transfer-reviews');
  expectOk(expect, reply, 'GET /api/transfer-reviews');
  return reply.body;
}

async function decide(
  api: ContractApi,
  expect: Expect,
  id: number,
  body: Record<string, unknown>
): Promise<Json> {
  const reply = await api.post(`/api/transfer-reviews/${id}/decide`, body);
  expectOk(expect, reply, `POST /api/transfer-reviews/${id}/decide`);
  return reply.body;
}

/** A row as the Transactions page lists it, read for the fields linking sets. */
const linkedView = (row: Json) => ({
  description: row.description,
  type: row.type,
  account_id: row.account_id,
  transfer_account_id: row.transfer_account_id ?? null,
  date: row.date,
  transfer_date: row.transfer_date ?? null,
  notes: row.notes ?? '',
});

async function only(api: ContractApi, expect: Expect): Promise<Json> {
  const rows = await listTransactions(api, expect);
  expect(rows, 'one transaction').toHaveLength(1);
  return rows[0];
}

async function sourcesOf(api: ContractApi, profile = api.profile): Promise<number> {
  return (await api.stored(profile))['transaction sources'];
}

async function reviewsOf(api: ContractApi, profile = api.profile): Promise<number> {
  return (await api.stored(profile))['transfer reviews'];
}

async function backup(api: ContractApi, expect: Expect): Promise<Json> {
  const taken = await api.unscoped.get('/api/export');
  expectOk(expect, taken, 'GET /api/export');
  return taken.body;
}

async function restoreWhole(api: ContractApi, expect: Expect, file: Json): Promise<ContractApi> {
  expectOk(expect, await api.unscoped.post('/api/import', file), 'POST /api/import');
  const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
  return api.as(me.id as number);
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

async function undo(api: ContractApi, expect: Expect, importId: string): Promise<Json> {
  const id = await logImport(api, expect, importId);
  const undone = await api.delete(`/api/import-logs/${id}`);
  expectOk(expect, undone, 'DELETE /api/import-logs/:id');
  return undone.body;
}

// Edge case 1 of the plan: a debit-card top-up the bank books as an Expense into the wallet, and
// the wallet records as a Transfer a day earlier.
const TOP_UP = [
  ['2026-03-02', 'Card payment', '-40.00', 'Jar', 'Checking', 'Expense', ''],
  ['2026-03-01', 'Top-up from Checking', '40.00', 'Jar', 'Checking', 'Transfer', ''],
];

export const transferLinks = [
  scenario(
    'a card top-up recorded by the bank and the wallet imports as one transfer, and once',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Jar']);
      const preview = await run(api, expect, TOP_UP, { dry_run: true });
      expect(preview).toMatchObject({ imported: 1, linked: 1, linked_indices: [0], to_check: 0 });
      expect(preview.handling.mirroredMoves).toBe('link');
      expect(await listTransactions(api, expect)).toEqual([]);

      expect(await run(api, expect, TOP_UP, { importId: 'links-top-up' })).toMatchObject({
        imported: 1,
        linked: 1,
        to_check: 0,
      });
      // The wallet's row is kept, dated by its legs: out of the bank on 2 March, into the wallet on
      // 1 March. The bank's text goes in the notes under its label.
      expect(linkedView(await only(api, expect))).toEqual({
        description: 'Top-up from Checking',
        type: 'transfer',
        account_id: ids.Checking,
        transfer_account_id: ids.Jar,
        date: '2026-03-02',
        transfer_date: '2026-03-01',
        notes: 'Checking side: Card payment',
      });
      expectMoney(expect, await balanceOf(api, expect, ids.Checking), 960, 'Checking');
      expectMoney(expect, await balanceOf(api, expect, ids.Jar), 40, 'Jar');
      expect(await sourcesOf(api)).toBe(2);

      // Edge case 6: the same file again adds no row, no link and nothing to check. Each row is one
      // side of the stored transfer, which is no other reading of it: there is nothing to say.
      expect(await run(api, expect, TOP_UP, { importId: 'links-top-up-again' })).toMatchObject({
        imported: 0,
        duplicates: 2,
        linked: 0,
        to_check: 0,
        issues: [],
      });
      expect(await listTransactions(api, expect)).toHaveLength(1);
      expect(await sourcesOf(api)).toBe(2);
      expect((await toCheck(api, expect)).items).toEqual([]);
    }
  ),

  scenario(
    "each account's own statement finds its side of a linked move, and says nothing about it",
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Jar']);
      // A sheet with both sides, each under its own account: one transfer.
      expect(
        await run(
          api,
          expect,
          [
            ['2026-03-01', 'Top up', '-40.00', 'Jar', 'Checking', 'Expense', ''],
            ['2026-03-01', 'Top up', '40.00', 'Checking', 'Jar', 'Income', ''],
          ],
          { importId: 'links-sides' }
        )
      ).toMatchObject({ imported: 1, linked: 1 });

      // Then each statement, which names no other account: the money went out, or came in. The
      // stored transfer is that row, not another reading of it.
      for (const [name, row] of [
        ['Checking', ['2026-03-01', 'Top up', '-40.00', '', 'Checking', 'Expense', '']],
        ['Jar', ['2026-03-01', 'Top up', '40.00', '', 'Jar', 'Income', '']],
      ] as const) {
        const own = await run(api, expect, [[...row]], { importId: `links-sides-${name}` });
        expect(own, `${name}'s own statement`).toMatchObject({
          imported: 0,
          duplicates: 1,
          to_check: 0,
          issues: [],
        });
      }
      await only(api, expect);
      expectMoney(expect, await balanceOf(api, expect, ids.Checking), 960, 'Checking');
      expectMoney(expect, await balanceOf(api, expect, ids.Jar), 40, 'Jar');
    }
  ),

  scenario(
    'a statement read into another account than its own names the account that has its rows',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Jar']);
      const bookings = [
        ['2026-03-02', 'POS QUIMBY BAKERY 123', '-12.50'],
        ['2026-03-03', 'POS ZORBLATT TRAMS', '-1.50'],
        ['2026-03-05', 'POS FENNWICK BOOKS', '-21.40'],
      ];
      const statementOf = (name: string) => ({
        rows: bookings.map(([date, text, amount]) => [date, text, amount, '', name, 'Expense', '']),
        options: {
          source: { kind: 'csv', ref: 'march.csv', statement: true },
          statementAccounts: bookings.map(() => name),
        },
      });
      const own = statementOf('Checking');
      expect(
        await run(api, expect, own.rows, { ...own.options, importId: 'its-own' })
      ).toMatchObject({ imported: 3, issues: [] });

      const wrong = statementOf('Jar');
      const preview = await run(api, expect, wrong.rows, { ...wrong.options, dry_run: true });
      expect(preview).toMatchObject({ imported: 3, duplicates: 0 });
      expect(preview.issues).toEqual([
        {
          kind: 'other_account',
          group: 'notes',
          rows: [0, 1, 2],
          names: ['Checking', 'Jar'],
          message:
            '3 of the 3 rows in a statement for Jar are in Checking already, with the same dates and amounts. If it belongs to Checking, import it there instead.',
        },
      ]);
      // Read together with a longer statement that is the Jar's own, it is judged on its own rows.
      const jars = Array.from({ length: 4 }, (_, i) => [
        `2026-03-1${i}`,
        `ROUND UP ${i}`,
        `0.${i + 1}0`,
        '',
        'Jar',
        'Income',
        '',
      ]);
      const together = await run(api, expect, [...jars, ...wrong.rows], {
        source: { kind: 'csv', ref: null, statement: true },
        statementAccounts: [...jars, ...wrong.rows].map(() => 'Jar'),
        statementFiles: [...jars.map(() => 0), ...wrong.rows.map(() => 1)],
        dry_run: true,
      });
      expect(together.issues).toMatchObject([{ kind: 'other_account', rows: [4, 5, 6] }]);

      // It only says so: the person may keep two accounts whose bookings match.
      const kept = await run(api, expect, wrong.rows, {
        ...wrong.options,
        importId: 'not-its-own',
      });
      expect(kept).toMatchObject({ imported: 3 });
      expect(kept.issues.map((issue: Json) => issue.message)).toEqual([
        '3 of the 3 rows in a statement for Jar were in Checking already, with the same dates and amounts. If it belongs to Checking, delete this import under Recent Imports and import it there.',
      ]);
      expectMoney(expect, await balanceOf(api, expect, ids.Checking), 964.6, 'Checking');
      expectMoney(expect, await balanceOf(api, expect, ids.Jar), -35.4, 'Jar');

      // Read into its own account again, it is all there, with nothing to say.
      expect(
        await run(api, expect, own.rows, { ...own.options, importId: 'its-own-again' })
      ).toMatchObject({ imported: 0, duplicates: 3, issues: [] });
    }
  ),

  scenario(
    'a statement row that looks like one added in the app imports, and the import names it',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Jar']);
      await addTransaction(api, expect, {
        type: 'transfer',
        description: 'To the jar',
        amount: 40,
        date: '2026-03-01',
        account_id: ids.Checking,
        transfer_account_id: ids.Jar,
      });
      await addTransaction(api, expect, {
        description: 'Bread',
        amount: 12.5,
        date: '2026-03-02',
        account_id: ids.Checking,
      });
      const statement = {
        source: { kind: 'csv', ref: 'march.csv', statement: true },
        statementAccounts: ['Checking', 'Checking', 'Checking'],
      };
      const rows = [
        ['2026-03-01', 'Card payment 4411', '-40.00', '', 'Checking', 'Expense', ''],
        ['2026-03-03', 'POS QUIMBY BAKERY 123', '-12.50', '', 'Checking', 'Expense', ''],
        ['2026-03-03', 'POS ZORBLATT TRAMS', '-1.50', '', 'Checking', 'Expense', ''],
      ];
      const lookAlike = (reply: Json) =>
        reply.issues.filter((issue: Json) => issue.kind === 'look_alike');
      const preview = await run(api, expect, rows, { ...statement, dry_run: true });
      expect(preview).toMatchObject({ imported: 3, duplicates: 0 });
      expect(lookAlike(preview)).toEqual([
        {
          kind: 'look_alike',
          group: 'notes',
          rows: [0, 1],
          names: ['To the jar', 'Bread'],
          message:
            '2 rows look like transactions you already have (To the jar and Bread): same account and amount, at most 5 days apart. Untick the ones that are the same payment, or they count twice.',
        },
      ]);

      // Unticked, they stay out; the row that looks like nothing comes in.
      const kept = await run(api, expect, rows.slice(2), {
        ...statement,
        statementAccounts: ['Checking'],
        importId: 'look-alikes',
      });
      expect(kept).toMatchObject({ imported: 1, duplicates: 0 });
      expect(lookAlike(kept)).toEqual([]);
      expectMoney(expect, await balanceOf(api, expect, ids.Checking), 946, 'Checking');

      // The jar's own statement lists the other side of that move, two days on.
      const jar = [['2026-03-03', 'Top-up 4411', '40.00', '', 'Jar', 'Income', '']];
      const came = await run(api, expect, jar, {
        ...statement,
        statementAccounts: ['Jar'],
        importId: 'look-alikes-jar',
      });
      expect(came).toMatchObject({ imported: 1 });
      expect(lookAlike(came)).toMatchObject([
        {
          rows: [0],
          message:
            '1 row looks like a transaction you already had (To the jar): same account and amount, at most 5 days apart. If it is the same payment, delete one of the two in Transactions, or it counts twice.',
        },
      ]);

      // The next statement's rows are compared with the app's own, not with the last statement's.
      const april = [
        ['2026-03-04', 'POS ZORBLATT TRAMS', '-1.50', '', 'Checking', 'Expense', ''],
        ['2026-03-05', 'POS ZORBLATT TRAMS', '-1.50', '', 'Checking', 'Expense', ''],
      ];
      const next = await run(api, expect, april, {
        source: { kind: 'csv', ref: 'april.csv', statement: true },
        statementAccounts: ['Checking', 'Checking'],
        importId: 'look-alikes-april',
      });
      expect(next).toMatchObject({ imported: 2 });
      expect(lookAlike(next)).toEqual([]);
    }
  ),

  scenario(
    'a top-up the bank files under a spending category waits, and links when asked',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Jar']);
      const rows = [
        ['2026-03-02', 'Card payment', '-40.00', 'Shopping', 'Checking', 'Expense', ''],
        TOP_UP[1]!,
      ];
      expect(
        await run(api, expect, rows, { categoryTypes: { Jar: 'account', Shopping: 'expense' } })
      ).toMatchObject({ imported: 2, linked: 0, to_check: 1 });
      const listed = await toCheck(api, expect);
      expect(listed.counts).toEqual({ pair: 1, card_wallet: 0, waiting: 0 });
      const [item] = listed.items;
      expect(item).toMatchObject({
        kind: 'pair',
        reasons: ['shared_category'],
        suggested: true,
        proposal: {
          from_account_id: ids.Checking,
          from_account: 'Checking',
          to_account_id: ids.Jar,
          to_account: 'Jar',
          date: '2026-03-02',
          transfer_date: '2026-03-01',
        },
      });
      expectMoney(expect, item.proposal.amount, 40, 'the proposed amount');
      expect(item.rows.map((row: Json) => row.description)).toEqual([
        'Top-up from Checking',
        'Card payment',
      ]);

      const done = await decide(api, expect, item.id, { action: 'link' });
      expect(done).toMatchObject({
        dry_run: false,
        linked: [
          {
            review_id: item.id,
            transaction_id: item.rows[0].transaction_id,
            removed_transaction_id: item.rows[1].transaction_id,
          },
        ],
        kept_apart: [],
        dismissed: [],
      });
      expect(linkedView(await only(api, expect))).toMatchObject({
        type: 'transfer',
        account_id: ids.Checking,
        transfer_account_id: ids.Jar,
        date: '2026-03-02',
        transfer_date: '2026-03-01',
      });
      expect((await only(api, expect)).category_id ?? null).toBeNull();
      expectMoney(expect, await balanceOf(api, expect, ids.Checking), 960, 'Checking');
      expectMoney(expect, await balanceOf(api, expect, ids.Jar), 40, 'Jar');
      expect(await sourcesOf(api)).toBe(2);
      expect((await toCheck(api, expect)).items).toEqual([]);
      // A decided item is decided, and one there never was says so.
      expect(
        await api.post(`/api/transfer-reviews/${item.id}/decide`, { action: 'link' })
      ).toMatchObject({
        status: 409,
        body: { error: `Transfer to check ${item.id} is decided already.` },
      });
      expect(
        await api.post(`/api/transfer-reviews/${item.id + 1000}/decide`, { action: 'link' })
      ).toMatchObject({
        status: 404,
        body: { error: `This profile has no transfer to check with id ${item.id + 1000}.` },
      });
    }
  ),

  scenario(
    "a same-day move between wallets takes the receiver's memo and keeps both texts",
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Jar', 'Savings']);
      const rows = [
        ['2026-04-03', 'Transfer', '25.00', 'Savings', 'Jar', 'Transfer', ''],
        ['2026-04-03', 'Rent share April', '25.00', 'Savings', 'Jar', 'Transfer', ''],
      ];
      expect(await run(api, expect, rows)).toMatchObject({ imported: 1, linked: 1 });
      const transfer = await only(api, expect);
      expect(linkedView(transfer)).toEqual({
        description: 'Rent share April',
        type: 'transfer',
        account_id: ids.Jar,
        transfer_account_id: ids.Savings,
        date: '2026-04-03',
        transfer_date: null,
        notes: '',
      });
      const file = await backup(api, expect);
      const sources = (file.transactionSources as Json[]).filter(
        (source) => source.profile_id === api.profile
      );
      expect(sources.map((source) => source.raw_description).sort()).toEqual([
        'Rent share April',
        'Transfer',
      ]);
      expect(sources.every((source) => source.transaction_id === transfer.id)).toBe(true);
    }
  ),

  scenario(
    'a single leg picks up its other half from a later import: no transaction, one source',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Jar']);
      expect(
        await run(api, expect, [
          ['2026-05-01', 'To the jar', '30.00', 'Jar', 'Checking', 'Transfer', ''],
        ])
      ).toMatchObject({ imported: 1, linked: 0 });
      expect(await sourcesOf(api)).toBe(1);

      const later = await run(api, expect, [
        ['2026-05-02', 'From checking', '30.00', 'Jar', 'Checking', 'Transfer', ''],
      ]);
      expect(later).toMatchObject({ imported: 0, linked: 1, linked_indices: [0], to_check: 0 });
      expect(linkedView(await only(api, expect))).toEqual({
        description: 'To the jar',
        type: 'transfer',
        account_id: ids.Checking,
        transfer_account_id: ids.Jar,
        date: '2026-05-01',
        transfer_date: '2026-05-02',
        notes: 'Jar side: From checking',
      });
      expect(await sourcesOf(api)).toBe(2);
      expectMoney(expect, await balanceOf(api, expect, ids.Checking), 970, 'Checking');
      expectMoney(expect, await balanceOf(api, expect, ids.Jar), 30, 'Jar');
    }
  ),

  scenario(
    'notes on the kept row stay, and the other leg adds its text under a label',
    async (api, expect) => {
      await accountsFor(api, expect, ['Checking', 'Jar']);
      await run(api, expect, [
        ['2026-09-01', 'Rent share', '50.00', 'Jar', 'Checking', 'Transfer', 'Paid early'],
      ]);
      await run(api, expect, [
        ['2026-09-02', 'September rent', '50.00', 'Jar', 'Checking', 'Transfer', ''],
      ]);
      const transfer = await only(api, expect);
      expect(transfer.description).toBe('Rent share');
      expect(transfer.notes).toBe('Paid early\nJar side: September rent');
    }
  ),

  scenario(
    'rows three days apart wait for review, and link into one transfer with both dates',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Savings']);
      const rows = [
        ['2026-07-01', 'To savings', '100.00', 'Savings', 'Checking', 'Transfer', ''],
        ['2026-07-04', 'From checking', '100.00', 'Savings', 'Checking', 'Transfer', ''],
      ];
      expect(await run(api, expect, rows)).toMatchObject({ imported: 2, linked: 0, to_check: 1 });
      const [item] = (await toCheck(api, expect)).items;
      expect(item.reasons).toEqual(['late']);
      expect(item.gap).toBe(3);
      expect(item.reason).toContain('more than 2 days apart');

      // A dry run says what linking does and changes nothing.
      expect(await decide(api, expect, item.id, { action: 'link', dryRun: true })).toMatchObject({
        dry_run: true,
        linked: [{ review_id: item.id }],
      });
      expect(await listTransactions(api, expect)).toHaveLength(2);

      await decide(api, expect, item.id, { action: 'link' });
      expect(linkedView(await only(api, expect))).toMatchObject({
        account_id: ids.Checking,
        transfer_account_id: ids.Savings,
        date: '2026-07-01',
        transfer_date: '2026-07-04',
      });
      expectMoney(expect, await balanceOf(api, expect, ids.Checking), 900, 'Checking');
      expectMoney(expect, await balanceOf(api, expect, ids.Savings), 100, 'Savings');
      expect(await sourcesOf(api)).toBe(2);
    }
  ),

  scenario(
    'an outflow and its arrival five days later link as one transfer, and unlink into the two rows',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Shared']);
      const rows = [
        ['2026-08-17', 'To EUR Shared', '-60.00', '', 'Checking', 'Expense', ''],
        ['2026-08-22', 'Holiday fund', '60.00', '', 'Shared', 'Income', ''],
      ];
      expect(await run(api, expect, rows, { importId: 'links-aug' })).toMatchObject({
        imported: 2,
        linked: 0,
        to_check: 1,
      });
      const [item] = (await toCheck(api, expect)).items;
      expect(item).toMatchObject({ kind: 'pair', reasons: ['late'], gap: 5 });
      await decide(api, expect, item.id, { action: 'link' });
      const transfer = await only(api, expect);
      expect(linkedView(transfer)).toEqual({
        description: 'Holiday fund',
        type: 'transfer',
        account_id: ids.Checking,
        transfer_account_id: ids.Shared,
        date: '2026-08-17',
        transfer_date: '2026-08-22',
        notes: '',
      });

      // Unlinking: a dry run first, then the split.
      const dry = await api.post(`/api/transactions/${transfer.id}/unlink`, { dryRun: true });
      expectOk(expect, dry, 'POST /api/transactions/:id/unlink (dry run)');
      expect(dry.body).toMatchObject({
        dry_run: true,
        transaction_id: transfer.id,
        rebuilt_transaction_id: null,
        kept: { type: 'expense', account_id: ids.Checking, description: 'To EUR Shared' },
        rebuilt: { type: 'income', account_id: ids.Shared, date: '2026-08-22' },
      });
      expect(await listTransactions(api, expect)).toHaveLength(1);

      const split = await api.post(`/api/transactions/${transfer.id}/unlink`, {});
      expectOk(expect, split, 'POST /api/transactions/:id/unlink');
      expect(split.body).toMatchObject({ dry_run: false, transaction_id: transfer.id });
      const rebuilt = split.body.rebuilt_transaction_id as number;
      expect(rebuilt).toBeGreaterThan(0);
      const after = await listTransactions(api, expect);
      expect(
        after.map(linkedView).sort((a: Json, b: Json) => a.date.localeCompare(b.date))
      ).toEqual([
        {
          description: 'To EUR Shared',
          type: 'expense',
          account_id: ids.Checking,
          transfer_account_id: null,
          date: '2026-08-17',
          transfer_date: null,
          notes: '',
        },
        {
          description: 'Holiday fund',
          type: 'income',
          account_id: ids.Shared,
          transfer_account_id: null,
          date: '2026-08-22',
          transfer_date: null,
          notes: '',
        },
      ]);
      expect(after.map((row: Json) => row.id)).toContain(rebuilt);
      expectMoney(expect, await balanceOf(api, expect, ids.Checking), 940, 'Checking');
      expectMoney(expect, await balanceOf(api, expect, ids.Shared), 60, 'Shared');
      expect(await sourcesOf(api)).toBe(2);
      // A transfer with one source has nothing to unlink.
      expect((await api.post(`/api/transactions/${transfer.id}/unlink`, {})).status).toBe(409);

      // The pair is kept apart: importing the file again proposes nothing.
      expect(await run(api, expect, rows)).toMatchObject({
        imported: 0,
        duplicates: 2,
        linked: 0,
        to_check: 0,
      });
      expect((await toCheck(api, expect)).items).toEqual([]);
      expect(await reviewsOf(api)).toBe(1);
    }
  ),

  scenario(
    'a card top-up booked to one wallet and received by another links where the person says, for the route',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Pocket', 'Shared']);
      const rows = [
        ['2026-03-01', 'Wallet**0000*', '20.00', 'Pocket', 'Checking', 'Transfer', ''],
        ['2026-03-02', 'Top-up from Checking', '20.00', 'Shared', 'Checking', 'Transfer', ''],
        ['2026-03-20', 'Wallet**0000*', '35.00', 'Pocket', 'Checking', 'Transfer', ''],
        ['2026-03-21', 'Top-up from Checking', '35.00', 'Shared', 'Checking', 'Transfer', ''],
      ];
      expect(await run(api, expect, rows)).toMatchObject({ imported: 4, linked: 0, to_check: 2 });
      const listed = await toCheck(api, expect);
      expect(listed.counts).toEqual({ pair: 0, card_wallet: 2, waiting: 0 });
      const [first, second] = listed.items;
      expect(first).toMatchObject({
        kind: 'card_wallet',
        reasons: ['card_wallet'],
        same_route: 1,
        suggested: false,
        proposal: { from_account_id: ids.Checking, to_account_id: null },
      });
      expect(first.destinations.map((d: Json) => d.account).sort()).toEqual(['Pocket', 'Shared']);

      // No account named, none suggested: the person has to pick one.
      expect(
        (await api.post(`/api/transfer-reviews/${first.id}/decide`, { action: 'link' })).status
      ).toBe(400);

      const done = await decide(api, expect, first.id, {
        action: 'link',
        to: ids.Shared,
        sameRoute: true,
      });
      expect(done.linked.map((l: Json) => l.review_id).sort()).toEqual(
        [first.id, second.id].sort()
      );
      const after = await listTransactions(api, expect);
      expect(after).toHaveLength(2);
      for (const row of after) {
        expect(row).toMatchObject({
          type: 'transfer',
          account_id: ids.Checking,
          transfer_account_id: ids.Shared,
        });
      }
      expectMoney(expect, await balanceOf(api, expect, ids.Shared), 55, 'Shared');
      expectMoney(expect, await balanceOf(api, expect, ids.Pocket), 0, 'Pocket');
      expectMoney(expect, await balanceOf(api, expect, ids.Checking), 945, 'Checking');
    }
  ),

  scenario(
    'a row with two candidates links with neither, and a section links as suggested',
    async (api, expect) => {
      await accountsFor(api, expect, ['Checking', 'Jar']);
      const rows = [
        ['2026-03-01', 'First', '15.00', 'Jar', 'Checking', 'Transfer', ''],
        ['2026-03-02', 'Second', '15.00', 'Jar', 'Checking', 'Transfer', ''],
        ['2026-03-02', 'Third', '15.00', 'Jar', 'Checking', 'Transfer', ''],
      ];
      expect(await run(api, expect, rows)).toMatchObject({ imported: 3, linked: 0, to_check: 3 });
      const { items } = await toCheck(api, expect);
      expect(items).toHaveLength(3);
      expect(items.every((item: Json) => item.reasons.includes('ambiguous'))).toBe(true);
      // "As suggested" takes each row's nearest candidate once: the two rows of 2 March.
      expect(items.filter((item: Json) => item.suggested)).toHaveLength(1);

      const dry = await api.post('/api/transfer-reviews/decide-all', {
        kind: 'pair',
        action: 'link',
        dryRun: true,
      });
      expectOk(expect, dry, 'POST /api/transfer-reviews/decide-all (dry run)');
      expect(dry.body.linked).toHaveLength(1);
      expect(await listTransactions(api, expect)).toHaveLength(3);

      const done = await api.post('/api/transfer-reviews/decide-all', {
        kind: 'pair',
        action: 'link',
      });
      expectOk(expect, done, 'POST /api/transfer-reviews/decide-all');
      expect(done.body.linked).toHaveLength(1);
      const after = await listTransactions(api, expect);
      expect(after.map((row: Json) => row.description).sort()).toEqual(['First', 'Second']);
      // The other items named a row that is now part of a transfer.
      expect((await toCheck(api, expect)).items).toEqual([]);
    }
  ),

  scenario(
    'money passed from one account through another to a third stays in review',
    async (api, expect) => {
      await accountsFor(api, expect, ['Checking', 'Jar', 'Shared']);
      const rows = [
        ['2026-06-10', 'To jar', '-40.00', '', 'Checking', 'Expense', ''],
        ['2026-06-10', 'From checking', '40.00', '', 'Jar', 'Income', ''],
        ['2026-06-10', 'To joint', '-40.00', '', 'Jar', 'Expense', ''],
        ['2026-06-10', 'From jar', '40.00', '', 'Shared', 'Income', ''],
      ];
      expect(await run(api, expect, rows)).toMatchObject({ imported: 4, linked: 0, to_check: 3 });
      const { items } = await toCheck(api, expect);
      expect(items.every((item: Json) => item.reasons.includes('ambiguous'))).toBe(true);
    }
  ),

  scenario('pairs before the link-from date wait; pairs after it link', async (api, expect) => {
    await accountsFor(api, expect, ['Checking', 'Jar']);
    const rows = [
      ['2026-02-26', 'To the jar', '10.00', 'Jar', 'Checking', 'Transfer', ''],
      ['2026-02-27', 'From checking', '10.00', 'Jar', 'Checking', 'Transfer', ''],
      ['2026-03-05', 'To the jar', '12.00', 'Jar', 'Checking', 'Transfer', ''],
      ['2026-03-06', 'From checking', '12.00', 'Jar', 'Checking', 'Transfer', ''],
    ];
    const done = await run(api, expect, rows, { handling: { autoLinkFrom: '2026-03-01' } });
    expect(done).toMatchObject({ imported: 3, linked: 1, linked_indices: [3], to_check: 1 });
    expect(done.handling.autoLinkFrom).toBe('2026-03-01');
    const [item] = (await toCheck(api, expect)).items;
    expect(item.reasons).toEqual(['before_auto_link']);
    expect(item.proposal.date).toBe('2026-02-26');
  }),

  scenario(
    'keep both is stored and never proposed again; dismiss closes an item',
    async (api, expect) => {
      await accountsFor(api, expect, ['Checking', 'Jar', 'Savings']);
      const rows = [
        ['2026-10-01', 'To the jar', '70.00', 'Jar', 'Checking', 'Transfer', ''],
        ['2026-10-04', 'From checking', '70.00', 'Jar', 'Checking', 'Transfer', ''],
        ['2026-10-10', 'To savings', '80.00', 'Savings', 'Checking', 'Transfer', ''],
        ['2026-10-14', 'From checking', '80.00', 'Savings', 'Checking', 'Transfer', ''],
      ];
      expect(await run(api, expect, rows)).toMatchObject({ imported: 4, to_check: 2 });
      const [jar, savings] = (await toCheck(api, expect)).items;
      expect(await decide(api, expect, jar.id, { action: 'keep_apart' })).toMatchObject({
        kept_apart: [jar.id],
        linked: [],
      });
      expect(await decide(api, expect, savings.id, { action: 'dismiss' })).toMatchObject({
        dismissed: [savings.id],
      });
      expect((await toCheck(api, expect)).items).toEqual([]);
      expect(await listTransactions(api, expect)).toHaveLength(4);
      expect(await reviewsOf(api)).toBe(2);

      expect(await run(api, expect, rows)).toMatchObject({
        imported: 0,
        duplicates: 4,
        linked: 0,
        to_check: 0,
      });
      expect((await toCheck(api, expect)).items).toEqual([]);
      expect(await reviewsOf(api)).toBe(2);
    }
  ),

  scenario('keep-both imports both rows, and keep-one is read as link', async (api, expect) => {
    await accountsFor(api, expect, ['Checking', 'Jar']);
    const both = await run(api, expect, TOP_UP, {
      dry_run: true,
      handling: { mirroredMoves: 'keep-both' },
    });
    expect(both).toMatchObject({ imported: 2, linked: 0, to_check: 0 });
    expect(both.issues.find((issue: Json) => issue.kind === 'mirrored_move')?.rows).toEqual([0, 1]);

    const one = await run(api, expect, TOP_UP, { handling: { mirroredMoves: 'keep-one' } });
    expect(one).toMatchObject({ imported: 1, linked: 1 });
    expect(one.handling.mirroredMoves).toBe('link');
    expect(await sourcesOf(api)).toBe(2);
  }),

  scenario(
    'undoing an import takes its links apart and its review items with it',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Jar', 'Savings']);
      // A pair that waits, undone with its import.
      await run(
        api,
        expect,
        [
          ['2026-11-01', 'To savings', '90.00', 'Savings', 'Checking', 'Transfer', ''],
          ['2026-11-04', 'From checking', '90.00', 'Savings', 'Checking', 'Transfer', ''],
        ],
        { importId: 'links-undo-wait' }
      );
      expect(await reviewsOf(api)).toBe(1);
      expect(await undo(api, expect, 'links-undo-wait')).toEqual({
        deleted: 2,
        import_id: 'links-undo-wait',
      });
      expect(await reviewsOf(api)).toBe(0);
      expect(await sourcesOf(api)).toBe(0);

      // A later import's row linked into an earlier one's: undoing the later import puts the
      // earlier row back as it was.
      const single = [['2026-05-01', 'To the jar', '30.00', 'Jar', 'Checking', 'Transfer', 'Mine']];
      const leg = [['2026-05-02', 'From checking', '30.00', 'Jar', 'Checking', 'Transfer', '']];
      await run(api, expect, single, { importId: 'links-undo-first' });
      expect(await run(api, expect, leg, { importId: 'links-undo-second' })).toMatchObject({
        linked: 1,
      });
      expect(await undo(api, expect, 'links-undo-second')).toEqual({
        deleted: 0,
        import_id: 'links-undo-second',
      });
      expect(linkedView(await only(api, expect))).toEqual({
        description: 'To the jar',
        type: 'transfer',
        account_id: ids.Checking,
        transfer_account_id: ids.Jar,
        date: '2026-05-01',
        transfer_date: null,
        notes: 'Mine',
      });
      expect(await sourcesOf(api)).toBe(1);
      expect(await reviewsOf(api)).toBe(0);

      // Linked again, then the earlier import undone: the later import's row stays, as its own.
      expect(await run(api, expect, leg, { importId: 'links-undo-third' })).toMatchObject({
        imported: 0,
        linked: 1,
      });
      expect(await undo(api, expect, 'links-undo-first')).toEqual({
        deleted: 1,
        import_id: 'links-undo-first',
      });
      expect(linkedView(await only(api, expect))).toEqual({
        description: 'From checking',
        type: 'transfer',
        account_id: ids.Checking,
        transfer_account_id: ids.Jar,
        date: '2026-05-02',
        transfer_date: null,
        notes: '',
      });
      expect(await sourcesOf(api)).toBe(1);
      expect(await reviewsOf(api)).toBe(0);
      expectMoney(expect, await balanceOf(api, expect, ids.Jar), 30, 'Jar');
    }
  ),

  scenario(
    'deleting a transaction drops the open items naming it and keeps every decision',
    async (api, expect) => {
      await accountsFor(api, expect, ['Checking', 'Jar', 'Savings']);
      await run(api, expect, [
        ['2026-10-01', 'To the jar', '70.00', 'Jar', 'Checking', 'Transfer', ''],
        ['2026-10-04', 'From checking', '70.00', 'Jar', 'Checking', 'Transfer', ''],
        ['2026-10-10', 'To savings', '80.00', 'Savings', 'Checking', 'Transfer', ''],
        ['2026-10-14', 'From checking', '80.00', 'Savings', 'Checking', 'Transfer', ''],
      ]);
      const [jar, savings] = (await toCheck(api, expect)).items;
      await decide(api, expect, savings.id, { action: 'keep_apart' });
      expect(await reviewsOf(api)).toBe(2);
      const decided = async () =>
        ((await backup(api, expect)).transferReviews as Json[]).map((review) => ({
          status: review.status,
          first: review.first_transaction_id ?? null,
          second: review.second_transaction_id ?? null,
        }));

      // One row of the open pair deleted: there is no pair left to decide.
      const jarFirst = jar.rows[0].transaction_id as number;
      expectOk(
        expect,
        await api.delete(`/api/transactions/${jarFirst}`),
        'DELETE /api/transactions/:id'
      );
      expect((await toCheck(api, expect)).items).toEqual([]);
      expect(await reviewsOf(api)).toBe(1);

      // A row of the pair kept apart deleted: the decision stays, without the row.
      const savingsFirst = savings.rows[0].transaction_id as number;
      const savingsSecond = savings.rows[1].transaction_id as number;
      expectOk(
        expect,
        await api.put('/api/transactions/bulk', { ids: [savingsFirst], action: 'delete' }),
        'PUT /api/transactions/bulk'
      );
      expect(await decided()).toEqual([
        { status: 'kept_apart', first: null, second: savingsSecond },
      ]);

      // Every transaction deleted: the rows' sources go, and the decision keyed by them with them.
      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');
      expect(await listTransactions(api, expect)).toEqual([]);
      expect(await decided()).toEqual([]);
      expect(await sourcesOf(api)).toBe(0);
    }
  ),

  scenario(
    'restoring a deleted row lets its next import pair afresh: the decisions naming it go',
    async (api, expect) => {
      await accountsFor(api, expect, ['Checking', 'Jar', 'Savings']);
      const rows = [
        ['2026-10-01', 'To the jar', '70.00', 'Jar', 'Checking', 'Transfer', ''],
        ['2026-10-04', 'From checking', '70.00', 'Jar', 'Checking', 'Transfer', ''],
        ['2026-10-10', 'To savings', '80.00', 'Savings', 'Checking', 'Transfer', ''],
        ['2026-10-14', 'From checking', '80.00', 'Savings', 'Checking', 'Transfer', ''],
      ];
      await run(api, expect, rows);
      const [jar, savings] = (await toCheck(api, expect)).items;
      await decide(api, expect, jar.id, { action: 'keep_apart' });
      await decide(api, expect, savings.id, { action: 'keep_apart' });
      // One row of each pair deleted: as L2 keeps it, each decision stays.
      for (const item of [jar, savings]) {
        const id = item.rows[1].transaction_id as number;
        expectOk(expect, await api.delete(`/api/transactions/${id}`), 'DELETE a row of the pair');
      }
      expect(await reviewsOf(api)).toBe(2);
      const deleted = await api.get('/api/transaction-sources/deleted');
      expectOk(expect, deleted, 'GET /api/transaction-sources/deleted');
      expect(deleted.body.total).toBe(2);
      // The jar's pair is dated before the 5th, the savings pair after it.
      const jarSource = (deleted.body.sources as Json[]).find(
        (s) => String(s.posted_date) < '2026-10-05'
      );

      // Restoring one row's source takes the decision that names it, and leaves the other.
      const one = await api.post('/api/transaction-sources/restore', { ids: [jarSource.id] });
      expectOk(expect, one, 'POST /api/transaction-sources/restore');
      expect(await reviewsOf(api)).toBe(1);
      // Restoring the rest takes the other.
      const rest = await api.post('/api/transaction-sources/restore', { all: true });
      expectOk(expect, rest, 'POST /api/transaction-sources/restore');
      expect(rest.body).toEqual({ restored: 1 });
      expect(await reviewsOf(api)).toBe(0);
      expect(await sourcesOf(api)).toBe(2);
    }
  ),

  scenario(
    'each leg keeps its own cleared state when the pair links and when it is unlinked',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Jar', 'Savings']);
      const cleared = async (id: number) => {
        const row = await api.get(`/api/transactions/${id}`);
        expectOk(expect, row, 'GET /api/transactions/:id');
        return {
          date: row.body.date,
          transfer_date: row.body.transfer_date ?? null,
          reconciled: Boolean(row.body.reconciled),
          transfer_reconciled: Boolean(row.body.transfer_reconciled),
          reconciled_at: row.body.reconciled_at ? 'set' : null,
          transfer_reconciled_at: row.body.transfer_reconciled_at ? 'set' : null,
        };
      };

      // The jar's leg is in the app and cleared against the jar's statement. The checking leg,
      // dated a day earlier, arrives later and links: the transfer leaves on its date, and the
      // cleared state stays with the jar's leg, the arriving one.
      await run(api, expect, [
        ['2026-06-02', 'From checking', '25.00', 'Jar', 'Checking', 'Transfer', ''],
      ]);
      const jarLeg = (await only(api, expect)).id as number;
      expectOk(
        expect,
        await api.patch(`/api/transactions/${jarLeg}/reconcile`),
        'PATCH /api/transactions/:id/reconcile'
      );
      expect(
        await run(api, expect, [
          ['2026-06-01', 'To the jar', '25.00', 'Jar', 'Checking', 'Transfer', ''],
        ])
      ).toMatchObject({ imported: 0, linked: 1 });
      expect(await cleared(jarLeg)).toEqual({
        date: '2026-06-01',
        transfer_date: '2026-06-02',
        reconciled: false,
        transfer_reconciled: true,
        reconciled_at: null,
        transfer_reconciled_at: 'set',
      });

      // Unlinked, the jar's row is cleared again and the checking row it gives back is not.
      const split = await api.post(`/api/transactions/${jarLeg}/unlink`, {});
      expectOk(expect, split, 'POST /api/transactions/:id/unlink');
      expect(await cleared(jarLeg)).toEqual({
        date: '2026-06-02',
        transfer_date: null,
        reconciled: true,
        transfer_reconciled: false,
        reconciled_at: 'set',
        transfer_reconciled_at: null,
      });
      expect(await cleared(split.body.rebuilt_transaction_id as number)).toMatchObject({
        date: '2026-06-01',
        reconciled: false,
        transfer_reconciled: false,
      });

      // A pair linked from the transfers to check: the arriving row was cleared, so the transfer's
      // arriving leg is.
      await run(api, expect, [
        ['2026-07-01', 'To savings', '90.00', 'Savings', 'Checking', 'Transfer', ''],
        ['2026-07-04', 'From checking', '90.00', 'Savings', 'Checking', 'Transfer', ''],
      ]);
      const [item] = (await toCheck(api, expect)).items;
      const arriving = item.rows[1].transaction_id as number;
      expectOk(
        expect,
        await api.patch(`/api/transactions/${arriving}/reconcile`),
        'PATCH /api/transactions/:id/reconcile'
      );
      await decide(api, expect, item.id, { action: 'link' });
      expect(await cleared(item.rows[0].transaction_id as number)).toEqual({
        date: '2026-07-01',
        transfer_date: '2026-07-04',
        reconciled: false,
        transfer_reconciled: true,
        reconciled_at: null,
        transfer_reconciled_at: 'set',
      });
      expectMoney(expect, await balanceOf(api, expect, ids.Savings), 90, 'Savings');
    }
  ),

  scenario(
    "clearing a profile's data clears its transfers to check and every decision",
    async (api, expect) => {
      await accountsFor(api, expect, ['Checking', 'Jar', 'Savings', 'Pocket']);
      // A link, a pair kept apart and a pair that waits: one record each.
      await run(api, expect, TOP_UP);
      await run(api, expect, [
        ['2026-11-01', 'To savings', '90.00', 'Savings', 'Checking', 'Transfer', ''],
        ['2026-11-04', 'From checking', '90.00', 'Savings', 'Checking', 'Transfer', ''],
        ['2026-11-10', 'To the pocket', '15.00', 'Pocket', 'Checking', 'Transfer', ''],
        ['2026-11-14', 'From checking', '15.00', 'Pocket', 'Checking', 'Transfer', ''],
      ]);
      const [, pocket] = (await toCheck(api, expect)).items;
      await decide(api, expect, pocket.id, { action: 'keep_apart' });
      expect(await reviewsOf(api)).toBe(3);
      expectOk(expect, await api.delete('/api/profile/data'), 'DELETE /api/profile/data');
      expect(await reviewsOf(api)).toBe(0);
    }
  ),

  scenario(
    'a backup carries the second leg date, each leg cleared state and the transfers to check',
    async (api, expect) => {
      await accountsFor(api, expect, ['Checking', 'Jar', 'Savings']);
      await run(api, expect, TOP_UP);
      await run(api, expect, [
        ['2026-07-01', 'To savings', '100.00', 'Savings', 'Checking', 'Transfer', ''],
        ['2026-07-04', 'From checking', '100.00', 'Savings', 'Checking', 'Transfer', ''],
      ]);
      const file = await backup(api, expect);
      const transfer = (file.transactions as Json[]).find(
        (t) => t.description === 'Top-up from Checking'
      );
      expect(transfer.transfer_date).toBe('2026-03-01');
      // The arriving leg cleared on its own (nothing sets it yet; L3 will).
      transfer.transfer_reconciled = 1;
      transfer.transfer_reconciled_at = '2026-03-03 09:00:00';
      expect((file.transferReviews as Json[]).map((r) => r.status).sort()).toEqual([
        'linked',
        'open',
      ]);

      const back = await restoreWhole(api, expect, file);
      expect(await reviewsOf(api, back.profile)).toBe(2);
      const again = await backup(back, expect);
      const restored = (again.transactions as Json[]).find(
        (t) => t.description === 'Top-up from Checking' && t.profile_id === back.profile
      );
      expect(restored).toMatchObject({
        transfer_date: '2026-03-01',
        transfer_reconciled: 1,
        transfer_reconciled_at: '2026-03-03 09:00:00',
      });
      // The item waits in the restored profile, naming its restored rows, and links.
      const [item] = (await toCheck(back, expect)).items;
      expect(item.rows.map((row: Json) => row.description)).toEqual([
        'To savings',
        'From checking',
      ]);
      await decide(back, expect, item.id, { action: 'link' });
      expect(await listTransactions(back, expect)).toHaveLength(2);
      // The restored link still knows its second row: unlinking splits it.
      const split = await back.post(`/api/transactions/${restored.id}/unlink`, {});
      expectOk(expect, split, 'POST /api/transactions/:id/unlink');
      expect(await listTransactions(back, expect)).toHaveLength(3);
    }
  ),

  scenario(
    'stored-row cleanup scan links clear pairs, opens reviews, exposes source_count, and honors dryRun',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, [
        'Checking',
        'Jar',
        'Savings',
        'Pocket',
        'Shared',
      ]);
      // Import existing rows with keep-both so all legs sit unlinked in the ledger:
      // 1) Clear duplicate pair (Checking -> Jar, 1 day apart) -> auto-linkable
      // 2) Late pair (Checking -> Savings, 4 days apart) -> review (pair)
      // 3) Shape c card/wallet pair (Checking -> Pocket vs Checking -> Shared) -> review (card_wallet)
      const rows = [
        ['2026-03-02', 'Card payment', '-40.00', 'Jar', 'Checking', 'Expense', ''],
        ['2026-03-01', 'Top-up from Checking', '40.00', 'Jar', 'Checking', 'Transfer', ''],
        ['2026-07-01', 'To savings', '100.00', 'Savings', 'Checking', 'Transfer', ''],
        ['2026-07-05', 'From checking', '100.00', 'Savings', 'Checking', 'Transfer', ''],
        ['2026-04-01', 'Wallet**0000*', '25.00', 'Pocket', 'Checking', 'Transfer', ''],
        ['2026-04-02', 'Top-up from Checking', '25.00', 'Shared', 'Checking', 'Transfer', ''],
      ];
      expect(
        await run(api, expect, rows, {
          importId: 'scan-seed',
          handling: { mirroredMoves: 'keep-both' },
        })
      ).toMatchObject({ imported: 6, linked: 0, to_check: 0 });
      // Also add a manual transaction with no imported source (source_count = 0).
      const manualId = await added(
        api,
        expect,
        '/api/transactions',
        transactionForm({
          description: 'Manual cash coffee',
          amount: 5,
          date: '2026-03-10',
          account_id: ids.Checking,
        })
      );

      // Dry-run preview writes nothing and reports exact counts + preview items.
      const dry = await api.post('/api/transfer-reviews/scan', { dryRun: true });
      expectOk(expect, dry, 'POST /api/transfer-reviews/scan (dryRun)');
      expect(dry.body).toMatchObject({
        dry_run: true,
        linked: 1,
        opened: 2,
        skipped: 0,
      });
      expect(dry.body.items_preview).toHaveLength(3);
      expect(await listTransactions(api, expect)).toHaveLength(7);
      expect((await toCheck(api, expect)).items).toEqual([]);

      // Dry-run with link: false opens clear pairs for review instead of auto-linking.
      const reviewOnly = await api.post('/api/transfer-reviews/scan', {
        dryRun: true,
        link: false,
      });
      expectOk(expect, reviewOnly, 'POST /api/transfer-reviews/scan (link: false)');
      expect(reviewOnly.body).toMatchObject({
        dry_run: true,
        linked: 0,
        opened: 3,
        skipped: 0,
      });

      // Real scan links the clear pair and opens the two review items.
      const applied = await api.post('/api/transfer-reviews/scan', {});
      expectOk(expect, applied, 'POST /api/transfer-reviews/scan');
      expect(applied.body).toMatchObject({
        dry_run: false,
        linked: 1,
        opened: 2,
        skipped: 0,
      });
      expect(await listTransactions(api, expect)).toHaveLength(6);
      const listedReviews = await toCheck(api, expect);
      expect(listedReviews.counts).toEqual({ pair: 1, card_wallet: 1, waiting: 0 });

      // Balances reflect the linked transfer accurately (Checking: 1000 - 40 - 5 - 200 - 50 = 705).
      expectMoney(expect, await balanceOf(api, expect, ids.Jar), 40, 'Jar');

      // source_count is exposed on both GET /api/transactions and GET /api/transactions/:id.
      const allTxns = await listTransactions(api, expect);
      const linkedTx = allTxns.find(
        (t: Json) => t.description === 'Top-up from Checking' && t.transfer_account_id === ids.Jar
      );
      const singleImported = allTxns.find((t: Json) => t.description === 'To savings');
      const manualTx = allTxns.find((t: Json) => t.id === manualId);
      expect(linkedTx?.source_count).toBe(2);
      expect(linkedTx?.transfer_date).toBe('2026-03-01');
      expect(singleImported?.source_count).toBe(1);
      expect(manualTx?.source_count).toBe(0);

      for (const [id, expectedCount] of [
        [linkedTx.id, 2],
        [singleImported.id, 1],
        [manualId, 0],
      ] as const) {
        const single = await api.get(`/api/transactions/${id}`);
        expectOk(expect, single, `GET /api/transactions/${id}`);
        expect(single.body.source_count).toBe(expectedCount);
      }

      // Running the scan again finds nothing new.
      const again = await api.post('/api/transfer-reviews/scan', {});
      expectOk(expect, again, 'POST /api/transfer-reviews/scan (idempotent)');
      expect(again.body).toMatchObject({
        dry_run: false,
        linked: 0,
        opened: 0,
        skipped: 0,
      });
    }
  ),

  scenario(
    'scan never re-proposes kept_apart pairs, and resurfaces changed dismissed pairs',
    async (api, expect) => {
      const ids = await accountsFor(api, expect, ['Checking', 'Jar', 'Savings']);
      const rows = [
        ['2026-10-01', 'To the jar', '70.00', 'Jar', 'Checking', 'Transfer', ''],
        ['2026-10-05', 'From checking', '70.00', 'Jar', 'Checking', 'Transfer', ''],
        ['2026-10-10', 'To savings', '80.00', 'Savings', 'Checking', 'Transfer', ''],
        ['2026-10-14', 'From checking', '80.00', 'Savings', 'Checking', 'Transfer', ''],
      ];
      expect(await run(api, expect, rows)).toMatchObject({ imported: 4, to_check: 2 });
      const items = (await toCheck(api, expect)).items as Json[];
      const jarReview = items.find((i) => i.proposal.to_account_id === ids.Jar)!;
      const savingsReview = items.find((i) => i.proposal.to_account_id === ids.Savings)!;

      await decide(api, expect, jarReview.id, { action: 'keep_apart' });
      await decide(api, expect, savingsReview.id, { action: 'dismiss' });
      expect((await toCheck(api, expect)).items).toEqual([]);

      // Unchanged pairs: neither kept_apart nor dismissed comes back on scan.
      const unchanged = await api.post('/api/transfer-reviews/scan', {});
      expectOk(expect, unchanged, 'POST /api/transfer-reviews/scan (unchanged)');
      expect(unchanged.body).toMatchObject({ linked: 0, opened: 0, skipped: 0 });

      // Edit the arriving leg date of BOTH pairs (still 3 days apart -> review window).
      const jarSecondId = jarReview.rows[1].transaction_id as number;
      const savingsSecondId = savingsReview.rows[1].transaction_id as number;
      expectOk(
        expect,
        await api.put(
          `/api/transactions/${jarSecondId}`,
          transactionForm({
            description: 'From checking',
            type: 'transfer',
            amount: 70,
            date: '2026-10-04',
            account_id: ids.Checking,
            transfer_account_id: ids.Jar,
          })
        ),
        'PUT jar second leg date'
      );
      expectOk(
        expect,
        await api.put(
          `/api/transactions/${savingsSecondId}`,
          transactionForm({
            description: 'From checking',
            type: 'transfer',
            amount: 80,
            date: '2026-10-13',
            account_id: ids.Checking,
            transfer_account_id: ids.Savings,
          })
        ),
        'PUT savings second leg date'
      );

      // Re-scan: kept_apart stays silent forever; changed dismissed resurfaces as open!
      const resurfaced = await api.post('/api/transfer-reviews/scan', {});
      expectOk(expect, resurfaced, 'POST /api/transfer-reviews/scan (resurfaced)');
      expect(resurfaced.body).toMatchObject({ dry_run: false, linked: 0, opened: 1, skipped: 0 });
      const openNow = (await toCheck(api, expect)).items as Json[];
      expect(openNow).toHaveLength(1);
      expect(openNow[0]).toMatchObject({
        id: savingsReview.id,
        kind: 'pair',
        proposal: {
          to_account_id: ids.Savings,
          date: '2026-10-10',
          transfer_date: '2026-10-13',
        },
      });

      // Dismiss again, edit into the 1-day window, and scan -> a dismissed pair never
      // auto-links behind the user's back; it resurfaces as open with the updated proposal.
      await decide(api, expect, savingsReview.id, { action: 'dismiss' });
      expectOk(
        expect,
        await api.put(
          `/api/transactions/${savingsSecondId}`,
          transactionForm({
            description: 'From checking',
            type: 'transfer',
            amount: 80,
            date: '2026-10-11',
            account_id: ids.Checking,
            transfer_account_id: ids.Savings,
          })
        ),
        'PUT savings second leg into 1-day window'
      );
      const resurfacedAgain = await api.post('/api/transfer-reviews/scan', {});
      expectOk(expect, resurfacedAgain, 'POST /api/transfer-reviews/scan (resurface 1-day)');
      expect(resurfacedAgain.body).toMatchObject({
        dry_run: false,
        linked: 0,
        opened: 1,
        skipped: 0,
      });
      const openAfter = (await toCheck(api, expect)).items as Json[];
      expect(openAfter).toHaveLength(1);
      expect(openAfter[0]).toMatchObject({
        id: savingsReview.id,
        reasons: ['previously_dismissed'],
        proposal: {
          to_account_id: ids.Savings,
          date: '2026-10-10',
          transfer_date: '2026-10-11',
        },
      });
      expect(openAfter[0].reason).toContain('dismissed');
      expect(openAfter[0].reason).not.toContain('guess');
    }
  ),
];
