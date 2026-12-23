/**
 * The requests of the Remembered tab, as the Worker and the local-first router accept them
 * (worker/src/routes/remembered.ts, frontend/src/core/storage/handlers/remembered.ts):
 *
 * - GET /api/remembered: every line (shared/filing/rememberedList.ts), each profile's own.
 * - POST /api/remembered: remember a word or a payee, `{ match, text, direction, category_id }`, or
 *   Ask me for a payee, `{ match: 'payee', text, direction, action: 'ask' }`. The same word or payee
 *   in the same direction is that entry saved again: it takes the new category or Ask me, and files
 *   again if a contradiction had stopped it.
 * - POST /api/remembered/preview: what a word would match, `{ text, direction, category_id }`.
 * - PATCH /api/remembered/:id: `{ category_id }` files it under another category, `{ action: 'ask' }`
 *   makes a payee Ask me, `{ use_again: true }` files a stopped word again.
 * - DELETE /api/remembered/:id: forget it. The rows it filed stay as they are.
 * - POST /api/remembered/teach: Try again on an import's card, when what its review taught could
 *   not be written after the rows (`TeachBody`). All or none.
 * - POST /api/remembered/teach/undo: Undo on that card: the entries back as they were, or the rows
 *   moved from the catch-all back under it while nobody has touched them since.
 */
import { asId, asRecord } from './fieldReaders';
import { rememberedPattern } from './filing/remembered';
import type { Direction } from './filing/history';
import type { RememberedAction, RememberedMatch } from './filing/remembered';
import type { Checked, FieldErrors } from './refusal';

export const REMEMBERED_MESSAGES = {
  word: 'Type a word from the payee’s name, like “bakery”.',
  payee: 'Name the payee, as its rows write it.',
  match: 'Say whether to remember a word or a payee.',
  category: 'Choose a category from the list.',
  direction: 'Choose money out or money in.',
  action: 'Choose a category, or Ask me for a payee.',
  askWord: 'Ask me is for a payee. A word always names a category.',
  edit: 'Send a category, Ask me or Use again.',
  stopped: 'Send the stop as it was listed, or leave it out.',
  teach: 'Send what the import answered, as it answered it.',
} as const;

const M = REMEMBERED_MESSAGES;

/** The longest text a word or payee is read from. */
export const REMEMBERED_TEXT_MAX = 120;

export interface RememberedInput {
  match: RememberedMatch;
  pattern: string;
  direction: Direction;
  action: RememberedAction;
  /** Null for Ask me. */
  category_id: number | null;
  /**
   * A word put back as it was, stop and all: what Undo after Forget sends. Null for a new choice,
   * which files at once.
   */
  stopped: { at: string; payee: string; category_id: number | null } | null;
}

export interface RememberedEdit {
  category_id?: number;
  action?: 'ask';
  use_again?: true;
}

function done<T>(fields: FieldErrors, value: () => T): Checked<T> {
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: value() };
}

const readDirection = (value: unknown): Direction | null =>
  value === 'expense' || value === 'income' ? value : null;

const readText = (value: unknown): string =>
  typeof value === 'string' ? value.slice(0, REMEMBERED_TEXT_MAX) : '';

/**
 * A word or payee to remember, or why not. With a category and no direction, the direction is
 * the category's type, which the runtime passes as `categoryType`.
 */
export function checkRememberedCreate(
  body: unknown,
  categoryType: (id: number) => string | null = () => null
): Checked<RememberedInput> {
  const raw = asRecord(body);
  const fields: FieldErrors = {};
  const match = raw.match === 'word' || raw.match === 'payee' ? raw.match : null;
  if (match === null) fields.match = M.match;
  const pattern = match === null ? null : rememberedPattern(match, readText(raw.text));
  if (match !== null && pattern === null) fields.text = match === 'word' ? M.word : M.payee;
  const asks = raw.action === 'ask';
  if (raw.action !== undefined && raw.action !== 'ask' && raw.action !== 'file') {
    fields.action = M.action;
  } else if (asks && match === 'word') fields.action = M.askWord;
  const categoryId = asks ? null : asId(raw.category_id);
  if (!asks && categoryId === null) fields.category_id = M.category;
  let direction = readDirection(raw.direction);
  if (raw.direction === undefined || raw.direction === null || raw.direction === '') {
    direction =
      categoryId === null
        ? 'expense'
        : categoryType(categoryId) === 'income'
          ? 'income'
          : 'expense';
  }
  if (direction === null) fields.direction = M.direction;
  const stopped = readStopped(raw.stopped);
  if (stopped === undefined) fields.stopped = M.stopped;
  return done(fields, () => ({
    match: match!,
    pattern: pattern!,
    direction: direction!,
    action: asks ? 'ask' : 'file',
    category_id: categoryId,
    stopped: match === 'word' && stopped ? stopped : null,
  }));
}

