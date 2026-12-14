import {
  addTransaction,
  balanceOf,
  expectMoney,
  listTransactions,
  transactionForm,
} from '../helpers';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';
import { profileList } from './profiles';

// Source records (shared/transactionSources.ts): every imported row keeps the row it came from, so
// an import can tell a row it has seen from a new one however its transaction reads now.

/** Columns of the files these scenarios import, as the mapping step numbers them. */
const MAPPING = { date: 0, description: 1, amount: 2, means_of_payment: 3 };

/** The same, with the State column a bank export or the v1 upload can carry. */
const WITH_STATE = { ...MAPPING, state: 4 };

/** A file as the mapping step hands it on: the header is gone, the cells are text. */
const FILE = [
  ['2026-05-01', 'Bakery', '-3.80', 'Everyday'],
  ['2026-05-02', 'Bus ticket', '-2.10', 'Everyday'],
  ['2026-05-03', 'Refund from shop', '15', 'Everyday'],
];

const PARKING = ['2026-05-04', 'Parking', '-1.50', 'Everyday'];

/** A wider file: date, payee, memo, amount, account. Either text column can be the description. */
const BY_PAYEE = { date: 0, description: 1, amount: 3, means_of_payment: 4 };
const BY_MEMO = { ...BY_PAYEE, description: 2 };
const WIDE_FILE = [
  ['2026-06-01', 'Bakery Ltd', 'Morning bread', '-3.80', 'Everyday'],
  ['2026-06-02', 'City Transit', 'Bus ticket', '-2.10', 'Everyday'],
  ['2026-06-04', 'Garage One', 'Parking', '-1.50', 'Everyday'],
  ['2026-06-04', 'Garage One', 'Parking', '-1.50', 'Everyday'],
];

async function run(
  api: ContractApi,
  expect: Expect,
  rows: string[][],
  fields: Record<string, unknown> = {}
): Promise<Json> {
  const reply = await api.post('/api/import/execute', {
    rows,
    mapping: MAPPING,
    defaultCurrency: 'EUR',
    ...fields,
  });
  expectOk(expect, reply, 'POST /api/import/execute');
  return reply.body;
}

async function rowNamed(api: ContractApi, expect: Expect, description: string): Promise<Json> {
  const row = (await listTransactions(api, expect)).find((r) => r.description === description);
  expect(row, `the row "${description}"`).toBeDefined();
  return row;
}

async function descriptions(api: ContractApi, expect: Expect): Promise<string[]> {
  return (await listTransactions(api, expect)).map((r) => String(r.description)).sort();
}

async function sourcesOf(api: ContractApi, profile = api.profile): Promise<number> {
  return (await api.stored(profile))['transaction sources'];
}

/** An edit as the Transactions form sends it: the row's whole body again, with the changes. */
async function edit(
  api: ContractApi,
  expect: Expect,
  row: Json,
  changes: Record<string, unknown>
): Promise<void> {
  const reply = await api.put(
    `/api/transactions/${row.id}`,
    transactionForm({
      type: row.type,
      description: row.description,
      amount: Number(row.amount),
      currency: row.currency,
      date: row.date,
      category_id: row.category_id ?? null,
      account_id: row.account_id,
      means_of_payment: row.means_of_payment ?? '',
      ...changes,
    })
  );
  expectOk(expect, reply, `PUT /api/transactions/${row.id}`);
}

/** The profile's deleted sources, as the list of rows that stay out of the next import shows them. */
async function deletedSources(api: ContractApi, expect: Expect): Promise<Json> {
  const reply = await api.get('/api/transaction-sources/deleted');
  expectOk(expect, reply, 'GET /api/transaction-sources/deleted');
  return reply.body;
}

/** The profile's source records as a backup carries them: every column, read through the API. */
async function storedSources(api: ContractApi, expect: Expect): Promise<Json[]> {
  const taken = await api.unscoped.get('/api/export');
  expectOk(expect, taken, 'GET /api/export');
  return (taken.body.transactionSources as Json[]).filter(
    (source) => Number(source.profile_id) === api.profile
  );
}

/** A deleted row's record holds none of the cells a tombstone clears (TOMBSTONE_CLEARED). */
function expectMinimal(expect: Expect, source: Json, what: string): void {
  expect(
    {
      raw_row: source.raw_row ?? null,
      raw_type: source.raw_type,
      raw_category: source.raw_category,
      raw_counterparty: source.raw_counterparty,
    },
    what
  ).toEqual({ raw_row: null, raw_type: '', raw_category: '', raw_counterparty: '' });
}

/**
 * Leaves every record a deleted row can leave in the profile: a deleted imported row's tombstone,
 * and a pair of rows kept apart, one of them deleted, whose decision outlives it. Answers how many
 * source records and transfer reviews the profile holds then.
 */
