import { balanceOf, expectMoney, listTransactions } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { accountBody } from './accounts';
import { profileList } from './profiles';

// Rows that wait at a balance check (L4a, shared/checkedPeriod.ts): an import row dated inside a
// checked period is not imported. It waits, with Import anyway and Skip, until the person decides.
// Invented accounts, dates and amounts only.

/** Date, description, amount, category, means of payment, type. */
export const MAPPING = {
  date: 0,
  description: 1,
  amount: 2,
  category: 3,
  means_of_payment: 4,
  type: 5,
};

export const CATEGORY_TYPES = {
  Food: 'expense',
  Gifts: 'income',
  Checking: 'account',
  Everyday: 'account',
  Jar: 'account',
  Savings: 'account',
};

/** An account whose rows start on 1 Oct 2026, so a check gives it an opening on that day. */
export async function account(
  api: ContractApi,
  expect: Expect,
  name: string,
  balance = 1000,
  fields: Record<string, unknown> = {}
): Promise<number> {
  return added(api, expect, '/api/accounts', {
    ...accountBody(name, balance),
    starting_date: '2026-10-01',
    ...fields,
  });
}

/** A balance check the rows match, so it counts as a check from the day it is saved. */
export async function check(
  api: ContractApi,
  expect: Expect,
  accountId: number,
  asOfDate: string,
  balance = 1000,
  source = 'you'
): Promise<Json> {
  const reply = await api.post(`/api/accounts/${accountId}/anchors`, {
    as_of_date: asOfDate,
    balance,
    source,
  });
  expectOk(expect, reply, `POST /api/accounts/${accountId}/anchors`);
  const saved = (reply.body.anchors as Json[]).find((a) => a.as_of_date === asOfDate)!;
  expect(saved.flagged, 'the rows match the check').toBe(false);
  return saved;
}

export async function run(
  api: ContractApi,
  expect: Expect,
  rows: string[][],
  fields: Record<string, unknown> = {}
): Promise<Json> {
  const reply = await api.post('/api/import/execute', {
    rows,
    mapping: MAPPING,
    categoryTypes: CATEGORY_TYPES,
    defaultCurrency: 'EUR',
    ...fields,
  });
  expectOk(expect, reply, 'POST /api/import/execute');
  return reply.body;
}

export async function waiting(api: ContractApi, expect: Expect, accountId?: number): Promise<Json> {
  const path =
    accountId === undefined
      ? '/api/transfer-reviews/checked-period'
      : `/api/transfer-reviews/checked-period?account_id=${accountId}`;
  const reply = await api.get(path);
  expectOk(expect, reply, `GET ${path}`);
  return reply.body;
}

const named = (list: Json) => (list.items as Json[]).map((item) => item.description);

export async function idOf(api: ContractApi, expect: Expect, description: string): Promise<number> {
  const item = ((await waiting(api, expect)).items as Json[]).find(
    (row) => row.description === description
  );
  expect(item, `a waiting row named ${description}`).toBeDefined();
  return item!.id as number;
}

export async function act(
  api: ContractApi,
  expect: Expect,
  action: 'import' | 'skip',
  body: Record<string, unknown>
): Promise<Json> {
  const path = `/api/transfer-reviews/checked-period/${action}`;
  const reply = await api.post(path, body);
  expectOk(expect, reply, `POST ${path}`);
  return reply.body;
}

export async function descriptions(api: ContractApi, expect: Expect): Promise<string[]> {
  return (await listTransactions(api, expect)).map((t) => String(t.description)).sort();
}

export async function stored(api: ContractApi): Promise<{ sources: number; reviews: number }> {
  const held = await api.stored(api.profile);
  return { sources: held['transaction sources'], reviews: held['transfer reviews'] };
}

/** Two rows inside the 30 Nov check of Everyday and one after it. */
export const FILE = [
  ['2026-11-10', 'Market', '-10.25', 'Food', 'Everyday', 'expense'],
  ['2026-11-12', 'Bakery', '-2.50', 'Food', 'Everyday', 'expense'],
  ['2026-12-03', 'Cafe', '-4.75', 'Food', 'Everyday', 'expense'],
];

export async function everydayChecked(
  api: ContractApi,
  expect: Expect
): Promise<{ id: number; checkId: number }> {
  const id = await account(api, expect, 'Everyday');
  const saved = await check(api, expect, id, '2026-11-30');
  return { id, checkId: saved.id as number };
}