/** A stop sent back by Undo: null for none, undefined for one that does not read. */
function readStopped(value: unknown): RememberedInput['stopped'] | undefined {
  if (value === undefined || value === null) return null;
  const raw = asRecord(value);
  if (typeof raw.at !== 'string' || Number.isNaN(Date.parse(raw.at))) return undefined;
  const payee = typeof raw.payee === 'string' ? raw.payee.slice(0, REMEMBERED_TEXT_MAX) : '';
  const categoryId =
    raw.category_id === null || raw.category_id === undefined ? null : asId(raw.category_id);
  if (categoryId === null && raw.category_id !== null && raw.category_id !== undefined)
    return undefined;
  return { at: new Date(raw.at).toISOString(), payee, category_id: categoryId };
}

/** A change to a stored entry, or why not. */
export function checkRememberedEdit(body: unknown): Checked<RememberedEdit> {
  const raw = asRecord(body);
  if (raw.use_again === true) return { ok: true, value: { use_again: true } };
  if (raw.action === 'ask') return { ok: true, value: { action: 'ask' } };
  const categoryId = asId(raw.category_id);
  if (categoryId !== null) return { ok: true, value: { category_id: categoryId } };
  return { ok: false, fields: { category_id: M.edit } };
}

/** What a word would match: its text, direction and the category it would go to. */
export function checkRememberedPreview(
  body: unknown
): Checked<{ pattern: string; direction: Direction; category_id: number | null }> {
  const raw = asRecord(body);
  const fields: FieldErrors = {};
  const pattern = rememberedPattern('word', readText(raw.text));
  if (pattern === null) fields.text = M.word;
  const direction = readDirection(raw.direction ?? 'expense');
  if (direction === null) fields.direction = M.direction;
  return done(fields, () => ({
    pattern: pattern!,
    direction: direction!,
    category_id: asId(raw.category_id),
  }));
}

/**
 * What an import teaches after its rows, with each category by id, and what Try again sends back
 * when that write failed (POST /api/remembered/teach): the entries, and the stored rows each
 * taught word moves from the catch-all (shared/filing/teach.ts).
 */
export interface TeachBody {
  entries: {
    match: RememberedMatch;
    pattern: string;
    direction: Direction;
    action: RememberedAction;
    category_id: number | null;
    /** As the result names it: the word, or the payee as its rows write it. */
    text: string;
  }[];
  moves: { word: string; to: number; rows: { id: number; from: number }[] }[];
}

/** An entry as it was before a teach changed it: what Undo puts back. */
export interface EntryBefore {
  category_id: number | null;
  action: RememberedAction;
  stopped_at: string | null;
  stopped_by: string | null;
  stopped_category_id: number | null;
}

/** What a teach wrote, for the result's two Undos. */
export interface Taught {
  entries: (TeachBody['entries'][number] & { id: number; before: EntryBefore | null })[];
  /** The rows moved from the catch-all, all with one filed_at; null when none moved. */
  moved: { filed_at: string; rows: { id: number; from: number }[]; from: string[] } | null;
}

/**
 * What one teach writes at most: a review's payees, and a catch-all's rows. Far past any import, as
 * a word like a town's name can have an exception for every other payee of a first one.
 */
export const TEACH_ENTRIES_MAX = 20_000;
export const TEACH_ROWS_MAX = 20_000;