async function leaveRecords(
  api: ContractApi,
  expect: Expect,
  tag: string
): Promise<{ sources: number; reviews: number }> {
  // Delete all transactions keeps the accounts, so a second round finds them there.
  const listed = await api.get('/api/accounts');
  expectOk(expect, listed, 'GET /api/accounts');
  const names = new Set((listed.body as Json[]).map((a) => String(a.name)));
  for (const name of ['Everyday', 'Jar']) {
    if (!names.has(name)) await account(api, expect, name, name === 'Everyday' ? 1000 : 0);
  }
  await run(api, expect, FILE, { importId: `${tag}-file` });
  const bakery = await rowNamed(api, expect, 'Bakery');
  expectOk(expect, await api.delete(`/api/transactions/${bakery.id}`), 'DELETE the row');
  await run(
    api,
    expect,
    [
      ['2026-06-05', 'To the jar', '25.00', 'Jar', 'Everyday', 'Transfer'],
      ['2026-06-08', 'From everyday', '25.00', 'Jar', 'Everyday', 'Transfer'],
    ],
    {
      mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
      categoryTypes: { Everyday: 'account', Jar: 'account' },
      importId: `${tag}-pair`,
    }
  );
  const waiting = await api.get('/api/transfer-reviews');
  expectOk(expect, waiting, 'GET /api/transfer-reviews');
  const [item] = waiting.body.items as Json[];
  expectOk(
    expect,
    await api.post(`/api/transfer-reviews/${item.id}/decide`, { action: 'keep_apart' }),
    'keep the pair apart'
  );
  const second = item.rows[1].transaction_id as number;
  expectOk(expect, await api.delete(`/api/transactions/${second}`), 'DELETE a row of the pair');
  expect((await deletedSources(api, expect)).total).toBe(2);
  const held = await api.stored(api.profile);
  return { sources: held['transaction sources'], reviews: held['transfer reviews'] };
}

async function restoreWhole(api: ContractApi, expect: Expect, file: Json): Promise<ContractApi> {
  expectOk(expect, await api.unscoped.post('/api/import', file), 'POST /api/import');
  const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
  return api.as(me.id as number);
}

