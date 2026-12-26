import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId, getProfileIds } from '../profile';
import { accept, HttpError, refuse } from '../http';
import * as db from '../db';
import { inProfileOrder } from '../../../shared/householdOrder';
import { resolveProfileBaseCurrency } from '../base-currency';
import { recomputeBalancesForAccounts } from '../recompute-balances';
import { normalizedTransactionAmountSql } from '../transaction-amount';
import {
  ACCOUNT_MESSAGES,
  checkAccountCreate,
  checkAccountEdit,
} from '../../../shared/accountSchema';
import {
  ANCHOR_MESSAGES,
  accountAnchorSummary,
  anchorsByAccount,
  anchorsInOrder,
  checkDriftSettings,
  defaultDriftCheck,
  openingMove,
  openingReachesBalance,
} from '../../../shared/balanceAnchors';
import type { AnchorAccount, AnchorLike, StoredAnchor } from '../../../shared/balanceAnchors';
import { toCents } from '../../../shared/money';
import { calendarDateIn } from '../../../shared/calendarDate';
import {
  netWorthTimeline,
  snapshotDay,
  snapshotsWithAnchors,
} from '../../../shared/netWorthTimeline';
import { NOT_FOUND } from '../../../shared/notFound.messages';
import type { AnchorSnapshot } from '../../../shared/netWorthTimeline';
import { localToday, requestTimeZone } from '../local-date';
import { accountOf, saveAnchors } from '../anchors';

// Port of backend/routes/accounts.js + backend/repositories/accountsRepo.js.
// Accounts are profile-scoped; balance history is keyed by account_id and only
// reachable after the parent account is verified to belong to the active profile.
export const accountsRoutes = new Hono<AppEnv>();

// accountsRepo.list — `balance` is the stored balance, a cache of the latest anchor plus the rows
// after it (recompute-balances.ts). `current_balance` is the latest balance anyone typed or saved:
// the newest balance-history row or anchor the person saved, by day, an anchor winning its day,
// falling back to starting_balance, then 0. Each account also names its latest anchor and how
// many of its anchors wait in Balance checks (shared/balanceAnchors.ts accountAnchorSummary).
// With several profiles selected (X-Profile-Ids), each one's accounts, profile by profile as
// selected and then by name (shared/householdOrder.ts), as local-first answers: it read the active
// profile's alone, so signed in, Net worth's panel listed one profile's accounts under a total of
// every selected one's. A profile shared Totals only lists none.
accountsRoutes.get('/api/accounts', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const inClause = db.inList(pids);
  const [unordered, anchors] = await Promise.all([
    db.all<Record<string, unknown> & { id: number; history_at: string | null }>(
      c.env.DB,
      `SELECT a.*,
              (SELECT bh.balance FROM account_balance_history bh WHERE bh.account_id = a.id
                ORDER BY bh.recorded_at DESC LIMIT 1) AS history_balance,
              (SELECT bh.recorded_at FROM account_balance_history bh WHERE bh.account_id = a.id
                ORDER BY bh.recorded_at DESC LIMIT 1) AS history_at
         FROM accounts a WHERE a.profile_id ${inClause.sql} ORDER BY a.name`,
      inClause.param
    ),
    db.all<StoredAnchor>(
      c.env.DB,
      `SELECT * FROM account_anchors WHERE profile_id ${inClause.sql} ORDER BY as_of_date, id`,
      inClause.param
    ),
  ]);
  const rows = inProfileOrder(unordered, pids);
  const zone = requestTimeZone(c);
  const byAccount = anchorsByAccount(anchors);
  return c.json(
    rows.map(({ history_balance, history_at, ...row }) => ({
      ...row,
      ...accountAnchorSummary(
        row as AnchorAccount & { starting_balance?: number | null },
        byAccount.get(row.id) ?? [],
        history_at === null
          ? null
          : {
              balance: Number(history_balance) || 0,
              day: snapshotDay(history_at, (instant) => calendarDateIn(zone, instant)),
            }
      ),
    }))
  );
});

// The body is checked by shared/accountSchema.ts, the rules local-first runs too: a refusal is a
// 400 naming each field. A new account opens at its starting balance; it has no transactions yet.
accountsRoutes.post('/api/accounts', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const b = (await c.req.json()) as Record<string, unknown>;
  const account = accept(checkAccountCreate(b));
  // The drift check starts off for a brokerage account until price feeds exist (decision 11).
  const drift = accept(checkDriftSettings(b));
  const baseCurrency = await resolveProfileBaseCurrency(c.env.DB, pid, account.currency, true);
  const res = await db.insert(c.env.DB, 'accounts', {
    ...account,
    drift_tolerance: drift.drift_tolerance ?? null,
    drift_check: drift.drift_check ?? defaultDriftCheck(account.type),
    currency: baseCurrency,
    profile_id: pid,
  });
  return c.json({ id: res.meta.last_row_id, message: 'Account created' });
});