/** A row dated inside the 30 Nov check of Everyday that no file above has. */
const KIOSK = [['2026-11-20', 'Kiosk', '-3.25', 'Food', 'Everyday', 'expense']];

/** A second source for Everyday: two more rows inside its 30 Nov check. */
const SECOND = [
  ['2026-11-15', 'Pharmacy', '-6.50', 'Food', 'Everyday', 'expense'],
  ['2026-11-25', 'Florist', '-1.25', 'Food', 'Everyday', 'expense'],
];

/** Each anchor of an account as `day:source`, oldest first. */
async function anchorDays(api: ContractApi, expect: Expect, accountId: number): Promise<string[]> {
  const reply = await api.get(`/api/accounts/${accountId}/anchors`);
  expectOk(expect, reply, `GET /api/accounts/${accountId}/anchors`);
  return (reply.body.anchors as Json[]).map((a) => `${a.as_of_date}:${a.source}`);
}

/** The drift account `accountId`'s check of `asOfDate` reads now. */
export async function driftOf(
  api: ContractApi,
  expect: Expect,
  accountId: number,
  asOfDate: string
): Promise<number> {
  const reply = await api.get(`/api/accounts/${accountId}/anchors`);
  expectOk(expect, reply, `GET /api/accounts/${accountId}/anchors`);
  return (reply.body.anchors as Json[]).find((a) => a.as_of_date === asOfDate)!.drift as number;
}

/** Everyday with FILE imported and a 30 Nov check its rows match: 1,000.00 less 12.75. */
async function everydayCounted(
  api: ContractApi,
  expect: Expect,
  importId: string
): Promise<{ id: number; checkId: number }> {
  const id = await account(api, expect, 'Everyday');
  expect(await run(api, expect, FILE, { importId })).toMatchObject({ imported: 3 });
  const saved = await check(api, expect, id, '2026-11-30', 987.25);
  return { id, checkId: saved.id as number };
}

async function undo(api: ContractApi, expect: Expect, importId: string): Promise<void> {
  const logged = await api.post('/api/import-logs', {
    import_id: importId,
    source: `${importId}.csv`,
    imported: 1,
    duplicates_skipped: 0,
    accounts_created: 0,
    categories_created: 0,
  });
  expectOk(expect, logged, 'POST /api/import-logs');
  expectOk(expect, await api.delete(`/api/import-logs/${logged.body.id}`), 'undo the import');
}

