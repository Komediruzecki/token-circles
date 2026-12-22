/**
 * The whole-account backup, table by table: a rich account is backed up as Settings does
 * (GET /api/export with no profile header) and restored into a fresh account (POST /api/import),
 * and every D1 table is compared, row by row, between what the first account held and what the
 * restore gave the second. Ids the restore hands out again are left out; a column naming another
 * row is compared by what that row holds (shared/contract/tableDiff.ts).
 *
 * The data is the contract's seed (fillProfile) in both profiles, plus shared/contract/richAccount.ts:
 * the people ledger with a forgive row, a bank loan with insurance and a fee, the bill that pays it,
 * quick entries with keys (one deleted since: a tombstone), a household, a saved report and the
 * account's own state.
 */
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';
import { sessionCookie } from './helpers/session';
import { outbound } from '../../shared/contract/outbound';
import {
  DELETED_KEY,
  KEPT_KEY,
  fillHousehold,
  fillRichAccount,
} from '../../shared/contract/richAccount';
import { canonical, describeDiff, diffTables } from '../../shared/contract/tableDiff';
import type { Row, Tables } from '../../shared/contract/tableDiff';
import type { ContractApi, Expect, Method, Reply } from '../../shared/contract/types';

beforeAll(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) =>
    outbound(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
  );
});
afterAll(() => {
  vi.restoreAllMocks();
});

type Scope = 'active' | 'household' | 'none';

function apiFor(
  cookie: string,
  profile: number,
  partner: () => ContractApi,
  scope: Scope = 'active',
  row?: number
): ContractApi {
  const send = async (method: Method, path: string, body?: unknown): Promise<Reply> => {
    const form = body instanceof FormData;
    const request = new Request(`https://example.com${path}`, {
      method,
      headers: {
        Cookie: cookie,
        ...(form ? {} : { 'Content-Type': 'application/json' }),
        ...(scope === 'none' ? {} : { 'X-Profile-Id': String(row ?? profile) }),
        ...(scope === 'household'
          ? { 'X-Profile-Ids': JSON.stringify([profile, partner().profile]) }
          : {}),
      },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
    const ctx = createExecutionContext();
    const res = await worker.fetch(request, env as unknown as Env, ctx);
    await waitOnExecutionContext(ctx);
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON.
    }
    return { status: res.status, body: parsed, type: res.headers.get('Content-Type') ?? '' };
  };
  const api: ContractApi = {
    runtime: 'worker',
    profile,
    get: (path) => send('GET', path),
    post: (path, body) => send('POST', path, body),
    put: (path, body) => send('PUT', path, body),
    patch: (path, body) => send('PATCH', path, body),
    delete: (path) => send('DELETE', path),
    get other() {
      return partner();
    },
    as: (id) => apiFor(cookie, id, () => api),
    get unscoped() {
      return apiFor(cookie, profile, partner, 'none');
    },
    get household() {
      return apiFor(cookie, profile, partner, 'household');
    },
    rowOf: (id) => apiFor(cookie, profile, partner, 'active', id),
    stored: () => Promise.reject(new Error('not used here')),
  };
  return api;
}

async function person(user: number, names: string[]): Promise<ContractApi> {
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, email_verified, token_version, plan) VALUES (?, ?, 'password', 1, 1, 'ultimate')"
    ).bind(user, `backup-every-table-${user}@example.com`),
    ...names.map((name, i) =>
      env.DB.prepare('INSERT INTO profiles (id, user_id, name) VALUES (?, ?, ?)').bind(
        user * 10 + i + 1,
        user,
        name
      )
    ),
  ]);
  const cookie = (await sessionCookie(user, 'password', env)).split(';')[0];
  const first = user * 10 + 1;
  const second = names.length > 1 ? user * 10 + 2 : first;
  const mine: ContractApi = apiFor(cookie, first, () => theirs);
  const theirs: ContractApi = apiFor(cookie, second, () => mine);
  return mine;
}