// Recompute/repair stored balances for the active profile (audit A1/D3): balance =
// starting_balance + the account's ledger, via the shared recompute routine (reused by the
// import execute path). Registered before /:id so the literal path is matched first.
accountsRoutes.post('/api/accounts/recompute-balances', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const rows = await db.all<{ id: number }>(
    c.env.DB,
    'SELECT id FROM accounts WHERE profile_id = ?',
    pid
  );
  const ids = rows.map((r) => r.id);
  await recomputeBalancesForAccounts(c.env.DB, ids);
  return c.json({ ok: true, recomputed: ids.length });
});

// Net worth timeline from balance history (aggregating read -> getProfileIds).
// Registered before /:id so the literal path is matched first.
//
// Snapshots are filed under the day they were taken on the caller's calendar (X-Time-Zone, UTC
// without one). One recorded through the app holds an instant, and SQLite's date() of it is the
// UTC day: at 08:30 in Tokyo that is yesterday. One an import made holds a bare date, which is
// already the day. `date` is that day, YYYY-MM-DD, as local-first answers. A day's figure is each
// account's latest balance on or before it (shared/netWorthTimeline.ts).
accountsRoutes.get('/api/accounts/history/timeline', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const inClause = db.inList(pids);
  const [rows, anchors] = await Promise.all([
    db.all<{
      id: number;
      account_id: number;
      recorded_at: string;
      balance: number;
    }>(
      c.env.DB,
      `SELECT abh.id, abh.account_id, abh.recorded_at, abh.balance
       FROM account_balance_history abh
       JOIN accounts a ON abh.account_id = a.id
       WHERE a.profile_id ${inClause.sql}`,
      inClause.param
    ),
    // The balances saved as anchors (L3), "Enter today's balance" among them.
    db.all<AnchorSnapshot>(
      c.env.DB,
      `SELECT x.id, x.account_id, x.as_of_date, x.balance, x.source
         FROM account_anchors x
         JOIN accounts a ON x.account_id = a.id
        WHERE a.profile_id ${inClause.sql}`,
      inClause.param
    ),
  ]);
  const zone = requestTimeZone(c);
  return c.json(
    netWorthTimeline(
      snapshotsWithAnchors(
        rows.map((row) => ({
          account: row.account_id,
          day: snapshotDay(row.recorded_at, (instant) => calendarDateIn(zone, instant)),
          id: row.id,
          balance: row.balance,
        })),
        anchors
      )
    )
  );
});

accountsRoutes.get('/api/accounts/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const account = await db.first(
    c.env.DB,
    'SELECT * FROM accounts WHERE id = ? AND profile_id = ?',
    c.req.param('id'),
    pid
  );
  if (!account) throw new HttpError(404, NOT_FOUND.account);
  return c.json(account);
});

// Partial update: only the fields the body changes are checked and written (shared/
// accountSchema.ts, decision 2), so a row stored under older rules can still be edited, and
// editing account info never wipes notes or the currency. `balance` is a cache of the balance
// anchors and rows give (recompute-balances.ts), so it is never written from the body: a durable
// balance correction moves the opening, and the frontend sends the new starting_balance with the
// matching balance. Moving the starting balance moves the account's opening anchor (the migrated
// one) by as much, since that anchor stands for the opening once the account has one.
accountsRoutes.put('/api/accounts/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const b = (await c.req.json()) as Record<string, unknown>;
  const existing = await db.first<Record<string, any>>(
    c.env.DB,
    'SELECT * FROM accounts WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!existing) throw new HttpError(404, NOT_FOUND.account);
  const data: Record<string, unknown> = {
    ...accept(checkAccountEdit(b, existing)),
    ...accept(checkDriftSettings(b)),
  };
  // A currency the edit changes has to be the base currency: another one is the 409.
  const named = typeof data.currency === 'string' ? data.currency : null;
  if (named !== null) {
    data.currency = await resolveProfileBaseCurrency(c.env.DB, pid, named);
    if (data.currency === existing.currency) delete data.currency;
  }
  // The stored balance is a cache of anchors and rows: an edit moves the opening instead.
  const moved = openingMove(existing, data);
  if (data.balance !== undefined) {
    const anchors = await db.all<AnchorLike>(
      c.env.DB,
      'SELECT * FROM account_anchors WHERE account_id = ? AND profile_id = ?',
      id,
      pid
    );
    if (!openingReachesBalance(anchorsInOrder(anchors))) {
      throw refuse({ balance: ANCHOR_MESSAGES.followsCheck });
    }
  }
  delete data.balance;
  if (moved !== 0 && data.starting_balance === undefined) {
    data.starting_balance = toCents((Number(existing.starting_balance) || 0) + moved);
  }
  if (Object.keys(data).length === 0) return c.json({ message: 'No changes' });
  // In a profile that never chose one it becomes every account's, as with the first new account.
  if (named !== null) await resolveProfileBaseCurrency(c.env.DB, pid, named, true);

  const statements: D1PreparedStatement[] = [
    db.updateStatement(c.env.DB, 'accounts', data, 'id = ? AND profile_id = ?', id, pid),
  ];
  if (moved !== 0) {
    statements.push(
      c.env.DB.prepare(
        `UPDATE account_anchors SET balance = ROUND(balance + ?, 2), updated_at = datetime('now')
          WHERE account_id = ? AND profile_id = ? AND source = 'migrated'`
      ).bind(moved, id, pid),
      // The move reaches today's balance while the opening is the latest anchor, or the account
      // has none; after a later anchor it changes that anchor's drift instead.
      c.env.DB.prepare(
        `UPDATE accounts SET balance = ROUND(balance + ?, 2)
          WHERE id = ? AND profile_id = ?
            AND COALESCE((SELECT x.source FROM account_anchors x WHERE x.account_id = accounts.id
                           ORDER BY x.as_of_date DESC LIMIT 1), 'migrated') = 'migrated'`
      ).bind(moved, id, pid)
    );
  }
  await c.env.DB.batch(statements);
  return c.json({ message: 'Account updated' });
});