export const checkedPeriod = [
  scenario(
    'a row dated inside a checked period waits at the check: not imported, and the balance unmoved',
    async (api, expect) => {
      const { id, checkId } = await everydayChecked(api, expect);
      const done = await run(api, expect, FILE, { importId: 'wait-1' });
      expect(done).toMatchObject({ imported: 1, imported_indices: [2], already_waiting: 0 });
      expect(done.check_changes, 'an import changes no check').toBeUndefined();
      expect(done.waiting_at_checks).toMatchObject({
        total: 2,
        checks: [
          {
            account_id: id,
            account: 'Everyday',
            as_of_date: '2026-11-30',
            rows: 2,
            message: '2 rows wait at your 30 Nov 2026 check on Everyday.',
          },
        ],
      });
      expect(done.waiting_at_checks.checks[0].item_ids).toHaveLength(2);
      expect(await descriptions(api, expect)).toEqual(['Cafe']);
      // Only the row after the check moved the balance, and the check's drift is as it was.
      expectMoney(expect, await balanceOf(api, expect, id), 995.25, 'balance');
      const anchors = await api.get(`/api/accounts/${id}/anchors`);
      expectOk(expect, anchors, 'GET anchors');
      const saved = (anchors.body.anchors as Json[]).find((a) => a.id === checkId)!;
      expectMoney(expect, saved.drift, 0, 'drift');

      // The rows still wait after a reload, oldest first, each saying which check it would change.
      const list = await waiting(api, expect);
      expect(list.total).toBe(2);
      expect(named(list)).toEqual(['Market', 'Bakery']);
      expect(list.items[0]).toMatchObject({
        date: '2026-11-10',
        currency: 'EUR',
        from_account_id: id,
        from_account: 'Everyday',
        to_account_id: null,
        reason:
          'This row is dated inside your 30 Nov 2026 check on Everyday, so importing it would change that check.',
        checks: [{ account_id: id, account: 'Everyday', as_of_date: '2026-11-30' }],
      });
      expectMoney(expect, list.items[0].amount, 10.25, 'amount');
      expect(list.checks).toEqual(done.waiting_at_checks.checks);
      expect((await waiting(api, expect, id)).total).toBe(2);
      const other = await account(api, expect, 'Savings', 0);
      expect(await waiting(api, expect, other)).toEqual({
        total: 0,
        items: [],
        checks: [],
        accounts: [],
      });
      // They are not transfers to check.
      const transfers = await api.get('/api/transfer-reviews');
      expectOk(expect, transfers, 'GET /api/transfer-reviews');
      expect(transfers.body.items).toEqual([]);

      // The same file again: each waiting row is held once, the imported one is already in.
      const again = await run(api, expect, FILE, { importId: 'wait-2' });
      expect(again).toMatchObject({ imported: 0, duplicates: 3, already_waiting: 2 });
      expect(again.waiting_at_checks.total).toBe(0);
      expect((await waiting(api, expect)).total).toBe(2);
      expect(await stored(api)).toEqual({ sources: 3, reviews: 2 });
    }
  ),

  scenario('a dry run says which rows would wait, and writes nothing', async (api, expect) => {
    const { id } = await everydayChecked(api, expect);
    const preview = await run(api, expect, FILE, { dry_run: true });
    expect(preview).toMatchObject({ dry_run: true, imported: 1, imported_indices: [2] });
    expect(preview.waiting_at_checks).toEqual({
      total: 2,
      items: [],
      checks: [
        {
          account_id: id,
          account: 'Everyday',
          as_of_date: '2026-11-30',
          rows: 2,
          message: '2 rows wait at your 30 Nov 2026 check on Everyday.',
          item_ids: [],
        },
      ],
      accounts: [],
    });
    expect((await waiting(api, expect)).total).toBe(0);
    expect(await stored(api)).toEqual({ sources: 0, reviews: 0 });
  }),

  scenario(
    'Import anyway asks first in the soft lock words, then imports the row into its check',
    async (api, expect) => {
      const { id, checkId } = await everydayChecked(api, expect);
      await run(api, expect, FILE, { importId: 'anyway-1' });
      const market = await idOf(api, expect, 'Market');

      const asked = await api.post('/api/transfer-reviews/checked-period/import', {
        ids: [market],
      });
      expect(asked.status).toBe(409);
      expect(asked.body).toMatchObject({
        error: 'This changes your 30 Nov 2026 check by 10.25. Change it anyway?',
        code: 'anchor_check_changes',
      });
      expect(asked.body.changes[0]).toMatchObject({ anchor_id: checkId, checked: true });
      expect((await waiting(api, expect)).total, 'nothing written').toBe(2);

      // A dry run says what it would do and change.
      const preview = await act(api, expect, 'import', { ids: [market], dryRun: true });
      expect(preview).toMatchObject({
        dry_run: true,
        imported: 1,
        items: [{ id: market, outcome: 'imported' }],
        refused: [],
      });
      expect(preview.check_changes[0]).toMatchObject({ anchor_id: checkId });
      expect((await waiting(api, expect)).total, 'nothing written by the dry run').toBe(2);

      const done = await act(api, expect, 'import', { ids: [market], confirmCheckChange: true });
      expect(done).toEqual({
        dry_run: false,
        imported: 1,
        linked: 0,
        already_in: 0,
        skipped: 0,
        items: [{ id: market, outcome: 'imported' }],
        refused: [],
        balances: [{ account_id: id, account: 'Everyday', balance: 995.25 }],
      });
      expect(await descriptions(api, expect)).toEqual(['Cafe', 'Market']);
      expect(named(await waiting(api, expect))).toEqual(['Bakery']);
      // The row is in the check's period now: the check's drift moved, the balance did not.
      const anchors = await api.get(`/api/accounts/${id}/anchors`);
      expectOk(expect, anchors, 'GET anchors');
      const saved = (anchors.body.anchors as Json[]).find((a) => a.id === checkId)!;
      expectMoney(expect, Math.abs(Number(saved.drift)), 10.25, 'drift');
      expectMoney(expect, await balanceOf(api, expect, id), 995.25, 'balance');

      // The row's source is an imported row's now: the next import finds it in.
      const again = await run(api, expect, FILE, { importId: 'anyway-2' });
      expect(again).toMatchObject({ imported: 0, duplicates: 3, already_waiting: 1 });
      expect(await stored(api)).toEqual({ sources: 3, reviews: 1 });

      // An id that no longer waits is named.
      const gone = await api.post('/api/transfer-reviews/checked-period/import', {
        ids: [market],
        confirmCheckChange: true,
      });
      expect(gone.status).toBe(404);
      expect(gone.body.error).toBe(`No row waits at a balance check with id ${market}.`);
    }
  ),

  scenario(
    'Import anyway links a waiting row with the other record of its transfer',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking');
      const jar = await account(api, expect, 'Jar', 0);
      // The Checking statement's row, imported before the check that then matches it.
      expect(
        await run(api, expect, [
          ['2026-11-28', 'To the jar', '30.00', 'Jar', 'Checking', 'transfer'],
        ])
      ).toMatchObject({ imported: 1 });
      await check(api, expect, checking, '2026-11-30', 970);
      // The Jar statement's record of the same move: dated inside the check, so it waits.
      const later = await run(api, expect, [
        ['2026-11-28', 'From checking', '30.00', 'Jar', 'Checking', 'transfer'],
      ]);
      expect(later).toMatchObject({ imported: 0, linked: 0 });
      expect(later.waiting_at_checks.total).toBe(1);
      const item = await idOf(api, expect, 'From checking');

      // Linked, it moves no money inside the check, so nothing asks.
      const done = await act(api, expect, 'import', { ids: [item] });
      expect(done).toMatchObject({
        imported: 0,
        linked: 1,
        items: [{ id: item, outcome: 'linked' }],
      });
      const rows = await listTransactions(api, expect);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        description: 'To the jar',
        type: 'transfer',
        account_id: checking,
        transfer_account_id: jar,
        date: '2026-11-28',
      });
      expectMoney(expect, await balanceOf(api, expect, checking), 970, 'Checking');
      expect((await waiting(api, expect)).total).toBe(0);
      // Its item is gone; the one record left is the link's, which Unlink reads.
      expect(await stored(api)).toEqual({ sources: 2, reviews: 1 });
    }
  ),

  scenario(
    'Import anyway of a booked row that books a pending one in the app ends its wait',
    async (api, expect) => {
      const { id, checkId } = await everydayChecked(api, expect);
      const withState = {
        mapping: { date: 0, description: 1, amount: 2, means_of_payment: 3, state: 4 },
      };
      // The booked row comes first, inside the check: it waits.
      const held = await run(
        api,
        expect,
        [['2026-11-28', 'Hotel deposit', '-84.50', 'Everyday', 'booked']],
        withState
      );
      expect(held.waiting_at_checks.total).toBe(1);
      // With the check gone, its pending row imports.
      expectOk(
        expect,
        await api.delete(`/api/accounts/${id}/anchors/${checkId}`),
        'DELETE the check'
      );
      expect(
        await run(
          api,
          expect,
          [['2026-11-26', 'Hotel deposit', '-80.00', 'Everyday', 'pending']],
          withState
        )
      ).toMatchObject({ imported: 1 });
      const item = await idOf(api, expect, 'Hotel deposit');

      // Imported anyway, the booked row books the pending one: one transaction, and no wait.
      const done = await act(api, expect, 'import', { ids: [item] });
      expect(done).toMatchObject({
        imported: 0,
        already_in: 1,
        items: [{ id: item, outcome: 'already_in' }],
        refused: [],
      });
      const rows = await listTransactions(api, expect);
      expect(rows).toHaveLength(1);
      expect(rows[0].date).toBe('2026-11-28');
      expectMoney(expect, rows[0].amount, 84.5, 'the booked amount');
      expect((await waiting(api, expect)).total).toBe(0);
    }
  ),

  scenario(
    'Skip makes later imports skip a waiting row, and Import again lets it back',
    async (api, expect) => {
      await everydayChecked(api, expect);
      await run(api, expect, FILE, { importId: 'skip-1' });
      const bakery = await idOf(api, expect, 'Bakery');

      const preview = await act(api, expect, 'skip', { ids: [bakery], dryRun: true });
      expect(preview).toMatchObject({ dry_run: true, skipped: 1 });
      expect((await waiting(api, expect)).total, 'nothing written by the dry run').toBe(2);

      const done = await act(api, expect, 'skip', { ids: [bakery] });
      expect(done).toMatchObject({
        dry_run: false,
        skipped: 1,
        items: [{ id: bakery, outcome: 'skipped' }],
      });
      expect(named(await waiting(api, expect))).toEqual(['Market']);
      // The skipped row is a deleted row's record: listed, and skipped by the next import.
      const deleted = await api.get('/api/transaction-sources/deleted');
      expectOk(expect, deleted, 'GET /api/transaction-sources/deleted');
      expect(deleted.body.total).toBe(1);
      expect(deleted.body.sources[0].raw_description).toBe('Bakery');
      const again = await run(api, expect, FILE, { importId: 'skip-2' });
      expect(again).toMatchObject({ imported: 0, duplicates: 3, already_waiting: 1 });
      expect(again.waiting_at_checks.total).toBe(0);

      // Import again: the next import brings it back, and it waits at the check again.
      const restored = await api.post('/api/transaction-sources/restore', {
        ids: [deleted.body.sources[0].id],
      });
      expectOk(expect, restored, 'POST /api/transaction-sources/restore');
      const back = await run(api, expect, FILE, { importId: 'skip-3' });
      expect(back).toMatchObject({ imported: 0, already_waiting: 1 });
      expect(back.waiting_at_checks.total).toBe(1);
      expect(named(await waiting(api, expect))).toEqual(['Market', 'Bakery']);
    }
  ),

  scenario(
    'Import all anyway and Skip all act on the rows of one check or one account, and count them',
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday');
      const savings = await account(api, expect, 'Savings', 500);
      await check(api, expect, everyday, '2026-10-31');
      await check(api, expect, everyday, '2026-11-30');
      await check(api, expect, savings, '2026-11-30', 500);
      const done = await run(api, expect, [
        ['2026-10-10', 'Market', '-10.25', 'Food', 'Everyday', 'expense'],
        ['2026-10-20', 'Bakery', '-2.50', 'Food', 'Everyday', 'expense'],
        ['2026-11-10', 'Cafe', '-4.75', 'Food', 'Everyday', 'expense'],
        ['2026-11-12', 'Kiosk', '-1.25', 'Food', 'Savings', 'expense'],
      ]);
      expect(done.imported).toBe(0);
      expect(
        (done.waiting_at_checks.checks as Json[]).map((c) => [c.account, c.as_of_date, c.rows])
      ).toEqual([
        ['Everyday', '2026-10-31', 2],
        ['Everyday', '2026-11-30', 1],
        ['Savings', '2026-11-30', 1],
      ]);

      // Skip all at the 31 Oct check: its two rows, and no other.
      const skipped = await act(api, expect, 'skip', {
        account_id: everyday,
        as_of_date: '2026-10-31',
      });
      expect(skipped).toMatchObject({ skipped: 2 });
      expect(named(await waiting(api, expect))).toEqual(['Cafe', 'Kiosk']);
      // Skipped once, they are not counted again.
      expect(
        await act(api, expect, 'skip', { account_id: everyday, as_of_date: '2026-10-31' })
      ).toMatchObject({ skipped: 0, items: [] });

      // Import all anyway for Everyday: its last row, not the one at Savings.
      const imported = await act(api, expect, 'import', {
        account_id: everyday,
        confirmCheckChange: true,
      });
      expect(imported).toMatchObject({ imported: 1, linked: 0, already_in: 0, skipped: 0 });
      expect(named(await waiting(api, expect))).toEqual(['Kiosk']);
      expect(await descriptions(api, expect)).toEqual(['Cafe']);
    }
  ),

  scenario('a request names its rows by id or by account, never both', async (api, expect) => {
    const { id } = await everydayChecked(api, expect);
    const both = await api.post('/api/transfer-reviews/checked-period/skip', {
      ids: [1],
      account_id: id,
    });
    expect(both.status).toBe(400);
    expect(both.body.error).toBe(
      'Name the rows by id, or give an account_id, with an as_of_date for one check.'
    );
    const day = await api.post('/api/transfer-reviews/checked-period/import', {
      as_of_date: '2026-11-30',
    });
    expect(day.status).toBe(400);
    const listed = await api.get('/api/transfer-reviews/checked-period?account_id=abc');
    expect(listed.status).toBe(400);
    expect(listed.body.error).toBe('Give the account as its id, a whole number.');
  }),

  scenario(
    'a waiting row is decided with Import anyway or Skip, not as a transfer',
    async (api, expect) => {
      await everydayChecked(api, expect);
      await run(api, expect, FILE);
      const market = await idOf(api, expect, 'Market');
      const refused = await api.post(`/api/transfer-reviews/${market}/decide`, {
        action: 'keep_apart',
      });
      expect(refused.status).toBe(409);
      expect(refused.body.error).toBe(
        'This row waits at a balance check: choose Import anyway or Skip for it, not a transfer decision.'
      );
      expect((await waiting(api, expect)).total).toBe(2);
    }
  ),

  scenario('undoing an import takes its waiting rows with it', async (api, expect) => {
    await everydayChecked(api, expect);
    await run(api, expect, FILE, { importId: 'wait-undo' });
    expect(await stored(api)).toEqual({ sources: 3, reviews: 2 });
    await undo(api, expect, 'wait-undo');
    expect((await waiting(api, expect)).total).toBe(0);
    expect(await stored(api)).toEqual({ sources: 0, reviews: 0 });
    // The file again: the rows wait again.
    expect((await run(api, expect, FILE)).waiting_at_checks.total).toBe(2);
  }),

  scenario(
    'Delete all transactions, Clear profile data and Delete profile remove waiting rows',
    async (api, expect) => {
      // Each profile holds two waiting rows first, and the source of the row imported.
      const leave = async (who: ContractApi, tag: string) => {
        const id = await account(who, expect, 'Everyday');
        await check(who, expect, id, '2026-11-30');
        await run(who, expect, FILE, { importId: tag });
        expect((await waiting(who, expect)).total, `${tag} waiting`).toBe(2);
      };
      const gone = async (who: ContractApi, what: string) => {
        const held = await who.stored(who.profile);
        expect(
          { sources: held['transaction sources'], reviews: held['transfer reviews'] },
          what
        ).toEqual({ sources: 0, reviews: 0 });
      };
      await leave(api, 'zone-all');
      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');
      await gone(api, 'after Delete all transactions');

      await leave(api.other, 'zone-clear');
      expectOk(expect, await api.other.delete('/api/profile/data'), 'DELETE /api/profile/data');
      await gone(api.other, 'after Clear profile data');

      const made = await api.post('/api/profiles', { name: 'Spare' });
      expectOk(expect, made, 'POST /api/profiles');
      const spare = api.as(made.body.id as number);
      await leave(spare, 'zone-delete');
      expectOk(
        expect,
        await api.delete(`/api/profiles/${spare.profile}`),
        'DELETE /api/profiles/:id'
      );
      await gone(spare, 'after Delete profile');
    }
  ),

  scenario(
    'a backup carries waiting rows, and they still wait, and import, after a restore',
    async (api, expect) => {
      await everydayChecked(api, expect);
      await run(api, expect, FILE, { importId: 'wait-backup' });
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      expectOk(expect, await api.unscoped.post('/api/import', taken.body), 'POST /api/import');
      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const back = api.as(me.id as number);

      const list = await waiting(back, expect);
      expect(named(list)).toEqual(['Market', 'Bakery']);
      const everyday = (await back.get('/api/accounts')).body.find(
        (a: Json) => a.name === 'Everyday'
      );
      expect(list.checks[0]).toMatchObject({
        account_id: everyday.id,
        as_of_date: '2026-11-30',
        rows: 2,
      });
      // Held once still: the file again adds nothing.
      expect(await run(back, expect, FILE)).toMatchObject({ imported: 0, already_waiting: 2 });
      // Import anyway works on the restored rows, into the restored account.
      const done = await act(back, expect, 'import', {
        account_id: everyday.id,
        confirmCheckChange: true,
      });
      expect(done).toMatchObject({ imported: 2, refused: [] });
      const rows = await listTransactions(back, expect);
      expect(rows.map((row) => row.description).sort()).toEqual(['Bakery', 'Cafe', 'Market']);
      expect(rows.every((row) => row.account_id === everyday.id)).toBe(true);
    }
  ),
  // B1: a check holds import rows only while it still has the rows it was saved or accepted with
  // (shared/balanceAnchors.ts agreesWithRows). Delete all transactions and undoing an import keep
  // the checks but take their rows, so the same rows come back without waiting.
  scenario(
    'Delete all transactions keeps the checks, and importing the same file again holds nothing',
    async (api, expect) => {
      const { id } = await everydayCounted(api, expect, 'wipe-first');
      const days = await anchorDays(api, expect, id);
      expect(days).toEqual(['2026-10-01:migrated', '2026-11-30:you']);
      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');
      // The checks stay: they are balances the person saw, not rows.
      expect(await anchorDays(api, expect, id)).toEqual(days);

      const again = await run(api, expect, FILE, { importId: 'wipe-again' });
      expect(again).toMatchObject({ imported: 3, imported_indices: [0, 1, 2] });
      expect(again.waiting_at_checks.total).toBe(0);
      expect((await waiting(api, expect)).total).toBe(0);
      expect(await descriptions(api, expect)).toEqual(['Bakery', 'Cafe', 'Market']);
      expectMoney(expect, await driftOf(api, expect, id, '2026-11-30'), 0, 'drift');

      // Its rows are back, so it holds again: a row it never counted waits.
      const late = await run(api, expect, KIOSK, { importId: 'wipe-late' });
      expect(late).toMatchObject({ imported: 0 });
      expect(late.waiting_at_checks).toMatchObject({
        total: 1,
        checks: [{ account_id: id, as_of_date: '2026-11-30', rows: 1 }],
      });
    }
  ),

  scenario(
    'undoing an import keeps the checks, and importing the same file again holds nothing',
    async (api, expect) => {
      const { id } = await everydayCounted(api, expect, 'undo-first');
      await undo(api, expect, 'undo-first');
      expect(await descriptions(api, expect)).toEqual([]);
      expect(await anchorDays(api, expect, id)).toEqual(['2026-10-01:migrated', '2026-11-30:you']);

      const again = await run(api, expect, FILE, { importId: 'undo-again' });
      expect(again).toMatchObject({ imported: 3, imported_indices: [0, 1, 2] });
      expect(again.waiting_at_checks.total).toBe(0);
      expect(await descriptions(api, expect)).toEqual(['Bakery', 'Cafe', 'Market']);
    }
  ),

  scenario(
    'a check whose rows cancel out lets them back after Delete all transactions',
    async (api, expect) => {
      // Money in and out of a jar in one period: the check reads the same balance before and
      // after, so its drift alone cannot tell that its rows went.
      const id = await account(api, expect, 'Jar', 0);
      const JAR = [
        ['2026-11-05', 'Birthday money', '20.00', 'Gifts', 'Jar', 'income'],
        ['2026-11-09', 'Toy shop', '-20.00', 'Food', 'Jar', 'expense'],
      ];
      expect(await run(api, expect, JAR, { importId: 'jar-1' })).toMatchObject({ imported: 2 });
      await check(api, expect, id, '2026-11-30', 0);
      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');
      expectMoney(expect, await driftOf(api, expect, id, '2026-11-30'), 0, 'drift after the wipe');

      const again = await run(api, expect, JAR, { importId: 'jar-2' });
      expect(again).toMatchObject({ imported: 2 });
      expect(again.waiting_at_checks.total).toBe(0);
    }
  ),

  scenario(
    'a check on a quiet period keeps holding, after Delete all transactions too',
    async (api, expect) => {
      // The check was typed with no rows in its period, so it counted none.
      const { id } = await everydayChecked(api, expect);
      const after = await run(api, expect, [FILE[2]], { importId: 'quiet-1' });
      expect(after).toMatchObject({ imported: 1 });
      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');

      const done = await run(api, expect, FILE, { importId: 'quiet-2' });
      expect(done).toMatchObject({ imported: 1, imported_indices: [2] });
      expect(done.waiting_at_checks).toMatchObject({
        total: 2,
        checks: [{ account_id: id, as_of_date: '2026-11-30', rows: 2 }],
      });
    }
  ),

  scenario(
    'with two sources, each comes back without waiting until all of the check rows are back',
    async (api, expect) => {
      const id = await account(api, expect, 'Everyday');
      expect(await run(api, expect, FILE, { importId: 'two-a' })).toMatchObject({ imported: 3 });
      expect(await run(api, expect, SECOND, { importId: 'two-b' })).toMatchObject({ imported: 2 });
      // 1,000.00 less 10.25, 2.50, 6.50 and 1.25 by 30 Nov.
      await check(api, expect, id, '2026-11-30', 979.5);
      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');

      const first = await run(api, expect, FILE, { importId: 'two-a-again' });
      expect(first).toMatchObject({ imported: 3 });
      expect(first.waiting_at_checks.total).toBe(0);
      // Two of the four rows it counted are back, so the second source does not wait either.
      const second = await run(api, expect, SECOND, { importId: 'two-b-again' });
      expect(second).toMatchObject({ imported: 2 });
      expect(second.waiting_at_checks.total).toBe(0);
      expectMoney(expect, await driftOf(api, expect, id, '2026-11-30'), 0, 'drift');

      // All four are back: the check holds again.
      const late = await run(api, expect, KIOSK, { importId: 'two-late' });
      expect(late).toMatchObject({ imported: 0 });
      expect(late.waiting_at_checks.total).toBe(1);
    }
  ),

  scenario(
    'a check keeps holding when an earlier check with a difference is added before it',
    async (api, expect) => {
      const { id } = await everydayCounted(api, expect, 'between-1');
      // A statement for 11 Nov, off by 5.00 against the 989.75 the app counts, accepted.
      const saved = await api.post(`/api/accounts/${id}/anchors`, {
        as_of_date: '2026-11-11',
        balance: 984.75,
      });
      expectOk(expect, saved, 'POST anchors');
      const statement = (saved.body.anchors as Json[])[0];
      expectMoney(expect, statement.drift, -5, 'statement drift');
      expectOk(
        expect,
        await api.post(`/api/accounts/${id}/anchors/${statement.id}/accept`, {}),
        'accept'
      );
      // The 30 Nov check now counts from 11 Nov and reads the 5.00 back, but none of its rows went.
      expectMoney(expect, await driftOf(api, expect, id, '2026-11-30'), 5, 'drift');

      const late = await run(api, expect, KIOSK, { importId: 'between-2' });
      expect(late).toMatchObject({ imported: 0 });
      expect(late.waiting_at_checks).toMatchObject({
        total: 1,
        checks: [{ account_id: id, as_of_date: '2026-11-30', rows: 1 }],
      });
    }
  ),

  scenario(
    'Import anyway keeps the check holding the rows that come after',
    async (api, expect) => {
      const { id } = await everydayChecked(api, expect);
      await run(api, expect, FILE, { importId: 'release-1' });
      const done = await act(api, expect, 'import', { account_id: id, confirmCheckChange: true });
      expect(done).toMatchObject({ imported: 2, refused: [] });
      // The check now reads the 12.75 it never counted, and still holds the next row.
      expectMoney(expect, await driftOf(api, expect, id, '2026-11-30'), 12.75, 'drift');
      const late = await run(api, expect, KIOSK, { importId: 'release-2' });
      expect(late).toMatchObject({ imported: 0 });
      expect(late.waiting_at_checks.total).toBe(1);
    }
  ),

  scenario(
    'accepting records the drift the check agrees with, and it holds rows again',
    async (api, expect) => {
      const id = await account(api, expect, 'Everyday');
      await run(api, expect, FILE, { importId: 'accept-1' });
      // 6.50 under the 987.25 the app counts: flagged, so it holds nothing yet.
      const saved = await api.post(`/api/accounts/${id}/anchors`, {
        as_of_date: '2026-11-30',
        balance: 980.75,
      });
      expectOk(expect, saved, 'POST anchors');
      const flagged = (saved.body.anchors as Json[])[0];
      expect(flagged.flagged).toBe(true);
      expectMoney(expect, flagged.drift_at_save, -6.5, 'drift at save');
      // A row comes in before it is accepted, so the difference is 3.25 when it is.
      expect(await run(api, expect, KIOSK, { importId: 'accept-2' })).toMatchObject({
        imported: 1,
      });
      const accepted = await api.post(`/api/accounts/${id}/anchors/${flagged.id}/accept`, {});
      expectOk(expect, accepted, 'accept');
      expect(accepted.body).toMatchObject({ accepted: true, flagged: false });
      expectMoney(expect, accepted.body.drift, -3.25, 'drift');
      expectMoney(expect, accepted.body.drift_at_save, -3.25, 'drift it agrees with');

      // It counts now, with the three rows it agreed with: the next row waits.
      const late = await run(
        api,
        expect,
        [['2026-11-21', 'Stand', '-1.50', 'Food', 'Everyday', 'expense']],
        { importId: 'accept-3' }
      );
      expect(late).toMatchObject({ imported: 0 });
      expect(late.waiting_at_checks.total).toBe(1);
    }
  ),

  scenario(
    'a backup keeps the rows each check counted, so Delete all after a restore lets them back',
    async (api, expect) => {
      await everydayCounted(api, expect, 'kept-1');
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      expectOk(expect, await api.unscoped.post('/api/import', taken.body), 'POST /api/import');
      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const back = api.as(me.id as number);

      // Restored, the check still counts its two rows: a row it never counted waits.
      expect((await run(back, expect, KIOSK, { importId: 'kept-2' })).waiting_at_checks.total).toBe(
        1
      );
      expectOk(expect, await back.delete('/api/transactions'), 'DELETE /api/transactions');
      const again = await run(back, expect, FILE, { importId: 'kept-3' });
      expect(again).toMatchObject({ imported: 3 });
      expect(again.waiting_at_checks.total).toBe(0);
    }
  ),
];
