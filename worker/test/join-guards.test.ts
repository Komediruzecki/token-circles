/**
 * The guards on a joined line's paths (shared/joinedLines.ts): an import joining a line to a row
 * the person added, Separate, and undoing the import that brought the person's row. Another
 * device changes or deletes the row between the plan's read and the write, at an exact point
 * (helpers/racing-db.ts). Each answers 409 and leaves no source on a row that is gone, no record
 * of a join that did not land, and no second row. The local-first mirror is
 * frontend/src/core/storage/__tests__/joinGuards.test.ts. Every name and amount is invented.
 */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ROW_GUARD_MESSAGES } from '../../shared/rowGuard';
import { executeImport } from '../src/routes/imports';
import { importBatchDeletes } from '../src/routes/import-logs';
import { separateLine } from '../src/joined-lines';
import { dbThatCountsCalls, dbWithStep, realDb } from './helpers/racing-db';

const PROFILE = 97700;
let everyday = 0;

const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 };
const LINE = [['2026-10-15', 'CINESTAR 0042', '-12.00', '', 'Everyday', 'Expense']];
const STATEMENT = {
  source: { kind: 'csv' as const, ref: 'october.csv', statement: true },
  statementAccounts: ['Everyday'],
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
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (977, 'joins@example.com', 'password', 1)"
    ),
    env.DB.prepare(`INSERT INTO profiles (id, user_id, name) VALUES (${PROFILE}, 977, 'Main')`),
  ]);
  everyday = (await env.DB.prepare(
    "INSERT INTO accounts (name, type, currency, balance, starting_balance, profile_id) VALUES ('Everyday', 'giro', 'EUR', 1000, 1000, ?) RETURNING id"
  )
    .bind(PROFILE)
    .first<{ id: number }>())!.id;
});

/** Kino s Anom, typed by the person on the 14th. */
async function typed(): Promise<number> {
  const made = await env.DB.prepare(
    `INSERT INTO transactions (profile_id, type, description, amount, date, currency, account_id)
       VALUES (?, 'expense', 'Kino s Anom', 12, '2026-10-14', 'EUR', ?) RETURNING id`
  )
    .bind(PROFILE, everyday)
    .first<{ id: number }>();
  return made!.id;
}

function importJoining(db: D1Database, id: number, importId = 'joins-oct') {
  return executeImport(db, PROFILE, {
    rows: LINE,
    mapping: MAPPING,
    categoryTypes: { Everyday: 'account' },
    defaultCurrency: 'EUR',
    importId,
    today: '2026-10-20',
    ...STATEMENT,
    joins: [{ row: 0, transaction_id: id }],
  });
}

async function count(sql: string): Promise<number> {
  const row = await env.DB.prepare(sql).bind(PROFILE).first<{ n: number }>();
  return Number(row?.n ?? 0);
}
const transactions = () => count('SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ?');
const activeSources = () =>
  count("SELECT COUNT(*) AS n FROM transaction_sources WHERE profile_id = ? AND status = 'active'");
const joinRecords = () =>
  count("SELECT COUNT(*) AS n FROM transfer_reviews WHERE profile_id = ? AND kind = 'join'");

const deleteRow = (id: number) => () =>
  realDb.prepare('DELETE FROM transactions WHERE id = ?').bind(id).run();
const editRow = (id: number) => () =>
  realDb
    .prepare(
      "UPDATE transactions SET description = 'Kino', updated_at = datetime('now', '+1 minute') WHERE id = ?"
    )
    .bind(id)
    .run();

describe('an import joining a line to a row the person added', () => {
  // The planner's read of the sources, after its read of the stored rows (executeImport).
  const PLAN_READ = /SELECT id, transaction_id, side, kind, source_ref, external_id/;

  it('refuses when the row was deleted after the plan read it', async () => {
    const id = await typed();
    const racing = dbWithStep(realDb, PLAN_READ, deleteRow(id));
    const outcome = await importJoining(racing.db, id);
    expect(racing.ran()).toBe(true);
    expect(outcome).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    expect([await transactions(), await activeSources(), await joinRecords()]).toEqual([0, 0, 0]);
  });

  it('refuses when the row was edited after the plan read it', async () => {
    const id = await typed();
    const racing = dbWithStep(realDb, PLAN_READ, editRow(id));
    const outcome = await importJoining(racing.db, id);
    expect(racing.ran()).toBe(true);
    expect(outcome).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    expect([await transactions(), await activeSources(), await joinRecords()]).toEqual([1, 0, 0]);
  });
});

