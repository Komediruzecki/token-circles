/**
 * Cross-profile Borrowed / Reimbursements / Standard transfers (Plan C Phase 2).
 *
 * Dual-runtime parity: mirrored in frontend/src/core/storage/handlers/transfers.ts
 * and registered in shared/contract/routes.ts.
 */
import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { canAccessProfile, getAccessibleProfileIds } from '../profile';
import { HttpError } from '../http';
import * as db from '../db';
import { localToday } from '../local-date';
import { configuredBaseCurrency } from '../base-currency';
import { moveStatements } from '../recompute-balances';
import {
  computeInterProfileBalances,
  validateCrossProfileTransferInput,
  type CrossProfileLeg,
  type CrossProfileTransferRole,
} from '../../../shared/crossProfileTransfer';
import { loanCategoryDefaults, pickLoanCategoryName } from '../../../shared/peopleLedger';

export const transfersRoutes = new Hono<AppEnv>();

const CONCURRENT_REVERSAL =
  'This transfer was changed or reversed on another device. Reload and try again.';

/**
 * "Every half read is still in this transfer", as SQL. A reversal moves balances by amounts read
 * before the write, so two reversals of one transfer (two tabs, two devices) each moved both
 * balances back, and the second one's deletes matched nothing: the accounts ended a whole
 * transfer out. Every statement of the reversal carries this guard and the one DELETE goes last,
 * so the reversal that loses sees the other one's committed delete, writes nothing and answers
 * 409. unchangedSince in routes/transactions.ts does the same for one transaction.
 *
 * Membership is enough here: the balance fields of a half cannot change while it is linked
 * (editing one is refused), so what can change under a reversal is that another reversal deleted
 * the halves, or that wiping the other profile unlinked one. The ids go in as one JSON array, so
 * the guard binds three values however many halves a group holds.
 */
function halvesStillLinked(groupId: string, legs: readonly CrossProfileLeg[]) {
  return {
    sql: `(SELECT COUNT(*) FROM transactions
            WHERE transfer_group_id = ? AND id IN (SELECT value FROM json_each(?))) = ?`,
    binds: [groupId, JSON.stringify(legs.map((leg) => leg.id)), legs.length] as const,
  };
}

/**
 * Return the oldest loan category (`holds_loans = 1`) for `(profileId, type)`, creating one with
 * `holds_loans = 1, exclude_from_totals = 1` and a non-clashing name if none exists yet.
 * Never matches or mutates an ordinary category by name.
 */
export async function ensureLoanCategory(
  d1: D1Database,
  profileId: number,
  type: 'expense' | 'income'
): Promise<number> {
  const existing = await db.first<{ id: number }>(
    d1,
    'SELECT id FROM categories WHERE profile_id = ? AND type = ? AND COALESCE(holds_loans, 0) = 1 ORDER BY id ASC LIMIT 1',
    profileId,
    type
  );
  if (existing) return existing.id;

  const allCats = await db.all<{ name: string }>(
    d1,
    'SELECT name FROM categories WHERE profile_id = ?',
    profileId
  );
  const name = pickLoanCategoryName(allCats.map((c) => c.name));
  const { color, icon } = loanCategoryDefaults(type);
  const inserted = await db.run(
    d1,
    'INSERT INTO categories (name, color, icon, type, parent_id, tax_deductible, exclude_from_totals, holds_loans, profile_id) VALUES (?, ?, ?, ?, NULL, 0, 1, 1, ?)',
    name,
    color,
    icon,
    type,
    profileId
  );
  return inserted.meta.last_row_id as number;
}

async function ensureRoleLoanCategory(
  d1: D1Database,
  profileId: number,
  role: CrossProfileTransferRole,
  type: 'expense' | 'income'
): Promise<number | null> {
  if (role === 'standard') return null;
  return ensureLoanCategory(d1, profileId, type);
}

