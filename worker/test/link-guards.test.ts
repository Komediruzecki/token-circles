/**
 * The guards on L2's link and unlink paths (L3): a write planned from stored rows checks, in every
 * statement, that each row it read is still there with the values it read (shared/rowGuard.ts,
 * worker/src/row-guard.ts). Here another device deletes or edits a row between the plan's read and
 * the write, at an exact point (helpers/racing-db.ts), for each of the four places: deciding a
 * transfer to check, an import linking a row into a stored one, unlinking a transfer, and undoing
 * an import's links. Each answers 409 with ROW_GUARD_MESSAGES, touches no other row and puts no source
 * on a row that is gone. The local-first mirror is
 * frontend/src/core/storage/__tests__/linkGuards.test.ts. Every name and amount is invented.
 */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { processFiles } from '../../shared/bankImport/process';
import { autoDetectMapping } from '../../shared/importMapping';
import { ROW_GUARD_MESSAGES } from '../../shared/rowGuard';
import { executeImport } from '../src/routes/imports';
import { importBatchDeletes } from '../src/routes/import-logs';
import { decideTransferReview, unlinkTransfer } from '../src/transfer-reviews';
import { dbThatCountsCalls, dbWithStep, realDb } from './helpers/racing-db';

const PROFILE = 97600;
let everyday = 0;
let savings = 0;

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

beforeEach(async () => {
  for (const table of [
    'transfer_reviews',
    'transaction_sources',
    'transactions',
    'account_anchors',
    'account_balance_history',
    'accounts',
    'categories',
    'settings',
    'profiles',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (976, 'guards@example.com', 'password', 1)"
    ),
    env.DB.prepare(`INSERT INTO profiles (id, user_id, name) VALUES (${PROFILE}, 976, 'Main')`),
  ]);
  const insert = (name: string, balance: number) =>
    env.DB.prepare(
      'INSERT INTO accounts (name, type, currency, balance, starting_balance, profile_id) VALUES (?, ?, ?, ?, ?, ?) RETURNING id'
    )
      .bind(name, 'giro', 'EUR', balance, balance, PROFILE)
      .first<{ id: number }>();
  everyday = (await insert('Everyday', 1000))!.id;
  savings = (await insert('Savings', 0))!.id;
});

async function run(rows: string[][], importId: string): Promise<Record<string, unknown>> {
  const { status, body } = await executeImport(realDb, PROFILE, {
    rows,
    mapping: MAPPING,
    categoryTypes: { Everyday: 'account', Savings: 'account', Cafes: 'expense' },
    defaultCurrency: 'EUR',
    importId,
    today: '2026-10-20',
  });
  expect(status).toBe(200);
  return body;
}

interface StoredRow {
  id: number;
  type: string;
  amount: number;
  account_id: number | null;
  transfer_account_id: number | null;
  description: string;
  date: string;
}

async function rows(): Promise<StoredRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, type, amount, account_id, transfer_account_id, description, date
       FROM transactions WHERE profile_id = ? ORDER BY id`
  )
    .bind(PROFILE)
    .all<StoredRow>();
  return results;
}

/** Every source with the row it names, and whether that row is still there. */
async function sources(): Promise<
  Array<{ id: number; transaction_id: number | null; status: string; on_a_row: number }>
> {
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.transaction_id, s.status,
            EXISTS (SELECT 1 FROM transactions t WHERE t.id = s.transaction_id) AS on_a_row
       FROM transaction_sources s WHERE s.profile_id = ? ORDER BY s.id`
  )
    .bind(PROFILE)
    .all<{ id: number; transaction_id: number | null; status: string; on_a_row: number }>();
  return results;
}

async function reviews(): Promise<Array<{ id: number; status: string }>> {
  const { results } = await env.DB.prepare(
    'SELECT id, status FROM transfer_reviews WHERE profile_id = ? ORDER BY id'
  )
    .bind(PROFILE)
    .all<{ id: number; status: string }>();
  return results;
}