describe('Separate', () => {
  // The categories read after the line and its record were read (joined-lines.ts lineRow).
  const PLAN_READ = /^SELECT id, name, type FROM categories WHERE profile_id = \?$/;

  async function joined(): Promise<{ id: number; sourceId: number }> {
    const id = await typed();
    expect((await importJoining(realDb, id)).body).toMatchObject({ joined: 1, imported: 0 });
    const source = await env.DB.prepare(
      'SELECT id FROM transaction_sources WHERE transaction_id = ?'
    )
      .bind(id)
      .first<{ id: number }>();
    return { id, sourceId: source!.id };
  }

  it('refuses when the row was deleted after Separate read it', async () => {
    const { id, sourceId } = await joined();
    const racing = dbWithStep(realDb, PLAN_READ, deleteRow(id));
    const outcome = await separateLine(racing.db, PROFILE, id, sourceId, false);
    expect(racing.ran()).toBe(true);
    expect(outcome).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    // The line stays out as the deleted row's tombstone, and no row of its own came.
    expect([await transactions(), await activeSources(), await joinRecords()]).toEqual([0, 0, 0]);
  });

  it('refuses when another device separated the line after Separate read it', async () => {
    const { id, sourceId } = await joined();
    const racing = dbWithStep(realDb, PLAN_READ, async () => {
      expect((await separateLine(realDb, PROFILE, id, sourceId, false)).status).toBe(200);
    });
    const outcome = await separateLine(racing.db, PROFILE, id, sourceId, false);
    expect(racing.ran()).toBe(true);
    expect(outcome).toEqual({ status: 409, body: { error: ROW_GUARD_MESSAGES.changed } });
    // One row of its own, not two.
    expect(await transactions()).toBe(2);
    expect(await activeSources()).toBe(1);
  });
});

describe("undoing the import that brought the person's row", () => {
  const PLAN_READ = /^SELECT id, name, type FROM categories WHERE profile_id = \?$/;

  it('stops before deleting anything when the line moved off the row meanwhile', async () => {
    const sheet = await executeImport(realDb, PROFILE, {
      rows: [['2026-10-14', 'Kino s Anom', '-12.00', '', 'Everyday', 'Expense']],
      mapping: MAPPING,
      categoryTypes: { Everyday: 'account' },
      defaultCurrency: 'EUR',
      importId: 'joins-sheet',
      today: '2026-10-20',
      source: { kind: 'sheet', ref: 'sheet-1' },
    });
    expect(sheet.body).toMatchObject({ imported: 1 });
    const row = await env.DB.prepare('SELECT id FROM transactions WHERE profile_id = ?')
      .bind(PROFILE)
      .first<{ id: number }>();
    expect((await importJoining(realDb, row!.id)).body).toMatchObject({ joined: 1 });
    const line = await env.DB.prepare(
      "SELECT id FROM transaction_sources WHERE import_id = 'joins-oct'"
    ).first<{ id: number }>();
    const racing = dbWithStep(realDb, PLAN_READ, async () => {
      expect((await separateLine(realDb, PROFILE, row!.id, line!.id, false)).status).toBe(200);
    });
    const undone = await importBatchDeletes(racing.db, PROFILE, 'joins-sheet');
    expect(racing.ran()).toBe(true);
    expect(undone.changedElsewhere).toBe(true);
    // Nothing of the sheet's import was deleted, and the line has one row of its own.
    expect(await transactions()).toBe(2);
  });
});

describe('undoing an import that holds many lines', () => {
  const LINES = 250;
  const day = (i: number) =>
    `2026-0${1 + Math.floor(i / 28)}-${String(1 + (i % 28)).padStart(2, '0')}`;
  const rows = (name: string) =>
    Array.from({ length: LINES }, (_, i) => [
      day(i),
      `${name} ${i}`,
      `-${(i + 1).toFixed(2)}`,
      '',
      'Everyday',
      'Expense',
    ]);
  const run = (lines: string[][], importId: string, more: Record<string, unknown>) =>
    executeImport(realDb, PROFILE, {
      rows: lines,
      mapping: MAPPING,
      categoryTypes: { Everyday: 'account' },
      defaultCurrency: 'EUR',
      importId,
      today: '2026-10-20',
      ...more,
    });

  it('asks D1 a few times, not a few times for each line', async () => {
    await run(rows('Typed'), 'many-sheet', { source: { kind: 'sheet', ref: 'sheet-1' } });
    const joined = await run(rows('BANK'), 'many-bank', {
      source: { kind: 'csv', ref: 'year.csv', statement: true },
      statementAccounts: Array.from({ length: LINES }, () => 'Everyday'),
      joins: 'sure',
    });
    expect(joined.body).toMatchObject({ joined: LINES, imported: 0 });
    const counting = dbThatCountsCalls(realDb);
    const undone = await importBatchDeletes(counting.db, PROFILE, 'many-sheet');
    expect(undone).toMatchObject({ deleted: LINES, changedElsewhere: false });
    // A batch of a hundred statements holds 33 lines: eight of them, and the reads around them.
    expect(counting.calls()).toBeLessThan(30);
    expect(await transactions()).toBe(LINES);
    expect(await activeSources()).toBe(LINES);
    expect(await joinRecords()).toBe(0);
    // Each row is one line's own, with its amount and day.
    expect(
      await count(
        `SELECT COUNT(*) AS n FROM transactions t
           JOIN transaction_sources s ON s.transaction_id = t.id AND s.raw_description = t.description
          WHERE t.profile_id = ? AND t.import_id = 'many-bank' AND s.posted_date = t.date
            AND ABS(s.raw_amount) = t.amount`
      )
    ).toBe(LINES);
  });
});
