/**
 * What the Remembered tab on Categories lists, and what Add a word shows before it saves. Worked
 * out from the profile's own rows each time, as the import works them out, so both runtimes give
 * the same answer: GET /api/remembered and POST /api/remembered/preview.
 *
 * Three parts:
 * - **Your choices**: the words and payees the person had the app remember, Ask me included.
 * - **Bank rules**: the rule set's keywords that hold on the profile's rows, and every keyword the
 *   person added, as they are saved. They are not rewritten here (shared/bankImport).
 * - **From your rows**: the payees the history files by itself, from the rows the person filed.
 */
import { keywordKey, ruleCategory } from '../bankImport/categoryRules';
import { isOwnKeyword } from '../bankImport/ownKeywords';
import { filedMarkOf } from '../filedBy';
import { compareText } from '../i18n/format';
import { rowReader } from './history';
import { categoryKeyOf, keywordMatcher } from './keywords';
import { AGREEMENT, NEWEST_ROWS } from './policy';
import { foldText } from './words';
import {
  chosenRow,
  payeeOf,
  payeeText,
  readRemembered,
  RememberedIndex,
  rememberedPattern,
  teachesCategory,
} from './remembered';
import type { CategoryRuleSet } from '../bankImport/types';
import type { Direction, ReadRow } from './history';
import type { FilingCategory } from './keywords';
import type { RememberedAction, RememberedMatch, StoredRemembered } from './remembered';

export type RememberedSection = 'choices' | 'rules' | 'rows';

/** A stored entry, as the list reads one: its stop with it. */
export interface StoredRememberedRow extends StoredRemembered {
  profile_id?: unknown;
  stopped_by?: unknown;
  stopped_category_id?: unknown;
  created_at?: unknown;
}

/** One line of the Remembered tab. */
export interface RememberedEntry {
  /** The stored entry; null for a line read from the rules or the rows. */
  id: number | null;
  profile_id: number;
  section: RememberedSection;
  match: RememberedMatch;
  /** As a person reads it: a word in small letters, a payee as its rows write it. */
  text: string;
  /** What it matches by: the stored pattern, or the payee's cleaned text. */
  pattern: string;
  direction: Direction;
  action: RememberedAction;
  category_id: number | null;
  /** The category's name; a bank rule may name one the profile does not have yet. */
  category_name: string | null;
  /** The rows it matches under its category; for Ask me, every row of the payee. */
  rows: number;
  /** For Ask me: how many categories its rows are under. */
  categories: number;
  /** The newest of those rows' dates. */
  last_date: string | null;
  /** A word a contradiction stopped: when, the payee that broke it, and where it went. */
  stopped: {
    at: string;
    payee: string;
    category_id: number | null;
    category_name: string | null;
  } | null;
  /** A bank rule's keyword the person added: their own word. */
  own: boolean;
}

/** A stored transaction as the list reads it. */
export interface ListedTransaction {
  type: unknown;
  date: unknown;
  description: unknown;
  beneficiary?: unknown;
  payor?: unknown;
  amount: unknown;
  category_id?: unknown;
  filed_by?: unknown;
  filed_category_id?: unknown;
  filed_at?: unknown;
}

interface Read {
  row: ReadRow;
  date: string;
  categoryId: number | null;
  /** The person filed it, or accepted it with others: it says what the payee is. */
  evidence: boolean;
}

function readAll(transactions: readonly ListedTransaction[]): Read[] {
  const read = rowReader();
  const all: Read[] = [];
  for (const tx of transactions) {
    const chosen = chosenRow(tx, { id: null, name: '' });
    if (!chosen) continue;
    const categoryId = typeof tx.category_id === 'number' ? tx.category_id : null;
    const mark = filedMarkOf(tx);
    all.push({
      row: read(chosen.row),
      date: chosen.row.date,
      categoryId,
      evidence: categoryId !== null && (mark === null || mark.by === 'accepted'),
    });
  }
  return all;
}

interface Tally {
  rows: number;
  last: string | null;
  categories: Set<number>;
}

