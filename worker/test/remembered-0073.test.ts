/**
 * Migration 0073: category_mappings holds the remembered words and payees beside the
 * Auto-categorize dialog's joined texts. The table is made again so Ask me can have no category;
 * every row it had comes through as `joined`, with its id and values. Invented names only.
 */
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    TEST_MIGRATIONS: { name: string; queries: string[] }[];
  }
}

const PROFILE_ID = 7301;
const CATEGORY_ID = 7302;

async function seed() {
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO users (id, email) VALUES (?, ?)').bind(
      7300,
      'remembered-0073@example.test'
    ),
    env.DB.prepare('INSERT OR IGNORE INTO profiles (id, user_id, name) VALUES (?, ?, ?)').bind(
      PROFILE_ID,
      7300,
      'Migration 0073'
    ),
    env.DB.prepare(
      "INSERT OR IGNORE INTO categories (id, profile_id, name, type) VALUES (?, ?, 'Eating out', 'expense')"
    ).bind(CATEGORY_ID, PROFILE_ID),
  ]);
}

function insert(columns: Record<string, unknown>) {
  const names = Object.keys(columns);
  return env.DB.prepare(
    `INSERT INTO category_mappings (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`
  )
    .bind(...Object.values(columns))
    .run();
}

describe('migration 0073', () => {
  it('brings every row of the old table through as joined, with its id and values', async () => {
    // The table as 0001 made it, under another name, and the migration run against it.
    const migration = env.TEST_MIGRATIONS.find(({ name }) => name.startsWith('0073'));
    expect(migration).toBeDefined();
    const renamed = (sql: string) =>
      sql
        .replace(/\bcategory_mappings_new\b/g, 'legacy_0073_new')
        .replace(/\bcategory_mappings\b/g, 'legacy_0073')
        .replace(/\bidx_mappings_/g, 'idx_legacy_0073_');
    await env.DB.exec(
      "CREATE TABLE legacy_0073 (id INTEGER PRIMARY KEY AUTOINCREMENT, profile_id INTEGER NOT NULL, pattern TEXT NOT NULL, category_id INTEGER NOT NULL, confidence REAL NOT NULL, use_count INTEGER DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')))"
    );
    await seed();
    // The third names a category that is gone: it matched nothing, and is not carried over.
    await env.DB.prepare(
      `INSERT INTO legacy_0073 (id, profile_id, pattern, category_id, confidence, use_count, created_at)
       VALUES (41, ?1, 'netflix', ?2, 0.9, 4, '2026-05-01 10:00:00'),
              (42, ?1, 'plumbus', ?2, 0.5, 1, '2026-05-02 10:00:00'),
              (43, ?1, 'zorblatt', 999999, 0.9, 1, '2026-05-03 10:00:00')`
    )
      .bind(PROFILE_ID, CATEGORY_ID)
      .run();
    for (const query of migration!.queries) await env.DB.prepare(renamed(query)).run();
    const { results } = await env.DB.prepare('SELECT * FROM legacy_0073 ORDER BY id').all();
    expect(results).toEqual([
      {
        id: 41,
        profile_id: PROFILE_ID,
        pattern: 'netflix',
        category_id: CATEGORY_ID,
        confidence: 0.9,
        use_count: 4,
        created_at: '2026-05-01 10:00:00',
        match: 'joined',
        direction: null,
        action: 'file',
        stopped_at: null,
        stopped_by: null,
        stopped_category_id: null,
      },
      expect.objectContaining({ id: 42, pattern: 'plumbus', confidence: 0.5, match: 'joined' }),
    ]);
    await env.DB.exec('DROP TABLE legacy_0073');
  });

  it('lets only Ask me for a payee go without a category', async () => {
    await seed();
    const ask = {
      profile_id: PROFILE_ID,
      pattern: 'bazar plumbus',
      confidence: 1,
      direction: 'expense',
    };
    await insert({ ...ask, match: 'payee', action: 'ask', category_id: null });
    await expect(insert({ ...ask, pattern: 'x', match: 'word', action: 'ask' })).rejects.toThrow(
      /CHECK constraint failed/
    );
    await expect(insert({ ...ask, pattern: 'y', match: 'payee', action: 'file' })).rejects.toThrow(
      /CHECK constraint failed/
    );
    await expect(insert({ ...ask, pattern: 'z' })).rejects.toThrow(/CHECK constraint failed/);
  });

  it('holds one entry per word and direction, and leaves joined texts as many as they were', async () => {
    await seed();
    const word = {
      profile_id: PROFILE_ID,
      pattern: 'konoba',
      category_id: CATEGORY_ID,
      confidence: 1,
      match: 'word',
      direction: 'expense',
    };
    await insert(word);
    await expect(insert(word)).rejects.toThrow(/UNIQUE constraint failed/);
    await insert({ ...word, direction: 'income' });
    await insert({ ...word, match: 'payee' });
    const joined = {
      profile_id: PROFILE_ID,
      pattern: 'konoba',
      category_id: CATEGORY_ID,
      confidence: 0.9,
    };
    await insert(joined);
    await insert(joined);
    const { results } = await env.DB.prepare(
      "SELECT match, direction FROM category_mappings WHERE profile_id = ? AND pattern = 'konoba' ORDER BY id"
    )
      .bind(PROFILE_ID)
      .all();
    expect(results).toEqual([
      { match: 'word', direction: 'expense' },
      { match: 'word', direction: 'income' },
      { match: 'payee', direction: 'expense' },
      { match: 'joined', direction: null },
      { match: 'joined', direction: null },
    ]);
  });
});
