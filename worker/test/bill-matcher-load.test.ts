/**
 * What a Dashboard read and a Bills read cost in D1 statements and wall time for a profile the size
 * of a real one: 40 bills, 5,000 transactions over two years, 8 accounts. The bill matcher runs
 * before both reads (src/billMatching.ts). Invented names, amounts and dates only.
 *
 * The counts are each statement, alone or in a batch, as D1 counts them against the 1,000 queries
 * one invocation may run, and the rows D1 says each read and wrote. The wall time is miniflare's
 * local D1, which has no network between the Worker and the database, so it is a floor for
 * production's. Each line is printed; the run's numbers before and after the skip are in the PR
 * that added it.
 */
import { env, SELF } from 'cloudflare:test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PAYEE_WORD_SAMPLE } from '../../shared/payeeWords';
import { checkWritableBillPayments } from '../src/billMatching';
import { PAYEE_WORD_ROWS_SQL } from '../src/payeeWords';
import { realDb, withDb } from './helpers/racing-db';
import { sessionCookie } from './helpers/session';

const USER = 8851;
const PROFILE = 88510;
const ZONE = 'Europe/Zagreb';
const NOW = '2026-12-18T10:00:00Z';

/** Words no two bills share, so each bill's charges are its own. Invented. */
const PAYEES = [
  'Alderwick',
  'Brambleton',
  'Corriveau',
  'Dunmarrow',
  'Elsworth',
  'Fennimore',
  'Galloway',
  'Harrowgate',
  'Islington',
  'Juniperra',
  'Kestrelby',
  'Larkspur',
  'Mirefield',
  'Northcote',
  'Oakhurst',
  'Pemberly',
  'Quillon',
  'Rookwood',
  'Stellane',
  'Thistlemoor',
  'Umberfield',
  'Valemont',
  'Westerlow',
  'Yarrowby',
  'Zephyrine',
  'Ashcombe',
  'Birchmere',
  'Copperleigh',
  'Driftmoor',
  'Emberly',
  'Foxhollow',
  'Glenhaven',
  'Hollowell',
  'Ivyreach',
  'Jasperton',
  'Kingsmere',
  'Lindenholt',
  'Marshvale',
  'Netherby',
  'Orchardine',
];

let cookie = '';
let accounts: number[] = [];

async function removeRows(): Promise<void> {
  await realDb.batch([
    realDb.prepare('DELETE FROM bill_match_decisions WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM bill_payments WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM bills WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM settings WHERE profile_id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM auth_sessions WHERE user_id = ?').bind(USER),
    realDb.prepare('DELETE FROM users WHERE id = ?').bind(USER),
  ]);
}

/** The day `n` days after 2025-01-01. */
function dayAt(n: number): string {
  return new Date(Date.UTC(2025, 0, 1 + n)).toISOString().slice(0, 10);
}

