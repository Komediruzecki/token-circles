// Balance anchors (L3): the routes under /api/accounts/:id/anchors, POST /api/accounts/:id/opening,
// GET /api/balance-checks and the MCP tools list_anchors, add_anchors, accept_anchor and
// list_balance_checks all answer through these, so the two never disagree. The rules are shared/balanceAnchors.ts, which
// local-first runs too (frontend/src/core/storage/handlers/anchors.ts).
//
// Every change to an account's anchors works its stored balance out again in the same batch
// (recompute-balances.ts): an anchor is the base the balance counts from.
import * as db from './db';
import { balanceRefreshStatements } from './recompute-balances';
import {
  ANCHOR_MESSAGES,
  acceptedAgreement,
  anchorReport,
  anchorViews,
  anchorsInOrder,
  checkAnchorEdit,
  checkAnchorList,
  checkLedgers,
  checkOpening,
  openingAnchorFor,
  planAnchorEdit,
  planAnchorSave,
  planOpening,
  rowEffects,
  withRowsNow,
} from '../../shared/balanceAnchors';
import { toCents } from '../../shared/money';
import { NOT_FOUND } from '../../shared/notFound.messages';
import type {
  AccountChecks,
  AnchorAccount,
  AnchorInput,
  CheckSettings,
  AnchorView,
  LedgerRow,
  RowEffect,
  StoredAnchor,
} from '../../shared/balanceAnchors';
import type { NotFoundMessages } from '../../shared/notFound.messages';
import type { FieldErrors } from '../../shared/refusal';

export type Answer = { status: number; body: unknown };

interface AccountRow extends AnchorAccount {
  profile_id: number;
  name: string;
  balance: number;
  type: string | null;
}

const refusal = (fields: FieldErrors): Answer => ({
  status: 400,
  body: { error: Object.values(fields)[0] ?? 'Check the highlighted fields.', fields },
});
const notFound = (what: keyof NotFoundMessages): Answer => ({
  status: 404,
  body: { error: NOT_FOUND[what] },
});

export async function accountOf(
  DB: D1Database,
  profileId: number,
  accountId: number | string
): Promise<AccountRow | null> {
  return db.first<AccountRow>(
    DB,
    `SELECT id, profile_id, name, type, currency, balance, starting_balance, starting_date,
            drift_tolerance, drift_check
       FROM accounts WHERE id = ? AND profile_id = ?`,
    accountId,
    profileId
  );
}

/** An account's anchors, oldest first, and how its rows move it, by the Worker's convention. */
export async function ledgerOf(
  DB: D1Database,
  accountId: number
): Promise<{ anchors: StoredAnchor[]; effects: RowEffect[] }> {
  const [anchors, rows] = await Promise.all([
    db.all<StoredAnchor>(
      DB,
      'SELECT * FROM account_anchors WHERE account_id = ? ORDER BY as_of_date, id',
      accountId
    ),
    db.all<LedgerRow & { id: number }>(
      DB,
      `SELECT id, type, amount, amount_local, account_id, transfer_account_id, date, transfer_date
         FROM transactions WHERE account_id = ? OR transfer_account_id = ?`,
      accountId,
      accountId
    ),
  ]);
  return {
    anchors: anchorsInOrder(anchors),
    effects: rows.flatMap((row) => rowEffects(row)).filter((e) => e.accountId === accountId),
  };
}

/**
 * The anchors of each account named, oldest first, with the drift settings that decide which of
 * them count as checks (shared/balanceAnchors.ts countsAsCheck): what the soft lock and an
 * import's hold read.
 *
 * With `rows`, as an import reads them, each account that has an anchor which recorded its rows
 * also carries how many its recorded period holds now (withRowsNow), counted from every row that
 * moves the account, as ledgerOf counts them. A check then holds rows only while it still has the
 * rows it agreed with.
 */