/** No active source names a row that is gone. */
async function expectNoSourceOnAMissingRow() {
  for (const source of await sources()) {
    if (source.status === 'active')
      expect(source, `source ${source.id}`).toMatchObject({ on_a_row: 1 });
  }
}

const deleteRow = (id: number) => () =>
  realDb.prepare('DELETE FROM transactions WHERE id = ?').bind(id).run();
const editAmount = (id: number, amount: number) => () =>
  realDb
    .prepare(
      "UPDATE transactions SET amount = ?, updated_at = datetime('now', '+1 minute') WHERE id = ?"
    )
    .bind(amount, id)
    .run();

// A pair three days apart waits in the transfers to check (shared/transferLinks.ts).
const PAIR = [
  ['2026-10-01', 'To savings', '70.00', 'Savings', 'Everyday', 'Transfer', ''],
  ['2026-10-04', 'From everyday', '70.00', 'Savings', 'Everyday', 'Transfer', ''],
];

describe('deciding a transfer to check (linkStatements)', () => {
  async function openPair() {
    await run(PAIR, 'guards-pair');
    const [item] = await reviews();
    expect(item.status).toBe('open');
    const [first, second] = await rows();
    return { item, first, second };
  }

  // The rows a decision reads: TRANSACTION_COLUMNS in transfer-reviews.ts.
  const PLAN_READ = /SELECT id, date, description, amount, currency, type, account_id/;

  it('refuses when the kept row was deleted after the plan read it', async () => {
    const { item, first, second } = await openPair();
    const before = await sources();
    const racing = dbWithStep(realDb, PLAN_READ, deleteRow(first.id));
    const outcome = await decideTransferReview(racing.db, PROFILE, item.id, {
      action: 'link',
      to: null,
      sameRoute: false,
      dryRun: false,
    });
    expect(racing.ran()).toBe(true);
    expect(outcome).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    // The other row and its source are as they were: nothing moved onto the deleted row.
    expect(await rows()).toEqual([second]);
    expect((await sources()).find((s) => s.transaction_id === second.id)).toEqual(
      before.find((s) => s.transaction_id === second.id)
    );
    await expectNoSourceOnAMissingRow();
  });

  it('refuses when the other row was edited after the plan read it', async () => {
    const { item, first, second } = await openPair();
    const racing = dbWithStep(realDb, PLAN_READ, editAmount(second.id, 75));
    const outcome = await decideTransferReview(racing.db, PROFILE, item.id, {
      action: 'link',
      to: null,
      sameRoute: false,
      dryRun: false,
    });
    expect(racing.ran()).toBe(true);
    expect(outcome).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    expect(await rows()).toEqual([first, { ...second, amount: 75 }]);
    expect(await reviews()).toEqual([{ id: item.id, status: 'open' }]);
    await expectNoSourceOnAMissingRow();
  });
});

// One move from both statements, a day apart: the later import links its row into the stored one.
const OUT = [['2026-10-14', 'To savings', '250.00', 'Savings', 'Everyday', 'Transfer', '']];
const IN = [['2026-10-15', 'From everyday', '250.00', 'Savings', 'Everyday', 'Transfer', '']];
// A row that pairs with nothing, imported with the linked one.
const COFFEE = ['2026-10-15', 'Coffee', '-3.20', 'Cafes', 'Everyday', 'Expense', ''];

