#!/usr/bin/env node
/**
 * Puts a `wrangler d1 export` in an order D1 can import, in place: every CREATE TABLE, then the
 * rows, each table's after those of the tables it points at, then everything else as it stood.
 *
 * An export writes each table followed by its rows, in the order the tables were made. A column
 * added later can point at a younger table (transactions.person_id at people), and D1, which
 * imports with foreign keys on, refuses such a row twice over:
 *
 * - its table may not be there yet: "no such table: main.people";
 * - the row it points at may not be there yet. A large file is imported in batches of a few
 *   thousand statements, and `PRAGMA defer_foreign_keys`, which an export starts with, only waits
 *   until the end of the batch: "FOREIGN KEY constraint failed".
 *
 * Indexes and triggers still come after the rows, so a trigger never fires on a row that is only
 * being copied.
 *
 *   node scripts/d1-import-order.mjs <dump.sql>
 *
 * It prints a count and table names at most, never a statement: the file can be a copy of
 * production. Exit 1, with the file as it was, when the export is cut off or holds no table; exit 2
 * is a usage error.
 */
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

class DumpError extends Error {}

/** What ends each kind of quoted text. A doubled quote ('it''s') reads as two in a row. */
const CLOSING = new Map([
  ["'", "'"],
  ['"', '"'],
  ['`', '`'],
  ['[', ']'],
]);

/** Where the quoted text or comment that opens at `i` ends, or null when none opens there. */
function skipTo(sql, i) {
  const quote = CLOSING.get(sql[i]);
  if (quote) {
    const end = sql.indexOf(quote, i + 1);
    if (end === -1) throw new DumpError('The export ends inside a quoted text.');
    return end + 1;
  }
  if (sql.startsWith('--', i)) {
    const end = sql.indexOf('\n', i);
    return end === -1 ? sql.length : end + 1;
  }
  if (sql.startsWith('/*', i)) {
    const end = sql.indexOf('*/', i + 2);
    if (end === -1) throw new DumpError('The export ends inside a comment.');
    return end + 2;
  }
  return null;
}

const CREATES_TRIGGER = /^\s*CREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b/i;

/**
 * The script cut after every `;` that ends a statement, each part with the space before it. A
 * trigger holds statements of its own and ends at the `END;` that follows the last of them.
 */
function statements(sql) {
  const parts = [];
  let start = 0;
  let after = 0;
  let i = 0;
  while (i < sql.length) {
    const next = skipTo(sql, i);
    if (next !== null) {
      i = next;
    } else if (sql[i++] === ';') {
      const inTrigger = CREATES_TRIGGER.test(sql.slice(start, i));
      if (!inTrigger || /^\s*END\s*;$/i.test(sql.slice(after, i))) {
        parts.push(sql.slice(start, i));
        start = i;
      }
      after = i;
    }
  }
  const rest = sql.slice(start);
  if (rest.trim() !== '') throw new DumpError('The export ends in the middle of a statement.');
  if (rest !== '') parts.push(rest);
  return parts;
}

const NAME = String.raw`(?:"([^"]+)"|\x60([^\x60]+)\x60|\[([^\]]+)\]|(\w+))`;
const CREATES_TABLE = new RegExp(
  String.raw`^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${NAME}`,
  'i'
);
const ADDS_ROW = new RegExp(String.raw`^\s*INSERT\s+INTO\s+${NAME}`, 'i');
const POINTS_AT = new RegExp(String.raw`\bREFERENCES\s+${NAME}`, 'gi');

/** The table a match names. SQLite reads table names without regard to case. */
const named = (match) =>
  match
    ?.slice(1)
    .find((name) => name !== undefined)
    ?.toLowerCase();

/** A statement without its comments and values, so neither is read as part of it. */
function codeOf(part) {
  let code = '';
  let i = 0;
  while (i < part.length) {
    const next = skipTo(part, i);
    if (next === null) code += part[i++];
    else {
      code += part[i] === "'" || part[i] === '-' || part[i] === '/' ? ' ' : part.slice(i, next);
      i = next;
    }
  }
  return code;
}

/** The tables, each after those it points at, and the ones that point at each other in a circle. */
function parentsFirst(parentsOf) {
  const order = [];
  const left = new Set(parentsOf.keys());
  for (;;) {
    const next = [...left].find((table) => !parentsOf.get(table).some((p) => left.has(p)));
    if (next === undefined) return { order: [...order, ...left], circle: [...left] };
    order.push(next);
    left.delete(next);
  }
}

/** The same script in an order D1 imports: `{ sql, tables, circle }`. */
export function importOrder(sql) {
  const parts = statements(sql);
  const first = parts.findIndex((part) => CREATES_TABLE.test(part));
  if (first === -1) throw new DumpError('The export holds no table.');
  const tables = [];
  const parentsOf = new Map();
  const rowsOf = new Map();
  for (const part of parts) {
    const table = named(CREATES_TABLE.exec(part));
    if (table === undefined) continue;
    tables.push(part);
    const parents = [...codeOf(part).matchAll(POINTS_AT)].map(named);
    parentsOf.set(
      table,
      parents.filter((parent) => parent !== table)
    );
    rowsOf.set(table, []);
  }
  const others = [];
  for (const part of parts.slice(first)) {
    if (CREATES_TABLE.test(part)) continue;
    // A row of a table that isn't made here (sqlite_sequence) keeps its place with the rest.
    (rowsOf.get(named(ADDS_ROW.exec(part))) ?? others).push(part);
  }
  const { order, circle } = parentsFirst(parentsOf);
  const rows = order.flatMap((table) => rowsOf.get(table));
  return {
    sql: [...parts.slice(0, first), ...tables, ...rows, ...others].join(''),
    tables: tables.length,
    circle,
  };
}

function main([file, ...more]) {
  if (!file || more.length > 0) {
    console.error('Usage: node scripts/d1-import-order.mjs <dump.sql>');
    return 2;
  }
  try {
    // As single bytes: what is looked for is ASCII, and no byte of the data may change on the way.
    const { sql, tables, circle } = importOrder(readFileSync(file, 'latin1'));
    writeFileSync(file, sql, 'latin1');
    console.log(`Put ${tables} tables first, then their rows, parents before children.`);
    if (circle.length > 0) {
      console.log(`Point at each other, so D1 may refuse their rows: ${circle.join(', ')}.`);
    }
    return 0;
  } catch (error) {
    // Any other error could quote the file, so only its kind is said.
    console.error(
      error instanceof DumpError ? error.message : `Could not reorder it: ${error?.code}`
    );
    return 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
