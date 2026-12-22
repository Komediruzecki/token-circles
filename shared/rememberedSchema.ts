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
 */
import { asId, asRecord } from './fieldReaders';
import { rememberedPattern } from './filing/remembered';
import type { Direction } from './filing/history';
import type { RememberedAction, RememberedMatch } from './filing/remembered';
import type { Checked, FieldErrors } from './refusal';

export const REMEMBERED_MESSAGES = {
  word: 'Type a word from the payee’s name, like “konoba”.',
  payee: 'Name the payee, as its rows write it.',
  match: 'Say whether to remember a word or a payee.',
  category: 'Choose a category from the list.',
  direction: 'Choose money out or money in.',
  action: 'Choose a category, or Ask me for a payee.',
  askWord: 'Ask me is for a payee. A word always names a category.',
  edit: 'Send a category, Ask me or Use again.',
  stopped: 'Send the stop as it was listed, or leave it out.',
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
