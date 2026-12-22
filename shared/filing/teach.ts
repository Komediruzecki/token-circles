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
 * - **Always** and **Ask me** on a payee whose earlier rows are under another category than the
 *   one it has now: it goes to that category next time, or its rows stay open.
 * - **The exceptions of a word** taught in this import (`payeeEntries`): each payee of the import
 *   that holds the word and is written under another category is stored under that one, since the
 *   word would take it next time. One the person took back from the word and left open, or under
 *   their "Other", is Ask me.
 *
 * Nothing else is stored: a pick alone, however the next import would answer, teaches only by the
 * row it files. A word and Always go to the one category all of the payee's rows have now: under
 * none, under a catch-all, or with its rows under two, a payee teaches neither, and the review
 * offers neither. A payee remembered itself is that payee's: no taught word files it or moves its
 * rows.
 *
 * The counts come from the rows planFiling reads anyway: the person's rows (the app's untouched
 * filings never count) and the sheet's own categories. Rows under a catch-all or none count for
 * nothing either way.
 */
import {
  payeeOf,
  payeeText,
  rememberedPattern,
  RememberedIndex,
  wordThatFiles,
} from './remembered';
import type { CategoryKey, Direction, FilingRow, ReadRow } from './history';
import type { Remembered, RememberedAction, RememberedMatch } from './remembered';

/** "Every “konoba”" needs this many earlier rows under the category... */
export const WORD_ROWS = 5;
/** ...in this many different texts: one shop seen often is a payee, not a word. */
export const WORD_TEXTS = 3;
/** The panel lists this many words of a payee's text at most. */
export const LISTED_WORDS = 5;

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
  /**
   * Stored rows under the person's catch-all categories that hold it: what can be moved. A payee
   * remembered itself keeps its rows. `payees` counts those of this preview's payees, which an
   * entry from this import keeps too.
   */
  catchAll: { id: number; name: string; rows: number; payees: Record<string, number> }[];
  /** Remembered already in this direction: not offered again. */
  remembered: boolean;
}

/** One payee of the review: the words of its text, what it holds, and its earlier rows. */
export interface PayeeWords {
  /** The words of its text that a word can be remembered by. */
  words: string[];
  /**
   * Of the words this preview's payees offer, those every row of this one holds on its description
   * or its payee column: the words a word taught here files it by, as the engine reads a row.
   */
  holds: string[];
  /** Its earlier rows, by category. */
  under: Record<CategoryKey, number>;
  /** Remembered itself, and as what: no word taught here files it. */
  own: RememberedAction | null;
}

