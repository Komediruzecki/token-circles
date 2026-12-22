/**
 * The words and payees the person had the app remember (category_mappings, migration 0073), and
 * what they say about a row. Both runtimes store them alike and read them through here.
 *
 * - A **payee** ("goes to") files every row whose cleaned text is the payee's, in its direction.
 *   "Ask me" on a payee leaves its rows open, whatever else is sure.
 * - A **word** files a row whose text holds it as whole words (`readName`), never part of one,
 *   and only in its own direction: money out or money in.
 * - A payee is the narrower of the two, so it wins over a word. Both come before the history.
 *
 * A word stops filing at its first contradiction: a row that holds it, whose category the person
 * chose and is another one, written after the word was remembered or last used again. That is
 * recorded when the row is written (`stopsOf`) and stored with the word, so it reads the same in
 * both runtimes, after a restore and on every device. The app's own filings never count, for or
 * against.
 */
import { sourceCounterparty } from '../transactionSources';
import { isCatchAllName, saysNoCategory } from './catchAll';
import { readName, foldText } from './words';
import type { CategoryKey, Direction, FilingRow, ReadRow } from './history';

/** How an entry matches a row. `joined` entries are the Auto-categorize dialog's (autoCategorize.ts). */
export const REMEMBERED_MATCHES = ['word', 'payee'] as const;
export type RememberedMatch = (typeof REMEMBERED_MATCHES)[number];

/** `file`: rows go under the category. `ask`: a payee's rows stay open. */
export type RememberedAction = 'file' | 'ask';

export interface Remembered {
  id: number;
  match: RememberedMatch;
  /** A word's words, or a payee's cleaned text, as `rememberedPattern` gives them. */
  pattern: string;
  direction: Direction;
  action: RememberedAction;
  /** `#12`; null for Ask me. */
  category: CategoryKey | null;
  /** A word that a contradiction stopped files nothing until Use again. */
  stopped: boolean;
}

/** A category_mappings row as either runtime stores it. */
export interface StoredRemembered {
  id?: unknown;
  match?: unknown;
  pattern?: unknown;
  direction?: unknown;
  action?: unknown;
  category_id?: unknown;
  stopped_at?: unknown;
}

const readDirection = (value: unknown): Direction | null =>
  value === 'expense' || value === 'income' ? value : null;

/** A stored word or payee, or null for anything else: a joined mapping, a row that does not read. */
export function readRemembered(row: StoredRemembered): Remembered | null {
  const match = REMEMBERED_MATCHES.find((one) => one === row.match);
  const direction = readDirection(row.direction);
  if (!match || !direction || typeof row.id !== 'number') return null;
  if (typeof row.pattern !== 'string' || row.pattern.trim() === '') return null;
  const action: RememberedAction = row.action === 'ask' && match === 'payee' ? 'ask' : 'file';
  const categoryId = typeof row.category_id === 'number' ? row.category_id : null;
  if (action === 'file' && categoryId === null) return null;
  return {
    id: row.id,
    match,
    pattern: row.pattern,
    direction,
    action,
    category: action === 'ask' ? null : `#${categoryId}`,
    stopped: match === 'word' && typeof row.stopped_at === 'string' && row.stopped_at !== '',
  };
}