async function seed(): Promise<void> {
  await realDb.batch([
    realDb
      .prepare(
        "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'matcher-load@example.com', 'password', 1, 'advanced')"
      )
      .bind(USER),
    realDb
      .prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Load')")
      .bind(PROFILE, USER),
    realDb
      .prepare("INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'EUR', ?)")
      .bind(PROFILE),
  ]);
  accounts = [];
  for (let i = 0; i < 8; i++) {
    const res = await realDb
      .prepare(
        "INSERT INTO accounts (profile_id, name, type, currency, balance) VALUES (?, ?, 'giro', 'EUR', 2500)"
      )
      .bind(PROFILE, `Account ${i + 1}`)
      .run();
    accounts.push(Number(res.meta.last_row_id));
  }
  // 40 bills: 37 active monthly, 3 paused; 5 of the active ones on autopay.
  const bills = PAYEES.map((payee, i) => ({
    name: `${payee} ${i % 3 === 0 ? 'Energy' : i % 3 === 1 ? 'Media' : 'Services'}`,
    payee,
    amount: 12 + ((i * 37) % 180),
    day: 1 + ((i * 7) % 28),
    account: accounts[i % 8]!,
    active: i < 37 ? 1 : 0,
    autopay: i < 37 && i % 8 === 3 ? 1 : 0,
  }));
  await realDb.batch(
    bills.map((b) =>
      realDb
        .prepare(
          `INSERT INTO bills (profile_id, name, amount, frequency, day_of_month, due_date, is_active,
                              type, account_id, autopay, autopay_through)
           VALUES (?, ?, ?, 'monthly', ?, ?, ?, 'bill', ?, ?, ?)`
        )
        .bind(
          PROFILE,
          b.name,
          b.amount,
          b.day,
          `2025-01-${String(b.day).padStart(2, '0')}`,
          b.active,
          b.account,
          b.autopay,
          b.autopay ? '2026-11-30' : null
        )
    )
  );
  // Each active bill's charge every month for two years, the day before its due day, then filler
  // to 5,000: groceries, fuel and salary spread over the 8 accounts. Every row came in by import.
  const rows: {
    d: string;
    t: string;
    a: number;
    ty: string;
    acc: number;
    imp: string;
  }[] = [];
  for (let m = 0; m < 24; m++) {
    const y = 2025 + Math.floor(m / 12);
    const mo = (m % 12) + 1;
    for (const b of bills.slice(0, 37)) {
      const day = Math.max(1, b.day - 1);
      const date = `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (date > '2026-12-17') continue;
      rows.push({
        d: date,
        t: `${b.payee.toUpperCase()} REF ${m}${day}`,
        a: b.amount,
        ty: 'expense',
        acc: b.account,
        imp: `imp-${y}-${mo}`,
      });
    }
  }
  const fillers = ['CORNER GROCER', 'FUEL STOP 21', 'BAKERY LANE', 'PHARMACY 9', 'CAFE NORTE'];
  let n = 0;
  while (rows.length < 5000) {
    const date = dayAt(n % 716);
    const salary = n % 60 === 0;
    rows.push({
      d: date,
      t: salary ? 'SALARY SAMPLE CO' : fillers[n % fillers.length]!,
      a: salary ? 2400 : 5 + (n % 90),
      ty: salary ? 'income' : 'expense',
      acc: accounts[n % 8]!,
      imp: `imp-${date.slice(0, 7)}`,
    });
    n++;
  }
  for (let i = 0; i < rows.length; i += 1000) {
    await realDb
      .prepare(
        `INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local,
                                   account_id, import_id)
         SELECT ?, json_extract(value, '$.t'), json_extract(value, '$.a'), json_extract(value, '$.ty'),
                json_extract(value, '$.d'), 'EUR', json_extract(value, '$.a'),
                json_extract(value, '$.acc'), json_extract(value, '$.imp')
           FROM json_each(?)`
      )
      .bind(PROFILE, JSON.stringify(rows.slice(i, i + 1000)))
      .run();
  }
}

interface Measured {
  status: number;
  statements: number;
  rowsRead: number;
  rowsWritten: number;
  ms: number;
}

interface Noted {
  sql: string;
  rowsRead: number;
  rowsWritten: number;
}

/** `db`, which notes each statement it runs, alone or in a batch, with the rows D1 says it read. */
function recording(db: D1Database): { db: D1Database; noted: Noted[] } {
  const noted: Noted[] = [];
  const raw = new WeakMap<object, D1PreparedStatement>();
  const sqlOf = new WeakMap<object, string>();
  const note = (sql: string, result: unknown) => {
    const meta = (result as { meta?: { rows_read?: number; rows_written?: number } } | null)?.meta;
    noted.push({ sql, rowsRead: meta?.rows_read ?? 0, rowsWritten: meta?.rows_written ?? 0 });
  };
  const wrap = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, prop) {
        if (prop === 'bind') return (...values: unknown[]) => wrap(target.bind(...values), sql);
        if (prop === 'all' || prop === 'run') {
          return async () => {
            const result = await target[prop]();
            note(sql, result);
            return result;
          };
        }
        if (prop === 'first' || prop === 'raw') {
          // No meta comes back from these: run it as .all() for the count, then answer as asked.
          return async (...args: unknown[]) => {
            note(sql, await target.all());
            const method = target[prop] as (...a: unknown[]) => Promise<unknown>;
            return method.apply(target, args);
          };
        }
        const value: unknown = Reflect.get(target, prop, target);
        return typeof value === 'function' ? (value as Function).bind(target) : value;
      },
    });
    raw.set(proxy, statement);
    sqlOf.set(proxy, sql);
    return proxy;
  };
  const proxied = new Proxy(db, {
    get(target, prop) {
      if (prop === 'prepare') return (sql: string) => wrap(target.prepare(sql), sql);
      if (prop === 'batch') {
        return async (statements: D1PreparedStatement[]) => {
          const results = await target.batch(statements.map((s) => raw.get(s) ?? s));
          statements.forEach((s, i) => note(sqlOf.get(s) ?? '', results[i]));
          return results;
        };
      }
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === 'function' ? (value as Function).bind(target) : value;
    },
  });
  return { db: proxied, noted };
}

function totals(noted: Noted[]) {
  return {
    statements: noted.length,
    rowsRead: noted.reduce((n, s) => n + s.rowsRead, 0),
    rowsWritten: noted.reduce((n, s) => n + s.rowsWritten, 0),
  };
}

const HEADERS = () => ({
  Cookie: cookie,
  'X-Time-Zone': ZONE,
  'X-Profile-Id': String(PROFILE),
  'X-Profile-Ids': JSON.stringify([PROFILE]),
});

/** Each of `paths` read at once, as a page that loads them together does. */
async function measure(...paths: string[]): Promise<Measured> {
  const rec = recording(realDb);
  const start = performance.now();
  const statuses = await withDb(rec.db, () =>
    Promise.all(
      paths.map(async (path) => {
        const res = await SELF.fetch(`https://example.com${path}`, { headers: HEADERS() });
        await res.arrayBuffer();
        return res.status;
      })
    )
  );
  const ms = performance.now() - start;
  return { status: Math.max(...statuses), ...totals(rec.noted), ms };
}

