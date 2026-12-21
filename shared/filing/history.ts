/**
 * What the person's own rows say about a new one. Worked out from the ledger at each import and
 * stored nowhere, so it is never out of date and needs no backup.
 *
 * Only rows the person filed are read (fileRows.ts): never one the app filed and nobody touched,
 * which would let a guess confirm itself.
 */
import { AGREEMENT, LEVELS, NEWEST_ROWS, ROWS_NEEDED, USUAL_PAYEES } from './policy';
import { nameReader } from './words';
import type { Level } from './policy';
import type { ReadName } from './words';

export type Direction = 'expense' | 'income';

/** A category as the engine names it: `#12`, or `=snacks` for one the import would make. */
export type CategoryKey = string;

export interface FilingRow {
  /** YYYY-MM-DD. */
  date: string;
  /** Money out never matches money in: a refund is not filed by what was bought. */
  direction: Direction;
  description: string;
  /** The payee column: the beneficiary, or the payor of money coming in. */
  counterparty: string;
  amount: number;
}

/** A row with its words read. */
export interface ReadRow extends FilingRow {
  desc: readonly string[];
  party: readonly string[];
  /**
   * The side that names who was paid: the description, or the payee column where the description
   * names no one. Not the payee column first: a sheet kept by hand puts people there, whoever the
   * shop was, and most statements leave it empty.
   */
  lead: readonly string[];
  /** Whether either side names someone. "Kupnja karticom" alone does not. */
  named: boolean;
  cents: number;
}

export function rowReader(): (row: FilingRow) => ReadRow {
  const read = nameReader();
  const empty: ReadName = { words: [], named: false };
  return (row) => {
    const desc = row.description ? read(row.description) : empty;
    const party = row.counterparty ? read(row.counterparty) : empty;
    return {
      ...row,
      desc: desc.words,
      party: party.words,
      lead: desc.named || party.words.length === 0 ? desc.words : party.words,
      named: desc.named || party.named,
      cents: Math.round(Math.abs(row.amount) * 100),
    };
  };
}

interface Seen {
  category: CategoryKey;
  /** For a row accepted with others by one button: that press. Null for one filed on its own. */
  press: string | null;
}

interface Tally {
  /** How many rows there were. */
  rows: number;
  /** How many of them say something by themselves: one press of a button is one, however many rows. */
  own: number;
  presses: Set<string>;
  /** The newest rows, the oldest first. */
  newest: Seen[];
}

/** What one level says about a row. */
export interface Hit {
  level: Level;
  category: CategoryKey;
  /** The rows it was read from, and how many of them have the category. */
  of: number;
  agreeing: number;
  /** Every row the level has, older ones included. */
  rows: number;
  /** Enough rows, and enough of them agree (policy.ts). */
  sure: boolean;
  /** The words the rows share, where that is not the whole text. */
  words: string | null;
  others: { category: CategoryKey; agreeing: number }[];
}

export class History {
  private readonly tallies = new Map<string, Tally>();
  /** The names a text is searched for: a whole payee or description of up to three words. */
  private readonly names = new Map<string, Tally>();
  private readonly spread = new Map<string, Set<CategoryKey>>();
  /** The payees each category was given, by direction. */
  private readonly payees = {
    expense: new Map<CategoryKey, Set<string>>(),
    income: new Map<CategoryKey, Set<string>>(),
  };
  rows = 0;

  /** The rows go in from the oldest to the newest. */
  add(row: ReadRow, category: CategoryKey, press: string | null): void {
    this.rows++;
    const seen: Seen = { category, press };
    for (const { key } of keysOf(row)) put(this.tallies, key, seen);
    if (row.named) {
      const payees = this.payees[row.direction];
      const known = payees.get(category);
      if (known) known.add(row.lead.join(' '));
      else payees.set(category, new Set([row.lead.join(' ')]));
    }
    const names = new Set<string>();
    for (const words of [row.party, row.desc]) {
      if (words.length === 0 || words.length > 3 || words.join('').length < 3) continue;
      names.add(`${row.direction}|${words.join(' ')}`);
    }
    for (const name of names) put(this.names, name, seen);
    if (row.party.length > 0) {
      const party = row.party.join(' ');
      const categories = this.spread.get(party);
      if (categories) categories.add(category);
      else this.spread.set(party, new Set([category]));
    }
  }