describe('an import linking a row into a stored one', () => {
  // The planner's read of the sources, after its read of the stored rows (executeImport).
  const PLAN_READ = /SELECT id, transaction_id, side, kind, source_ref, external_id/;

  it('refuses when the stored row was deleted after the plan read it', async () => {
    await run(OUT, 'guards-out');
    const [stored] = await rows();
    const racing = dbWithStep(realDb, PLAN_READ, deleteRow(stored.id));
    const { status, body } = await executeImport(racing.db, PROFILE, {
      rows: [...IN, COFFEE],
      mapping: MAPPING,
      categoryTypes: { Everyday: 'account', Savings: 'account', Cafes: 'expense' },
      defaultCurrency: 'EUR',
      importId: 'guards-in',
      today: '2026-10-20',
    });
    expect(racing.ran()).toBe(true);
    expect({ status, body }).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    // Nothing of the import's own rows landed, and no source names the deleted row.
    expect(await rows()).toEqual([]);
    await expectNoSourceOnAMissingRow();
    const { results } = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM transaction_sources WHERE import_id = 'guards-in'"
    ).all<{ n: number }>();
    expect(results[0].n).toBe(0);
  });

  it('refuses when the stored row was edited after the plan read it', async () => {
    await run(OUT, 'guards-out');
    const [stored] = await rows();
    const racing = dbWithStep(realDb, PLAN_READ, editAmount(stored.id, 260));
    const { status, body } = await executeImport(racing.db, PROFILE, {
      rows: [...IN, COFFEE],
      mapping: MAPPING,
      categoryTypes: { Everyday: 'account', Savings: 'account', Cafes: 'expense' },
      defaultCurrency: 'EUR',
      importId: 'guards-in',
      today: '2026-10-20',
    });
    expect(racing.ran()).toBe(true);
    expect({ status, body }).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    expect(await rows()).toEqual([{ ...stored, amount: 260 }]);
    expect(await reviews()).toEqual([]);
  });
});

describe('unlinking a transfer (planUnlink)', () => {
  // The categories read inside unlinkContext, after the plan read the linked row and its sources.
  const PLAN_READ = /^SELECT id, name, type FROM categories WHERE profile_id = \?$/;

  async function linked() {
    await run(OUT, 'guards-out');
    expect(await run(IN, 'guards-in')).toMatchObject({ linked: 1 });
    const [transfer] = await rows();
    expect(transfer.type).toBe('transfer');
    return transfer;
  }

  it('refuses when the linked row was deleted after the plan read it', async () => {
    const transfer = await linked();
    const racing = dbWithStep(realDb, PLAN_READ, deleteRow(transfer.id));
    const outcome = await unlinkTransfer(racing.db, PROFILE, transfer.id, false);
    expect(racing.ran()).toBe(true);
    expect(outcome).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    // No second row was made from the source of a transfer someone deleted.
    expect(await rows()).toEqual([]);
    await expectNoSourceOnAMissingRow();
    expect((await reviews()).map((r) => r.status)).toEqual(['linked']);
  });

  it('refuses when the linked row was edited after the plan read it', async () => {
    const transfer = await linked();
    const racing = dbWithStep(realDb, PLAN_READ, editAmount(transfer.id, 255));
    const outcome = await unlinkTransfer(racing.db, PROFILE, transfer.id, false);
    expect(racing.ran()).toBe(true);
    expect(outcome).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    expect(await rows()).toEqual([{ ...transfer, amount: 255 }]);
    expect((await sources()).every((s) => s.transaction_id === transfer.id)).toBe(true);
    expect((await reviews()).map((r) => r.status)).toEqual(['linked']);
  });
});

