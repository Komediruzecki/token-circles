/**
 * Migration 0051 on anchors saved before it: every anchor but the opening records the rows its
 * period has now (rows_at_save) and the day that period starts after (rows_from), counted as
 * ledgerOf and shared/balanceAnchors.ts count them, so an import holds rows at a check only while
 * they are all there. Invented accounts, dates and amounts only.
 */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { anchorPeriods } from '../../shared/balanceAnchors';
import type { LedgerRow } from '../../shared/balanceAnchors';
import { ledgerOf } from '../src/anchors';

const USER_ID = 9510;
const PROFILE_ID = 9511;

/** The statement of migration 0051 that sets `column`, as the migration runner applies it. */
function migrationStatement(column: string): string {
  const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith('0051_'));
  const statement = migration?.queries.find(
    (q) => q.trimStart().startsWith('UPDATE account_anchors') && q.includes(`SET ${column}`)
  );
  if (!statement) throw new Error(`migration 0051 has no statement that sets ${column}`);
  return statement;
}

async function account(name: string): Promise<number> {
  const res = await env.DB.prepare(
    `INSERT INTO accounts (name, type, currency, balance, starting_balance, profile_id)
     VALUES (?, 'giro', 'EUR', 0, 0, ?)`
  )
    .bind(name, PROFILE_ID)
    .run();
  return Number(res.meta.last_row_id);
}

async function anchor(accountId: number, day: string, source = 'statement'): Promise<number> {
  const res = await env.DB.prepare(
    `INSERT INTO account_anchors (profile_id, account_id, as_of_date, balance, currency, source)
     VALUES (?, ?, ?, 100, 'EUR', ?)`
  )
    .bind(PROFILE_ID, accountId, day, source)
    .run();
  return Number(res.meta.last_row_id);
}

async function tx(row: Partial<LedgerRow> & { date: string }): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO transactions (description, amount, date, type, account_id, transfer_account_id,
        transfer_date, currency, profile_id)
     VALUES ('Example row', 12.5, ?, ?, ?, ?, ?, 'EUR', ?)`
  )
    .bind(
      row.date,
      row.type ?? 'expense',
      row.account_id ?? null,
      row.transfer_account_id ?? null,
      row.transfer_date ?? null,
      PROFILE_ID
    )
    .run();
}

interface Recorded {
  id: number;
  account_id: number;
  as_of_date: string;
  source: string;
  rows_at_save: number | null;
  rows_from: string | null;
}

async function recorded(): Promise<Recorded[]> {
  return (
    await env.DB.prepare(
      `SELECT id, account_id, as_of_date, source, rows_at_save, rows_from
         FROM account_anchors WHERE profile_id = ? ORDER BY account_id, as_of_date`
    )
      .bind(PROFILE_ID)
      .all<Recorded>()
  ).results;
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM account_anchors WHERE profile_id = ?').bind(PROFILE_ID).run();
  await env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE_ID).run();
  await env.DB.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE_ID).run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO users (id, email, auth_provider, token_version) VALUES (?, 'anchor-rows@example.com', 'password', 1)"
    ).bind(USER_ID),
    env.DB.prepare("INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (?, 'Rows', ?)").bind(
      PROFILE_ID,
      USER_ID
    ),
  ]);
});

describe('migration 0051 on anchors saved before it', () => {
  it('records the rows each period has now, as the ledger counts them', async () => {
    const everyday = await account('Everyday');
    const savings = await account('Savings');
    const wallet = await account('Wallet');
    await anchor(everyday, '2026-10-01', 'migrated');
    const november = await anchor(everyday, '2026-11-30');
    const december = await anchor(everyday, '2026-12-31', 'you');
    await anchor(savings, '2026-11-01', 'migrated');
    const savingsCheck = await anchor(savings, '2026-12-15');
    // A first anchor, with no opening before it: no period, so nothing to record.
    const first = await anchor(wallet, '2026-11-30', 'you');

    // History: before the opening, and on its day.
    await tx({ account_id: everyday, date: '2026-09-15' });
    await tx({ account_id: everyday, date: '2026-10-01' });
    // Everyday's 30 Nov period: an expense, an income, a row on the check's own day, and a
    // transfer that leaves on 30 Nov and reaches Savings on 1 Dec.
    await tx({ account_id: everyday, date: '2026-10-20' });
    await tx({ account_id: everyday, type: 'income', date: '2026-11-05' });
    await tx({ account_id: everyday, date: '2026-11-30' });
    await tx({
      account_id: everyday,
      transfer_account_id: savings,
      type: 'transfer',
      date: '2026-11-30',
      transfer_date: '2026-12-01',
    });
    // Everyday's 31 Dec period: a transfer with no destination (the Worker debits it), an income
    // with no account (it arrives in Everyday), and a transfer from Savings with an empty arrival
    // day (it arrives on its date). An expense with no account moves nothing.
    await tx({ account_id: everyday, type: 'transfer', date: '2026-12-05' });
    await tx({ transfer_account_id: everyday, type: 'income', date: '2026-12-10' });
    await tx({
      account_id: savings,
      transfer_account_id: everyday,
      type: 'transfer',
      date: '2026-12-20',
      transfer_date: '',
    });
    await tx({ transfer_account_id: everyday, type: 'expense', date: '2026-12-12' });

    await env.DB.prepare(migrationStatement('rows_from')).run();
    await env.DB.prepare(migrationStatement('rows_at_save')).run();
    const after = await recorded();

    // As ledgerOf and anchorPeriods count them, for every anchor.
    const expected: Recorded[] = [];
    for (const accountId of [everyday, savings, wallet]) {
      const { anchors, effects } = await ledgerOf(env.DB, accountId);
      for (const period of anchorPeriods(anchors, effects)) {
        const agreed = period.anchor.source !== 'migrated' && period.from !== null;
        expected.push({
          id: period.anchor.id,
          account_id: accountId,
          as_of_date: period.anchor.as_of_date,
          source: period.anchor.source,
          rows_at_save: agreed ? period.rows : null,
          rows_from: agreed ? period.from : null,
        });
      }
    }
    expect(after).toEqual(expected);

    const of = (id: number) => after.find((a) => a.id === id)!;
    expect(of(november)).toMatchObject({ rows_at_save: 4, rows_from: '2026-10-01' });
    expect(of(december)).toMatchObject({ rows_at_save: 3, rows_from: '2026-11-30' });
    // Savings: the transfer that arrived on 1 Dec; the one that left on 20 Dec is after its check.
    expect(of(savingsCheck)).toMatchObject({ rows_at_save: 1, rows_from: '2026-11-01' });
    expect(of(first)).toMatchObject({ rows_at_save: null, rows_from: null });
    expect(after.filter((a) => a.source === 'migrated').map((a) => a.rows_at_save)).toEqual([
      null,
      null,
    ]);
  });

  it('records none for an account with no rows, and a quiet period as zero rows', async () => {
    const pot = await account('Pot');
    await anchor(pot, '2026-10-01', 'migrated');
    const quiet = await anchor(pot, '2026-11-30', 'you');
    await env.DB.prepare(migrationStatement('rows_from')).run();
    await env.DB.prepare(migrationStatement('rows_at_save')).run();
    expect((await recorded()).find((a) => a.id === quiet)).toMatchObject({
      rows_at_save: 0,
      rows_from: '2026-10-01',
    });
  });
});