  /** The categories with the most payees, for a payee nothing else is known of. */
  usual(direction: Direction): CategoryKey[] {
    return [...this.payees[direction]]
      .filter(([, payees]) => payees.size >= USUAL_PAYEES)
      .sort(([, a], [, b]) => b.size - a.size)
      .map(([category]) => category);
  }

  /** How many categories the row's payee was seen under. */
  spreadOf(row: ReadRow): number {
    return this.spread.get(row.party.join(' '))?.size ?? 0;
  }

  /** What each level says about `row`, the most specific first. */
  hits(row: ReadRow): Hit[] {
    const hits: Hit[] = [];
    for (const { level, key, words } of keysOf(row)) {
      const tally = this.tallies.get(key);
      if (tally) hits.push(hitOf(level, tally, words));
    }
    const inside = this.inside(row);
    if (inside) hits.push(inside);
    return hits.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  }

  /** The longest known name that stands in the row's text, on one side or the other. */
  private inside(row: ReadRow): Hit | null {
    let best: { tally: Tally; name: string; size: number } | null = null;
    for (const words of [row.party, row.desc]) {
      for (let size = Math.min(3, words.length); size >= 1; size--) {
        for (let at = 0; at + size <= words.length; at++) {
          const name = words.slice(at, at + size).join(' ');
          if (name.replace(/ /g, '').length < 4) continue;
          const tally = this.names.get(`${row.direction}|${name}`);
          if (!tally) continue;
          if (!best || size > best.size || (size === best.size && name.length > best.name.length)) {
            best = { tally, name, size };
          }
        }
      }
    }
    return best ? hitOf('inside', best.tally, best.name) : null;
  }
}

function put(map: Map<string, Tally>, key: string, seen: Seen): void {
  let tally = map.get(key);
  if (!tally) map.set(key, (tally = { rows: 0, own: 0, presses: new Set(), newest: [] }));
  tally.rows++;
  if (seen.press === null) tally.own++;
  else tally.presses.add(seen.press);
  tally.newest.push(seen);
  if (tally.newest.length > NEWEST_ROWS) tally.newest.shift();
}

function hitOf(level: Level, tally: Tally, words: string | null): Hit {
  const by = new Map<CategoryKey, { agreeing: number; last: number }>();
  tally.newest.forEach(({ category }, at) => {
    by.set(category, { agreeing: (by.get(category)?.agreeing ?? 0) + 1, last: at });
  });
  // The most rows win; on a tie, the newest does.
  const ranked = [...by].sort(([, a], [, b]) => b.agreeing - a.agreeing || b.last - a.last);
  const [category, { agreeing }] = ranked[0]!;
  const of = tally.newest.length;
  // Rows accepted together by one button count once, and never as the one row that is enough: a
  // press on a wrong offer must not become a habit.
  const support = tally.own + tally.presses.size;
  const needed = tally.own === 0 ? Math.max(2, ROWS_NEEDED[level]) : ROWS_NEEDED[level];
  return {
    level,
    category,
    of,
    agreeing,
    rows: tally.rows,
    sure: support >= needed && agreeing / of >= AGREEMENT,
    words,
    others: ranked.slice(1).map(([other, seen]) => ({ category: other, agreeing: seen.agreeing })),
  };
}

function keysOf(row: ReadRow): { level: Level; key: string; words: string | null }[] {
  const d = row.direction;
  const desc = row.desc.join(' ');
  const party = row.party.join(' ');
  const lead = row.lead.join(' ');
  const keys: { level: Level; key: string; words: string | null }[] = [];
  if (desc) keys.push({ level: 'both', key: `${d}|b|${party}|${desc}`, words: null });
  if (desc) keys.push({ level: 'text', key: `${d}|t|${desc}`, words: null });
  if (party) keys.push({ level: 'party', key: `${d}|p|${party}`, words: party });
  if (lead) keys.push({ level: 'amount', key: `${d}|a|${lead}|${row.cents}`, words: null });
  if (lead) {
    const three = row.lead.slice(0, 3).join(' ');
    keys.push({ level: 'start3', key: `${d}|3|${three}`, words: three === lead ? null : three });
  }
  if (row.lead.length >= 2) {
    const two = row.lead.slice(0, 2).join(' ');
    keys.push({ level: 'start2', key: `${d}|2|${two}`, words: two === lead ? null : two });
  }
  return keys;
}