/** "KONOBA MORE 0042 ZAGREB" as "Konoba More": the text's own words, out of a bank's capitals. */
export function payeeOf(row: ReadRow): string {
  const text = row.lead === row.desc ? row.description : row.counterparty;
  if (row.lead.length === 0) return text.trim();
  const left = text.split(/[^\p{L}\p{N}&+'’]+/u);
  const written = row.lead.map((word) => {
    const at = left.findIndex((part) => foldText(part).replace(/[&+'’]/g, '') === word);
    return at < 0 ? word : left.splice(at, 1)[0]!;
  });
  return written
    .map((word) =>
      // Three letters or fewer in capitals are as often a name (DM, INA) as a word.
      word.length > 3 && word === word.toUpperCase()
        ? word[0]! + word.slice(1).toLowerCase()
        : word === word.toLowerCase()
          ? word[0]!.toUpperCase() + word.slice(1)
          : word
    )
    .join(' ');
}

/** Whether a stored category_mappings row has to name a category: all but Ask me do. */
export function mappingNeedsCategory(row: { match?: unknown; action?: unknown }): boolean {
  return !(row.match === 'payee' && row.action === 'ask');
}

/** A payee's cleaned text: its words, or the whole text folded when it has none. */
export function payeeText(row: Pick<ReadRow, 'lead' | 'description'>): string {
  return row.lead.join(' ') || foldText(row.description).trim();
}

/**
 * The pattern an entry is stored and matched by, or null when the text gives none. A word has to
 * name someone: "card" or "payment" stand in no row's words, so they would match nothing.
 */
export function rememberedPattern(match: RememberedMatch, text: string): string | null {
  const read = readName(text);
  if (match === 'word') return read.named && read.words.length > 0 ? read.words.join(' ') : null;
  const pattern = read.words.join(' ') || foldText(text).trim();
  return pattern === '' ? null : pattern;
}

/** Whether `words` stand in `side`, one after another, each a whole word. */
function standsIn(side: readonly string[], words: readonly string[]): boolean {
  for (let at = 0; at + words.length <= side.length; at++) {
    if (words.every((word, i) => side[at + i] === word)) return true;
  }
  return false;
}

/**
 * Of the words a row holds, the one that files it: the longest. Two of one length that name
 * different categories file nothing: the row is left to the person. The import's review picks the
 * words it has just taught by this too (shared/filing/teach.ts), so the two never disagree.
 */
export function wordThatFiles<T extends { pattern: string; category: CategoryKey | null }>(
  held: readonly T[]
): T | null {
  const size = (entry: T) => entry.pattern.split(' ').length;
  let first: T | null = null;
  for (const entry of held) if (first === null || size(entry) > size(first)) first = entry;
  const found = first;
  if (found === null) return null;
  const most = size(found);
  return held.every((entry) => size(entry) !== most || entry.category === found.category)
    ? found
    : null;
}

/** What the remembered entries say about one row. */
export interface RememberedAnswer {
  payee: Remembered | null;
  word: Remembered | null;
}

/** The entries of one profile, looked up by payee and by word. */
export class RememberedIndex {
  private readonly payees = new Map<string, Remembered>();
  /** Words by their first word, the longest first. */
  private readonly words = new Map<string, { entry: Remembered; words: string[] }[]>();

  constructor(entries: readonly Remembered[]) {
    for (const entry of entries) {
      if (entry.match === 'payee') {
        this.payees.set(`${entry.direction}|${entry.pattern}`, entry);
        continue;
      }
      const words = entry.pattern.split(' ');
      const list = this.words.get(words[0]!) ?? [];
      list.push({ entry, words });
      list.sort((a, b) => b.words.length - a.words.length);
      this.words.set(words[0]!, list);
    }
  }

  get size(): number {
    return this.payees.size + this.words.size;
  }

  payeeOf(row: ReadRow): Remembered | null {
    return this.payees.get(`${row.direction}|${payeeText(row)}`) ?? null;
  }

  /** Every word the row holds in its direction, stopped ones included, the longest first. */
  wordsIn(row: ReadRow): Remembered[] {
    const found: { entry: Remembered; size: number }[] = [];
    const seen = new Set<number>();
    for (const side of [row.desc, row.party]) {
      for (const first of new Set(side)) {
        for (const { entry, words } of this.words.get(first) ?? []) {
          if (entry.direction !== row.direction || seen.has(entry.id)) continue;
          if (!standsIn(side, words)) continue;
          seen.add(entry.id);
          found.push({ entry, size: words.length });
        }
      }
    }
    return found.sort((a, b) => b.size - a.size).map(({ entry }) => entry);
  }

  /** The word that files the row, of those it holds that still file (`wordThatFiles`). */
  wordOf(row: ReadRow): Remembered | null {
    return wordThatFiles(this.wordsIn(row).filter((entry) => !entry.stopped));
  }

  answer(row: ReadRow): RememberedAnswer | null {
    if (this.size === 0) return null;
    const payee = this.payeeOf(row);
    const word = payee ? null : this.wordOf(row);
    return payee || word ? { payee, word } : null;
  }
}

/** A row whose category the person has just chosen: by hand, on a preview, or in their sheet. */
export interface ChosenRow {
  row: FilingRow;
  /** Its category now. */
  category: { id: number | null; name: string };
}

/** A transaction as either runtime writes it, as `stopsOf` reads it; null for a transfer. */
export function chosenRow(
  tx: {
    type: unknown;
    date: unknown;
    description: unknown;
    beneficiary?: unknown;
    payor?: unknown;
    amount: unknown;
  },
  category: { id: number | null; name: string }
): ChosenRow | null {
  if (tx.type !== 'expense' && tx.type !== 'income') return null;
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  return {
    row: {
      date: text(tx.date).slice(0, 10),
      direction: tx.type,
      description: text(tx.description),
      counterparty: sourceCounterparty(tx.type, tx.beneficiary, tx.payor),
      amount: Number(tx.amount) || 0,
    },
    category,
  };
}

/** A word that a row contradicts: the first row, and where the person put it. */
export interface RememberedStop {
  id: number;
  payee: string;
  categoryId: number | null;
}

/** Whether a category's rows say what the row is: Other, None and their like say nothing. */
export function teachesCategory(name: string): boolean {
  return !isCatchAllName(name) && !saysNoCategory(name);
}

/**
 * The words that `rows` contradict, each with its first such row. A row contradicts a live word it
 * holds in its direction when the person put it under another category that says something: a row
 * moved to Other or left without one says nothing against it. A row whose payee is remembered
 * itself is that payee's, so it says nothing about a word.
 */
export function stopsOf(
  stored: readonly StoredRemembered[],
  rows: readonly ChosenRow[],
  read: (row: FilingRow) => ReadRow
): RememberedStop[] {
  const entries = stored.flatMap((row) => readRemembered(row) ?? []);
  if (!entries.some((entry) => entry.match === 'word' && !entry.stopped)) return [];
  const index = new RememberedIndex(entries);
  const stops = new Map<number, RememberedStop>();
  for (const { row, category } of rows) {
    if (!teachesCategory(category.name)) continue;
    const one = read(row);
    const payee = payeeOf(one);
    if (index.payeeOf(one)) continue;
    for (const word of index.wordsIn(one)) {
      if (word.stopped || stops.has(word.id)) continue;
      if (category.id !== null && word.category === `#${category.id}`) continue;
      stops.set(word.id, { id: word.id, payee, categoryId: category.id });
    }
  }
  return [...stops.values()];
}

/**
 * What a backup's categoryMappings say that the table would refuse partway through a restore
 * (migration 0073): an unknown match, action or direction, a word or payee with no direction, Ask
 * me on anything but a payee, or one word or payee twice in one direction for one profile. Null when
 * every entry restores. A file from before 0073 has none of the new fields: every row is joined.
 */
export function mappingsBackupProblem(rows: readonly Record<string, unknown>[]): string | null {
  const seen = new Set<string>();
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!;
    const at = `categoryMappings[${index}]`;
    const blank = (value: unknown) => value === undefined || value === null;
    if (!blank(row.match) && !['joined', 'word', 'payee'].includes(row.match as string)) {
      return `${at}.match must be joined, word or payee`;
    }
    if (!blank(row.action) && row.action !== 'file' && row.action !== 'ask') {
      return `${at}.action must be file or ask`;
    }
    if (!blank(row.direction) && row.direction !== 'expense' && row.direction !== 'income') {
      return `${at}.direction must be expense or income`;
    }
    if (row.action === 'ask' && row.match !== 'payee') return `${at}: Ask me is a payee's alone`;
    if (row.match !== 'word' && row.match !== 'payee') continue;
    if (blank(row.direction)) return `${at}.direction is required for a ${row.match as string}`;
    const key = JSON.stringify([row.profile_id, row.match, row.direction, row.pattern]);
    if (seen.has(key)) {
      return `${at} names the ${row.match as string} "${String(row.pattern)}" twice`;
    }
    seen.add(key);
  }
  return null;
}
