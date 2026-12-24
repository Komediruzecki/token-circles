/**
 * A restore that breaks off at its last step never takes the account with it.
 *
 * A restore stages a whole copy under profiles nobody owns, then swaps it in with one batch that
 * deletes the old profiles and gives the staged ones to the person. D1 can finish that batch and
 * lose the connection before it answers, and it says so itself: an error is no proof that a write
 * did not happen. Until 6.0.3 any error made the restore delete the profiles it had staged, by
 * their ids: after a swap those were the account, so nothing was left of the old data or the new.
 */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { restoreBackup, sweepAbandonedRestores } from '../src/backup';
import { dbThatHolds, dbThatRefuses, dbWithStep } from './helpers/racing-db';
import type { Env } from '../src/index';

const USER = 8801;
const OTHER = 8802;
const HOUSEHOLD = 88000;
const OLD = 88010;
/** The statement that gives a staged profile to the person: only the swap has it. */
const SWAP = /UPDATE profiles SET user_id = \?/;
/** What only the cleanup runs. */
const CLEANUP = /DELETE FROM profiles WHERE id .* AND user_id IS NULL/;

const PNG = 'iVBORw0KGgo=';
const file = {
  version: '3.0.0',
  storage_mode: 'self-hosted',
  profiles: [
    {
      id: 1,
      name: 'Lantern',
      created_at: '2026-01-01',
      visibility: 'household_shared',
      household_id: HOUSEHOLD,
    },
    { id: 2, name: 'Harbour', created_at: '2026-01-02' },
  ],
  categories: [{ id: 3, profile_id: 1, name: 'Tools', type: 'expense' }],
  accounts: [{ id: 5, profile_id: 1, name: 'Everyday', type: 'checking', currency: 'EUR' }],
  tags: [{ id: 7, profile_id: 1, name: 'Shed' }],
  transactions: [
    {
      id: 9,
      profile_id: 1,
      type: 'expense',
      amount: 12.4,
      currency: 'EUR',
      date: '2026-11-03',
      description: 'LANTERN HARDWARE 0042',
      account_id: 5,
      category_id: 3,
    },
  ],
  transactionTags: [{ transaction_id: 9, tag_id: 7 }],
  loans: [
    {
      id: 11,
      profile_id: 2,
      name: 'Boat',
      principal: 9000,
      interest_rate: 3,
      term_months: 60,
      start_date: '2026-01-01',
    },
  ],
  loanPrepayments: [{ id: 12, loan_id: 11, month: 6, amount: 250 }],
  receipts: [
    { id: 13, profile_id: 1, transaction_id: 9, original_name: 'lamp.png', file_type: 'image/png' },
  ],
  receiptFiles: [{ receipt_id: 13, data_base64: PNG }],
};

const real = env as unknown as Env;
const on = (DB: D1Database): Env => ({ ...real, DB });
const all = async <T>(sql: string, ...binds: unknown[]) =>
  (
    await env.DB.prepare(sql)
      .bind(...binds)
      .all<T>()
  ).results;
const owned = async () =>
  (
    await all<{ name: string }>('SELECT name FROM profiles WHERE user_id = ? ORDER BY id', USER)
  ).map((row) => row.name);
const nobodys = () => all<{ id: number }>('SELECT id FROM profiles WHERE user_id IS NULL');
const files = async () => (await real.RECEIPTS!.list()).objects.map((object) => object.key).sort();
const storedPaths = async () =>
  (await all<{ storage_path: string }>('SELECT storage_path FROM receipts')).map(
    (row) => row.storage_path
  );
/** Rows of each table a restore fills, whoever they belong to. */
const rows = async () => {
  const counts: Record<string, number> = {};
  for (const table of [
    'categories',
    'accounts',
    'tags',
    'transactions',
    'transaction_tags',
    'loans',
    'loan_prepayments',
    'receipts',
  ]) {
    counts[table] = (await all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0]!.n;
  }
  return counts;
};