// ---------------------------------------------------------------------------------------------
// D1, read below the API
// ---------------------------------------------------------------------------------------------

interface Snapshot {
  tables: Tables;
  /** table -> column -> the table it references, as the schema declares it. */
  references: Record<string, Record<string, string>>;
}

async function snapshot(): Promise<Snapshot> {
  const names = (
    await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' ORDER BY name"
    ).all<{ name: string }>()
  ).results.map((r) => r.name);
  const tables: Tables = {};
  const references: Record<string, Record<string, string>> = {};
  for (const name of names) {
    tables[name] = (
      await env.DB.prepare(`SELECT rowid AS __rowid, * FROM "${name}"`).all<Row>()
    ).results;
    const keys = (
      await env.DB.prepare(`PRAGMA foreign_key_list("${name}")`).all<{
        from: string;
        table: string;
      }>()
    ).results;
    references[name] = Object.fromEntries(keys.map((k) => [k.from, k.table]));
  }
  return { tables, references };
}

/** The rows of `later` that `earlier` did not have, by rowid. */
function added(earlier: Snapshot, later: Snapshot): Tables {
  const out: Tables = {};
  for (const [table, rows] of Object.entries(later.tables)) {
    const had = new Set((earlier.tables[table] ?? []).map((r) => r.__rowid));
    out[table] = rows.filter((r) => !had.has(r.__rowid));
  }
  return out;
}

/** The rows of `earlier` that `later` changed or no longer has, by rowid. */
function touched(earlier: Snapshot, later: Snapshot): string[] {
  const out: string[] = [];
  for (const [table, rows] of Object.entries(earlier.tables)) {
    const now = new Map((later.tables[table] ?? []).map((r) => [r.__rowid, r]));
    for (const row of rows) {
      const after = now.get(row.__rowid);
      if (!after) out.push(`${table} ${String(row.__rowid)} gone`);
      else if (JSON.stringify(after) !== JSON.stringify(row)) {
        out.push(`${table} ${String(row.__rowid)} changed`);
      }
    }
  }
  return out;
}

/** A column that names a row by its id, when the schema does not declare it. */
const NAMED: Record<string, string> = {
  profile_id: 'profiles',
  account_id: 'accounts',
  transfer_account_id: 'accounts',
  category_id: 'categories',
  transaction_id: 'transactions',
  first_transaction_id: 'transactions',
  second_transaction_id: 'transactions',
  bill_id: 'bills',
  loan_id: 'loans',
  person_id: 'people',
  forgives_person_id: 'people',
  tag_id: 'tags',
  receipt_id: 'receipts',
  household_id: 'households',
  first_source_id: 'transaction_sources',
  second_source_id: 'transaction_sources',
  source_id: 'transaction_sources',
  proposed_from_account_id: 'accounts',
  proposed_to_account_id: 'accounts',
};

function refOf(references: Snapshot['references']) {
  return (table: string, column: string): string | null => {
    if (column === 'user_id' || column === 'created_by' || column === 'invited_by') return null;
    if (table === 'categories' && column === 'parent_id') return 'categories';
    return references[table]?.[column] ?? NAMED[column] ?? null;
  };
}

// The account's own columns: the person restoring is another account, by design. The account's
// state is merged in by the restore, which stamps it with the time of the restore.
const dropOwner = (table: string, column: string) =>
  column === 'user_id' ||
  column === 'created_by' ||
  column === 'invited_by' ||
  (table === 'user_state' && column === 'updated_at');

