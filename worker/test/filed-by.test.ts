/**
 * Who filed a transaction (migration 0069, shared/filedBy.ts), where only the Worker can show it:
 * rows as a write that knows nothing of the columns would leave them, put straight into D1. What
 * both runtimes do through their API is in shared/contract/scenarios/filedBy.ts.
 */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { carryExpenseStatement } from '../src/billExpenses';
import { moveCategoryRows } from '../src/filed-by';
import { filedMarkOf } from '../../shared/filedBy';

const PROFILE = 97310;
const OTHER_PROFILE = 97311;
const FROM = 97320;
const INTO = 97321;
const THIRD = 97322;
const AT = '2026-03-02T09:00:00.000Z';

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM transactions WHERE profile_id IN (?, ?)').bind(
      PROFILE,
      OTHER_PROFILE
    ),
    env.DB.prepare('DELETE FROM categories WHERE id IN (?, ?, ?)').bind(FROM, INTO, THIRD),
    env.DB.prepare(
      "INSERT OR IGNORE INTO users (id, email, auth_provider, token_version) VALUES (9731, 'filed@example.com', 'password', 1)"
    ),
    ...[PROFILE, OTHER_PROFILE].map((id) =>
      env.DB.prepare('INSERT OR IGNORE INTO profiles (id, user_id, name) VALUES (?, 9731, ?)').bind(
        id,
        `Filed ${id}`
      )
    ),
    ...[FROM, INTO, THIRD].map((id) =>
      env.DB.prepare(
        "INSERT INTO categories (id, name, type, profile_id) VALUES (?, ?, 'expense', ?)"
      ).bind(id, `Category ${id}`, PROFILE)
    ),
  ]);
});

/** A row under `category`, filed by the app under `filed` when given. */
async function row(category: number | null, filed: number | null, profile = PROFILE) {
  const added = await env.DB.prepare(
    `INSERT INTO transactions (profile_id, date, description, amount, type, currency, category_id,
        filed_by, filed_category_id, filed_at)
      VALUES (?, '2026-03-02', 'Market 12', 5, 'expense', 'EUR', ?, ?, ?, ?)`
  )
    .bind(profile, category, filed === null ? null : 'keyword', filed, filed === null ? null : AT)
    .run();
  return Number(added.meta.last_row_id);
}

async function read(id: number) {
  return (await env.DB.prepare(
    'SELECT category_id, notes, filed_by, filed_category_id, filed_at FROM transactions WHERE id = ?'
  )
    .bind(id)
    .first<Record<string, unknown>>())!;
}

const theirs = { filed_by: null, filed_category_id: null, filed_at: null };
const apps = (category: number) => ({
  category_id: category,
  filed_by: 'keyword',
  filed_category_id: category,
  filed_at: AT,
});

describe('who filed a transaction', () => {
  it('a category changed by a write that knows nothing of the columns is the person’s', async () => {
    const id = await row(FROM, FROM);
    expect(filedMarkOf(await read(id))).toEqual({ by: 'keyword', at: AT });
    await env.DB.prepare('UPDATE transactions SET category_id = ? WHERE id = ?')
      .bind(THIRD, id)
      .run();
    expect(filedMarkOf(await read(id))).toBeNull();
  });

  it('folding a category into another moves the app’s rows, and makes no other row the app’s', async () => {
    const untouched = await row(FROM, FROM);
    // Moved by the person between the two categories, which the fold makes one.
    const movedOut = await row(INTO, FROM);
    const movedIn = await row(FROM, INTO);
    const typed = await row(FROM, null);
    const elsewhere = await row(THIRD, FROM);
    const already = await row(INTO, INTO);
    const another = await row(null, FROM, OTHER_PROFILE);

    await env.DB.batch(moveCategoryRows(env.DB, PROFILE, FROM, INTO));

    expect(await read(untouched)).toMatchObject(apps(INTO));
    for (const id of [movedOut, movedIn, typed]) {
      expect(await read(id)).toMatchObject({ category_id: INTO, ...theirs });
    }
    expect(await read(elsewhere)).toMatchObject({ category_id: THIRD, ...theirs });
    expect(await read(already)).toMatchObject(apps(INTO));
    expect(await read(another), 'another profile’s row').toMatchObject({
      filed_category_id: FROM,
    });
  });

  it('removing a category leaves no row filed under it', async () => {
    const untouched = await row(FROM, FROM);
    const moved = await row(INTO, FROM);
    await env.DB.batch(moveCategoryRows(env.DB, PROFILE, FROM, null));
    expect(await read(untouched)).toMatchObject({ category_id: null, ...theirs });
    expect(await read(moved)).toMatchObject({ category_id: INTO, ...theirs });
  });

  it('a charge that takes its bill’s category has the person’s; one with its own keeps its filing', async () => {
    const expense = await row(THIRD, null);
    const open = await row(null, THIRD);
    const filed = await row(FROM, FROM);
    const always = { sql: '1', binds: [] };
    await env.DB.batch([
      carryExpenseStatement(env.DB, expense, open, PROFILE, always),
      carryExpenseStatement(env.DB, expense, filed, PROFILE, always),
    ]);
    expect(await read(open)).toMatchObject({ category_id: THIRD, ...theirs });
    expect(await read(filed)).toMatchObject(apps(FROM));
  });
});
