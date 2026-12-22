/* eslint-disable security/detect-non-literal-fs-filename -- writes and reads only inside isolated mkdtemp folders */
/**
 * scripts/d1-tables-first.mjs, which deploy-worker.yml runs on the export of the prod database
 * before it copies it into the standby. `wrangler d1 export` writes a table's rows right after the
 * table, and a column added later can point at a younger table: SQLite then refuses the rows with
 * "no such table". Runs as a subprocess, as the workflow runs it, and loads the result into a real
 * SQLite with foreign keys on, as D1 does. Every row is invented.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, '..', '..', '..', 'scripts', 'd1-tables-first.mjs')

/** An export as D1 writes it: rows after each table, indexes and triggers last. */
const DUMP = `PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
INSERT INTO "users" VALUES(1,'Ana');
CREATE TABLE entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  note TEXT, -- the person's own words; kept as typed
  /* younger than this table; see people */
  person_id INTEGER REFERENCES people(id)
);
INSERT INTO "entries" VALUES(1,'a; b',NULL);
INSERT INTO "entries" VALUES(2,'it''s two lines:
CREATE TABLE not_a_table (id);
-- not a comment',1);
CREATE TABLE IF NOT EXISTS "people" (id INTEGER PRIMARY KEY, "odd;name" TEXT);
INSERT INTO "people" VALUES(1,'Bo');
DELETE FROM sqlite_sequence;
INSERT INTO "sqlite_sequence" VALUES('entries',7);
CREATE INDEX idx_entries_person ON entries(person_id);
CREATE TRIGGER entries_named AFTER INSERT ON entries BEGIN
  INSERT INTO people (id, "odd;name") VALUES (NEW.id + 100, 'made by the trigger');
  UPDATE entries SET note = NEW.note || '!' WHERE id = NEW.id;
END;
`

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

function reorder(dump: string | Buffer) {
  const folder = mkdtempSync(join(tmpdir(), 'tc-tables-first-'))
  folders.push(folder)
  const file = join(folder, 'dump.sql')
  writeFileSync(file, dump)
  const result = spawnSync(process.execPath, [SCRIPT, file], { encoding: 'utf8' })
  return {
    status: result.status,
    output: result.stdout + result.stderr,
    sql: readFileSync(file, 'utf8'),
    bytes: readFileSync(file),
  }
}

/** Loads a script the way D1's import does (one transaction, foreign keys on) and reads it back. */
function load(sql: string): { error?: string; tables?: Record<string, unknown[]> } {
  const reader = `
    const { DatabaseSync } = require('node:sqlite')
    const db = new DatabaseSync(':memory:')
    db.exec('PRAGMA foreign_keys = ON')
    try {
      db.exec('BEGIN;' + require('node:fs').readFileSync(0, 'utf8') + 'COMMIT;')
      const tables = {}
      for (const t of ['users', 'entries', 'people', 'sqlite_sequence'])
        tables[t] = db.prepare('SELECT * FROM ' + t).all()
      console.log(JSON.stringify({ tables }))
    } catch (error) {
      console.log(JSON.stringify({ error: String(error.message) }))
    }`
  const result = spawnSync(process.execPath, ['--no-warnings', '-e', reader], {
    encoding: 'utf8',
    input: sql,
  })
  return JSON.parse(result.stdout) as ReturnType<typeof load>
}

describe('scripts/d1-tables-first.mjs', () => {
  it('turns an export that SQLite refuses into one it loads whole', () => {
    // What the standby import met: entries' rows stand before the table person_id points at.
    expect(load(DUMP).error).toContain('no such table')

    const { status, sql } = reorder(DUMP)
    expect(status).toBe(0)
    expect(load(sql).tables).toEqual({
      users: [{ id: 1, name: 'Ana' }],
      entries: [
        { id: 1, note: 'a; b', person_id: null },
        {
          id: 2,
          note: "it's two lines:\nCREATE TABLE not_a_table (id);\n-- not a comment",
          person_id: 1,
        },
      ],
      // Nothing the trigger would have added: it is still made after the rows.
      people: [{ id: 1, 'odd;name': 'Bo' }],
      sqlite_sequence: [{ name: 'entries', seq: 7 }],
    })
  })

  it('moves the tables and nothing else', () => {
    const { sql } = reorder(DUMP)
    const at = (text: string) => sql.indexOf(text)

    expect(sql).toHaveLength(DUMP.length)
    const lines = (text: string) => text.split('\n').sort()
    expect(lines(sql)).toEqual(lines(DUMP))
    expect(sql.startsWith('PRAGMA defer_foreign_keys=TRUE;\nCREATE TABLE users')).toBe(true)
    expect(at('CREATE TABLE IF NOT EXISTS "people"')).toBeLessThan(at('INSERT INTO "users"'))
    expect(at('CREATE INDEX')).toBeGreaterThan(at('INSERT INTO "sqlite_sequence"'))
    expect(at('CREATE TRIGGER')).toBeGreaterThan(at('CREATE INDEX'))
  })

  it('keeps every byte of the data, text that is not valid UTF-8 included', () => {
    const [before, after] = ["CREATE TABLE t (a);\nINSERT INTO t VALUES('č€", "');\n"]
    const row = Buffer.concat([Buffer.from(before), Buffer.from([0xff, 0xc3]), Buffer.from(after)])
    const { status, bytes } = reorder(Buffer.concat([row, Buffer.from('CREATE TABLE u (b);\n')]))
    expect(status).toBe(0)
    const text = Buffer.from("\nINSERT INTO t VALUES('č€")
    expect(
      bytes.includes(Buffer.concat([text, Buffer.from([0xff, 0xc3]), Buffer.from(after)]))
    ).toBe(true)
  })

  it('leaves an export that is in order as it is', () => {
    const { sql } = reorder(DUMP)
    expect(reorder(sql).sql).toBe(sql)
  })

  it.each([
    ['cut off inside a value', DUMP.slice(0, DUMP.indexOf('two lines'))],
    ['cut off inside a statement', DUMP.slice(0, DUMP.indexOf('ON entries(person_id)'))],
    ['without a table', 'PRAGMA defer_foreign_keys=TRUE;\n'],
    ['empty', ''],
  ])('refuses an export %s, leaves it as it was and quotes none of it', (_, dump) => {
    const { status, output, sql } = reorder(dump)
    expect(status).toBe(1)
    expect(sql).toBe(dump)
    expect(output).not.toMatch(/Ana|INSERT|users/)
  })

  it('prints a count, never a statement', () => {
    expect(reorder(DUMP).output).toBe('Put 3 tables ahead of their rows.\n')
  })
})