describe('the whole-account backup, every D1 table', () => {
  it('restores into a fresh account every row it should, and nothing it should not', async () => {
    const empty = await snapshot();

    const a = await person(995_001, ['Me', 'Partner']);
    const { mine } = await fillRichAccount(a, expect as unknown as Expect);
    const household = await fillHousehold(a, expect as unknown as Expect);
    expect(household).toBeGreaterThan(0);
    const report = await a.post('/api/reports/custom', {
      name: 'Zz spending by category',
      type: 'custom',
      groupBy: 'category',
      dateRange: 'last_3_months',
    });
    expect(report.status, JSON.stringify(report.body)).toBeLessThan(300);
    const tours = await a.put('/api/account/state/tours', { seen: ['dashboard', 'loans'] });
    expect(tours.status, JSON.stringify(tours.body)).toBe(200);
    // An API token: its secret is shown once, and must never reach a backup.
    const minted = await a.post('/api/account/api-tokens', { name: 'Zz token', scopes: ['read'] });
    expect(minted.status, JSON.stringify(minted.body)).toBe(201);
    const secret = String(minted.body.token ?? minted.body.secret ?? '');
    expect(secret.length).toBeGreaterThan(10);
    const filled = await snapshot();
    const rowsOfA = added(empty, filled);
    expect(mine.transactions!.length).toBeGreaterThan(5);

    const taken = await a.unscoped.get('/api/export');
    expect(taken.status).toBe(200);
    const file = taken.body as Record<string, unknown>;

    // Nothing in the file that opens an account: no hashes, tokens, codes, keys or sessions.
    const secretish =
      /password|hash|token|secret|session|totp|webauthn|passkey|credential|recovery|stripe|login_code|api_key/i;
    const found: string[] = [];
    const walk = (value: unknown, at: string) => {
      if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${at}[${i}]`));
      else if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
          if (secretish.test(k)) found.push(`${at}.${k}`);
          walk(v, `${at}.${k}`);
        }
      }
    };
    walk(file, '');
    expect(JSON.stringify(file)).not.toContain(secret);
    console.log(`BACKUP-FILE-KEYS ${JSON.stringify(Object.keys(file).sort())}`);
    console.log(`BACKUP-FILE-SECRETISH ${JSON.stringify(found)}`);
    console.log(
      `BACKUP-FILE-COUNTS ${JSON.stringify(
        Object.fromEntries(
          Object.entries(file).map(([k, v]) => [k, Array.isArray(v) ? v.length : typeof v])
        )
      )}`
    );

    const b = await person(995_002, ['Personal']);
    const fresh = await snapshot();
    const restored = await b.unscoped.post('/api/import', file);
    expect(restored.status, JSON.stringify(restored.body)).toBe(200);
    console.log(`RESTORE-ANSWER ${JSON.stringify(restored.body)}`);
    const after = await snapshot();
    const rowsOfB = added(fresh, after);

    // The first account is left exactly as it was.
    const firstAccount = touched(filled, after).filter(
      (t) => !/^(rate_limits|auth_sessions|auth_logs|profiles 99500[2-9]|users 995002)\b/.test(t)
    );
    console.log(`FIRST-ACCOUNT-TOUCHED ${JSON.stringify(firstAccount)}`);

    const refs = refOf(after.references);
    const byLabel = (table: string) => table === 'profiles';
    const diffs = diffTables(
      canonical(rowsOfA, refs, dropOwner, byLabel),
      canonical(rowsOfB, refs, dropOwner, byLabel)
    );
    console.log(
      `TABLE-COUNTS ${JSON.stringify(
        Object.fromEntries(
          Object.keys(after.tables).map((t) => [
            t,
            [rowsOfA[t]?.length ?? 0, rowsOfB[t]?.length ?? 0],
          ])
        )
      )}`
    );
    console.log(`TABLE-DIFF\n${describeDiff(diffs).join('\n')}`);

    // Every difference, pinned. A rate-limit counter is the request traffic of each account, not
    // its data, and is left out.
    const summary = Object.fromEntries(
      diffs
        .filter((d) => d.table !== 'rate_limits')
        .map((d) => [
          d.table,
          {
            rows: [d.before, d.after],
            fields: [...new Set(d.changed.flatMap((c) => Object.keys(c.fields)))].sort(),
            unpaired: [d.onlyBefore.length, d.onlyAfter.length],
          },
        ])
    );
    expect(summary).toEqual({
      // Not carried, by design: the account's sign-in, its API token and its membership of a
      // household belong to the account restoring, not to the file (backup.ts BackupData).
      users: { rows: [1, 0], fields: [], unpaired: [1, 0] },
      auth_sessions: { rows: [1, 0], fields: [], unpaired: [1, 0] },
      api_tokens: { rows: [1, 0], fields: [], unpaired: [1, 0] },
      households: { rows: [1, 0], fields: [], unpaired: [1, 0] },
      household_members: { rows: [1, 0], fields: [], unpaired: [1, 0] },
      // A restore never makes a household, so the shared profile comes back private and the
      // answer names it (backup-sharing-and-state.test.ts).
      profiles: { rows: [2, 2], fields: ['household_id', 'visibility'], unpaired: [0, 0] },
      // A receipt's file is stored again under the restored profile.
      receipts: { rows: [2, 2], fields: ['filename', 'storage_path'], unpaired: [0, 0] },
      // The pair key is the two source ids, given out again; the account the pair proposed is
      // the one fillProfile deleted after deciding, so the restore names none.
      transfer_reviews: {
        rows: [2, 2],
        fields: ['pair_key', 'proposed_to_account_id'],
        unpaired: [0, 0],
      },
      // The car's choices name a category and a loan nobody has (carForm), so they are left out.
      settings: { rows: [8, 8], fields: ['value'], unpaired: [0, 0] },
      // Not carried: migration 0064 says a restore that replaces the profiles takes them.
      transaction_key_tombstones: { rows: [1, 0], fields: [], unpaired: [1, 0] },
    });
    expect(restored.body.profiles_made_private).toEqual(['Me']);

    // The pair keys name the restored sources.
    const sourceIds = new Set((rowsOfB.transaction_sources ?? []).map((r) => Number(r.id)));
    for (const review of rowsOfB.transfer_reviews ?? []) {
      for (const id of String(review.pair_key).split(':'))
        expect(sourceIds.has(Number(id))).toBe(true);
    }
    // The dropped account was one no longer there.
    for (const review of rowsOfA.transfer_reviews ?? []) {
      const named = rowsOfA.accounts?.some((r) => r.id === review.proposed_to_account_id);
      expect(named).toBe(false);
    }
    // Of a saved car, nothing but those choices is lost.
    const cars = (rows: Row[] = []) =>
      rows
        .filter((row) => String(row.key).startsWith('car_costs'))
        .map((row) => (JSON.parse(String(row.value)) as { cars: Row[] }).cars[0]);
    const [carsA, carsB] = [cars(rowsOfA.settings), cars(rowsOfB.settings)];
    expect(carsA).toHaveLength(2);
    expect(carsB).toEqual(
      carsA.map((car) => ({
        ...car,
        picks: (car.picks as Row[]).filter((pick) => pick.from === 'payee'),
      }))
    );
    // Each restored receipt opens to the bytes that were backed up.
    for (const receipt of rowsOfB.receipts ?? []) {
      const opened = await b
        .as(Number(receipt.profile_id))
        .get(`/api/receipts/${String(receipt.id)}/file`);
      expect(opened.status).toBe(200);
      expect(opened.body).toBe('%PDF-1.4\n');
    }
    // The keyed entry still there keeps its key, so a resend of it lands once; the deleted one's
    // tombstone is not carried.
    const keys = (rowsOfB.transactions ?? []).map((t) => t.client_key).filter(Boolean);
    expect(keys).toEqual([KEPT_KEY]);
    expect((rowsOfA.transaction_key_tombstones ?? []).map((t) => t.client_key)).toEqual([
      DELETED_KEY,
    ]);
    expect(rowsOfB.transaction_key_tombstones ?? []).toEqual([]);
    expect(firstAccount).toEqual([]);
  }, 120_000);
});