/** The account before the restore: one profile with an entry and a receipt with its file. */
const BEFORE = {
  categories: 0,
  accounts: 1,
  tags: 0,
  transactions: 1,
  transaction_tags: 0,
  loans: 0,
  loan_prepayments: 0,
  receipts: 1,
};
const OLD_FILE = `${OLD}/old.png`;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  for (const table of [
    'receipts',
    'transaction_tags',
    'transactions',
    'loan_prepayments',
    'loans',
    'tags',
    'account_balance_history',
    'account_anchors',
    'accounts',
    'categories',
    'settings',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  await env.DB.prepare('DELETE FROM profiles').run();
  await env.DB.batch(
    ['household_members', 'households'].map((table) => env.DB.prepare(`DELETE FROM ${table}`))
  );
  await env.DB.prepare('DELETE FROM users WHERE id IN (?, ?)').bind(USER, OTHER).run();
  const kept = await files();
  if (kept.length > 0) await real.RECEIPTS!.delete(kept);
  await env.DB.batch([
    ...[USER, OTHER].map((id) =>
      env.DB.prepare(
        "INSERT INTO users (id, email, auth_provider, email_verified, token_version, plan) VALUES (?, ?, 'password', 1, 1, 'advanced')"
      ).bind(id, `restore-keeps-${id}@example.com`)
    ),
    env.DB.prepare('INSERT INTO households (id, name, created_by) VALUES (?, ?, ?)').bind(
      HOUSEHOLD,
      'Quay',
      OTHER
    ),
    env.DB.prepare(
      "INSERT INTO household_members (household_id, user_id, role) VALUES (?, ?, 'member')"
    ).bind(HOUSEHOLD, USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Old')").bind(OLD, USER),
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, currency) VALUES (88011, ?, 'Old account', 'checking', 'EUR')"
    ).bind(OLD),
    env.DB.prepare(
      "INSERT INTO transactions (id, profile_id, type, amount, currency, date, description, account_id) VALUES (88012, ?, 'expense', 3.1, 'EUR', '2026-10-01', 'OLD ENTRY', 88011)"
    ).bind(OLD),
    env.DB.prepare(
      "INSERT INTO receipts (profile_id, transaction_id, filename, original_name, file_type, file_size, storage_path) VALUES (?, 88012, 'old.png', 'old.png', 'image/png', 8, ?)"
    ).bind(OLD, OLD_FILE),
  ]);
  await real.RECEIPTS!.put(OLD_FILE, new Uint8Array(8));
});

/** The account as it was, and nothing of the restore anywhere. */
async function nothingChanged() {
  expect(await owned()).toEqual(['Old']);
  expect(await nobodys()).toEqual([]);
  expect(await rows()).toEqual(BEFORE);
  expect(await files()).toEqual([OLD_FILE]);
}

/** The account as the file has it, with the file of its receipt, and nothing of the old one. */
async function restored() {
  expect(await owned()).toEqual(['Lantern', 'Harbour']);
  expect(await nobodys()).toEqual([]);
  expect(await rows()).toMatchObject({ transactions: 1, transaction_tags: 1, loan_prepayments: 1 });
  expect(await all('SELECT description FROM transactions')).toEqual([
    { description: 'LANTERN HARDWARE 0042' },
  ]);
  const paths = await storedPaths();
  expect(paths).toHaveLength(1);
  expect(await files()).toEqual(paths);
}

describe('a restore that breaks off at the swap', () => {
  it('went through with its answer lost: the restore is done, and says so', async () => {
    const lost = dbWithStep(env.DB, SWAP, () =>
      Promise.reject(new Error('D1_ERROR: Network connection lost.'))
    );

    const answer = await restoreBackup(on(lost.db), USER, file);

    expect(lost.ran()).toBe(true);
    await restored();
    expect(answer.profile_ids).toEqual(
      (await all<{ id: number }>('SELECT id FROM profiles ORDER BY id')).map((row) => row.id)
    );
    // The share is read from the rows, since the batch's own answer is gone.
    expect(answer.profiles_made_private).toEqual([]);
  });

  it('went through with its answer lost: a profile that came back private is still named', async () => {
    await env.DB.prepare('DELETE FROM household_members WHERE user_id = ?').bind(USER).run();
    const lost = dbWithStep(env.DB, SWAP, () => Promise.reject(new Error('lost')));

    const answer = await restoreBackup(on(lost.db), USER, file);

    await restored();
    expect(answer.profiles_made_private).toEqual(['Lantern']);
  });

  it('went through, and the database is back a moment later: the restore is done', async () => {
    const lost = dbWithStep(env.DB, SWAP, () => Promise.reject(new Error('lost')));
    const away = dbThatRefuses(lost.db, CLEANUP, 2);

    const answer = await restoreBackup(on(away.db), USER, file);

    expect(away.refused()).toBe(2);
    await restored();
    expect(answer.profiles_restored).toBe(2);
  });

  it('never ran: the error comes out, the account is as it was, and nothing is left staged', async () => {
    const refusing = dbThatRefuses(env.DB, SWAP, 1);

    await expect(restoreBackup(on(refusing.db), USER, file)).rejects.toThrow(
      'refused for the test'
    );

    expect(refusing.refused()).toBe(1);
    await nothingChanged();
  });

  it('went through, and the database stays out of reach: the restored account is left alone', async () => {
    const lost = dbWithStep(env.DB, SWAP, () => Promise.reject(new Error('lost')));
    const unreachable = dbThatRefuses(lost.db, CLEANUP, 9);

    await expect(restoreBackup(on(unreachable.db), USER, file)).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringContaining('it may have gone through all the same'),
    });

    expect(unreachable.refused()).toBeGreaterThan(0);
    expect(await owned()).toEqual(['Lantern', 'Harbour']);
    // Its receipt still has a file.
    for (const path of await storedPaths()) expect(await files()).toContain(path);
  });

  it('runs late, after the restore gave up: it fails whole, and the account is as it was', async () => {
    const late = dbThatHolds(env.DB, SWAP);
    await expect(restoreBackup(on(late.db), USER, file)).rejects.toThrow('held for the test');
    await nothingChanged();

    await expect(late.run()).rejects.toThrow(/malformed JSON/);

    await nothingChanged();
  });
});