describe("undoing an import's links (undoLinksOfImport)", () => {
  const PLAN_READ = /^SELECT id, name, type FROM categories WHERE profile_id = \?$/;

  it('refuses, and deletes nothing, when the linked row was deleted after the plan read it', async () => {
    // Undoing the earlier import would read the later import's row again as its own transaction.
    await run(OUT, 'guards-out');
    await run(IN, 'guards-in');
    const [transfer] = await rows();
    const before = await sources();
    const racing = dbWithStep(realDb, PLAN_READ, deleteRow(transfer.id));
    const undone = await importBatchDeletes(racing.db, PROFILE, 'guards-out');
    expect(racing.ran()).toBe(true);
    expect(undone).toMatchObject({ deleted: 0, changedElsewhere: true });
    // No row came back from the source of a transfer someone deleted, and both sources stay.
    expect(await rows()).toEqual([]);
    expect((await sources()).map((s) => s.id)).toEqual(before.map((s) => s.id));
    await expectNoSourceOnAMissingRow();
  });

  it('refuses, and deletes nothing, when the linked row was edited after the plan read it', async () => {
    // Undoing the later import would put the earlier import's row back as it was.
    await run(OUT, 'guards-out');
    await run(IN, 'guards-in');
    const [transfer] = await rows();
    const racing = dbWithStep(realDb, PLAN_READ, editAmount(transfer.id, 265));
    const undone = await importBatchDeletes(racing.db, PROFILE, 'guards-in');
    expect(racing.ran()).toBe(true);
    expect(undone).toMatchObject({ deleted: 0, changedElsewhere: true });
    expect(await rows()).toEqual([{ ...transfer, amount: 265 }]);
    expect(await sources()).toHaveLength(2);
    expect((await reviews()).map((r) => r.status)).toEqual(['linked']);
  });

  it('asks D1 once for each link, not for everything the links are read with', async () => {
    const LINKS = 60;
    const moves = (description: string) =>
      Array.from({ length: LINKS }, (_, i) => [
        `2026-0${1 + Math.floor(i / 20)}-${String(1 + (i % 20)).padStart(2, '0')}`,
        description,
        (i + 101).toFixed(2),
        'Savings',
        'Everyday',
        'Transfer',
        '',
      ]);
    await run(moves('To savings'), 'guards-out');
    expect(await run(moves('From everyday'), 'guards-in')).toMatchObject({ linked: LINKS });
    const counting = dbThatCountsCalls(realDb);
    const undone = await importBatchDeletes(counting.db, PROFILE, 'guards-out');
    expect(undone).toMatchObject({ deleted: LINKS, changedElsewhere: false });
    expect(counting.calls()).toBeLessThan(LINKS + 25);
    // The later import's rows came back, each as its own transaction.
    const left = await rows();
    expect(left).toHaveLength(LINKS);
    expect(new Set(left.map((row) => row.description))).toEqual(new Set(['From everyday']));
    expect(new Set(left.map((row) => row.amount)).size).toBe(LINKS);
    await expectNoSourceOnAMissingRow();
  });
});

/**
 * A pocket move linked into the other account's row reads back, when the link comes apart, as a
 * held sub-account row under Sub-account moves, a category the profile does not have yet. The
 * category is part of the guarded write: a refused unlink or undo makes none.
 */
