/* eslint-disable security/detect-non-literal-fs-filename -- writes and reads only inside isolated mkdtemp folders, and reads this repo's own migrations */
/**
 * scripts/d1-import-order.mjs, which deploy-worker.yml runs on the export of the prod database
 * before it copies it into the standby. `wrangler d1 export` writes a table's rows right after the
 * table, and a column added later can point at a younger table: D1 then refuses the rows, whose
 * table or whose parent row isn't there yet. Runs as a subprocess, as the workflow runs it, and
 * loads the result into a real SQLite with foreign keys on, as D1 does. Every row is invented.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const SCRIPT = join(ROOT, 'scripts', 'd1-import-order.mjs')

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
  UPDATE entries SET note = NEW.note || '!' WHERE id = NEW.id;
  INSERT INTO people (id, "odd;name") VALUES (NEW.id + 100, 'made by the trigger');
END;
`

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

function reorder(dump: string | Buffer) {
  const folder = mkdtempSync(join(tmpdir(), 'tc-import-order-'))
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

/** Runs `script` in a Node of its own, where node:sqlite is, and reads the JSON it prints. */
function inSqlite(script: string, input: string): unknown {
  const result = spawnSync(process.execPath, ['--no-warnings', '-e', script], {
    encoding: 'utf8',
    input,
  })
  if (result.status !== 0) throw new Error(result.stderr)
  return JSON.parse(result.stdout)
}

/**
 * Loads a script the way D1's import does, foreign keys on, and reads it back. D1 commits a large
 * file every few thousand statements; here every statement is a commit, so a row whose parent
 * comes later is refused wherever a batch would end.
 */
function load(sql: string): { error?: string; tables?: Record<string, unknown[]> } {
  const reader = `
    const { DatabaseSync } = require('node:sqlite')
    const db = new DatabaseSync(':memory:')
    db.exec('PRAGMA foreign_keys = ON')
    try {
      db.exec(require('node:fs').readFileSync(0, 'utf8'))
      const tables = {}
      for (const t of ['users', 'entries', 'people', 'sqlite_sequence'])
        tables[t] = db.prepare('SELECT * FROM ' + t).all()
      console.log(JSON.stringify({ tables }))
    } catch (error) {
      console.log(JSON.stringify({ error: String(error.message) }))
    }`
  return inSqlite(reader, sql) as ReturnType<typeof load>
}

describe('scripts/d1-import-order.mjs', () => {
  it('turns an export that SQLite refuses into one it loads whole', () => {
    // What the standby import met: entries' rows stand before the table person_id points at.
    expect(load(DUMP).error).toContain('no such table')

    // And what it met next: the table was there, the person was not.
    const people = /CREATE TABLE IF NOT EXISTS "people".*;\n/.exec(DUMP)![0]
    const tablesOnly = DUMP.replace(people, '').replace('CREATE TABLE users', `${people}$&`)
    expect(load(tablesOnly).error).toContain('FOREIGN KEY constraint failed')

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

  it('moves the tables and their rows and nothing else', () => {
    const { sql } = reorder(DUMP)
    const at = (text: string) => sql.indexOf(text)

    expect(sql).toHaveLength(DUMP.length)
    const lines = (text: string) => text.split('\n').sort()
    expect(lines(sql)).toEqual(lines(DUMP))
    expect(sql.startsWith('PRAGMA defer_foreign_keys=TRUE;\nCREATE TABLE users')).toBe(true)
    expect(at('CREATE TABLE IF NOT EXISTS "people"')).toBeLessThan(at('INSERT INTO "users"'))
    expect(at('INSERT INTO "people"')).toBeLessThan(at('INSERT INTO "entries"'))
    expect(at("VALUES(1,'a; b'")).toBeLessThan(at("VALUES(2,'it''s"))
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
    expect(reorder(DUMP).output).toBe(
      'Put 3 tables first, then their rows, parents before children.\n'
    )
  })

  it("keeps a trigger's own statements in it", () => {
    const { sql } = reorder(DUMP)
    expect(sql.endsWith(DUMP.slice(DUMP.indexOf('CREATE TRIGGER')))).toBe(true)
  })

  it('names the tables that point at each other', () => {
    const { status, output } =
      reorder(`CREATE TABLE a (id INTEGER PRIMARY KEY, b REFERENCES "b"(id));
CREATE TABLE b (id INTEGER PRIMARY KEY, a REFERENCES a(id));
CREATE TABLE c (id INTEGER PRIMARY KEY, note TEXT DEFAULT 'REFERENCES a', c REFERENCES c(id));
`)
    expect(status).toBe(0)
    expect(output).toContain('Point at each other, so D1 may refuse their rows: a, b.')
  })

  it("can order this app's own tables, each after the ones it points at", () => {
    // SQLite itself says what points at what, once every migration has run.
    const folder = join(ROOT, 'worker', 'migrations')
    const migrations = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .sort()
      .map((name) => readFileSync(join(folder, name), 'utf8'))
    const { tables, links } = inSqlite(
      `const { DatabaseSync } = require('node:sqlite')
      const db = new DatabaseSync(':memory:')
      for (const sql of JSON.parse(require('node:fs').readFileSync(0, 'utf8'))) db.exec(sql)
      const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all()
      const links = tables.flatMap((t) => db.prepare('SELECT "table" AS parent FROM pragma_foreign_key_list(?)').all(t.name).map((l) => [t.name, l.parent]))
      console.log(JSON.stringify({ tables, links }))`,
      JSON.stringify(migrations)
    ) as { tables: { name: string; sql: string }[]; links: [string, string][] }
    expect(tables.length).toBeGreaterThan(50)
    expect(links.length).toBeGreaterThan(30)

    const row = (name: string) => `INSERT INTO "${name}" VALUES(1);`
    const dump = tables.map((t) => `${t.sql};\n${row(t.name)}\n`).join('')
    const { output, sql } = reorder(dump)

    expect(output).not.toContain('Point at each other')
    // A table that points at itself would need its own rows in order too: none does.
    expect(links.filter(([child, parent]) => child === parent)).toEqual([])
    const late = links.filter(
      ([child, parent]) => sql.indexOf(row(parent)) > sql.indexOf(row(child))
    )
    expect(late).toEqual([])
  })
})