// ── POST /api/transfers/cross-profile — create two balanced cross-profile legs
transfersRoutes.post('/api/transfers/cross-profile', requireAuth, async (c) => {
  const userId = c.get('userId');
  const check = validateCrossProfileTransferInput(
    await c.req.json().catch(() => ({})),
    localToday(c)
  );
  if (!check.ok) throw new HttpError(400, check.error);
  const input = check.value;

  // Caller must have write access to BOTH profiles (e.g. own personal + shared joint, or two own profiles).
  const [canFrom, canTo] = await Promise.all([
    canAccessProfile(c.env.DB, userId, input.fromProfileId, 'write'),
    canAccessProfile(c.env.DB, userId, input.toProfileId, 'write'),
  ]);
  if (!canFrom || !canTo) {
    throw new HttpError(403, 'Write access to both source and destination profiles is required');
  }

  const [fromAcct, toAcct] = await Promise.all([
    db.first<{ id: number; name: string; currency: string }>(
      c.env.DB,
      'SELECT id, name, currency FROM accounts WHERE id = ? AND profile_id = ?',
      input.fromAccountId,
      input.fromProfileId
    ),
    db.first<{ id: number; name: string; currency: string }>(
      c.env.DB,
      'SELECT id, name, currency FROM accounts WHERE id = ? AND profile_id = ?',
      input.toAccountId,
      input.toProfileId
    ),
  ]);
  if (!fromAcct) throw new HttpError(400, 'Source account does not belong to the source profile');
  if (!toAcct) {
    throw new HttpError(400, 'Destination account does not belong to the destination profile');
  }

  const [fromProfile, toProfile, fromCatId, toCatId, fromBaseCurrency, toBaseCurrency] =
    await Promise.all([
      db.first<{ name: string }>(
        c.env.DB,
        'SELECT name FROM profiles WHERE id = ?',
        input.fromProfileId
      ),
      db.first<{ name: string }>(
        c.env.DB,
        'SELECT name FROM profiles WHERE id = ?',
        input.toProfileId
      ),
      ensureRoleLoanCategory(c.env.DB, input.fromProfileId, input.role, 'expense'),
      ensureRoleLoanCategory(c.env.DB, input.toProfileId, input.role, 'income'),
      configuredBaseCurrency(c.env.DB, input.fromProfileId),
      configuredBaseCurrency(c.env.DB, input.toProfileId),
    ]);

  const fromCurr = (fromAcct.currency || fromBaseCurrency || 'EUR').trim().toUpperCase();
  const toCurr = (toAcct.currency || toBaseCurrency || 'EUR').trim().toUpperCase();
  if (fromCurr !== toCurr) {
    throw new HttpError(
      400,
      `Source account (${fromCurr}) and destination account (${toCurr}) must use the same currency`
    );
  }
  const explicitCurr = input.currency ? input.currency.trim().toUpperCase() : '';
  if (explicitCurr && explicitCurr !== fromCurr) {
    throw new HttpError(
      400,
      `Transfer currency (${explicitCurr}) must match the account currency (${fromCurr})`
    );
  }

  const currency = fromCurr;
  const groupId = crypto.randomUUID();
  const fromName = fromProfile?.name ?? `Profile #${input.fromProfileId}`;
  const toName = toProfile?.name ?? `Profile #${input.toProfileId}`;

  const [outRes, inRes] = await db.batch(c.env.DB, [
    c.env.DB.prepare(
      `INSERT INTO transactions (
         description, amount, date, beneficiary, payor, category_id,
         currency, amount_local, exchange_rate, type, notes, account_id,
         profile_id, transfer_group_id, transfer_role
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1.0, 'expense', ?, ?, ?, ?, ?)`
    ).bind(
      input.description,
      input.amount,
      input.date,
      toName,
      fromName,
      fromCatId,
      currency,
      input.amount,
      input.notes ?? '',
      input.fromAccountId,
      input.fromProfileId,
      groupId,
      input.role
    ),
    c.env.DB.prepare(
      `INSERT INTO transactions (
         description, amount, date, beneficiary, payor, category_id,
         currency, amount_local, exchange_rate, type, notes, account_id,
         profile_id, transfer_group_id, transfer_role
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1.0, 'income', ?, ?, ?, ?, ?)`
    ).bind(
      input.description,
      input.amount,
      input.date,
      toName,
      fromName,
      toCatId,
      currency,
      input.amount,
      input.notes ?? '',
      input.toAccountId,
      input.toProfileId,
      groupId,
      input.role
    ),
    // Each half moves its account's balance unless it is dated on or before that account's latest
    // balance anchor, where it changes the anchor's drift instead (recompute-balances.ts).
    ...moveStatements(
      c.env.DB,
      [{ accountId: input.fromAccountId, delta: -input.amount, date: input.date }],
      input.fromProfileId
    ),
    ...moveStatements(
      c.env.DB,
      [{ accountId: input.toAccountId, delta: input.amount, date: input.date }],
      input.toProfileId
    ),
  ]);

  return c.json(
    {
      transfer_group_id: groupId,
      role: input.role,
      amount: input.amount,
      currency,
      date: input.date,
      description: input.description,
      from_profile_id: input.fromProfileId,
      from_account_id: input.fromAccountId,
      to_profile_id: input.toProfileId,
      to_account_id: input.toAccountId,
      from_transaction_id: outRes.meta.last_row_id,
      to_transaction_id: inRes.meta.last_row_id,
    },
    201
  );
});