describe('what a stopped restore leaves is removed by the daily job', () => {
  const TWELVE_HOURS = 12 * 60 * 60 * 1000;
  const NOW = Date.UTC(2026, 11, 20, 8);

  async function staged(name: string, owner: number | null = null): Promise<number> {
    const { meta } = await env.DB.prepare('INSERT INTO profiles (user_id, name) VALUES (?, ?)')
      .bind(owner, name)
      .run();
    const id = Number(meta.last_row_id);
    await env.DB.prepare(
      "INSERT INTO accounts (profile_id, name, type, currency) VALUES (?, 'Everyday', 'checking', 'EUR')"
    )
      .bind(id)
      .run();
    await real.RECEIPTS!.put(`${id}/lamp.png`, new Uint8Array(8));
    return id;
  }
  const left = async () =>
    (await all<{ id: number }>('SELECT id FROM profiles ORDER BY id')).map((row) => row.id);
  const accountsOf = async () =>
    (await all<{ profile_id: number }>('SELECT profile_id FROM accounts ORDER BY profile_id')).map(
      (row) => row.profile_id
    );

  it('a copy more than twelve hours old goes, with its rows and files, and everything else stays', async () => {
    const old = await staged(`__restore_${NOW - TWELVE_HOURS - 1000}_0b2c_0`);
    const running = await staged(`__restore_${NOW - 60_000}_0b2c_0`);
    const undated = await staged('__restore_12345678-90ab-4cde-8f01-23456789abcd_0');
    const nameless = await staged('Household');
    const mine = await staged(`__restore_${NOW - TWELVE_HOURS - 1000}_0b2c_0`, OTHER);
    expect(old).toBeLessThan(running);

    await sweepAbandonedRestores(real, NOW);

    const kept = [OLD, running, undated, nameless, mine].sort((a, b) => a - b);
    expect(await left()).toEqual(kept);
    expect(await accountsOf()).toEqual(kept);
    expect(await files()).toEqual(
      [OLD_FILE, ...kept.filter((id) => id !== OLD).map((id) => `${id}/lamp.png`)].sort()
    );
  });

  // The profile's row is what says that its files are left over: gone first, they stay for good.
  it('keeps the profile until its files are gone, and the daily job goes on', async () => {
    const old = await staged(`__restore_${NOW - TWELVE_HOURS - 1000}_0b2c_0`);
    const file = `${old}/lamp.png`;
    const receipts = {
      list: real.RECEIPTS!.list.bind(real.RECEIPTS),
      delete: vi.fn(async () => Promise.reject(new Error('R2 is away'))),
    } as unknown as R2Bucket;

    await expect(
      sweepAbandonedRestores({ ...real, RECEIPTS: receipts }, NOW)
    ).resolves.toBeUndefined();
    expect(receipts.delete).toHaveBeenCalledTimes(1);
    expect(await left()).toEqual([OLD, old].sort((a, b) => a - b));
    expect(await files()).toEqual([OLD_FILE, file].sort());

    await sweepAbandonedRestores(real, NOW);
    expect(await left()).toEqual([OLD]);
    expect(await files()).toEqual([OLD_FILE]);
  });

  it('never fails the job it runs in, whose other half reads the sheets', async () => {
    await staged(`__restore_${NOW - TWELVE_HOURS - 1000}_0b2c_0`);
    const away = dbThatRefuses(env.DB, /SELECT id, name FROM profiles WHERE user_id IS NULL/, 1);
    await expect(sweepAbandonedRestores(on(away.db), NOW)).resolves.toBeUndefined();
    expect(away.refused()).toBe(1);
  });

  it('finds what a restore stages today', async () => {
    const stopped = dbThatRefuses(dbThatRefuses(env.DB, SWAP, 1).db, CLEANUP, 9);
    await expect(restoreBackup(on(stopped.db), USER, file)).rejects.toThrow();
    expect(await nobodys()).toHaveLength(2);

    await sweepAbandonedRestores(real, Date.now());
    expect(await nobodys()).toHaveLength(2);

    await sweepAbandonedRestores(real, Date.now() + TWELVE_HOURS + 60_000);
    await nothingChanged();
  });
});