accountsRoutes.delete('/api/accounts/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const existing = await db.first(
    c.env.DB,
    'SELECT id FROM accounts WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!existing) throw new HttpError(404, NOT_FOUND.account);
  // Block deletion while a transaction still references the account as its source (account_id)
  // or transfer destination (transfer_account_id) — deleting it would strand those rows (audit
  // A6). Caller must reassign/delete them first. The account's own balance-history snapshots are
  // owned by it and are removed with it (cascade).
  const txRef = await db.first(
    c.env.DB,
    'SELECT id FROM transactions WHERE profile_id = ? AND (account_id = ? OR transfer_account_id = ?) LIMIT 1',
    pid,
    id,
    id
  );
  if (txRef) {
    throw new HttpError(409, ACCOUNT_MESSAGES.inUse);
  }
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM account_balance_history WHERE account_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM accounts WHERE id = ? AND profile_id = ?').bind(id, pid),
  ]);
  return c.json({ message: 'Account deleted' });
});

// ── Account balance history ───────────────────────────────────────────────────
accountsRoutes.get('/api/accounts/:id/history', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const account = await db.first(
    c.env.DB,
    'SELECT id FROM accounts WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!account) throw new HttpError(404, NOT_FOUND.account);
  const history = await db.all(
    c.env.DB,
    'SELECT * FROM account_balance_history WHERE account_id = ? ORDER BY recorded_at DESC',
    id
  );
  return c.json(history);
});

// "Record balance", today's balance as the person reads it. From L3 on it also saves a balance
// anchor for today on the caller's calendar ("Enter today's balance"), which the balance counts
// from and the drift is checked against. The history row stays, so the history reads as before.
accountsRoutes.post('/api/accounts/:id/history', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const account = await accountOf(c.env.DB, pid, id);
  if (!account) throw new HttpError(404, NOT_FOUND.account);
  const b = (await c.req.json()) as Record<string, any>;
  const balance = parseFloat(b.balance ?? account.balance);
  if (isNaN(balance)) throw new HttpError(400, 'Invalid balance value');
  const recordedAt = new Date().toISOString();
  const res = await db.insert(c.env.DB, 'account_balance_history', {
    account_id: id,
    balance,
    recorded_at: recordedAt,
  });
  const saved = await saveAnchors(
    c.env.DB,
    account,
    [
      {
        as_of_date: localToday(c),
        balance,
        holds: null,
        note: '',
        source: 'you',
        currency: null,
      },
    ],
    { dryRun: false }
  );
  const anchor = (saved.body as { anchors?: Array<{ id: number }> }).anchors?.[0] ?? null;
  return c.json({
    id: res.meta.last_row_id,
    balance,
    recorded_at: recordedAt,
    anchor_id: anchor ? anchor.id : null,
  });
});

// Reconciliation summary for one account: the transactions drawn on it (account_id), as
// local-first counts them. The Express port counted every transaction of the profile here,
// from before transactions named their account, so each account reported the whole ledger.
accountsRoutes.get('/api/accounts/:id/reconciliation-summary', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = c.req.param('id');
  const account = await db.first<{ id: number; name: string }>(
    c.env.DB,
    'SELECT id, name FROM accounts WHERE id = ? AND profile_id = ?',
    id,
    pid
  );
  if (!account) throw new HttpError(404, NOT_FOUND.account);
  const amountSql = normalizedTransactionAmountSql();
  const unreconciled = await db.first<{ count: number; total: number }>(
    c.env.DB,
    `SELECT COUNT(*) as count, COALESCE(SUM(${amountSql}), 0) as total
     FROM transactions
     WHERE profile_id = ? AND account_id = ? AND (reconciled = 0 OR reconciled IS NULL)`,
    pid,
    account.id
  );
  const reconciled = await db.first<{ count: number }>(
    c.env.DB,
    `SELECT COUNT(*) as count FROM transactions
     WHERE profile_id = ? AND account_id = ? AND reconciled = 1`,
    pid,
    account.id
  );
  const unreconciledCount = unreconciled?.count ?? 0;
  const reconciledCount = reconciled?.count ?? 0;
  return c.json({
    account_id: account.id,
    account_name: account.name,
    unreconciled_count: unreconciledCount,
    unreconciled_total: unreconciled?.total ?? 0,
    reconciled_count: reconciledCount,
    total_transactions: unreconciledCount + reconciledCount,
  });
});