export const sourceRecords = [
  scenario(
    'a file imported twice adds its rows once, each with one source',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const first = await run(api, expect, FILE, { importId: 'sources-twice-1' });
      expect(first).toMatchObject({ imported: 3, duplicates: 0 });
      expect(await sourcesOf(api)).toBe(3);

      const again = await run(api, expect, FILE, { importId: 'sources-twice-2' });
      expect(again).toMatchObject({ imported: 0, duplicates: 3, booked: 0 });
      expect(await listTransactions(api, expect)).toHaveLength(3);
      expect(await sourcesOf(api)).toBe(3);
    }
  ),

  scenario(
    'an imported row edited in the app is not imported again with its file',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await run(api, expect, FILE, { importId: 'sources-edit-1' });
      // The description, the amount and the date all change: the row no longer reads as the file's.
      const bakery = await rowNamed(api, expect, 'Bakery');
      await edit(api, expect, bakery, {
        description: 'Bakery on the corner',
        amount: 4.1,
        date: '2026-05-05',
      });

      const again = await run(api, expect, FILE, { importId: 'sources-edit-2' });
      expect(again).toMatchObject({ imported: 0, duplicates: 3 });
      expect(await descriptions(api, expect)).toEqual([
        'Bakery on the corner',
        'Bus ticket',
        'Refund from shop',
      ]);
    }
  ),

  scenario(
    'two identical lines import as two rows, and their file again adds nothing',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const file = [...FILE, PARKING, PARKING];
      expect(await run(api, expect, file, { importId: 'sources-pair-1' })).toMatchObject({
        imported: 5,
        duplicates: 0,
      });
      const parked = (await listTransactions(api, expect)).filter(
        (r) => r.description === 'Parking'
      );
      expect(parked).toHaveLength(2);
      // One of the two is renamed in the app; each line still finds its own row.
      await edit(api, expect, parked[0], { description: 'Parking garage' });

      expect(await run(api, expect, file, { importId: 'sources-pair-2' })).toMatchObject({
        imported: 0,
        duplicates: 5,
      });
      expect(await listTransactions(api, expect)).toHaveLength(5);
      expect(await sourcesOf(api)).toBe(5);
    }
  ),

  scenario('an imported row that was deleted stays out of the next import', async (api, expect) => {
    const everyday = await account(api, expect, 'Everyday', 1000);
    await run(api, expect, FILE, { importId: 'sources-deleted-1' });
    // One row goes on its own, one in a bulk delete: both keep their sources.
    const bakery = await rowNamed(api, expect, 'Bakery');
    expectOk(expect, await api.delete(`/api/transactions/${bakery.id}`), 'DELETE the row');
    const bus = await rowNamed(api, expect, 'Bus ticket');
    expectOk(
      expect,
      await api.put('/api/transactions/bulk', { ids: [bus.id], action: 'delete' }),
      'bulk delete'
    );
    expect(await sourcesOf(api)).toBe(3);

    const again = await run(api, expect, FILE, { importId: 'sources-deleted-2' });
    expect(again).toMatchObject({ imported: 0, duplicates: 3 });
    expect(again.issues).toContainEqual(
      expect.objectContaining({ kind: 'deleted_before', group: 'notes', rows: [0, 1] })
    );
    expect(await descriptions(api, expect)).toEqual(['Refund from shop']);
    expectMoney(expect, await balanceOf(api, expect, everyday), 1015, 'Everyday');
  }),

  scenario('a bulk delete of imported rows counts the rows it deleted', async (api, expect) => {
    await account(api, expect, 'Everyday', 1000);
    await run(api, expect, FILE, { importId: 'sources-bulk-count' });
    const bakery = await rowNamed(api, expect, 'Bakery');
    const bus = await rowNamed(api, expect, 'Bus ticket');
    // An id no row has is named too: only the rows deleted count.
    const reply = await api.put('/api/transactions/bulk', {
      ids: [bakery.id, bus.id, 987654],
      action: 'delete',
    });
    expectOk(expect, reply, 'bulk delete');
    // Each row's source stays as a tombstone, a change of its own; the answer counts the rows.
    expect(reply.body.deleted).toBe(2);
    expect((await deletedSources(api, expect)).total).toBe(2);
    expect(await descriptions(api, expect)).toEqual(['Refund from shop']);
  }),

  scenario(
    'undoing an import, then importing its file again, brings the rows back',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await run(api, expect, FILE, { importId: 'sources-undo-1' });
      // A row deleted before the undo comes back too: the undo forgets the whole batch.
      const bakery = await rowNamed(api, expect, 'Bakery');
      expectOk(expect, await api.delete(`/api/transactions/${bakery.id}`), 'DELETE the row');
      const logged = await api.post('/api/import-logs', {
        import_id: 'sources-undo-1',
        source: 'may.csv',
        imported: 3,
        duplicates_skipped: 0,
        accounts_created: 0,
        categories_created: 0,
      });
      expectOk(expect, logged, 'POST /api/import-logs');

      const undone = await api.delete(`/api/import-logs/${logged.body.id}`);
      expectOk(expect, undone, 'DELETE /api/import-logs/:id');
      expect(undone.body).toEqual({ deleted: 2, import_id: 'sources-undo-1' });
      expect(await listTransactions(api, expect)).toEqual([]);
      expect(await sourcesOf(api)).toBe(0);

      const again = await run(api, expect, FILE, { importId: 'sources-undo-2' });
      expect(again).toMatchObject({ imported: 3, duplicates: 0 });
      expect(await descriptions(api, expect)).toEqual(['Bakery', 'Bus ticket', 'Refund from shop']);
    }
  ),

  scenario(
    "clearing a profile's data, then importing again, brings the rows back",
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await run(api, expect, FILE, { importId: 'sources-clear-1' });
      const bakery = await rowNamed(api, expect, 'Bakery');
      expectOk(expect, await api.delete(`/api/transactions/${bakery.id}`), 'DELETE the row');

      expectOk(expect, await api.delete('/api/profile/data'), 'DELETE /api/profile/data');
      expect(await sourcesOf(api)).toBe(0);

      await account(api, expect, 'Everyday', 1000);
      const again = await run(api, expect, FILE, { importId: 'sources-clear-2' });
      expect(again).toMatchObject({ imported: 3, duplicates: 0 });
      expect(await sourcesOf(api)).toBe(3);
    }
  ),

  scenario(
    'a retry under the same import id adds only the rows the first attempt missed',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      // The first attempt landed its first two rows and stopped.
      expect(await run(api, expect, FILE.slice(0, 2), { importId: 'sources-retry' })).toMatchObject(
        { imported: 2 }
      );
      const landed = await listTransactions(api, expect);
      const bakery = landed.find((r) => r.description === 'Bakery')!;
      await edit(api, expect, bakery, { description: 'Bakery, fixed' });

      const retry = await run(api, expect, FILE, { importId: 'sources-retry' });
      expect(retry).toMatchObject({ imported: 1, duplicates: 2 });
      // The first attempt's rows are the rows it wrote, edits and all: none was deleted and made
      // again.
      const after = await listTransactions(api, expect);
      expect(after).toHaveLength(3);
      for (const row of landed) {
        expect(after.map((r) => r.id)).toContain(row.id);
      }
      expect(after.find((r) => r.id === bakery.id)?.description).toBe('Bakery, fixed');
      expect(await sourcesOf(api)).toBe(3);
    }
  ),

  scenario(
    'a pending row that books with a new amount and date stays one transaction',
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 1000);
      const pending = await run(
        api,
        expect,
        [['2026-05-10', 'Hotel deposit', '-80.00', 'Everyday', 'pending']],
        { mapping: WITH_STATE, importId: 'sources-pending-1' }
      );
      expect(pending).toMatchObject({ imported: 1 });

      // Three days later the bank books it, for a little more.
      const booked = await run(
        api,
        expect,
        [['2026-05-13', 'Hotel deposit', '-84.50', 'Everyday', 'booked']],
        { mapping: WITH_STATE, importId: 'sources-pending-2' }
      );
      expect(booked).toMatchObject({ imported: 0, duplicates: 0, booked: 1, booked_indices: [0] });
      expect(booked.issues).toContainEqual(
        expect.objectContaining({ kind: 'pending_booked', rows: [0] })
      );
      const rows = await listTransactions(api, expect);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ description: 'Hotel deposit', date: '2026-05-13' });
      expectMoney(expect, rows[0].amount, 84.5, 'the booked amount');
      expectMoney(expect, await balanceOf(api, expect, everyday), 915.5, 'Everyday');
      expect(await sourcesOf(api)).toBe(1);

      // The booked file again changes nothing.
      const again = await run(
        api,
        expect,
        [['2026-05-13', 'Hotel deposit', '-84.50', 'Everyday', 'booked']],
        { mapping: WITH_STATE, importId: 'sources-pending-3' }
      );
      expect(again).toMatchObject({ imported: 0, duplicates: 1, booked: 0 });
    }
  ),

  scenario('a reverted pending row is flagged, and its transaction kept', async (api, expect) => {
    await account(api, expect, 'Everyday', 1000);
    await run(api, expect, [['2026-05-10', 'Concert tickets', '-45.00', 'Everyday', 'pending']], {
      mapping: WITH_STATE,
      importId: 'sources-reverted-1',
    });
    const tickets = await rowNamed(api, expect, 'Concert tickets');

    const reverted = await run(
      api,
      expect,
      [['2026-05-11', 'Concert tickets', '-45.00', 'Everyday', 'reverted']],
      { mapping: WITH_STATE, importId: 'sources-reverted-2' }
    );
    expect(reverted).toMatchObject({
      imported: 0,
      reverted_transactions: [{ index: 0, transaction_id: tickets.id }],
    });
    expect(reverted.issues).toContainEqual(
      expect.objectContaining({ kind: 'reverted', rows: [0] })
    );
    // Nothing is deleted without the person.
    expect((await listTransactions(api, expect)).map((r) => r.id)).toEqual([tickets.id]);
    expect(await sourcesOf(api)).toBe(1);
  }),

  scenario(
    "a backup restored keeps each row's source with its transaction",
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await run(api, expect, FILE, { importId: 'sources-backup-1' });
      await run(api, expect, [['2026-05-10', 'Hotel deposit', '-80.00', 'Everyday', 'pending']], {
        mapping: WITH_STATE,
        importId: 'sources-backup-2',
      });
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file = taken.body;
      expect(file.transactionSources).toHaveLength(4);
      // Each source names the transaction of the file that it became.
      for (const source of file.transactionSources as Json[]) {
        const made = (file.transactions as Json[]).find((t) => t.id === source.transaction_id);
        expect(made?.description).toBe(source.raw_description);
      }

      const back = await restoreWhole(api, expect, file);
      expect(await sourcesOf(api, back.profile)).toBe(4);
      // The pending row books against the restored transaction, through its restored source.
      const booked = await run(
        back,
        expect,
        [['2026-05-13', 'Hotel deposit', '-84.50', 'Everyday', 'booked']],
        { mapping: WITH_STATE }
      );
      expect(booked).toMatchObject({ imported: 0, booked: 1 });
      const hotel = await rowNamed(back, expect, 'Hotel deposit');
      expect(hotel.date).toBe('2026-05-13');
      expectMoney(expect, hotel.amount, 84.5, 'the booked amount');
      expect(await run(back, expect, FILE)).toMatchObject({ imported: 0, duplicates: 3 });
      expect(await listTransactions(back, expect)).toHaveLength(4);
    }
  ),

  scenario(
    'a backup made before source records gives its imported rows sources on restore',
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 1000);
      await run(api, expect, FILE, { importId: 'sources-old-backup' });
      // A row typed in the app has no source, before the backup or after it.
      await addTransaction(api, expect, { description: 'Typed by hand', account_id: everyday });
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file: Json = { ...taken.body };
      delete file.transactionSources;

      const back = await restoreWhole(api, expect, file);
      expect(await sourcesOf(api, back.profile)).toBe(3);
      // The restored sources are backfilled from the rows: no line was kept, so no raw
      // fingerprint, and the key (PR 2's source key) is what finds them.
      const bakery = await rowNamed(back, expect, 'Bakery');
      await edit(back, expect, bakery, { description: 'Bakery on the corner', amount: 4.1 });
      expect(await run(back, expect, FILE)).toMatchObject({ imported: 0, duplicates: 3 });
      expect(await listTransactions(back, expect)).toHaveLength(4);
    }
  ),

  scenario(
    'a file read again with another column as the description is matched by its rows',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const first = await run(api, expect, WIDE_FILE, {
        mapping: BY_PAYEE,
        importId: 'sources-remap-1',
      });
      // Two identical lines are two rows, told apart by their place in the file.
      expect(first).toMatchObject({ imported: 4, duplicates: 0 });

      // The same file with the memo as the description: every key changes, no row does.
      const again = await run(api, expect, WIDE_FILE, {
        mapping: BY_MEMO,
        importId: 'sources-remap-2',
      });
      expect(again).toMatchObject({ imported: 0, duplicates: 4 });
      expect(await listTransactions(api, expect)).toHaveLength(4);
      expect(await sourcesOf(api)).toBe(4);
    }
  ),

  scenario('a file that gains a column is matched by its key', async (api, expect) => {
    await account(api, expect, 'Everyday', 1000);
    await run(api, expect, FILE, { importId: 'sources-wider-1' });
    // A new column changes every line's fingerprint; the key still reads each row as before.
    const wider = FILE.map((cells) => [...cells, 'Checked']);
    const again = await run(api, expect, wider, { importId: 'sources-wider-2' });
    expect(again).toMatchObject({ imported: 0, duplicates: 3 });
    expect(await listTransactions(api, expect)).toHaveLength(3);
  }),

  scenario(
    "a line the page left out keeps its place among the file's identical lines",
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      // Of two identical lines only the second was picked; the page counts it as the second.
      const picked = await run(api, expect, [PARKING], {
        occurrences: [2],
        importId: 'sources-place-1',
      });
      expect(picked).toMatchObject({ imported: 1 });
      const parking = await rowNamed(api, expect, 'Parking');
      expectOk(expect, await api.delete(`/api/transactions/${parking.id}`), 'DELETE the row');

      // The whole file: the first line was never imported, the second stays deleted.
      const whole = await run(api, expect, [PARKING, PARKING], { importId: 'sources-place-2' });
      expect(whole).toMatchObject({ imported: 1, duplicates: 1 });
      expect(whole.issues).toContainEqual(
        expect.objectContaining({ kind: 'deleted_before', rows: [1] })
      );
      expect(await listTransactions(api, expect)).toHaveLength(1);
    }
  ),

  scenario(
    'a restored source lets the next import bring its deleted row back, with a fresh source',
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 1000);
      await run(api, expect, FILE, { importId: 'sources-restore-1' });
      const bakery = await rowNamed(api, expect, 'Bakery');
      expectOk(expect, await api.delete(`/api/transactions/${bakery.id}`), 'DELETE the row');
      // Deleted stays deleted.
      expect(await run(api, expect, FILE, { importId: 'sources-restore-2' })).toMatchObject({
        imported: 0,
        duplicates: 3,
      });

      const listed = await deletedSources(api, expect);
      expect(listed.total).toBe(1);
      expect(listed.sources).toEqual([
        expect.objectContaining({
          kind: 'csv',
          external_id: null,
          posted_date: '2026-05-01',
          raw_description: 'Bakery',
          raw_account: 'Everyday',
          import_id: 'sources-restore-1',
        }),
      ]);
      expectMoney(expect, listed.sources[0].raw_amount, -3.8, 'the raw amount');

      const restored = await api.post('/api/transaction-sources/restore', {
        ids: [listed.sources[0].id],
      });
      expectOk(expect, restored, 'POST /api/transaction-sources/restore');
      expect(restored.body).toEqual({ restored: 1 });
      expect(await deletedSources(api, expect)).toEqual({ sources: [], total: 0 });
      expect(await sourcesOf(api)).toBe(2);
      // Nothing is imported until the next import.
      expect(await descriptions(api, expect)).toEqual(['Bus ticket', 'Refund from shop']);

      const back = await run(api, expect, FILE, { importId: 'sources-restore-3' });
      expect(back).toMatchObject({ imported: 1, duplicates: 2 });
      expect(await descriptions(api, expect)).toEqual(['Bakery', 'Bus ticket', 'Refund from shop']);
      expect(await sourcesOf(api)).toBe(3);
      expectMoney(expect, await balanceOf(api, expect, everyday), 1009.1, 'Everyday');
      // Its source is a fresh one: deleting the row again keeps it out again.
      const again = await rowNamed(api, expect, 'Bakery');
      expectOk(expect, await api.delete(`/api/transactions/${again.id}`), 'DELETE the row');
      expect((await deletedSources(api, expect)).sources).toEqual([
        expect.objectContaining({ raw_description: 'Bakery', import_id: 'sources-restore-3' }),
      ]);
    }
  ),

  scenario(
    "restoring refuses a source whose row is still there, and another profile's",
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await run(api, expect, FILE, { importId: 'sources-refuse-1' });
      const bakery = await rowNamed(api, expect, 'Bakery');
      expectOk(expect, await api.delete(`/api/transactions/${bakery.id}`), 'DELETE the row');
      const [deleted] = (await deletedSources(api, expect)).sources as Json[];
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const active = (taken.body.transactionSources as Json[]).find(
        (s) => s.raw_description === 'Bus ticket'
      )!;

      const refused = await api.post('/api/transaction-sources/restore', { ids: [active.id] });
      expect(refused.status).toBe(409);
      expect(refused.body.error).toBe(
        `Source ${active.id} still has its transaction, so there is nothing to restore.`
      );
      // All or none: the deleted one named beside it stays deleted.
      const mixed = await api.post('/api/transaction-sources/restore', {
        ids: [deleted.id, active.id],
      });
      expect(mixed.status).toBe(409);
      expect((await deletedSources(api, expect)).total).toBe(1);

      // The second profile has no source of that id, whoever owns both.
      const foreign = await api.other.post('/api/transaction-sources/restore', {
        ids: [deleted.id],
      });
      expect(foreign.status).toBe(404);
      expect(foreign.body.error).toBe(`This profile has no source ${deleted.id}.`);
      expect(await deletedSources(api.other, expect)).toEqual({ sources: [], total: 0 });
      expect((await deletedSources(api, expect)).total).toBe(1);

      const empty = await api.post('/api/transaction-sources/restore', { ids: [] });
      expect(empty.status).toBe(400);
      expect(await run(api, expect, FILE, { importId: 'sources-refuse-2' })).toMatchObject({
        imported: 0,
        duplicates: 3,
      });
    }
  ),

  scenario(
    'restoring every deleted source lets the next import bring each row back',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await run(api, expect, FILE, { importId: 'sources-all-1' });
      // The second profile has a deleted row of its own, which stays deleted.
      await account(api.other, expect, 'Everyday', 0);
      await run(api.other, expect, [PARKING], { importId: 'sources-all-other' });
      const parking = await rowNamed(api.other, expect, 'Parking');
      expectOk(expect, await api.other.delete(`/api/transactions/${parking.id}`), 'DELETE');

      const bakery = await rowNamed(api, expect, 'Bakery');
      expectOk(expect, await api.delete(`/api/transactions/${bakery.id}`), 'DELETE the row');
      const bus = await rowNamed(api, expect, 'Bus ticket');
      expectOk(
        expect,
        await api.put('/api/transactions/bulk', { ids: [bus.id], action: 'delete' }),
        'bulk delete'
      );
      expect((await deletedSources(api, expect)).total).toBe(2);

      const restored = await api.post('/api/transaction-sources/restore', { all: true });
      expectOk(expect, restored, 'POST /api/transaction-sources/restore');
      expect(restored.body).toEqual({ restored: 2 });
      expect((await deletedSources(api.other, expect)).total).toBe(1);
      expect(await run(api, expect, FILE, { importId: 'sources-all-2' })).toMatchObject({
        imported: 2,
        duplicates: 1,
      });
      expect(await run(api.other, expect, [PARKING])).toMatchObject({ imported: 0, duplicates: 1 });
    }
  ),

  scenario(
    'Delete all transactions forgets where the rows came from, so the next import brings them back',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await run(api, expect, FILE, { importId: 'sources-purge-1' });
      // A row deleted before: its record goes with the rest.
      const bakery = await rowNamed(api, expect, 'Bakery');
      expectOk(expect, await api.delete(`/api/transactions/${bakery.id}`), 'DELETE the row');
      // The second profile's deleted row stays deleted.
      await account(api.other, expect, 'Everyday', 0);
      await run(api.other, expect, [PARKING], { importId: 'sources-purge-other' });
      const parking = await rowNamed(api.other, expect, 'Parking');
      expectOk(expect, await api.other.delete(`/api/transactions/${parking.id}`), 'DELETE');

      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');
      expect(await listTransactions(api, expect)).toEqual([]);
      expect(await sourcesOf(api)).toBe(0);
      expect(await deletedSources(api, expect)).toEqual({ sources: [], total: 0 });
      expect((await deletedSources(api.other, expect)).total).toBe(1);

      expect(await run(api, expect, FILE, { importId: 'sources-purge-2' })).toMatchObject({
        imported: 3,
        duplicates: 0,
      });
      expect(await descriptions(api, expect)).toEqual(['Bakery', 'Bus ticket', 'Refund from shop']);
      expect(await run(api.other, expect, [PARKING])).toMatchObject({ imported: 0, duplicates: 1 });
    }
  ),

  scenario(
    "a deleted row's record keeps only what matching reads, and still keeps the row out",
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 1000);
      // Date, description, amount, account, the other party, Type and Category.
      const mapping = {
        date: 0,
        description: 1,
        amount: 2,
        means_of_payment: 3,
        beneficiary: 4,
        type: 5,
        category: 6,
      };
      const wide = [
        ['2026-07-02', 'Weekly shop', '-23.40', 'Everyday', 'Green Grocer Ltd', 'Expense', 'Food'],
        ['2026-07-03', 'Train pass', '-31.00', 'Everyday', 'Rail Co', 'Expense', 'Travel'],
        ['2026-07-05', 'Book club refund', '12.00', 'Everyday', 'Book Club', 'Income', 'Refunds'],
      ];
      await run(api, expect, wide, { mapping, importId: 'sources-minimal-1' });
      const shop = await rowNamed(api, expect, 'Weekly shop');
      expectOk(expect, await api.delete(`/api/transactions/${shop.id}`), 'DELETE the row');
      const train = await rowNamed(api, expect, 'Train pass');
      expectOk(
        expect,
        await api.put('/api/transactions/bulk', { ids: [train.id], action: 'delete' }),
        'bulk delete'
      );

      const sources = await storedSources(api, expect);
      const byText = (text: string) => sources.find((s) => s.raw_description === text)!;
      for (const text of ['Weekly shop', 'Train pass']) {
        const tombstone = byText(text);
        expect(tombstone.status).toBe('deleted');
        expect(tombstone.transaction_id ?? null).toBeNull();
        expectMinimal(expect, tombstone, `the record of ${text}`);
        // What matching reads stays: the line's fingerprint and place, its key and its amount.
        expect(typeof tombstone.raw_fingerprint, `${text} fingerprint`).toBe('string');
        expect(tombstone).toMatchObject({
          kind: 'csv',
          raw_currency: 'EUR',
          raw_account: 'Everyday',
          occurrence: 1,
          import_id: 'sources-minimal-1',
        });
      }
      expect(byText('Weekly shop').posted_date).toBe('2026-07-02');
      expectMoney(expect, byText('Weekly shop').raw_amount, -23.4, 'the raw amount');
      // The row still in the app keeps its whole record.
      expect(byText('Book club refund')).toMatchObject({
        status: 'active',
        raw_counterparty: 'Book Club',
        raw_type: 'Income',
        raw_category: 'Refunds',
      });
      expect(typeof byText('Book club refund').raw_row).toBe('string');

      // The list of deleted rows shows them without the other party.
      const listed = await deletedSources(api, expect);
      expect(listed.total).toBe(2);
      for (const item of listed.sources as Json[]) {
        expect(Object.keys(item)).not.toContain('raw_counterparty');
      }

      // Deleted stays deleted, from the minimal record alone.
      const again = await run(api, expect, wide, { mapping, importId: 'sources-minimal-2' });
      expect(again).toMatchObject({ imported: 0, duplicates: 3 });
      expect(again.issues).toContainEqual(
        expect.objectContaining({ kind: 'deleted_before', rows: [0, 1] })
      );
      // A file that gained a column has new fingerprints: the key alone still finds the rows.
      expect(
        await run(
          api,
          expect,
          wide.map((row) => [...row, 'note']),
          { mapping, importId: 'sources-minimal-3' }
        )
      ).toMatchObject({ imported: 0, duplicates: 3 });

      // Restored, the row comes back with the next import.
      const shopItem = (listed.sources as Json[]).find((s) => s.raw_description === 'Weekly shop');
      const restored = await api.post('/api/transaction-sources/restore', { ids: [shopItem.id] });
      expectOk(expect, restored, 'POST /api/transaction-sources/restore');
      expect(
        await run(api, expect, wide, { mapping, importId: 'sources-minimal-4' })
      ).toMatchObject({ imported: 1, duplicates: 2 });
      expect(await descriptions(api, expect)).toEqual(['Book club refund', 'Weekly shop']);
      expectMoney(expect, await balanceOf(api, expect, everyday), 988.6, 'Everyday');
    }
  ),

  scenario(
    'a pending row that books after its row was deleted keeps the record minimal',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await run(api, expect, [['2026-09-21', 'Hotel deposit', '-80.00', 'Everyday', 'pending']], {
        mapping: WITH_STATE,
        importId: 'sources-pending-deleted-1',
      });
      const hotel = await rowNamed(api, expect, 'Hotel deposit');
      expectOk(expect, await api.delete(`/api/transactions/${hotel.id}`), 'DELETE the row');

      const booked = await run(
        api,
        expect,
        [['2026-09-23', 'Hotel deposit', '-85.00', 'Everyday', 'booked']],
        { mapping: WITH_STATE, importId: 'sources-pending-deleted-2' }
      );
      expect(booked).toMatchObject({ imported: 0, duplicates: 1, booked: 0 });
      expect(await listTransactions(api, expect)).toEqual([]);
      const [tombstone] = await storedSources(api, expect);
      // It takes the booked line, which the next import matches, and none of its cells.
      expect(tombstone).toMatchObject({ status: 'deleted', state: 'booked' });
      expect(tombstone.posted_date).toBe('2026-09-23');
      expectMoney(expect, tombstone.raw_amount, -85, 'the booked amount');
      expectMinimal(expect, tombstone, 'the record of the booked row');
      expect(
        await run(api, expect, [['2026-09-23', 'Hotel deposit', '-85.00', 'Everyday', 'booked']], {
          mapping: WITH_STATE,
          importId: 'sources-pending-deleted-3',
        })
      ).toMatchObject({ imported: 0, duplicates: 1 });
    }
  ),

  scenario("a deleted row's record still finds the row by its external id", async (api, expect) => {
    await account(api, expect, 'Everyday', 1000);
    const mapping = { ...MAPPING, external_id: 4 };
    await run(
      api,
      expect,
      [
        ['2026-09-01', 'Card payment', '-9.99', 'Everyday', 'tx-1001'],
        ['2026-09-02', 'Card payment', '-9.99', 'Everyday', 'tx-1002'],
      ],
      { mapping, importId: 'sources-external-1' }
    );
    const first = (await listTransactions(api, expect)).find((r) => r.date === '2026-09-01');
    expectOk(expect, await api.delete(`/api/transactions/${first.id}`), 'DELETE the row');
    const [tombstone] = (await storedSources(api, expect)).filter((s) => s.status === 'deleted');
    expect(tombstone.external_id).toBe('tx-1001');
    expectMinimal(expect, tombstone, 'the record of tx-1001');

    // The bank sends the line again with a corrected text and amount: only its id matches.
    const corrected = [['2026-09-01', 'Card payment, Cafe One', '-9.90', 'Everyday', 'tx-1001']];
    expect(
      await run(api, expect, corrected, { mapping, importId: 'sources-external-2' })
    ).toMatchObject({ imported: 0, duplicates: 1 });

    const restored = await api.post('/api/transaction-sources/restore', {
      ids: [tombstone.id],
    });
    expectOk(expect, restored, 'POST /api/transaction-sources/restore');
    expect(
      await run(api, expect, corrected, { mapping, importId: 'sources-external-3' })
    ).toMatchObject({ imported: 1, duplicates: 0 });
  }),

  scenario(
    'every Danger Zone delete removes the records deleted rows leave, decisions included',
    async (api, expect) => {
      const gone = async (who: ContractApi, what: string) => {
        const held = await who.stored(who.profile);
        expect(
          { sources: held['transaction sources'], reviews: held['transfer reviews'] },
          what
        ).toEqual({ sources: 0, reviews: 0 });
      };
      // Each holds two tombstones and a decision first: five sources (the file's three rows, one of
      // them deleted, and both rows of the pair, one of them deleted) and the one decision.
      expect(await leaveRecords(api, expect, 'zone-all')).toEqual({ sources: 5, reviews: 1 });
      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');
      await gone(api, 'after Delete all transactions');

      expect(await leaveRecords(api.other, expect, 'zone-clear')).toEqual({
        sources: 5,
        reviews: 1,
      });
      expectOk(expect, await api.other.delete('/api/profile/data'), 'DELETE /api/profile/data');
      await gone(api.other, 'after Clear profile data');

      const made = await api.post('/api/profiles', { name: 'Spare' });
      expectOk(expect, made, 'POST /api/profiles');
      const spare = api.as(made.body.id as number);
      expect(await leaveRecords(spare, expect, 'zone-delete')).toEqual({ sources: 5, reviews: 1 });
      expectOk(
        expect,
        await api.delete(`/api/profiles/${spare.profile}`),
        'DELETE /api/profiles/:id'
      );
      await gone(spare, 'after Delete profile');

      expect(await leaveRecords(api, expect, 'zone-reset')).toEqual({ sources: 5, reviews: 1 });
      expectOk(expect, await api.unscoped.delete('/api/clear-all'), 'DELETE /api/clear-all');
      await gone(api, 'after Reset all data');
    }
  ),

  scenario('a row typed by hand leaves no record when it is deleted', async (api, expect) => {
    const everyday = await account(api, expect, 'Everyday', 1000);
    const typed = await addTransaction(api, expect, {
      description: 'Window cleaner',
      amount: 18,
      account_id: everyday,
    });
    expect(await sourcesOf(api)).toBe(0);
    expectOk(expect, await api.delete(`/api/transactions/${typed}`), 'DELETE the typed row');
    expect(await sourcesOf(api)).toBe(0);
    expect(await deletedSources(api, expect)).toEqual({ sources: [], total: 0 });
  }),

  scenario(
    'a backup made before records were kept minimal restores its deleted rows minimal',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await run(api, expect, FILE, { importId: 'sources-old-backup-1' });
      const bakery = await rowNamed(api, expect, 'Bakery');
      expectOk(expect, await api.delete(`/api/transactions/${bakery.id}`), 'DELETE the row');
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      // As a file from before: the deleted row's record still holds the whole row.
      const file = taken.body;
      for (const source of file.transactionSources as Json[]) {
        if (source.status !== 'deleted') continue;
        source.raw_row = JSON.stringify(FILE[0]);
        source.raw_type = 'Expense';
        source.raw_category = 'Food';
        source.raw_counterparty = 'Corner Bakery';
      }

      const restored = await restoreWhole(api, expect, file);
      const sources = await storedSources(restored, expect);
      const tombstone = sources.find((s) => s.status === 'deleted');
      expect(tombstone?.raw_description).toBe('Bakery');
      expectMinimal(expect, tombstone, 'the restored record');
      expect(await run(restored, expect, FILE, { importId: 'sources-old-backup-2' })).toMatchObject(
        { imported: 0, duplicates: 3 }
      );
    }
  ),
];
