// The Remembered tab on Categories: the words and payees the app remembers when it files imported
// rows, the bank rules beside them, and what the app reads from the profile's rows. The requests
// and their rules are shared with local-first: shared/rememberedSchema.ts,
// shared/filing/rememberedList.ts. Tables: category_mappings (migration 0073).
import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId, getProfileIds } from '../profile';
import { accept, HttpError, refuse } from '../http';
import * as db from '../db';
import { loadProfileBankImportRules } from '../bank-import-rules';
import { rememberedList, wordPreview } from '../../../shared/filing/rememberedList';
import {
  checkRememberedCreate,
  checkRememberedEdit,
  checkRememberedPreview,
  REMEMBERED_MESSAGES,
} from '../../../shared/rememberedSchema';
import type {
  ListedTransaction,
  RememberedEntry,
  StoredRememberedRow,
} from '../../../shared/filing/rememberedList';

export const rememberedRoutes = new Hono<AppEnv>();

const ENTRY_COLUMNS = `id, profile_id, match, pattern, direction, action, category_id, created_at,
  stopped_at, stopped_by, stopped_category_id`;

/** What the list and the preview read of one profile. */
async function profileRows(DB: D1Database, pid: number) {
  const [mappings, transactions, categories] = await Promise.all([
    db.all<StoredRememberedRow>(
      DB,
      `SELECT ${ENTRY_COLUMNS} FROM category_mappings
        WHERE profile_id = ? AND match IN ('word', 'payee') ORDER BY id`,
      pid
    ),
    db.all<ListedTransaction>(
      DB,
      `SELECT type, date, description, beneficiary, payor, amount, category_id, filed_by,
              filed_category_id, filed_at
         FROM transactions WHERE profile_id = ?`,
      pid
    ),
    db.all<{ id: number; name: string; type: string | null }>(
      DB,
      'SELECT id, name, type FROM categories WHERE profile_id = ?',
      pid
    ),
  ]);
  return { mappings, transactions, categories };
}

// Each profile's own lines, for every profile the view holds.
rememberedRoutes.get('/api/remembered', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const lines: RememberedEntry[] = [];
  for (const pid of pids) {
    const [rows, rules] = await Promise.all([
      profileRows(c.env.DB, pid),
      loadProfileBankImportRules(c.env.DB, pid),
    ]);
    lines.push(
      ...rememberedList({ profileId: pid, ...rows, rules: rules.effective.categoryRules })
    );
  }
  return c.json(lines);
});

async function categoryOf(DB: D1Database, pid: number, id: number) {
  return db.first<{ id: number; name: string; type: string | null }>(
    DB,
    'SELECT id, name, type FROM categories WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
}

rememberedRoutes.post('/api/remembered/preview', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const input = accept(checkRememberedPreview(await c.req.json().catch(() => null)));
  const rows = await profileRows(c.env.DB, pid);
  return c.json(
    wordPreview({
      pattern: input.pattern,
      direction: input.direction,
      categoryId: input.category_id,
      ...rows,
    })
  );
});

// A word or payee saved again in the same direction is that entry: it takes the new category or
// Ask me, and a stopped word files again.
rememberedRoutes.post('/api/remembered', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const body = await c.req.json().catch(() => null);
  const categories = await db.all<{ id: number; type: string | null }>(
    c.env.DB,
    'SELECT id, type FROM categories WHERE profile_id = ?',
    pid
  );
  const types = new Map(categories.map((category) => [category.id, category.type]));
  const input = accept(checkRememberedCreate(body, (id) => types.get(id) ?? null));
  if (input.category_id !== null && !types.has(input.category_id)) {
    throw refuse({ category_id: REMEMBERED_MESSAGES.category });
  }
  const existing = await db.first<{ id: number }>(
    c.env.DB,
    'SELECT id FROM category_mappings WHERE profile_id = ? AND match = ? AND direction = ? AND pattern = ?',
    pid,
    input.match,
    input.direction,
    input.pattern
  );
  if (existing) {
    await db.run(
      c.env.DB,
      `UPDATE category_mappings
          SET category_id = ?, action = ?, stopped_at = NULL, stopped_by = NULL,
              stopped_category_id = NULL
        WHERE id = ? AND profile_id = ?`,
      input.category_id,
      input.action,
      existing.id,
      pid
    );
    return c.json({ ok: true, id: existing.id });
  }
  const res = await db.run(
    c.env.DB,
    `INSERT INTO category_mappings (profile_id, pattern, category_id, confidence, use_count, match,
       direction, action, created_at)
     VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?)`,
    pid,
    input.pattern,
    input.category_id,
    input.match,
    input.direction,
    input.action,
    new Date().toISOString()
  );
  return c.json({ ok: true, id: Number(res.meta.last_row_id) });
});

async function entryOf(DB: D1Database, pid: number, id: string) {
  const entry = await db.first<{ id: number; match: string }>(
    DB,
    `SELECT id, match FROM category_mappings
      WHERE id = ? AND profile_id = ? AND match IN ('word', 'payee')`,
    id,
    pid
  );
  if (!entry) throw new HttpError(404, 'Not found');
  return entry;
}

rememberedRoutes.patch('/api/remembered/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const edit = accept(checkRememberedEdit(await c.req.json().catch(() => null)));
  const entry = await entryOf(c.env.DB, pid, c.req.param('id'));
  const unstop = 'stopped_at = NULL, stopped_by = NULL, stopped_category_id = NULL';
  if (edit.use_again) {
    await db.run(
      c.env.DB,
      `UPDATE category_mappings SET ${unstop} WHERE id = ? AND profile_id = ?`,
      entry.id,
      pid
    );
  } else if (edit.action === 'ask') {
    if (entry.match !== 'payee') throw refuse({ action: REMEMBERED_MESSAGES.askWord });
    await db.run(
      c.env.DB,
      `UPDATE category_mappings SET action = 'ask', category_id = NULL, ${unstop}
        WHERE id = ? AND profile_id = ?`,
      entry.id,
      pid
    );
  } else {
    if (!(await categoryOf(c.env.DB, pid, edit.category_id!))) {
      throw refuse({ category_id: REMEMBERED_MESSAGES.category });
    }
    // Another category is a new choice: a stopped word files again under it.
    await db.run(
      c.env.DB,
      `UPDATE category_mappings SET action = 'file', category_id = ?, ${unstop}
        WHERE id = ? AND profile_id = ?`,
      edit.category_id,
      entry.id,
      pid
    );
  }
  return c.json({ ok: true });
});

// Forgetting an entry leaves every row it filed as it is.
rememberedRoutes.delete('/api/remembered/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const entry = await entryOf(c.env.DB, pid, c.req.param('id'));
  await db.run(
    c.env.DB,
    'DELETE FROM category_mappings WHERE id = ? AND profile_id = ?',
    entry.id,
    pid
  );
  return c.json({ ok: true });
});