// ── GET /api/transfers/balances — per-profile "Who owes whom" summary ────────
transfersRoutes.get('/api/transfers/balances', requireAuth, async (c) => {
  const userId = c.get('userId');
  const accessible = await getAccessibleProfileIds(c.env.DB, userId, 'read');
  if (accessible.length === 0) return c.json({ balances: [], groups: [] });

  const inClause = accessible.map(() => '?').join(',');
  const [profiles, legs] = await Promise.all([
    db.all<{ id: number; name: string }>(
      c.env.DB,
      `SELECT id, name FROM profiles WHERE id IN (${inClause})`,
      ...accessible
    ),
    db.all<CrossProfileLeg>(
      c.env.DB,
      `SELECT id, profile_id, account_id, type, amount, amount_local, currency, date,
              description, transfer_group_id, transfer_role
         FROM transactions
        WHERE profile_id IN (${inClause})
          AND transfer_group_id IS NOT NULL
        ORDER BY date DESC, id DESC`,
      ...accessible
    ),
  ]);

  const profileNames = new Map(profiles.map((p) => [p.id, p.name]));
  return c.json(computeInterProfileBalances(legs, profileNames));
});

// ── DELETE /api/transfers/cross-profile/:groupId — reverse both legs atomically
transfersRoutes.delete('/api/transfers/cross-profile/:groupId', requireAuth, async (c) => {
  const userId = c.get('userId');
  const groupId = (c.req.param('groupId') ?? '').trim();
  if (!groupId) throw new HttpError(400, 'Transfer group id is required');

  const legs = await db.all<CrossProfileLeg>(
    c.env.DB,
    `SELECT id, profile_id, account_id, type, amount, amount_local, currency, date,
            description, transfer_group_id, transfer_role
       FROM transactions
      WHERE transfer_group_id = ?`,
    groupId
  );
  if (legs.length === 0) throw new HttpError(404, 'Cross-profile transfer not found');

  const involvedProfiles = [...new Set(legs.map((l) => l.profile_id))];
  const checks = await Promise.all(
    involvedProfiles.map((pid) => canAccessProfile(c.env.DB, userId, pid, 'write'))
  );
  if (checks.some((ok) => !ok)) {
    throw new HttpError(403, 'Write access to all profiles in this transfer is required');
  }

  const guard = halvesStillLinked(groupId, legs);
  const stmts: D1PreparedStatement[] = [];
  for (const leg of legs) {
    const val = typeof leg.amount_local === 'number' ? leg.amount_local : leg.amount;
    if (leg.account_id) {
      const reverseDelta = leg.type === 'expense' ? val : leg.type === 'income' ? -val : 0;
      // A half dated on or before its account's latest balance anchor never moved the balance.
      stmts.push(
        ...moveStatements(
          c.env.DB,
          [{ accountId: leg.account_id, delta: reverseDelta, date: leg.date }],
          leg.profile_id,
          guard
        )
      );
    }
  }
  // Last, and one statement for every half: the balance moves above still saw the halves they
  // were computed from, and a DELETE per half would fail the guard for the second half.
  stmts.push(
    c.env.DB.prepare(
      `DELETE FROM transactions
        WHERE transfer_group_id = ? AND id IN (SELECT value FROM json_each(?)) AND ${guard.sql}`
    ).bind(groupId, JSON.stringify(legs.map((leg) => leg.id)), ...guard.binds)
  );

  const results = await db.batch(c.env.DB, stmts);
  if ((results[results.length - 1]?.meta?.changes ?? 0) === 0) {
    throw new HttpError(409, CONCURRENT_REVERSAL);
  }
  return c.json({ ok: true, deleted: legs.length });
});
