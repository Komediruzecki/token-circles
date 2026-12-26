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
import { breakerChoice, rememberedList, wordPreview } from '../../../shared/filing/rememberedList';
import { NOT_FOUND } from '../../../shared/notFound.messages';
import {
  checkRememberedCreate,
  checkRememberedEdit,
  checkRememberedPreview,
  checkTeachBody,
  checkUntaughtBody,
  REMEMBERED_MESSAGES,
} from '../../../shared/rememberedSchema';
import { teachWriter } from '../teach';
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
  // Find: only what matches, and "From your rows" past its usual cut (rememberedList).
  const find = (c.req.query('find') ?? '').slice(0, 120);
  const lines: RememberedEntry[] = [];
  for (const pid of pids) {
    const [rows, rules] = await Promise.all([
      profileRows(c.env.DB, pid),
      loadProfileBankImportRules(c.env.DB, pid),
    ]);
    lines.push(
      ...rememberedList({ profileId: pid, ...rows, rules: rules.effective.categoryRules, find })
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

/**
 * When a word's stop is cleared, the payee that broke it stays where the person put it
 * (shared/filing/rememberedList.ts breakerChoice). Answers that payee's entry, or null.
 */
async function keepBreaker(
  DB: D1Database,
  pid: number,
  word: { direction: string; stopped_by: string | null },
  categoryId: number | null
) {
  if (!word.stopped_by || (word.direction !== 'expense' && word.direction !== 'income'))
    return null;
  const rows = await profileRows(DB, pid);
  const choice = breakerChoice({
    direction: word.direction,
    categoryId,
    stoppedBy: word.stopped_by,
    ...rows,
  });
  if (!choice) return null;
  const kept = await db.first<{ id: number }>(
    DB,
    `INSERT INTO category_mappings (profile_id, pattern, category_id, confidence, use_count, match,
       direction, action, created_at)
     VALUES (?, ?, ?, 1, 1, 'payee', ?, 'file', ?)
     ON CONFLICT (profile_id, match, direction, pattern) WHERE match IN ('word', 'payee') DO NOTHING
     RETURNING id`,
    pid,
    choice.pattern,
    choice.category_id,
    choice.direction,
    new Date().toISOString()
  );
  return kept ? { id: kept.id, text: choice.text, category_id: choice.category_id } : null;
}

const STOP_COLUMNS = 'stopped_at, stopped_by';

// A word or payee saved again in the same direction is that entry: it takes the new category or
// Ask me, and a stopped word files again, keeping the payee that broke it where the person put
// it. One upsert, so two devices saving one word at once both land on that entry.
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
  const before = await db.first<{ stopped_at: string | null; stopped_by: string | null }>(
    c.env.DB,
    `SELECT ${STOP_COLUMNS} FROM category_mappings
      WHERE profile_id = ? AND match = ? AND direction = ? AND pattern = ?`,
    pid,
    input.match,
    input.direction,
    input.pattern
  );
  const stopped = input.stopped;
  const stoppedCategory =
    stopped?.category_id != null && types.has(stopped.category_id) ? stopped.category_id : null;
  const saved = await db.first<{ id: number }>(
    c.env.DB,
    `INSERT INTO category_mappings (profile_id, pattern, category_id, confidence, use_count, match,
       direction, action, created_at, stopped_at, stopped_by, stopped_category_id)
     VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (profile_id, match, direction, pattern) WHERE match IN ('word', 'payee')
     DO UPDATE SET category_id = excluded.category_id, action = excluded.action,
       stopped_at = excluded.stopped_at, stopped_by = excluded.stopped_by,
       stopped_category_id = excluded.stopped_category_id
     RETURNING id`,
    pid,
    input.pattern,
    input.category_id,
    input.match,
    input.direction,
    input.action,
    new Date().toISOString(),
    stopped?.at ?? null,
    stopped ? stopped.payee : null,
    stoppedCategory
  );
  const kept =
    before?.stopped_at && !stopped
      ? await keepBreaker(
          c.env.DB,
          pid,
          { direction: input.direction, ...before },
          input.category_id
        )
      : null;
  return c.json({ ok: true, id: saved!.id, kept });
});

// Try again, on an import's result whose teach failed: the same entries and moves, all or none.
rememberedRoutes.post('/api/remembered/teach', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const body = accept(checkTeachBody(await c.req.json().catch(() => null)));
  return c.json({ ok: true, taught: await teachWriter.writeTeaching(c.env.DB, pid, body) });
});

// Undo on an import's result: its entries back as they were, or its moved rows back under Other.
rememberedRoutes.post('/api/remembered/teach/undo', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const body = accept(checkUntaughtBody(await c.req.json().catch(() => null)));
  await teachWriter.undoTeaching(c.env.DB, pid, body);
  return c.json({ ok: true });
});

async function entryOf(DB: D1Database, pid: number, id: string) {
  const entry = await db.first<{
    id: number;
    match: string;
    direction: string;
    category_id: number | null;
    stopped_at: string | null;
    stopped_by: string | null;
  }>(
    DB,
    `SELECT id, match, direction, category_id, ${STOP_COLUMNS} FROM category_mappings
      WHERE id = ? AND profile_id = ? AND match IN ('word', 'payee')`,
    id,
    pid
  );
  if (!entry) throw new HttpError(404, NOT_FOUND.any);
  return entry;
}

rememberedRoutes.patch('/api/remembered/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const edit = accept(checkRememberedEdit(await c.req.json().catch(() => null)));
  const entry = await entryOf(c.env.DB, pid, c.req.param('id'));
  const unstop = 'stopped_at = NULL, stopped_by = NULL, stopped_category_id = NULL';
  let categoryId = entry.category_id;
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
    categoryId = edit.category_id!;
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
  const kept = entry.stopped_at ? await keepBreaker(c.env.DB, pid, entry, categoryId) : null;
  return c.json({ ok: true, kept });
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
