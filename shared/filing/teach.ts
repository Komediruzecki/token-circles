/**
 * What a person teaches the app on an import's review, and what the import's dry run tells the
 * review so it can offer it. Both runtimes plan it here (planFiling.ts, shared/importPlan.ts) and
 * write it after the import's rows (worker/src/teach.ts, core/storage/handlers/teach.ts).
 *
 * - **A word**, "Every “konoba”": offered on a payee the person filed, when the earlier rows that
 *   hold the word are enough and all under that category (`offeredWord`). Taught, it files the
 *   next rows that hold it (remembered.ts).
 * - **Rows moved from the catch-all**: the stored rows under the person's "Other" that hold a
 *   taught word, when the person switches it on. The app's own `accepted` filing, one `filed_at`.
 * - **Ask me** for a payee whose rows are under several categories.
 * - **A payee's category**, stored only when the next import would file the payee elsewhere without
 *   it: a mixed payee, a changed category, or a word that names another one. Otherwise filing the
 *   rows teaches it already, and nothing is stored.
 *
 * The counts come from the rows planFiling reads anyway: the person's rows (the app's untouched
 * filings never count) and the sheet's own categories. Rows under a catch-all or none count for
 * nothing either way.
 */
import {
  payeeOf,
  payeeText,
  readRemembered,
  rememberedPattern,
  RememberedIndex,
} from './remembered';
import type { CategoryKey, Direction, FilingRow, ReadRow } from './history';
import type { Remembered, RememberedAction, RememberedMatch, StoredRemembered } from './remembered';

/** "Every “konoba”" needs this many earlier rows under the category... */
export const WORD_ROWS = 5;
/** ...in this many different texts: one shop seen often is a payee, not a word. */
export const WORD_TEXTS = 3;

export interface WordCount {
  rows: number;
  /** How many different payees' texts those rows are. */
  texts: number;
}

/** What the earlier rows say about one word in one direction. */
export interface WordEvidence {
  word: string;
  direction: Direction;
  /** The rows that hold it, by category (`#12`, or `=name` for one the import makes). */
  under: Record<CategoryKey, WordCount>;
  /** Stored rows under the person's catch-all categories that hold it: what can be moved. */
  catchAll: { id: number; name: string; rows: number }[];
  /** Remembered already in this direction: not offered again. */
  remembered: boolean;
}

/** One open payee of the review: the words of its text, and whether its rows disagree. */
export interface PayeeWords {
  words: string[];
  /** Its earlier rows are under more than one category: Ask me is offered. */
  mixed: boolean;
}

/** What the review needs to offer words: each payee's words, and each word's rows. */
export interface TeachFacts {
  /** By payee key (`expense|konoba zorblatt`). */
  payees: Record<string, PayeeWords>;
  /** By `wordKey`. */
  words: Record<string, WordEvidence>;
}

export const wordKey = (direction: Direction, word: string): string => `${direction}|${word}`;

/** The direction a payee key names. */
export const directionOf = (payeeKey: string): Direction =>
  payeeKey.startsWith('income|') ? 'income' : 'expense';

/** A word's rows under `category`, in how many texts, and how many are under any other. */
export function wordCounts(
  evidence: WordEvidence | undefined,
  category: CategoryKey | null
): { under: number; texts: number; elsewhere: number; catchAll: number } {
  let all = 0;
  for (const count of Object.values(evidence?.under ?? {})) all += count.rows;
  const own = category === null ? undefined : evidence?.under[category];
  let catchAll = 0;
  for (const one of evidence?.catchAll ?? []) catchAll += one.rows;
  return {
    under: own?.rows ?? 0,
    texts: own?.texts ?? 0,
    elsewhere: all - (own?.rows ?? 0),
    catchAll,
  };
}

/**
 * The word to offer on a payee filed under `category`, or null: one the earlier rows back, with
 * WORD_ROWS rows in WORD_TEXTS texts under it and none under another category, not remembered yet.
 * Of several, the one with the most rows.
 */
export function offeredWord(
  facts: TeachFacts | undefined,
  payeeKey: string,
  category: CategoryKey | null
): string | null {
  const payee = facts?.payees[payeeKey];
  if (!facts || !payee || category === null) return null;
  const direction = directionOf(payeeKey);
  let best: string | null = null;
  let most = 0;
  for (const word of payee.words) {
    const evidence = facts.words[wordKey(direction, word)];
    if (!evidence || evidence.remembered) continue;
    const count = wordCounts(evidence, category);
    if (count.under < WORD_ROWS || count.texts < WORD_TEXTS || count.elsewhere > 0) continue;
    if (count.under > most) {
      best = word;
      most = count.under;
    }
  }
  return best;
}

/** The words of a payee's text that a word can be remembered by, each once, in order. */
export function wordsOf(row: ReadRow): string[] {
  const words: string[] = [];
  for (const word of row.lead) {
    if (words.includes(word) || rememberedPattern('word', word) !== word) continue;
    words.push(word);
  }
  return words;
}

/** Whether a row holds `word` as a whole word, on the description or the payee column. */
const holds = (row: ReadRow, word: string): boolean =>
  row.desc.includes(word) || row.party.includes(word);