const tally = (): Tally => ({ rows: 0, last: null, categories: new Set() });
const count = (into: Tally, one: Read) => {
  into.rows++;
  if (into.last === null || one.date > into.last) into.last = one.date;
  if (one.categoryId !== null) into.categories.add(one.categoryId);
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A payee no row names yet, as `payeeOf` writes small letters: each word with a capital. */
const written = (pattern: string): string =>
  pattern
    .split(' ')
    .map((word) => (word ? word[0]!.toUpperCase() + word.slice(1) : word))
    .join(' ');

/**
 * "From your rows" lists a payee from this many rows on. A ledger of a few thousand rows has
 * thousands of payees seen once or twice; those come up only when Find names them.
 */
export const ROWS_LISTED_FROM = 3;

/** The most lines of "From your rows" a Find answers. */
export const FIND_ROWS_MAX = 40;

/** Whether a line is one Find asks for: its text or its category's name holds the words. */
const finds = (needle: string, line: RememberedEntry): boolean =>
  foldText(`${line.text} ${line.category_name ?? ''}`).includes(needle);

/**
 * The Remembered tab's lines for one profile. With `find`, only the lines whose text or category
 * holds it, "From your rows" with payees of fewer rows too, at most FIND_ROWS_MAX of them.
 */
export function rememberedList(args: {
  profileId: number;
  mappings: readonly StoredRememberedRow[];
  transactions: readonly ListedTransaction[];
  categories: readonly FilingCategory[];
  rules: CategoryRuleSet;
  find?: string;
}): RememberedEntry[] {
  const needle = foldText(args.find ?? '').trim();
  const lines = allLines(args).filter((line) =>
    needle === '' ? line.section !== 'rows' || line.rows >= ROWS_LISTED_FROM : finds(needle, line)
  );
  if (needle === '') return lines;
  let rows = 0;
  return lines.filter((line) => line.section !== 'rows' || rows++ < FIND_ROWS_MAX);
}

function allLines(args: {
  profileId: number;
  mappings: readonly StoredRememberedRow[];
  transactions: readonly ListedTransaction[];
  categories: readonly FilingCategory[];
  rules: CategoryRuleSet;
}): RememberedEntry[] {
  const { profileId, categories } = args;
  const byId = new Map(categories.map((category) => [category.id, category]));
  const nameOf = (id: number | null) => (id === null ? null : (byId.get(id)?.name ?? null));
  const rows = readAll(args.transactions);
  const lines: RememberedEntry[] = [];

  // Your choices.
  const stored = args.mappings.flatMap((row) => {
    const entry = readRemembered(row);
    // An entry whose category is gone went with it; one that does not read is not listed.
    if (!entry || (entry.category !== null && !byId.has(Number(entry.category.slice(1))))) {
      return [];
    }
    return [{ entry, row }];
  });
  const index = new RememberedIndex(stored.map(({ entry }) => entry));
  const tallies = new Map(stored.map(({ entry }) => [entry.id, tally()]));
  const payeeNames = new Map<number, string>();
  for (const one of rows) {
    const payee = index.payeeOf(one.row);
    if (payee) {
      if (payee.action === 'ask' || payee.category === `#${one.categoryId}`) {
        count(tallies.get(payee.id)!, one);
      }
      if (!payeeNames.has(payee.id)) payeeNames.set(payee.id, payeeOf(one.row));
    }
    for (const word of index.wordsIn(one.row)) {
      if (word.category === `#${one.categoryId}`) count(tallies.get(word.id)!, one);
    }
  }
  for (const { entry, row } of stored) {
    const counted = tallies.get(entry.id)!;
    const categoryId = entry.category === null ? null : Number(entry.category.slice(1));
    const stoppedCategory =
      typeof row.stopped_category_id === 'number' ? row.stopped_category_id : null;
    lines.push({
      id: entry.id,
      profile_id: profileId,
      section: 'choices',
      match: entry.match,
      text:
        entry.match === 'payee'
          ? (payeeNames.get(entry.id) ?? written(entry.pattern))
          : entry.pattern,
      pattern: entry.pattern,
      direction: entry.direction,
      action: entry.action,
      category_id: categoryId,
      category_name: nameOf(categoryId),
      rows: counted.rows,
      categories: counted.categories.size,
      last_date: counted.last,
      stopped: entry.stopped
        ? {
            at: text(row.stopped_at),
            payee: text(row.stopped_by),
            category_id: stoppedCategory,
            category_name: nameOf(stoppedCategory),
          }
        : null,
      own: false,
    });
  }

  // Bank rules: each keyword that holds on the profile's rows, and every one the person added.
  const match = keywordMatcher(args.rules, categories);
  const names = categories.map((category) => category.name);
  const keywords = new Map<
    string,
    { keyword: string; name: string; direction: Direction } & Tally
  >();
  const keyOf = (direction: Direction, keyword: string) => `${direction}|${keywordKey(keyword)}`;
  for (const one of rows) {
    const found = match(one.row);
    if (!found || !found.keyword) continue;
    const key = keyOf(one.row.direction, found.keyword);
    let line = keywords.get(key);
    if (!line) {
      const direction = one.row.direction;
      line = { keyword: found.keyword, name: found.name, direction, ...tally() };
      keywords.set(key, line);
    }
    const category = categoryKeyOf(categories, found.name, one.row.direction);
    if (category === `#${one.categoryId}`) count(line, one);
  }
  for (const rule of args.rules) {
    for (const keyword of rule.keywords) {
      if (!isOwnKeyword(keyword) || keywords.has(keyOf('expense', keyword))) continue;
      if (keywords.has(keyOf('income', keyword))) continue;
      keywords.set(keyOf('expense', keyword), {
        keyword,
        name: ruleCategory(rule, names),
        direction: 'expense',
        ...tally(),
      });
    }
  }
  for (const line of keywords.values()) {
    const own = isOwnKeyword(line.keyword);
    if (line.rows === 0 && !own) continue;
    const key = categoryKeyOf(categories, line.name, line.direction);
    const categoryId = key.startsWith('#') ? Number(key.slice(1)) : null;
    lines.push({
      id: null,
      profile_id: profileId,
      section: 'rules',
      match: 'word',
      text: line.keyword.replace(/^\[|\]$/g, ''),
      pattern: keywordKey(line.keyword),
      direction: line.direction,
      action: 'file',
      category_id: categoryId,
      category_name: categoryId === null ? line.name : nameOf(categoryId),
      rows: line.rows,
      categories: line.categories.size,
      last_date: line.last,
      stopped: null,
      own,
    });
  }

  // From your rows: a payee the history files, its newest rows agreeing on one category.
  const payees = new Map<string, Read[]>();
  for (const one of rows) {
    if (!one.evidence || one.row.lead.length === 0 || index.payeeOf(one.row)) continue;
    const name = nameOf(one.categoryId);
    if (name === null || !teachesCategory(name)) continue;
    const key = `${one.row.direction}|${payeeText(one.row)}`;
    const list = payees.get(key) ?? [];
    list.push(one);
    payees.set(key, list);
  }
  for (const list of payees.values()) {
    const newest = [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const read = newest.slice(0, NEWEST_ROWS);
    const by = new Map<number, number>();
    for (const one of read) by.set(one.categoryId!, (by.get(one.categoryId!) ?? 0) + 1);
    const [categoryId, agreeing] = [...by].sort((a, b) => b[1] - a[1])[0]!;
    if (agreeing < read.length * AGREEMENT) continue;
    const counted = tally();
    for (const one of list) if (one.categoryId === categoryId) count(counted, one);
    const first = newest[0]!;
    lines.push({
      id: null,
      profile_id: profileId,
      section: 'rows',
      match: 'payee',
      text: payeeOf(first.row),
      pattern: payeeText(first.row),
      direction: first.row.direction,
      action: 'file',
      category_id: categoryId,
      category_name: nameOf(categoryId),
      rows: counted.rows,
      categories: 1,
      last_date: counted.last,
      stopped: null,
      own: false,
    });
  }

  const order: Record<RememberedSection, number> = { choices: 0, rules: 1, rows: 2 };
  return lines.sort(
    (a, b) =>
      order[a.section] - order[b.section] ||
      (a.section === 'choices' ? Number(a.match === 'payee') - Number(b.match === 'payee') : 0) ||
      (a.section === 'choices' ? 0 : b.rows - a.rows) ||
      compareText(a.text, b.text)
  );
}

/** What a word would match, before it is saved: the rows under its category and elsewhere. */
export interface WordPreview {
  pattern: string;
  direction: Direction;
  /** Rows that hold it, under the chosen category. */
  under: number;
  /** Rows that hold it under other categories, the most first. */
  elsewhere: { category_id: number; category_name: string; rows: number }[];
  /** Rows that hold it and have no category. */
  without: number;
  /** The newest of the rows elsewhere, for the person to see what they are. */
  examples: { date: string; payee: string; category_id: number; category_name: string }[];
  /** The newest date of any row that holds it. */
  last_date: string | null;
  /** The same word already remembered in this direction: saving it again changes that one. */
  taken: { id: number; category_id: number | null } | null;
}

export const PREVIEW_EXAMPLES = 5;

export function wordPreview(args: {
  pattern: string;
  direction: Direction;
  categoryId: number | null;
  mappings: readonly StoredRememberedRow[];
  transactions: readonly ListedTransaction[];
  categories: readonly FilingCategory[];
}): WordPreview {
  const { pattern, direction, categoryId } = args;
  const byId = new Map(args.categories.map((category) => [category.id, category]));
  const probe = new RememberedIndex([
    { id: 0, match: 'word', pattern, direction, action: 'file', category: null, stopped: false },
  ]);
  let under = 0;
  let without = 0;
  let last: string | null = null;
  const elsewhere = new Map<number, number>();
  const examples: WordPreview['examples'] = [];
  const held = readAll(args.transactions)
    .filter((one) => probe.wordsIn(one.row).length > 0)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  for (const one of held) {
    if (last === null) last = one.date;
    if (one.categoryId === null || !byId.has(one.categoryId)) without++;
    else if (one.categoryId === categoryId) under++;
    else {
      elsewhere.set(one.categoryId, (elsewhere.get(one.categoryId) ?? 0) + 1);
      if (examples.length < PREVIEW_EXAMPLES) {
        examples.push({
          date: one.date,
          payee: payeeOf(one.row),
          category_id: one.categoryId,
          category_name: byId.get(one.categoryId)!.name,
        });
      }
    }
  }
  const same = args.mappings
    .flatMap((row) => readRemembered(row) ?? [])
    .find(
      (entry) =>
        entry.match === 'word' && entry.direction === direction && entry.pattern === pattern
    );
  return {
    pattern,
    direction,
    under,
    elsewhere: [...elsewhere]
      .sort((a, b) => b[1] - a[1])
      .map(([id, rows]) => ({ category_id: id, category_name: byId.get(id)!.name, rows })),
    without,
    examples,
    last_date: last,
    taken: same
      ? { id: same.id, category_id: same.category === null ? null : Number(same.category.slice(1)) }
      : null,
  };
}

/** The payee a cleared stop keeps as the person's own choice (`breakerChoice`). */
export interface BreakerChoice {
  pattern: string;
  direction: Direction;
  category_id: number;
  /** As the stop named it, for the message: "Using “konoba” again, except Konoba Rent". */
  text: string;
}

/**
 * When a word's stop is cleared (Use again, the word saved again, another category), the payee that
 * broke it stays where the person put it: a payee choice under the category its newest rows the
 * person filed have now. None when those rows are under the word's category by now, or gone, or
 * when the payee is remembered already. Without it the word would overrule that payee again at the
 * next import, the person would correct it, the word would stop, and so on.
 */
export function breakerChoice(args: {
  /** The word's direction, and its category once the stop is cleared. */
  direction: Direction;
  categoryId: number | null;
  /** The stored stop's payee. */
  stoppedBy: unknown;
  mappings: readonly StoredRemembered[];
  transactions: readonly ListedTransaction[];
  categories: readonly FilingCategory[];
}): BreakerChoice | null {
  const { direction, categoryId } = args;
  const written = typeof args.stoppedBy === 'string' ? args.stoppedBy.trim() : '';
  const pattern = written === '' ? null : rememberedPattern('payee', written);
  if (pattern === null) return null;
  const taken = args.mappings
    .flatMap((row) => readRemembered(row) ?? [])
    .some(
      (entry) =>
        entry.match === 'payee' && entry.direction === direction && entry.pattern === pattern
    );
  if (taken) return null;
  const byId = new Map(args.categories.map((category) => [category.id, category]));
  let newest: Read | null = null;
  for (const one of readAll(args.transactions)) {
    if (!one.evidence || one.row.direction !== direction || payeeText(one.row) !== pattern)
      continue;
    const category = byId.get(one.categoryId!);
    if (!category || !teachesCategory(category.name)) continue;
    if (newest === null || one.date >= newest.date) newest = one;
  }
  if (newest === null || newest.categoryId === categoryId) return null;
  return { pattern, direction, category_id: newest.categoryId!, text: written };
}