/** The body a teach writes, with each category by id; null for a plan that teaches nothing. */
export function teachBody(
  teaching: {
    entries: {
      match: RememberedMatch;
      pattern: string;
      direction: Direction;
      action: RememberedAction;
      category: unknown;
      text: string;
    }[];
    moves: { word: string; category: unknown; rows: { id: number; from: number }[] }[];
  },
  categoryIdOf: (category: never) => number | null
): TeachBody | null {
  const idOf = (category: unknown) => (category === null ? null : categoryIdOf(category as never));
  const entries = teaching.entries.flatMap(({ category, ...entry }) => {
    const id = idOf(category);
    return entry.action === 'file' && id === null ? [] : [{ ...entry, category_id: id }];
  });
  const moves = teaching.moves.flatMap(({ word, category, rows }) => {
    const to = idOf(category);
    return to === null ? [] : [{ word, to, rows }];
  });
  return entries.length + moves.length > 0 ? { entries, moves } : null;
}

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** A teach's body as Try again sends it, or why not. */
export function checkTeachBody(body: unknown): Checked<TeachBody> {
  const raw = asRecord(body);
  const fields: FieldErrors = {};
  const entries: TeachBody['entries'] = [];
  const given = Array.isArray(raw.entries) ? raw.entries : [];
  if (given.length > TEACH_ENTRIES_MAX) fields.entries = M.teach;
  for (const one of given.slice(0, TEACH_ENTRIES_MAX)) {
    const entry = asRecord(one);
    const match = entry.match === 'word' || entry.match === 'payee' ? entry.match : null;
    const direction = readDirection(entry.direction);
    const pattern = typeof entry.pattern === 'string' ? entry.pattern : '';
    const action: RememberedAction = entry.action === 'ask' ? 'ask' : 'file';
    const categoryId = isId(entry.category_id) ? entry.category_id : null;
    if (
      match === null ||
      direction === null ||
      rememberedPattern(match, pattern) !== pattern ||
      (action === 'ask' && match !== 'payee') ||
      (action === 'file' && categoryId === null)
    ) {
      fields.entries = M.teach;
      continue;
    }
    entries.push({
      match,
      pattern,
      direction,
      action,
      category_id: action === 'ask' ? null : categoryId,
      text: readText(entry.text),
    });
  }
  const moves: TeachBody['moves'] = [];
  let rowsSeen = 0;
  for (const one of Array.isArray(raw.moves) ? raw.moves : []) {
    const move = asRecord(one);
    const rows = (Array.isArray(move.rows) ? move.rows : []).flatMap((row) => {
      const read = asRecord(row);
      return isId(read.id) && isId(read.from) ? [{ id: read.id, from: read.from }] : [];
    });
    rowsSeen += rows.length;
    if (!isId(move.to) || typeof move.word !== 'string' || rowsSeen > TEACH_ROWS_MAX) {
      fields.moves = M.teach;
      continue;
    }
    moves.push({ word: move.word.slice(0, REMEMBERED_TEXT_MAX), to: move.to, rows });
  }
  if (entries.length + moves.length === 0) fields.entries ??= M.teach;
  return done(fields, () => ({ entries, moves }));
}

/**
 * What Undo on an import's result sends: the entries it wrote, each with what it wrote and what was
 * there before, or the rows it moved. An entry the person has changed since stays as it is.
 */
export interface UntaughtBody {
  entries: {
    id: number;
    before: EntryBefore | null;
    /** What the import wrote: Undo takes back only that. */
    category_id: number | null;
    action: RememberedAction;
  }[];
  moved: { filed_at: string; rows: { id: number; from: number }[] } | null;
}

function readBefore(value: unknown): EntryBefore | null | undefined {
  if (value === null || value === undefined) return null;
  const raw = asRecord(value);
  const text = (field: unknown) => (typeof field === 'string' ? field : null);
  const action: RememberedAction = raw.action === 'ask' ? 'ask' : 'file';
  const categoryId = isId(raw.category_id) ? raw.category_id : null;
  if (action === 'file' && categoryId === null) return undefined;
  return {
    category_id: action === 'ask' ? null : categoryId,
    action,
    stopped_at: text(raw.stopped_at),
    stopped_by: text(raw.stopped_by),
    stopped_category_id: isId(raw.stopped_category_id) ? raw.stopped_category_id : null,
  };
}

export function checkUntaughtBody(body: unknown): Checked<UntaughtBody> {
  const raw = asRecord(body);
  const fields: FieldErrors = {};
  const entries: UntaughtBody['entries'] = [];
  const given = Array.isArray(raw.entries) ? raw.entries : [];
  if (given.length > TEACH_ENTRIES_MAX) fields.entries = M.teach;
  for (const one of given.slice(0, TEACH_ENTRIES_MAX)) {
    const entry = asRecord(one);
    const before = readBefore(entry.before);
    const action: RememberedAction = entry.action === 'ask' ? 'ask' : 'file';
    const categoryId = isId(entry.category_id) ? entry.category_id : null;
    if (!isId(entry.id) || before === undefined || (action === 'file') !== (categoryId !== null)) {
      fields.entries = M.teach;
      continue;
    }
    entries.push({ id: entry.id, before, category_id: categoryId, action });
  }
  let moved: UntaughtBody['moved'] = null;
  if (raw.moved !== undefined && raw.moved !== null) {
    const move = asRecord(raw.moved);
    const rows = (Array.isArray(move.rows) ? move.rows : []).flatMap((row) => {
      const read = asRecord(row);
      return isId(read.id) && isId(read.from) ? [{ id: read.id, from: read.from }] : [];
    });
    if (
      rows.length > TEACH_ROWS_MAX ||
      typeof move.filed_at !== 'string' ||
      Number.isNaN(Date.parse(move.filed_at))
    ) {
      fields.moved = M.teach;
    } else moved = { filed_at: move.filed_at, rows };
  }
  if (entries.length === 0 && moved === null) fields.entries ??= M.teach;
  return done(fields, () => ({ entries, moved }));
}
