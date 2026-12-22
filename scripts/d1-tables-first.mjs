#!/usr/bin/env node
/**
 * Puts every CREATE TABLE of a `wrangler d1 export` ahead of the rows, in place, so the file can be
 * imported into an empty D1 database.
 *
 * An export writes each table followed by its rows, in the order the tables were made. A column
 * added later can point at a younger table (transactions.person_id at people), and then those rows
 * stand before the table they point to. D1 imports with foreign keys on and refuses them: "no such
 * table: main.people". The `PRAGMA defer_foreign_keys` an export starts with waits for a missing
 * row, not for a missing table.
 *
 * Every other statement keeps its place: indexes and triggers still come after the rows, so a
 * trigger never fires on a row that is only being copied.
 *
 *   node scripts/d1-tables-first.mjs <dump.sql>
 *
 * It prints a count and never a statement: the file can be a copy of production. Exit 1, with the
 * file as it was, when the export is cut off or holds no table; exit 2 is a usage error.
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

/** The script cut after every `;` that ends a statement, each part with the space before it. */
function statements(sql) {
  const parts = [];
  let start = 0;
  let i = 0;
  while (i < sql.length) {
    const next = skipTo(sql, i);
    if (next !== null) {
      i = next;
    } else if (sql[i++] === ';') {
      parts.push(sql.slice(start, i));
      start = i;
    }
  }
  const rest = sql.slice(start);
  if (rest.trim() !== '') throw new DumpError('The export ends in the middle of a statement.');
  if (rest !== '') parts.push(rest);
  return parts;
}

const CREATES_TABLE = /^\s*CREATE\s+TABLE\b/i;

/** The same script with its tables first: `{ sql, tables }`. */
export function tablesFirst(sql) {
  const parts = statements(sql);
  const first = parts.findIndex((part) => CREATES_TABLE.test(part));
  if (first === -1) throw new DumpError('The export holds no table.');
  const tables = parts.filter((part) => CREATES_TABLE.test(part));
  const others = parts.slice(first).filter((part) => !CREATES_TABLE.test(part));
  return { sql: [...parts.slice(0, first), ...tables, ...others].join(''), tables: tables.length };
}

function main([file, ...more]) {
  if (!file || more.length > 0) {
    console.error('Usage: node scripts/d1-tables-first.mjs <dump.sql>');
    return 2;
  }
  try {
    // As single bytes: what is looked for is ASCII, and no byte of the data may change on the way.
    const { sql, tables } = tablesFirst(readFileSync(file, 'latin1'));
    writeFileSync(file, sql, 'latin1');
    console.log(`Put ${tables} tables ahead of their rows.`);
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