/** A stored row under a catch-all category, as the facts and the moves read it. */
export interface CatchAllRow {
  id: number | null;
  row: ReadRow;
  categoryId: number;
  categoryName: string;
}

/** The review's facts for the open payees, from the rows the import reads anyway. */
export function teachFacts(args: {
  open: readonly { payeeKey: string; row: ReadRow }[];
  evidence: readonly { row: ReadRow; category: CategoryKey }[];
  catchAll: readonly CatchAllRow[];
  remembered: readonly Remembered[];
}): TeachFacts {
  const payees: Record<string, PayeeWords> = {};
  const wanted = new Map<string, WordEvidence>();
  const texts = new Map<string, Map<CategoryKey, Set<string>>>();
  for (const { payeeKey, row } of args.open) {
    if (payees[payeeKey]) continue;
    const words = wordsOf(row);
    payees[payeeKey] = { words, mixed: false };
    for (const word of words) {
      const key = wordKey(row.direction, word);
      if (wanted.has(key)) continue;
      wanted.set(key, {
        word,
        direction: row.direction,
        under: {},
        catchAll: [],
        remembered: false,
      });
      texts.set(key, new Map());
    }
  }
  if (wanted.size === 0) return { payees, words: {} };
  for (const entry of args.remembered) {
    if (entry.match !== 'word') continue;
    const found = wanted.get(wordKey(entry.direction, entry.pattern));
    if (found) found.remembered = true;
  }
  const seenUnder = new Map<string, Set<CategoryKey>>();
  for (const { row, category } of args.evidence) {
    const text = payeeText(row);
    const payeeKey = `${row.direction}|${text}`;
    if (payees[payeeKey]) {
      const seen = seenUnder.get(payeeKey) ?? new Set<CategoryKey>();
      seen.add(category);
      seenUnder.set(payeeKey, seen);
    }
    for (const word of new Set([...row.desc, ...row.party])) {
      const key = wordKey(row.direction, word);
      const evidence = wanted.get(key);
      if (!evidence) continue;
      const count = (evidence.under[category] ??= { rows: 0, texts: 0 });
      count.rows++;
      const byCategory = texts.get(key)!;
      const set = byCategory.get(category) ?? new Set<string>();
      set.add(text);
      byCategory.set(category, set);
      count.texts = set.size;
    }
  }
  for (const [key, seen] of seenUnder) payees[key]!.mixed = seen.size > 1;
  for (const { row, categoryId, categoryName } of args.catchAll) {
    for (const word of new Set([...row.desc, ...row.party])) {
      const evidence = wanted.get(wordKey(row.direction, word));
      if (!evidence) continue;
      const one = evidence.catchAll.find((held) => held.id === categoryId);
      if (one) one.rows++;
      else evidence.catchAll.push({ id: categoryId, name: categoryName, rows: 1 });
    }
  }
  return { payees, words: Object.fromEntries(wanted) };
}

/** What an import request asks to teach, beside the categories it picked. */
export interface TeachRequest {
  /** A word, by the payee it was taught on: it takes that payee's category, whatever it is now. */
  words: { word: string; payeeKey: string; move: boolean }[];
  /** Payees to ask about next time, by key. */
  asks: string[];
}

const TEACH_MAX = 200;

/** A request's `remember`, or null when it asks nothing that reads. */
export function readTeachRequest(value: unknown): TeachRequest | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const given = value as Record<string, unknown>;
  const key = (raw: unknown): string | null =>
    typeof raw === 'string' && /^(expense|income)\|./.test(raw) && raw.length <= 240 ? raw : null;
  const words: TeachRequest['words'] = [];
  for (const raw of Array.isArray(given.words) ? given.words.slice(0, TEACH_MAX) : []) {
    if (raw === null || typeof raw !== 'object') continue;
    const one = raw as Record<string, unknown>;
    const payeeKey = key(one.payeeKey);
    if (typeof one.word !== 'string' || payeeKey === null) continue;
    words.push({ word: one.word, payeeKey, move: one.move === true });
  }
  const asks = (Array.isArray(given.asks) ? given.asks.slice(0, TEACH_MAX) : []).flatMap(
    (raw) => key(raw) ?? []
  );
  return words.length + asks.length > 0 ? { words, asks } : null;
}

/** An entry the import writes after its rows. */
export interface PlannedTeach {
  match: RememberedMatch;
  pattern: string;
  direction: Direction;
  action: RememberedAction;
  /**
   * A row of the import filed under the entry's category, by index: the category is the one that
   * row is written with, made by the import or not. Null for Ask me.
   */
  categoryOf: number | null;
  /** As the result names it: the word, or the payee as its rows write it. */
  text: string;
}

/** Stored rows under a catch-all that a taught word moves to its category. */
export interface PlannedMove {
  word: string;
  categoryOf: number;
  rows: { id: number; from: number }[];
}

export interface PlannedTeaching {
  entries: PlannedTeach[];
  moves: PlannedMove[];
}