/** `path` read once, with every statement it ran. */
async function noted(path: string): Promise<{ status: number; noted: Noted[] }> {
  const rec = recording(realDb);
  const res = await withDb(rec.db, () =>
    SELF.fetch(`https://example.com${path}`, { headers: HEADERS() })
  );
  await res.arrayBuffer();
  return { status: res.status, noted: rec.noted };
}

/** One run of the matcher on its own, as a read runs it first. */
async function measureMatcher(): Promise<Measured> {
  const rec = recording(realDb);
  const start = performance.now();
  await checkWritableBillPayments(rec.db, USER, [PROFILE], '2026-12-18');
  return { status: 200, ...totals(rec.noted), ms: performance.now() - start };
}

beforeAll(async () => {
  await removeRows();
  await seed();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  await removeRows();
});

describe('a profile with 40 bills, 5,000 transactions and 8 accounts', () => {
  it('counts the D1 statements and wall time of the Dashboard and Bills reads', async () => {
    const count = await realDb
      .prepare('SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ?')
      .bind(PROFILE)
      .first<{ n: number }>();
    expect(count?.n).toBe(5000);

    const report: Record<string, Measured> = {};
    // The first read links the charges that came in; every read after it finds nothing new.
    report['dashboard, first read'] = await measure('/api/dashboard');
    for (let i = 2; i <= 3; i++) report[`dashboard, read ${i}`] = await measure('/api/dashboard');
    for (let i = 1; i <= 2; i++) report[`bills, read ${i}`] = await measure('/api/bills');
    // What the Bills page loads together: each of the three runs the matcher first.
    report['bills page (bills + calendar + payments-to-check at once)'] = await measure(
      '/api/bills',
      '/api/bills/calendar',
      '/api/bills/payments-to-check'
    );
    report['matcher alone, nothing changed'] = await measureMatcher();
    for (const [name, m] of Object.entries(report)) {
      expect(m.status, name).toBe(200);
      console.log(
        `[matcher-load] ${name}: ${m.statements} statements, ${m.rowsRead} rows read, ` +
          `${m.rowsWritten} rows written, ${m.ms.toFixed(1)} ms`
      );
    }
    // With nothing changed the matcher is the write check and one read of its last run (it was 7
    // statements and 10,104 rows before it skipped), and a Bills read no longer reads where the
    // imports reach at all (15,256 rows before).
    expect(report['matcher alone, nothing changed']!.statements).toBe(2);
    expect(report['matcher alone, nothing changed']!.rowsRead).toBeLessThan(10);
    expect(report['bills, read 2']!.rowsRead).toBeLessThan(1000);
  });
});

// Payee words are judged on the profile's rows (shared/payeeWords.ts). The verdict is kept with the
// bill (migration 0068), so a read of bills reads no transaction for it: only a run on inputs that
// changed reads the newest PAYEE_WORD_SAMPLE rows, on the profile's date index.
describe('the payee-words verdict on a profile with 5,000 transactions', () => {
  it('reads the newest rows on the date index only when the matcher runs', async () => {
    const plan = await realDb
      .prepare(`EXPLAIN QUERY PLAN ${PAYEE_WORD_ROWS_SQL}`)
      .bind(PROFILE)
      .all<{ detail: string }>();
    const details = plan.results.map((row) => row.detail).join(' | ');
    expect(details).toContain('idx_transactions_profile_date');
    expect(details).not.toContain('TEMP B-TREE');

    // Ten bills keep their payee's words: the next read runs the matcher on inputs that changed.
    await realDb
      .prepare(
        `UPDATE bills SET payee_pattern = lower(substr(name, 1, instr(name, ' ') - 1))
          WHERE profile_id = ? AND id IN (SELECT id FROM bills WHERE profile_id = ? LIMIT 10)`
      )
      .bind(PROFILE, PROFILE)
      .run();
    const guardReads = (list: Noted[]) => list.filter((s) => s.sql === PAYEE_WORD_ROWS_SQL);

    const first = await noted('/api/bills');
    expect(first.status).toBe(200);
    const read = guardReads(first.noted);
    expect(read).toHaveLength(1);
    expect(read[0]!.rowsRead).toBeLessThanOrEqual(PAYEE_WORD_SAMPLE + 1);
    console.log(`[matcher-load] payee words, run: ${read[0]!.rowsRead} transaction rows read`);

    // Nothing changed since: the run's answer stands, and the verdicts are read from the bills.
    for (const path of ['/api/bills', '/api/bills/calendar', '/api/dashboard']) {
      const again = await noted(path);
      expect(again.status, path).toBe(200);
      expect(guardReads(again.noted), path).toEqual([]);
    }
    const listed = await SELF.fetch('https://example.com/api/bills', { headers: HEADERS() });
    const bills = (await listed.json()) as {
      payee_pattern: string | null;
      payee_words_inert: unknown;
    }[];
    // Each payee's words are on its own charges only: none is inert.
    expect(bills.filter((b) => b.payee_pattern !== null)).toHaveLength(10);
    expect(bills.every((b) => b.payee_words_inert === false)).toBe(true);
  });
});