describe('a held row coming back from a refused unlink makes no category (L4a)', () => {
  const PLAN_READ = /^SELECT id, name, type FROM categories WHERE profile_id = \?$/;
  const REVOLUT_HEADER =
    'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';

  /** Everyday's income rows first, then a Revolut pocket move that links into each. */
  async function pocketLinkedIntoEveryday(amounts = [150]) {
    await realDb
      .prepare(
        'INSERT INTO accounts (name, type, currency, balance, starting_balance, profile_id) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .bind('Revolut', 'giro', 'EUR', 1000, 1000, PROFILE)
      .run();
    await run(
      amounts.map((amount) => [
        '2026-10-15',
        'From Revolut Holiday',
        amount.toFixed(2),
        '',
        'Everyday',
        'Income',
        '',
      ]),
      'guards-everyday'
    );
    let balance = 1000;
    const lines = amounts.map((amount, i) => {
      balance -= amount;
      const at = `2026-10-14 09:1${i}`;
      return `Transfer,Current,${at}:00,${at}:01,To EUR Holiday,-${amount.toFixed(2)},0.00,EUR,COMPLETED,${balance.toFixed(2)}`;
    });
    const read = await processFiles([
      {
        filename: 'account-statement.csv',
        bytes: new TextEncoder().encode([REVOLUT_HEADER, ...lines].join('\n')),
        targetAccount: 'Revolut',
      },
    ]);
    const { status, body } = await executeImport(realDb, PROFILE, {
      rows: read.rows,
      mapping: autoDetectMapping(read.headers),
      sourceRows: read.sourceRows,
      occurrences: read.occurrences,
      statementAccounts: read.statementAccounts,
      statementBanks: read.statementBanks,
      categoryTypes: { Revolut: 'account', Everyday: 'account' },
      defaultCurrency: 'EUR',
      source: { kind: 'csv', ref: 'account-statement.csv', statement: true },
      importId: 'guards-revolut',
      today: '2026-10-20',
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({ imported: 0, linked: amounts.length });
    const [transfer] = await rows();
    expect(transfer.type).toBe('transfer');
    expect(await categoryNames()).not.toContain('Sub-account moves');
    return transfer;
  }

  async function categoryNames(): Promise<string[]> {
    const { results } = await env.DB.prepare(
      'SELECT name FROM categories WHERE profile_id = ? ORDER BY id'
    )
      .bind(PROFILE)
      .all<{ name: string }>();
    return results.map((c) => c.name);
  }

  it('an unlink refused because the linked row changed leaves no Sub-account moves category', async () => {
    const transfer = await pocketLinkedIntoEveryday();
    const racing = dbWithStep(realDb, PLAN_READ, editAmount(transfer.id, 155));
    const outcome = await unlinkTransfer(racing.db, PROFILE, transfer.id, false);
    expect(racing.ran()).toBe(true);
    expect(outcome).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    expect(await categoryNames()).not.toContain('Sub-account moves');
    expect(await rows()).toEqual([{ ...transfer, amount: 155 }]);
  });

  it('an undo refused because the linked row changed leaves no Sub-account moves category', async () => {
    const transfer = await pocketLinkedIntoEveryday();
    const racing = dbWithStep(realDb, PLAN_READ, editAmount(transfer.id, 155));
    const undone = await importBatchDeletes(racing.db, PROFILE, 'guards-everyday');
    expect(racing.ran()).toBe(true);
    expect(undone).toMatchObject({ deleted: 0, changedElsewhere: true });
    expect(await categoryNames()).not.toContain('Sub-account moves');
    expect(await rows()).toEqual([{ ...transfer, amount: 155 }]);
  });

  it('an undo that brings two back makes the category once and files both under it', async () => {
    await pocketLinkedIntoEveryday([150, 160]);
    const undone = await importBatchDeletes(realDb, PROFILE, 'guards-everyday');
    expect(undone).toMatchObject({ changedElsewhere: false });
    expect((await categoryNames()).filter((name) => name === 'Sub-account moves')).toHaveLength(1);
    const { results } = await env.DB.prepare(
      `SELECT t.amount, c.name FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
        WHERE t.profile_id = ? ORDER BY t.amount`
    )
      .bind(PROFILE)
      .all<{ amount: number; name: string | null }>();
    expect(results).toEqual([
      { amount: 150, name: 'Sub-account moves' },
      { amount: 160, name: 'Sub-account moves' },
    ]);
  });

  it('an unlink that goes through makes the category and files the pocket row under it', async () => {
    const transfer = await pocketLinkedIntoEveryday();
    const outcome = await unlinkTransfer(realDb, PROFILE, transfer.id, false);
    expect(outcome.status).toBe(200);
    const { results } = await env.DB.prepare(
      "SELECT id FROM categories WHERE profile_id = ? AND name = 'Sub-account moves'"
    )
      .bind(PROFILE)
      .all<{ id: number }>();
    expect(results).toHaveLength(1);
    const made = results[0].id;
    const body = outcome.body as {
      rebuilt_transaction_id: number;
      rebuilt: { category_id: number };
    };
    expect(body.rebuilt.category_id).toBe(made);
    const pocket = await env.DB.prepare('SELECT category_id FROM transactions WHERE id = ?')
      .bind(body.rebuilt_transaction_id)
      .first<{ category_id: number }>();
    expect(pocket?.category_id).toBe(made);
  });
});