/** One of the import's rows that came without a category, with what it is written under. */
export interface TaughtRow {
  index: number;
  row: FilingRow;
  payeeKey: string;
  /** The category key it files under: `#12`, `=name`; null for none. */
  category: CategoryKey | null;
  /** Whether a category teaches anything: not a catch-all, none, or a held sub-account's. */
  teaches: boolean;
  /** The person picked it alone: the payee's category is theirs. */
  picked: boolean;
  /** Filed with others by one button. */
  accepted: boolean;
}

/**
 * The entries and moves an import's request teaches. `learn` adds a row to the engine's history
 * and `nextTime` asks what the next import would file a row under with these entries: the payee
 * choices are stored only where it would be another category.
 */
export function planTeaching(args: {
  request: TeachRequest | null;
  rows: readonly TaughtRow[];
  read: (row: FilingRow) => ReadRow;
  stored: readonly StoredRemembered[];
  catchAll: readonly CatchAllRow[];
  learn: (row: FilingRow, category: CategoryKey, press: string | null) => void;
  nextTime: (index: number, entries: RememberedIndex) => CategoryKey | null;
}): PlannedTeaching {
  const none: PlannedTeaching = { entries: [], moves: [] };
  const picked = args.rows.filter((one) => one.picked && one.teaches && one.category !== null);
  if (args.request === null && picked.length === 0) return none;
  const byPayee = new Map<string, TaughtRow[]>();
  for (const one of args.rows) {
    const list = byPayee.get(one.payeeKey) ?? [];
    list.push(one);
    byPayee.set(one.payeeKey, list);
  }
  const entries: PlannedTeach[] = [];
  const moves: PlannedMove[] = [];

  // Words: the later of two for one word wins.
  const words = new Map<string, TeachRequest['words'][number]>();
  for (const one of args.request?.words ?? []) {
    words.set(wordKey(directionOf(one.payeeKey), one.word), one);
  }
  const taught: Remembered[] = [];
  for (const { word, payeeKey, move } of words.values()) {
    const rows = byPayee.get(payeeKey);
    const source = rows?.find((one) => one.category !== null && one.teaches);
    if (!source || rememberedPattern('word', word) !== word) continue;
    if (!rows!.some((one) => holds(args.read(one.row), word))) continue;
    const direction = directionOf(payeeKey);
    entries.push({
      match: 'word',
      pattern: word,
      direction,
      action: 'file',
      categoryOf: source.index,
      text: word,
    });
    taught.push({
      id: -1 - taught.length,
      match: 'word',
      pattern: word,
      direction,
      action: 'file',
      category: source.category,
      stopped: false,
    });
    if (!move) continue;
    const moved = args.catchAll.flatMap((held) =>
      held.id !== null && held.row.direction === direction && holds(held.row, word)
        ? [{ id: held.id, from: held.categoryId }]
        : []
    );
    if (moved.length > 0) moves.push({ word, categoryOf: source.index, rows: moved });
  }

  // Ask me: only for a payee of this import.
  const asks = new Set((args.request?.asks ?? []).filter((key) => byPayee.has(key)));
  for (const payeeKey of asks) {
    const first = byPayee.get(payeeKey)![0]!;
    const one = args.read(first.row);
    entries.push({
      match: 'payee',
      pattern: payeeText(one),
      direction: one.direction,
      action: 'ask',
      categoryOf: null,
      text: payeeOf(one),
    });
    taught.push({
      id: -1 - taught.length,
      match: 'payee',
      pattern: payeeText(one),
      direction: one.direction,
      action: 'ask',
      category: null,
      stopped: false,
    });
  }

  // A payee's category, where the next import would say another one. The rows of this import go
  // in as though stored, the oldest first, and the rows moved as one press of the button.
  const candidates = [...byPayee].filter(
    ([key, rows]) =>
      !asks.has(key) &&
      rows.every((one) => one.picked && one.teaches && one.category === rows[0]!.category)
  );
  if (candidates.length > 0) {
    const learnt = args.rows
      .filter((one) => (one.picked || one.accepted) && one.teaches && one.category !== null)
      .sort((a, b) => (a.row.date < b.row.date ? -1 : a.row.date > b.row.date ? 1 : 0));
    for (const one of learnt) args.learn(one.row, one.category!, one.accepted ? 'press' : null);
    for (const move of moves) {
      const category = args.rows.find((one) => one.index === move.categoryOf)!.category!;
      const ids = new Set(move.rows.map(({ id }) => id));
      for (const held of args.catchAll) {
        if (held.id !== null && ids.has(held.id)) args.learn(held.row, category, 'moved');
      }
    }
    const entriesNow = new RememberedIndex([
      ...args.stored.flatMap((row) => readRemembered(row) ?? []),
      ...taught,
    ]);
    for (const [, rows] of candidates) {
      const newest = [...rows].sort((a, b) => (a.row.date < b.row.date ? 1 : -1))[0]!;
      if (args.nextTime(newest.index, entriesNow) === newest.category) continue;
      const one = args.read(newest.row);
      entries.push({
        match: 'payee',
        pattern: payeeText(one),
        direction: one.direction,
        action: 'file',
        categoryOf: newest.index,
        text: payeeOf(one),
      });
    }
  }
  return { entries, moves };
}