/** What the review needs to offer words: each payee's words, and each word's rows. */
export interface TeachFacts {
  /** By payee key (`expense|konoba zorblatt`). */
  payees: Record<string, PayeeWords>;
  /** By `wordKey`. */
  words: Record<string, WordEvidence>;
  /** The profile's categories whose rows say nothing: a catch-all, None and their like. */
  silent: CategoryKey[];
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

/**
 * The words of a payee's text the panel lists for `category`: those with the most earlier rows under
 * it first, none with more rows elsewhere than under it, none remembered already, LISTED_WORDS at most.
 */
export function listedWords(
  facts: TeachFacts | undefined,
  payeeKey: string,
  category: CategoryKey | null
): string[] {
  const payee = facts?.payees[payeeKey];
  if (!facts || !payee) return [];
  const direction = directionOf(payeeKey);
  return payee.words
    .flatMap((word, at) => {
      const evidence = facts.words[wordKey(direction, word)];
      if (evidence?.remembered) return [];
      const count = wordCounts(evidence, category);
      return count.elsewhere > count.under ? [] : [{ word, at, under: count.under }];
    })
    .sort((a, b) => b.under - a.under || a.at - b.at)
    .slice(0, LISTED_WORDS)
    .map(({ word }) => word);
}

/** Whether some earlier row of the payee is under another category than `category`. */
export function earlierElsewhere(
  facts: TeachFacts | undefined,
  payeeKey: string,
  category: CategoryKey | null
): boolean {
  return Object.keys(facts?.payees[payeeKey]?.under ?? {}).some((key) => key !== category);
}

/**
 * The one other category every earlier row of the payee is under, when it has one: "Always Health"
 * beside "20 rows under Sport". Null for a payee whose rows are under several, or under `category`.
 */
export function changedFrom(
  facts: TeachFacts | undefined,
  payeeKey: string,
  category: CategoryKey | null
): { category: CategoryKey; rows: number } | null {
  const under = Object.entries(facts?.payees[payeeKey]?.under ?? {});
  if (category === null || under.length !== 1) return null;
  const [was, rows] = under[0]!;
  return was === category ? null : { category: was as CategoryKey, rows };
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

const payeeKeyOf = (row: ReadRow): string => `${row.direction}|${payeeText(row)}`;

/** The review's facts for the payees of a preview, from the rows the import reads anyway. */
export function teachFacts(args: {
  /** Every row of the review, each with its payee's key. */
  open: readonly { payeeKey: string; row: ReadRow }[];
  evidence: readonly { row: ReadRow; category: CategoryKey }[];
  catchAll: readonly CatchAllRow[];
  remembered: readonly Remembered[];
  silent: readonly CategoryKey[];
}): TeachFacts {
  const index = new RememberedIndex(args.remembered);
  const payees: Record<string, PayeeWords> = {};
  const rowsOf = new Map<string, ReadRow[]>();
  const wanted = new Map<string, WordEvidence>();
  const texts = new Map<string, Map<CategoryKey, Set<string>>>();
  for (const { payeeKey, row } of args.open) {
    const rows = rowsOf.get(payeeKey);
    if (rows) {
      rows.push(row);
      continue;
    }
    rowsOf.set(payeeKey, [row]);
    const words = wordsOf(row);
    payees[payeeKey] = { words, holds: [], under: {}, own: index.payeeOf(row)?.action ?? null };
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
  const silent = [...args.silent];
  if (wanted.size > 0) {
    for (const [payeeKey, rows] of rowsOf) {
      const direction = directionOf(payeeKey);
      let held: string[] | null = null;
      for (const row of rows) {
        const here = new Set<string>();
        for (const side of [row.desc, row.party]) {
          for (const word of side) if (wanted.has(wordKey(direction, word))) here.add(word);
        }
        held = held === null ? [...here] : held.filter((word) => here.has(word));
        if (held.length === 0) break;
      }
      payees[payeeKey]!.holds = held ?? [];
    }
    for (const entry of args.remembered) {
      if (entry.match !== 'word') continue;
      const found = wanted.get(wordKey(entry.direction, entry.pattern));
      if (found) found.remembered = true;
    }
  }
  for (const { row, category } of args.evidence) {
    const text = payeeText(row);
    const payee = payees[`${row.direction}|${text}`];
    if (payee) payee.under[category] = (payee.under[category] ?? 0) + 1;
    if (wanted.size === 0) continue;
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
  if (wanted.size === 0) return { payees, words: {}, silent };
  for (const { row, categoryId, categoryName } of args.catchAll) {
    // A payee remembered itself is that payee's: no word moves its rows.
    if (index.payeeOf(row)) continue;
    const payeeKey = payeeKeyOf(row);
    const ours = payees[payeeKey] !== undefined;
    for (const word of new Set([...row.desc, ...row.party])) {
      const evidence = wanted.get(wordKey(row.direction, word));
      if (!evidence) continue;
      let one = evidence.catchAll.find((held) => held.id === categoryId);
      if (!one) {
        one = { id: categoryId, name: categoryName, rows: 0, payees: {} };
        evidence.catchAll.push(one);
      }
      one.rows++;
      if (ours) one.payees[payeeKey] = (one.payees[payeeKey] ?? 0) + 1;
    }
  }
  return { payees, words: Object.fromEntries(wanted), silent };
}

/** What a payee is stored as by this import: a category to go to, or Ask me. */
export type PayeeEntry = { action: 'file'; category: CategoryKey } | { action: 'ask' };

/** One payee of an import, as its rows are written. */
export interface WrittenPayee {
  payeeKey: string;
  /** The words taught here that every row of it holds. */
  holds: readonly string[];
  /**
   * Its rows' category: null when all are left open (none, or a catch-all), `several` when they
   * are not all under one.
   */
  category: CategoryKey | null | 'several';
  /** Remembered itself already. */
  own: boolean;
}

/**
 * The payees an import stores, the same in the review and in the plan: Always and Ask me where the
 * person pressed them; else, for a payee that a word taught here would take next time and that is
 * written under another category, that category; and Ask me for one the person took back from the
 * word and left open, or under a catch-all. A payee remembered itself, one whose rows are under
 * several categories, and one left open that nobody took back get nothing.
 */
export function payeeEntries(args: {
  payees: Iterable<WrittenPayee>;
  words: readonly { word: string; direction: Direction; category: CategoryKey }[];
  always: ReadonlySet<string>;
  asks: ReadonlySet<string>;
  takenBack: ReadonlySet<string>;
}): Map<string, PayeeEntry> {
  const entries = new Map<string, PayeeEntry>();
  for (const { payeeKey, holds: held, category, own } of args.payees) {
    if (args.asks.has(payeeKey)) {
      entries.set(payeeKey, { action: 'ask' });
      continue;
    }
    if (args.always.has(payeeKey)) {
      if (category !== null && category !== 'several') {
        entries.set(payeeKey, { action: 'file', category });
      }
      continue;
    }
    if (own || held.length === 0) continue;
    const direction = directionOf(payeeKey);
    const word = wordThatFiles(
      args.words.flatMap((one) =>
        one.direction === direction && held.includes(one.word)
          ? [{ pattern: one.word, category: one.category }]
          : []
      )
    );
    if (word === null || category === 'several' || category === word.category) continue;
    if (category !== null) entries.set(payeeKey, { action: 'file', category });
    else if (args.takenBack.has(payeeKey)) entries.set(payeeKey, { action: 'ask' });
  }
  return entries;
}

/** What an import request asks to teach, beside the categories it picked. */
export interface TeachRequest {
  /** A word, by the payee it was taught on: it takes that payee's category, whatever it is now. */
  words: { word: string; payeeKey: string; move: boolean }[];
  /** Payees to go to the category they have now, by key. */
  always: string[];
  /** Payees to ask about next time, by key. */
  asks: string[];
  /** Payees the person took back from a word taught here, left open or under a catch-all: Ask me. */
  takenBack: string[];
}

/** The most words, and payees of each kind, a request reads: each is a press on the review. */
const TEACH_MAX = 1_000;
/** The longest payee key a request reads: far past any bank's text, so none is dropped. */
export const PAYEE_KEY_MAX = 4_000;

/** A request's `remember`, or null when it asks nothing that reads. */
export function readTeachRequest(value: unknown): TeachRequest | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const given = value as Record<string, unknown>;
  const key = (raw: unknown): string | null =>
    typeof raw === 'string' && /^(expense|income)\|./.test(raw) && raw.length <= PAYEE_KEY_MAX
      ? raw
      : null;
  const keys = (raw: unknown): string[] =>
    (Array.isArray(raw) ? raw.slice(0, TEACH_MAX) : []).flatMap((one) => key(one) ?? []);
  const words: TeachRequest['words'] = [];
  for (const raw of Array.isArray(given.words) ? given.words.slice(0, TEACH_MAX) : []) {
    if (raw === null || typeof raw !== 'object') continue;
    const one = raw as Record<string, unknown>;
    const payeeKey = key(one.payeeKey);
    if (typeof one.word !== 'string' || payeeKey === null) continue;
    words.push({ word: one.word, payeeKey, move: one.move === true });
  }
  const request = {
    words,
    always: keys(given.always),
    asks: keys(given.asks),
    takenBack: keys(given.takenBack),
  };
  return words.length + request.always.length + request.asks.length > 0 ? request : null;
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
}

/**
 * The entries and moves an import's request teaches: the words, the payees `payeeEntries` gives,
 * and the rows under the catch-all a word moves, never those of a payee with an entry of its own.
 * No request: nothing, whatever was picked.
 */
export function planTeaching(args: {
  request: TeachRequest | null;
  rows: readonly TaughtRow[];
  read: (row: FilingRow) => ReadRow;
  /** The profile's words and payees (remembered.ts). */
  remembered: readonly Remembered[];
  catchAll: readonly CatchAllRow[];
}): PlannedTeaching {
  const request = args.request;
  if (request === null) return { entries: [], moves: [] };
  const byPayee = new Map<string, TaughtRow[]>();
  for (const one of args.rows) {
    const list = byPayee.get(one.payeeKey) ?? [];
    list.push(one);
    byPayee.set(one.payeeKey, list);
  }
  const entries: PlannedTeach[] = [];
  const moves: PlannedMove[] = [];
  const written = new Map(
    [...byPayee].map(([payeeKey, rows]) => {
      const categories = new Set(rows.map((one) => (one.teaches ? one.category : null)));
      const category = categories.size === 1 ? [...categories][0]! : ('several' as const);
      return [payeeKey, { rows, read: rows.map((one) => args.read(one.row)), category }];
    })
  );

  // Words: the later of two for one word wins.
  const words = new Map<string, TeachRequest['words'][number]>();
  for (const one of request.words) words.set(wordKey(directionOf(one.payeeKey), one.word), one);
  const taught: {
    word: string;
    direction: Direction;
    category: CategoryKey;
    categoryOf: number;
    move: boolean;
  }[] = [];
  for (const { word, payeeKey, move } of words.values()) {
    const source = written.get(payeeKey);
    if (!source || source.category === null || source.category === 'several') continue;
    if (rememberedPattern('word', word) !== word) continue;
    if (!source.read.some((row) => holds(row, word))) continue;
    const direction = directionOf(payeeKey);
    const categoryOf = source.rows[0]!.index;
    entries.push({
      match: 'word',
      pattern: word,
      direction,
      action: 'file',
      categoryOf,
      text: word,
    });
    taught.push({ word, direction, category: source.category, categoryOf, move });
  }

  // Payees: Always, Ask me and the words' exceptions.
  const index = new RememberedIndex(args.remembered);
  const payees = payeeEntries({
    payees: [...written].map(([payeeKey, { read, category }]) => ({
      payeeKey,
      holds: taught.flatMap((one) =>
        one.direction === directionOf(payeeKey) && read.every((row) => holds(row, one.word))
          ? [one.word]
          : []
      ),
      category,
      own: index.payeeOf(read[0]!) !== null,
    })),
    words: taught,
    always: new Set(request.always),
    asks: new Set(request.asks),
    takenBack: new Set(request.takenBack),
  });
  for (const [payeeKey, entry] of payees) {
    const { rows, read } = written.get(payeeKey)!;
    const one = read[0]!;
    entries.push({
      match: 'payee',
      pattern: payeeText(one),
      direction: one.direction,
      action: entry.action,
      // All its rows have the one category, or it would have no entry to go to.
      categoryOf: entry.action === 'ask' ? null : rows[0]!.index,
      text: payeeOf(one),
    });
  }

  // Rows moved from the catch-all: never those of a payee with an entry of its own.
  for (const one of taught) {
    if (!one.move) continue;
    const moved = args.catchAll.flatMap((held) =>
      held.id !== null &&
      held.row.direction === one.direction &&
      holds(held.row, one.word) &&
      !index.payeeOf(held.row) &&
      !payees.has(payeeKeyOf(held.row))
        ? [{ id: held.id, from: held.categoryId }]
        : []
    );
    if (moved.length > 0) moves.push({ word: one.word, categoryOf: one.categoryOf, rows: moved });
  }
  return { entries, moves };
}