export async function checksForAccounts(
  DB: D1Database,
  accountIds: Iterable<number | null | undefined>,
  options: { rows?: boolean } = {}
): Promise<Map<number, AccountChecks<StoredAnchor>>> {
  const ids = [
    ...new Set(
      [...accountIds].filter(
        (id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0
      )
    ),
  ];
  if (ids.length === 0) return new Map();
  const [rows, accounts] = await Promise.all([
    db.all<StoredAnchor>(
      DB,
      'SELECT * FROM account_anchors WHERE account_id IN (SELECT value FROM json_each(?))',
      JSON.stringify(ids)
    ),
    db.all<{ id: number } & CheckSettings>(
      DB,
      `SELECT id, type, drift_check, drift_tolerance FROM accounts
        WHERE id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(ids)
    ),
  ]);
  const ledgers = checkLedgers(rows, new Map(accounts.map((account) => [account.id, account])));
  if (!options.rows) return ledgers;
  const recorded = [...ledgers]
    .filter(([, ledger]) => ledger.anchors.some((a) => typeof a.rows_at_save === 'number'))
    .map(([accountId]) => accountId);
  if (recorded.length === 0) return ledgers;
  const moving = await db.all<LedgerRow>(
    DB,
    `SELECT type, amount, amount_local, account_id, transfer_account_id, date, transfer_date
       FROM transactions
      WHERE account_id IN (SELECT value FROM json_each(?))
         OR transfer_account_id IN (SELECT value FROM json_each(?))`,
    JSON.stringify(recorded),
    JSON.stringify(recorded)
  );
  return withRowsNow(
    ledgers,
    moving.flatMap((row) => rowEffects(row))
  );
}

/** GET /api/accounts/:id/anchors. */
export async function listAnchors(
  DB: D1Database,
  profileId: number,
  accountId: number | string
): Promise<Answer> {
  const account = await accountOf(DB, profileId, accountId);
  if (!account) return notFound('account');
  const { anchors, effects } = await ledgerOf(DB, account.id);
  return { status: 200, body: anchorReport(account, anchors, effects) };
}

const UPSERT_SQL = `INSERT INTO account_anchors
    (profile_id, account_id, as_of_date, balance, currency, source, holds, note, drift_at_save,
     rows_at_save, rows_from, accepted_at, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, datetime('now'), datetime('now'))
  ON CONFLICT (account_id, as_of_date) DO UPDATE SET
    balance = excluded.balance, currency = excluded.currency, source = excluded.source,
    holds = excluded.holds, note = excluded.note, drift_at_save = excluded.drift_at_save,
    rows_at_save = excluded.rows_at_save, rows_from = excluded.rows_from,
    accepted_at = NULL, updated_at = datetime('now')`;

/**
 * Saves the anchors a body gives (one, or `{ anchors: [...] }`), or with `dryRun` answers what
 * saving them would do. The account's opening anchor is written first when it has none yet.
 */
export async function addAnchors(
  DB: D1Database,
  profileId: number,
  accountId: number | string,
  body: unknown,
  options: { dryRun: boolean }
): Promise<Answer> {
  const account = await accountOf(DB, profileId, accountId);
  if (!account) return notFound('account');
  const checked = checkAnchorList(body);
  if (!checked.ok) return refusal(checked.fields);
  return saveAnchors(DB, account, checked.value, options);
}

export async function saveAnchors(
  DB: D1Database,
  account: AccountRow,
  inputs: readonly AnchorInput[],
  options: { dryRun: boolean }
): Promise<Answer> {
  const { anchors, effects } = await ledgerOf(DB, account.id);
  const plan = planAnchorSave(account, anchors, inputs, effects, new Date().toISOString());
  const views = new Map(anchorViews(account, plan.anchors, effects).map((v) => [v.id, v]));
  if (options.dryRun) {
    return {
      status: 200,
      body: {
        dry_run: true,
        account_id: account.id,
        balance: plan.balance,
        opening: plan.opening,
        anchors: plan.saves.map((save) => ({
          ...views.get(save.id),
          replaces: save.replaces ? save.replaces.id : null,
        })),
      },
    };
  }
  const currency = account.currency ?? '';
  const statements: D1PreparedStatement[] = [];
  if (plan.opening) {
    statements.push(
      DB.prepare(
        `INSERT INTO account_anchors (profile_id, account_id, as_of_date, balance, currency, source)
         VALUES (?, ?, ?, ?, ?, 'migrated')`
      ).bind(
        account.profile_id,
        account.id,
        plan.opening.as_of_date,
        plan.opening.balance,
        currency
      )
    );
  }
  for (const save of plan.saves) {
    statements.push(
      DB.prepare(UPSERT_SQL).bind(
        account.profile_id,
        account.id,
        save.input.as_of_date,
        save.input.balance,
        save.input.currency ?? currency,
        save.input.source,
        save.input.holds,
        save.input.note,
        save.drift_at_save,
        save.rows_at_save,
        save.rows_from
      )
    );
  }
  statements.push(...balanceRefreshStatements(DB, [account.id], account.profile_id));
  await db.batch(DB, statements);
  const after = await ledgerOf(DB, account.id);
  const saved = new Set(plan.saves.map((save) => save.input.as_of_date));
  const report = anchorReport(account, after.anchors, after.effects);
  return {
    status: 201,
    body: {
      account_id: account.id,
      balance: report.balance,
      opening: plan.opening ? (report.anchors.find((a) => a.source === 'migrated') ?? null) : null,
      anchors: report.anchors.filter((a) => saved.has(a.as_of_date)),
    },
  };
}

async function anchorOf(
  DB: D1Database,
  account: AccountRow,
  anchorId: number | string
): Promise<StoredAnchor | null> {
  return db.first<StoredAnchor>(
    DB,
    'SELECT * FROM account_anchors WHERE id = ? AND account_id = ? AND profile_id = ?',
    anchorId,
    account.id,
    account.profile_id
  );
}

/** PUT /api/accounts/:id/anchors/:anchorId. */
export async function editAnchor(
  DB: D1Database,
  profileId: number,
  accountId: number | string,
  anchorId: number | string,
  body: unknown
): Promise<Answer> {
  const account = await accountOf(DB, profileId, accountId);
  if (!account) return notFound('account');
  const anchor = await anchorOf(DB, account, anchorId);
  if (!anchor) return { status: 404, body: { error: ANCHOR_MESSAGES.notFound } };
  const checked = checkAnchorEdit(body);
  if (!checked.ok) return refusal(checked.fields);
  const { anchors, effects } = await ledgerOf(DB, account.id);
  const edit = checked.value;
  if (
    edit.as_of_date !== undefined &&
    anchors.some((a) => a.id !== anchor.id && a.as_of_date === edit.as_of_date)
  ) {
    return refusal({ as_of_date: ANCHOR_MESSAGES.dayTaken });
  }
  const next = planAnchorEdit(anchors, anchor, edit, effects, new Date().toISOString());
  await db.batch(DB, [
    DB.prepare(
      `UPDATE account_anchors
          SET as_of_date = ?, balance = ?, currency = ?, source = ?, holds = ?, note = ?,
              drift_at_save = ?, rows_at_save = ?, rows_from = ?, accepted_at = ?,
              updated_at = datetime('now')
        WHERE id = ? AND account_id = ?`
    ).bind(
      next.as_of_date,
      next.balance,
      next.currency ?? '',
      next.source,
      next.holds ?? null,
      next.note ?? '',
      next.drift_at_save ?? null,
      next.rows_at_save ?? null,
      next.rows_from ?? null,
      next.accepted_at ?? null,
      anchor.id,
      account.id
    ),
    ...balanceRefreshStatements(DB, [account.id], account.profile_id),
  ]);
  return viewOf(DB, account, anchor.id);
}

async function viewOf(DB: D1Database, account: AccountRow, anchorId: number): Promise<Answer> {
  const { anchors, effects } = await ledgerOf(DB, account.id);
  const report = anchorReport(account, anchors, effects);
  const anchor = report.anchors.find((a) => a.id === anchorId);
  if (!anchor) return { status: 404, body: { error: ANCHOR_MESSAGES.notFound } };
  return { status: 200, body: { ...anchor, account_balance: report.balance } };
}

/** DELETE /api/accounts/:id/anchors/:anchorId. */
export async function deleteAnchor(
  DB: D1Database,
  profileId: number,
  accountId: number | string,
  anchorId: number | string
): Promise<Answer> {
  const account = await accountOf(DB, profileId, accountId);
  if (!account) return notFound('account');
  const anchor = await anchorOf(DB, account, anchorId);
  if (!anchor) return { status: 404, body: { error: ANCHOR_MESSAGES.notFound } };
  await db.batch(DB, [
    DB.prepare('DELETE FROM account_anchors WHERE id = ? AND account_id = ?').bind(
      anchor.id,
      account.id
    ),
    ...balanceRefreshStatements(DB, [account.id], account.profile_id),
  ]);
  const after = await accountOf(DB, profileId, account.id);
  return { status: 200, body: { ok: true, account_balance: after?.balance ?? null } };
}

/**
 * POST /api/accounts/:id/anchors/:anchorId/accept: the anchor records the drift it agrees with
 * (its drift now) and the rows it agrees with now (shared/balanceAnchors.ts acceptedAgreement),
 * so an import holds rows at it again. Accepting it again records them again; it stays accepted
 * from the first time.
 */
export async function acceptAnchor(
  DB: D1Database,
  profileId: number,
  accountId: number | string,
  anchorId: number | string
): Promise<Answer> {
  const account = await accountOf(DB, profileId, accountId);
  if (!account) return notFound('account');
  const anchor = await anchorOf(DB, account, anchorId);
  if (!anchor) return { status: 404, body: { error: ANCHOR_MESSAGES.notFound } };
  if (anchor.source === 'migrated') return refusal({ anchor: ANCHOR_MESSAGES.migrated });
  const { anchors, effects } = await ledgerOf(DB, account.id);
  const agreed = acceptedAgreement(anchors, anchor.id, effects);
  await db.run(
    DB,
    `UPDATE account_anchors
        SET accepted_at = COALESCE(accepted_at, datetime('now')), drift_at_save = ?,
            rows_at_save = ?, rows_from = ?
      WHERE id = ? AND account_id = ?`,
    agreed.drift_at_save,
    agreed.rows_at_save,
    agreed.rows_from,
    anchor.id,
    account.id
  );
  return viewOf(DB, account, anchor.id);
}

/**
 * POST /api/accounts/:id/opening: the day an account that has checks and no opening opened, with
 * its balance that day or on a later one up to its first check (shared/balanceAnchors.ts
 * planOpening). The opening anchor is written, the first check records the drift and rows it has
 * from it, and the account's starting balance and date become the opening's, so the account adds
 * up from that day on instead of working back from its first check.
 */
export async function addOpening(
  DB: D1Database,
  profileId: number,
  accountId: number | string,
  body: unknown
): Promise<Answer> {
  const account = await accountOf(DB, profileId, accountId);
  if (!account) return notFound('account');
  const checked = checkOpening(body);
  if (!checked.ok) return refusal(checked.fields);
  const { anchors, effects } = await ledgerOf(DB, account.id);
  const planned = planOpening(account, anchors, checked.value, effects, new Date().toISOString());
  if (!planned.ok) return refusal(planned.fields);
  const { opening, first, starting } = planned.plan;
  await db.batch(DB, [
    DB.prepare(
      `INSERT INTO account_anchors (profile_id, account_id, as_of_date, balance, currency, source)
       VALUES (?, ?, ?, ?, ?, 'migrated')`
    ).bind(
      account.profile_id,
      account.id,
      opening.as_of_date,
      opening.balance,
      account.currency ?? ''
    ),
    DB.prepare(
      `UPDATE account_anchors
          SET drift_at_save = ?, rows_at_save = ?, rows_from = ?, updated_at = datetime('now')
        WHERE id = ? AND account_id = ?`
    ).bind(
      first.drift_at_save ?? null,
      first.rows_at_save ?? null,
      first.rows_from ?? null,
      first.id,
      account.id
    ),
    DB.prepare(
      'UPDATE accounts SET starting_balance = ?, starting_date = ? WHERE id = ? AND profile_id = ?'
    ).bind(starting.starting_balance, starting.starting_date, account.id, account.profile_id),
    ...balanceRefreshStatements(DB, [account.id], account.profile_id),
  ]);
  const after = await ledgerOf(DB, account.id);
  const report = anchorReport({ ...account, ...starting }, after.anchors, after.effects);
  return {
    status: 201,
    body: {
      account_id: account.id,
      balance: report.balance,
      works_back_from: report.works_back_from,
      opening: report.anchors.find((a) => a.source === 'migrated') ?? null,
      anchors: report.anchors.filter((a) => a.id === first.id),
    },
  };
}

/** One flagged anchor, with its account, as Balance checks lists it. */
export interface BalanceCheck extends AnchorView {
  account_name: string;
}

/** GET /api/balance-checks: the profile's flagged anchors, newest first. */
export async function listBalanceChecks(DB: D1Database, profileId: number): Promise<Answer> {
  const accounts = await db.all<AccountRow>(
    DB,
    `SELECT id, profile_id, name, type, currency, balance, starting_balance, starting_date,
            drift_tolerance, drift_check
       FROM accounts WHERE profile_id = ? ORDER BY name`,
    profileId
  );
  const checks: BalanceCheck[] = [];
  for (const account of accounts) {
    const { anchors, effects } = await ledgerOf(DB, account.id);
    if (anchors.length === 0) continue;
    for (const view of anchorViews(account, anchors, effects)) {
      if (view.flagged) checks.push({ ...view, account_name: account.name });
    }
  }
  checks.sort((a, b) =>
    a.as_of_date < b.as_of_date ? 1 : a.as_of_date > b.as_of_date ? -1 : b.id - a.id
  );
  return { status: 200, body: { checks } };
}

/** The statements sent in one batch, as the restore sends its rows (backup.ts runChunks). */
const STATEMENTS_PER_BATCH = 100;

/**
 * The opening anchors migration 0048 gave every account, made for the accounts of `profileIds`:
 * what a restore of a backup made before anchors puts back (backup.ts restoreBackup), from the
 * accounts and rows it has just written.
 *
 * Each account with a row or a starting date gets one on its starting date, or on the day before
 * its first row when that is earlier, with its stored balance less every row after it
 * (openingAnchorFor). Like every opening it records no rows (rows_at_save and rows_from stay
 * NULL). An account with neither keeps the rule from before anchors, its starting balance plus
 * every row, and where its stored balance had drifted from that, the starting balance takes up the
 * difference. Either way its balance does not change when it is next worked out. Rows count by
 * the Worker's convention (rowEffects), as recompute-balances.ts counts them. Answers how many
 * anchors it made.
 */
export async function writeOpeningAnchors(
  DB: D1Database,
  profileIds: readonly number[]
): Promise<number> {
  if (profileIds.length === 0) return 0;
  const placeholders = db.inList(profileIds);
  const [accounts, rows] = await Promise.all([
    db.all<{
      id: number;
      profile_id: number;
      balance: number | null;
      starting_balance: number | null;
      starting_date: string | null;
      currency: string | null;
    }>(
      DB,
      `SELECT id, profile_id, balance, starting_balance, starting_date, currency
         FROM accounts WHERE profile_id ${placeholders.sql}`,
      placeholders.param
    ),
    db.all<LedgerRow & { id: number }>(
      DB,
      `SELECT id, type, amount, amount_local, account_id, transfer_account_id, date, transfer_date
         FROM transactions WHERE profile_id ${placeholders.sql}`,
      placeholders.param
    ),
  ]);
  const effectsOf = new Map<number, RowEffect[]>();
  for (const row of rows) {
    for (const effect of rowEffects(row)) {
      const list = effectsOf.get(effect.accountId) ?? [];
      list.push(effect);
      effectsOf.set(effect.accountId, list);
    }
  }
  const statements: D1PreparedStatement[] = [];
  let made = 0;
  for (const account of accounts) {
    const balance = Number(account.balance) || 0;
    const effects = effectsOf.get(account.id) ?? [];
    const opening = openingAnchorFor({ balance, starting_date: account.starting_date }, effects);
    if (opening !== null) {
      statements.push(
        DB.prepare(
          `INSERT INTO account_anchors (profile_id, account_id, as_of_date, balance, currency, source)
           VALUES (?, ?, ?, ?, ?, 'migrated')`
        ).bind(
          account.profile_id,
          account.id,
          opening.as_of_date,
          opening.balance,
          account.currency ?? ''
        )
      );
      made++;
      continue;
    }
    const start = toCents(balance - effects.reduce((sum, effect) => sum + effect.delta, 0));
    if (Math.abs(start - (Number(account.starting_balance) || 0)) >= 0.005) {
      statements.push(
        DB.prepare('UPDATE accounts SET starting_balance = ? WHERE id = ?').bind(start, account.id)
      );
    }
  }
  for (let offset = 0; offset < statements.length; offset += STATEMENTS_PER_BATCH) {
    await DB.batch(statements.slice(offset, offset + STATEMENTS_PER_BATCH));
  }
  return made;
}
