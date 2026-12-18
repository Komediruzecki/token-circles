import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import * as db from '../src/db';

// db.inList binds a whole IN list as one JSON parameter, so a list longer than D1's 100 bound
// parameters a statement still runs.

describe('db.inList', () => {
  it('is one placeholder, bound with the list as JSON', () => {
    expect(db.inList([3, 1, 2])).toEqual({
      sql: 'IN (SELECT value FROM json_each(?))',
      param: '[3,1,2]',
    });
    expect(db.inList(['a', "it's"])).toEqual({
      sql: 'IN (SELECT value FROM json_each(?))',
      param: '["a","it\'s"]',
    });
  });

  it('matches 500 ids in one statement, where one ? per id is refused', async () => {
    const ids = Array.from({ length: 500 }, (_, i) => i + 1);
    const list = db.inList(ids);
    const row = await db.first<{ n: number; total: number }>(
      env.DB,
      `WITH numbers(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM numbers WHERE x < 1000)
       SELECT COUNT(*) AS n, SUM(x) AS total FROM numbers WHERE x ${list.sql} AND x > ?`,
      list.param,
      250
    );
    expect(row).toEqual({ n: 250, total: ((251 + 500) * 250) / 2 });

    await expect(
      db.first(env.DB, `SELECT 1 WHERE 1 IN (${ids.map(() => '?').join(',')})`, ...ids)
    ).rejects.toThrow(/too many SQL variables/);
  });

  it('matches text values, and ids sent as text against an integer column, as a bound ? did', async () => {
    await env.DB.exec(
      'CREATE TABLE IF NOT EXISTS in_list_probe (id INTEGER PRIMARY KEY, name TEXT)'
    );
    await env.DB.batch([
      env.DB.prepare('DELETE FROM in_list_probe'),
      env.DB.prepare("INSERT INTO in_list_probe (id, name) VALUES (5, 'a'), (6, 'b'), (7, 'c')"),
    ]);
    const names = db.inList(['a', 'c']);
    const ids = db.inList(['5', 7]);
    const byName = await db.all<{ id: number }>(
      env.DB,
      `SELECT id FROM in_list_probe WHERE name ${names.sql} ORDER BY id`,
      names.param
    );
    const byId = await db.all<{ id: number }>(
      env.DB,
      `SELECT id FROM in_list_probe WHERE id ${ids.sql} ORDER BY id`,
      ids.param
    );
    const bySpread = await db.all<{ id: number }>(
      env.DB,
      'SELECT id FROM in_list_probe WHERE id IN (?, ?) ORDER BY id',
      '5',
      7
    );
    await env.DB.exec('DROP TABLE in_list_probe');
    expect(byName.map((r) => r.id)).toEqual([5, 7]);
    expect(byId.map((r) => r.id)).toEqual(bySpread.map((r) => r.id));
    expect(byId.map((r) => r.id)).toEqual([5, 7]);
  });

  it('matches nothing for an empty list, as IN () did', async () => {
    const list = db.inList([]);
    const row = await db.first<{ n: number }>(
      env.DB,
      `SELECT COUNT(*) AS n FROM (SELECT 1 AS x UNION ALL SELECT 2) WHERE x ${list.sql}`,
      list.param
    );
    expect(row).toEqual({ n: 0 });
  });
});
