/**
 * People Ledger routes ("Who owes whom" per person) — D1-backed Worker endpoints.
 *
 * Dual-runtime parity: mirrored in frontend/src/core/storage/handlers/people.ts
 * and registered in shared/contract/routes.ts.
 */
import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { canAccessProfile, getAccessibleProfileIds, getProfileId } from '../profile';
import { accept, HttpError, refuse } from '../http';
import * as db from '../db';
import { configuredBaseCurrency } from '../base-currency';
import { localToday } from '../local-date';
import { recalcGoalsByCategory } from '../recalc-goals';
import { NOT_FOUND } from '../../../shared/notFound.messages';
import { checkForgive, planForgive } from '../../../shared/peopleForgive';
import { summarizeFields } from '../../../shared/refusal';
import {
  checkPersonCreate,
  checkPersonEdit,
  computePeopleLoansNetWorthMany,
  computePeopleSummary,
  computePersonRowLedger,
  householdTransferLegsForProfile,
  isLoanRole,
  PERSON_MESSAGES,
  PERSON_NOTE_MAX,
  personNameKey,
  personNameTaken,
  type HouseholdTransferLegForPerson,
  type PeopleListSummary,
  type PeopleLoansNetWorth,
  type PersonLedgerInputRow,
  type PersonRecord,
} from '../../../shared/peopleLedger';

export const peopleRoutes = new Hono<AppEnv>();

interface DbLoanRow {
  id: number;
  date: string;
  description: string;
  type: string;
  amount: number;
  amount_local: number | null;
  currency: string | null;
  loan_role: string | null;
  person_id: number | null;
  category_id: number | null;
  category_name: string | null;
  account_id: number | null;
  account_name: string | null;
  beneficiary: string | null;
  payor: string | null;
  notes: string | null;
  transfer_group_id: string | null;
  transfer_role: string | null;
  forgives_person_id: number | null;
}

interface DbCrossProfileLeg {
  id: number;
  profile_id: number;
  account_id: number | null;
  category_id: number | null;
  type: string;
  amount: number;
  amount_local: number | null;
  currency: string | null;
  date: string;
  description: string;
  notes: string | null;
  transfer_group_id: string | null;
  transfer_role: string | null;
}

function toLedgerInputRow(row: DbLoanRow): PersonLedgerInputRow & { person_id: number | null } {
  return {
    id: row.id,
    date: row.date,
    description: row.description ?? '',
    type: row.type,
    amount: Number(row.amount) || 0,
    amount_local: row.amount_local != null ? Number(row.amount_local) : null,
    currency: row.currency,
    loan_role: isLoanRole(row.loan_role) ? row.loan_role : null,
    person_id: row.person_id ?? null,
    category_id: row.category_id ?? null,
    category_name: row.category_name ?? null,
    account_id: row.account_id ?? null,
    account_name: row.account_name ?? null,
    beneficiary: row.beneficiary ?? '',
    payor: row.payor ?? '',
    notes: row.notes ?? '',
    transfer_group_id: row.transfer_group_id ?? null,
    transfer_role: row.transfer_role ?? null,
    forgives_person_id: row.forgives_person_id ?? null,
    source: row.forgives_person_id != null ? 'forgiven' : 'loan',
  };
}

/** The columns every people-ledger query reads, `t` being transactions, `c` and `a` its joins. */
const LEDGER_COLUMNS = `t.id, t.date, t.description, t.type, t.amount, t.amount_local, t.currency,
              t.loan_role, t.person_id, t.category_id, c.name AS category_name,
              t.account_id, a.name AS account_name, t.beneficiary, t.payor, t.notes,
              t.transfer_group_id, t.transfer_role, t.forgives_person_id`;

/**
 * The transactions whose ids `picked` selects, as ledger rows, oldest first.
 *
 * Every ledger is a few rows out of thousands, so its rows are found first, each by an index, and
 * then read. CROSS JOIN keeps SQLite to that order: with a plain join it walked every entry of the
 * profile by date instead, to save itself the sort. The Dashboard runs this on every load.
 */
const ledgerRowsSql = (picked: string) => `SELECT ${LEDGER_COLUMNS}
         FROM (${picked}) picked
         CROSS JOIN transactions t ON t.id = picked.id
         LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
         LEFT JOIN accounts a ON t.account_id = a.id AND a.profile_id = t.profile_id
        WHERE t.profile_id = ?1 AND t.transfer_group_id IS NULL
        ORDER BY t.date ASC, t.id ASC`;

/** The rows in a loan category of profile ?1. */
const IN_LOAN_CATEGORY_SQL = `SELECT l.id
           FROM categories h CROSS JOIN transactions l ON l.category_id = h.id
          WHERE h.profile_id = ?1 AND h.holds_loans = 1`;

/**
 * Load accessible cross-profile loan legs touching `profileId`, plus profile names.
 *
 * `ownProfileNamesOnly` keeps the names of other people's profiles out: the MCP server and API
 * tokens reach the token owner's own profiles only (HH-207, docs/specs/households.md), so a
 * counterpart profile someone else owns is named `Profile #<id>` there, as an unknown one is.
 */
async function loadHouseholdContext(
  d1: D1Database,
  userId: number,
  profileId: number,
  defaultCurrency: string,
  excludeCounterpartProfiles?: ReadonlySet<number>,
  ownProfileNamesOnly = false
): Promise<{
  profileNames: Map<number, string>;
  householdLegs: HouseholdTransferLegForPerson[];
}> {
  const accessible = await getAccessibleProfileIds(d1, userId, 'read');
  const ids = accessible.includes(profileId) ? accessible : [...accessible, profileId];
  if (ids.length === 0) {
    return { profileNames: new Map(), householdLegs: [] };
  }
  const ph = db.inList(ids);
  const [profiles, legs] = await Promise.all([
    db.all<{ id: number; name: string; user_id: number }>(
      d1,
      `SELECT id, name, user_id FROM profiles WHERE id ${ph.sql}`,
      ph.param
    ),
    db.all<DbCrossProfileLeg>(
      d1,
      `SELECT id, profile_id, account_id, category_id, type, amount, amount_local, currency, date,
              description, notes, transfer_group_id, transfer_role
         FROM transactions
        WHERE profile_id ${ph.sql}
          AND transfer_group_id IS NOT NULL
          AND transfer_role IN ('borrowed', 'reimbursement')
          AND type IN ('expense', 'income')`,
      ph.param
    ),
  ]);
  const profileNames = new Map(
    profiles.filter((p) => !ownProfileNamesOnly || p.user_id === userId).map((p) => [p.id, p.name])
  );
  const allLegs = householdTransferLegsForProfile(profileId, legs, profileNames, defaultCurrency);
  const householdLegs = excludeCounterpartProfiles
    ? allLegs.filter((l) => !excludeCounterpartProfiles.has(l.counterpart_profile_id))
    : allLegs;
  return { profileNames, householdLegs };
}

/** Full People Ledger summary for one profile (shared by GET /api/people, dashboard, and MCP). */
export async function loadProfilePeopleSummary(
  d1: D1Database,
  userId: number,
  profileId: number,
  opts?: { excludeCounterpartProfiles?: ReadonlySet<number>; ownProfileNamesOnly?: boolean }
): Promise<PeopleListSummary> {
  const defaultCurrency = (await configuredBaseCurrency(d1, profileId)) ?? 'EUR';
  const [people, loanRows, hh] = await Promise.all([
    db.all<PersonRecord>(
      d1,
      `SELECT id, profile_id, name, name_key, note, linked_profile_id, created_at, updated_at
         FROM people
        WHERE profile_id = ?
        ORDER BY name ASC, id ASC`,
      profileId
    ),
    // Loan rows (in a loan category) and forgive rows (naming a person in forgives_person_id).
    db.all<DbLoanRow>(
      d1,
      ledgerRowsSql(`${IN_LOAN_CATEGORY_SQL}
          UNION
         SELECT id FROM transactions WHERE profile_id = ?1 AND forgives_person_id > 0`),
      profileId
    ),
    loadHouseholdContext(
      d1,
      userId,
      profileId,
      defaultCurrency,
      opts?.excludeCounterpartProfiles,
      opts?.ownProfileNamesOnly
    ),
  ]);

  return computePeopleSummary({
    people,
    loanRows: loanRows.map(toLedgerInputRow),
    householdLegs: hh.householdLegs,
    profileNames: hh.profileNames,
    defaultCurrency,
  });
}

/**
 * Aggregate open people-ledger balances across one or more profiles for Dashboard / Net Worth.
 * Cross-profile transfers between two profiles BOTH in `profileIds` cancel out and are skipped,
 * while one-sided loans and transfers to profiles outside `profileIds` remain counted.
 * Returns `undefined` when nothing is open.
 */
export async function computeProfilesPeopleLoansNetWorth(
  d1: D1Database,
  userId: number,
  profileIds: readonly number[]
): Promise<PeopleLoansNetWorth | undefined> {
  if (profileIds.length === 0) return undefined;
  const selectedSet = new Set(profileIds);
  const summaries = await Promise.all(
    profileIds.map((pid) =>
      loadProfilePeopleSummary(d1, userId, pid, {
        excludeCounterpartProfiles: profileIds.length > 1 ? selectedSet : undefined,
      })
    )
  );
  return computePeopleLoansNetWorthMany(summaries);
}

/** Load the chronological ledger for one person (one-sided rows + linked household transfer legs). */
export async function loadPersonLedger(
  d1: D1Database,
  userId: number,
  profileId: number,
  personId: number,
  opts?: { ownProfileNamesOnly?: boolean }
) {
  const person = await db.first<PersonRecord>(
    d1,
    `SELECT id, profile_id, name, name_key, note, linked_profile_id, created_at, updated_at
       FROM people
      WHERE id = ? AND profile_id = ?`,
    personId,
    profileId
  );
  if (!person) return null;

  const defaultCurrency = (await configuredBaseCurrency(d1, profileId)) ?? 'EUR';
  const [oneSided, hh, catRows, acctRows] = await Promise.all([
    // Their loan rows, and the rows that forgive what they owed (a forgive row is theirs only).
    db.all<DbLoanRow>(
      d1,
      ledgerRowsSql(`${IN_LOAN_CATEGORY_SQL}
            AND l.person_id = ?2 AND l.forgives_person_id IS NULL
          UNION
         SELECT id FROM transactions WHERE profile_id = ?1 AND forgives_person_id = ?2`),
      profileId,
      personId
    ),
    person.linked_profile_id != null
      ? loadHouseholdContext(
          d1,
          userId,
          profileId,
          defaultCurrency,
          undefined,
          opts?.ownProfileNamesOnly
        )
      : Promise.resolve({
          profileNames: new Map<number, string>(),
          householdLegs: [] as HouseholdTransferLegForPerson[],
        }),
    person.linked_profile_id != null
      ? db.all<{ id: number; name: string }>(
          d1,
          'SELECT id, name FROM categories WHERE profile_id = ?',
          profileId
        )
      : Promise.resolve([]),
    person.linked_profile_id != null
      ? db.all<{ id: number; name: string }>(
          d1,
          'SELECT id, name FROM accounts WHERE profile_id = ?',
          profileId
        )
      : Promise.resolve([]),
  ]);

  const catNames = new Map(catRows.map((c) => [c.id, c.name]));
  const acctNames = new Map(acctRows.map((a) => [a.id, a.name]));
  const combined: PersonLedgerInputRow[] = oneSided.map(toLedgerInputRow);

  if (person.linked_profile_id != null) {
    for (const leg of hh.householdLegs) {
      if (leg.counterpart_profile_id !== person.linked_profile_id) continue;
      combined.push({
        ...leg,
        category_name: leg.category_id != null ? (catNames.get(leg.category_id) ?? null) : null,
        account_name: leg.account_id != null ? (acctNames.get(leg.account_id) ?? null) : null,
        loan_role: null,
        source: 'household_transfer',
      });
    }
  }

  const ledger = computePersonRowLedger(combined, person.name, defaultCurrency);
  return {
    person: {
      ...person,
      linked_profile_name:
        person.linked_profile_id != null
          ? (hh.profileNames.get(person.linked_profile_id) ?? null)
          : null,
    },
    rows: ledger.rows,
    balances: ledger.balances,
    last_date: ledger.last_date,
    flag_count: ledger.flag_count,
  };
}

/** Load unnamed loan rows (`holds_loans = 1`, `person_id IS NULL`, `transfer_group_id IS NULL`). */
export async function loadUnnamedLoanRows(d1: D1Database, profileId: number) {
  const defaultCurrency = (await configuredBaseCurrency(d1, profileId)) ?? 'EUR';
  const rows = await db.all<DbLoanRow>(
    d1,
    ledgerRowsSql(`${IN_LOAN_CATEGORY_SQL}
            AND l.person_id IS NULL AND l.forgives_person_id IS NULL`),
    profileId
  );
  const ledger = computePersonRowLedger(
    rows.map(toLedgerInputRow),
    PERSON_MESSAGES.notNamed,
    defaultCurrency
  );
  return {
    rows: ledger.rows,
    balances: ledger.balances,
    count: ledger.rows.length,
    last_date: ledger.last_date,
  };
}

/** Find an existing person in `profileId` by `name_key`, or create one if absent. */
export async function findOrCreatePerson(
  d1: D1Database,
  profileId: number,
  rawName: string
): Promise<PersonRecord> {
  const checked = accept(checkPersonCreate({ name: rawName }));
  const key = personNameKey(checked.name);
  const existing = await db.first<PersonRecord>(
    d1,
    'SELECT id, profile_id, name, name_key, note, linked_profile_id, created_at, updated_at FROM people WHERE profile_id = ? AND name_key = ?',
    profileId,
    key
  );
  if (existing) return existing;

  await db.run(
    d1,
    'INSERT OR IGNORE INTO people (profile_id, name, name_key, note) VALUES (?, ?, ?, ?)',
    profileId,
    checked.name,
    key,
    ''
  );
  const created = await db.first<PersonRecord>(
    d1,
    'SELECT id, profile_id, name, name_key, note, linked_profile_id, created_at, updated_at FROM people WHERE profile_id = ? AND name_key = ?',
    profileId,
    key
  );
  if (!created) throw new HttpError(500, 'Failed to create person');
  return created;
}

/** Merge `sourceId` into `intoId` within `profileId` atomically. */
export async function mergePeopleRecords(
  d1: D1Database,
  profileId: number,
  sourceId: number,
  intoId: number
): Promise<{
  source: PersonRecord;
  target: PersonRecord;
  merged_rows: number;
  merged_note: string;
  merged_linked_profile_id: number | null;
}> {
  if (!Number.isInteger(intoId) || intoId <= 0) {
    throw refuse({ into_person_id: PERSON_MESSAGES.mergeTarget });
  }
  if (intoId === sourceId) {
    throw refuse({ into_person_id: PERSON_MESSAGES.mergeSame });
  }
  const [source, target] = await Promise.all([
    db.first<PersonRecord>(
      d1,
      'SELECT id, profile_id, name, name_key, note, linked_profile_id, created_at, updated_at FROM people WHERE id = ? AND profile_id = ?',
      sourceId,
      profileId
    ),
    db.first<PersonRecord>(
      d1,
      'SELECT id, profile_id, name, name_key, note, linked_profile_id, created_at, updated_at FROM people WHERE id = ? AND profile_id = ?',
      intoId,
      profileId
    ),
  ]);
  if (!source) throw new HttpError(404, NOT_FOUND.person);
  if (!target) throw new HttpError(404, NOT_FOUND.targetPerson);

  const countRow = await db.first<{ c: number }>(
    d1,
    'SELECT COUNT(*) AS c FROM transactions WHERE profile_id = ? AND (person_id = ? OR forgives_person_id = ?)',
    profileId,
    source.id,
    source.id
  );
  const mergedRows = countRow?.c ?? 0;

  let mergedNote = target.note ?? '';
  const sourceNote = (source.note ?? '').trim();
  if (sourceNote) {
    if (!mergedNote.trim()) {
      mergedNote = sourceNote;
    } else if (mergedNote.trim() !== sourceNote) {
      const joined = `${mergedNote.trim()}\n${sourceNote}`;
      if (joined.length <= PERSON_NOTE_MAX) mergedNote = joined;
    }
  }
  const mergedLinked = target.linked_profile_id ?? source.linked_profile_id ?? null;

  const stmts: D1PreparedStatement[] = [
    d1
      .prepare(
        "UPDATE transactions SET person_id = ?, updated_at = datetime('now') WHERE profile_id = ? AND person_id = ?"
      )
      .bind(target.id, profileId, source.id),
    // Forgive rows follow their person, as loan rows do.
    d1
      .prepare(
        "UPDATE transactions SET forgives_person_id = ?, updated_at = datetime('now') WHERE profile_id = ? AND forgives_person_id = ?"
      )
      .bind(target.id, profileId, source.id),
  ];
  if (mergedNote !== (target.note ?? '') || mergedLinked !== (target.linked_profile_id ?? null)) {
    stmts.push(
      d1
        .prepare(
          "UPDATE people SET note = ?, linked_profile_id = ?, updated_at = datetime('now') WHERE id = ? AND profile_id = ?"
        )
        .bind(mergedNote, mergedLinked, target.id, profileId)
    );
  }
  stmts.push(
    d1.prepare('DELETE FROM people WHERE id = ? AND profile_id = ?').bind(source.id, profileId)
  );

  await d1.batch(stmts);
  return {
    source,
    target,
    merged_rows: mergedRows,
    merged_note: mergedNote,
    merged_linked_profile_id: mergedLinked,
  };
}

async function validateLinkedProfile(
  d1: D1Database,
  userId: number,
  profileId: number,
  linkedProfileId: number | null,
  excludePersonId?: number
): Promise<void> {
  if (linkedProfileId === null) return;
  if (linkedProfileId === profileId) {
    throw refuse({ linked_profile_id: PERSON_MESSAGES.linkedProfile });
  }
  if (!(await canAccessProfile(d1, userId, linkedProfileId, 'read'))) {
    throw refuse({ linked_profile_id: PERSON_MESSAGES.linkedProfile });
  }
  const clash =
    excludePersonId != null
      ? await db.first<{ id: number }>(
          d1,
          'SELECT id FROM people WHERE profile_id = ? AND linked_profile_id = ? AND id != ? LIMIT 1',
          profileId,
          linkedProfileId,
          excludePersonId
        )
      : await db.first<{ id: number }>(
          d1,
          'SELECT id FROM people WHERE profile_id = ? AND linked_profile_id = ? LIMIT 1',
          profileId,
          linkedProfileId
        );
  if (clash) {
    const fields = { linked_profile_id: PERSON_MESSAGES.linkedProfileTaken };
    throw new HttpError(409, summarizeFields(fields), fields);
  }
}

function rethrowUniqueConflict(err: unknown, attemptedName?: string): never {
  const msg = err instanceof Error ? err.message : String(err);
  if (/UNIQUE constraint failed/i.test(msg)) {
    if (/linked_profile_id/i.test(msg)) {
      throw new HttpError(409, PERSON_MESSAGES.linkedProfileTaken, {
        linked_profile_id: PERSON_MESSAGES.linkedProfileTaken,
      });
    }
    const fields = personNameTaken(attemptedName ?? 'that person');
    throw new HttpError(409, summarizeFields(fields), fields);
  }
  throw err;
}

// ── GET /api/people ───────────────────────────────────────────────────────────
peopleRoutes.get('/api/people', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const summary = await loadProfilePeopleSummary(c.env.DB, c.get('userId'), pid);
  return c.json(summary);
});

// ── POST /api/people ──────────────────────────────────────────────────────────
peopleRoutes.post('/api/people', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const input = accept(checkPersonCreate(await c.req.json().catch(() => ({}))));
  const key = personNameKey(input.name);

  const clash = await db.first<{ id: number; name: string }>(
    c.env.DB,
    'SELECT id, name FROM people WHERE profile_id = ? AND name_key = ? LIMIT 1',
    pid,
    key
  );
  if (clash) {
    const fields = personNameTaken(clash.name);
    throw new HttpError(409, summarizeFields(fields), fields);
  }

  await validateLinkedProfile(c.env.DB, c.get('userId'), pid, input.linked_profile_id);

  let res: D1Result;
  try {
    res = await db.run(
      c.env.DB,
      'INSERT INTO people (profile_id, name, name_key, note, linked_profile_id) VALUES (?, ?, ?, ?, ?)',
      pid,
      input.name,
      key,
      input.note,
      input.linked_profile_id
    );
  } catch (err) {
    rethrowUniqueConflict(err, input.name);
  }
  const created = await db.first<PersonRecord>(
    c.env.DB,
    'SELECT id, profile_id, name, name_key, note, linked_profile_id, created_at, updated_at FROM people WHERE id = ? AND profile_id = ?',
    res.meta.last_row_id,
    pid
  );
  return c.json(created, 201);
});

// ── GET /api/people/unnamed/rows (MUST be registered before /:id/rows) ────────
peopleRoutes.get('/api/people/unnamed/rows', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const result = await loadUnnamedLoanRows(c.env.DB, pid);
  return c.json(result);
});

// ── GET /api/people/:id/rows ──────────────────────────────────────────────────
peopleRoutes.get('/api/people/:id/rows', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const personId = parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(personId) || personId <= 0) throw new HttpError(404, NOT_FOUND.person);
  const result = await loadPersonLedger(c.env.DB, c.get('userId'), pid, personId);
  if (!result) throw new HttpError(404, NOT_FOUND.person);
  return c.json(result);
});

// ── PUT /api/people/:id ───────────────────────────────────────────────────────
peopleRoutes.put('/api/people/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const personId = parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(personId) || personId <= 0) throw new HttpError(404, NOT_FOUND.person);

  const existing = await db.first<PersonRecord>(
    c.env.DB,
    'SELECT id, profile_id, name, name_key, note, linked_profile_id, created_at, updated_at FROM people WHERE id = ? AND profile_id = ?',
    personId,
    pid
  );
  if (!existing) throw new HttpError(404, NOT_FOUND.person);

  const patch = accept(checkPersonEdit(await c.req.json().catch(() => ({})), existing));

  if (patch.name !== undefined) {
    const newKey = personNameKey(patch.name);
    const clash = await db.first<{ id: number; name: string }>(
      c.env.DB,
      'SELECT id, name FROM people WHERE profile_id = ? AND name_key = ? AND id != ? LIMIT 1',
      pid,
      newKey,
      personId
    );
    if (clash) {
      const fields = personNameTaken(clash.name);
      throw new HttpError(409, summarizeFields(fields), fields);
    }
  }

  if (patch.linked_profile_id !== undefined) {
    await validateLinkedProfile(c.env.DB, c.get('userId'), pid, patch.linked_profile_id, personId);
  }

  const updates: string[] = [];
  const params: unknown[] = [];
  if (patch.name !== undefined) {
    updates.push('name = ?', 'name_key = ?');
    params.push(patch.name, personNameKey(patch.name));
  }
  if (patch.note !== undefined) {
    updates.push('note = ?');
    params.push(patch.note);
  }
  if (patch.linked_profile_id !== undefined) {
    updates.push('linked_profile_id = ?');
    params.push(patch.linked_profile_id);
  }

  if (updates.length > 0) {
    updates.push("updated_at = datetime('now')");
    params.push(personId, pid);
    try {
      await db.run(
        c.env.DB,
        `UPDATE people SET ${updates.join(', ')} WHERE id = ? AND profile_id = ?`,
        ...params
      );
    } catch (err) {
      rethrowUniqueConflict(err, patch.name ?? existing.name);
    }
  }

  const updated = await db.first<PersonRecord>(
    c.env.DB,
    'SELECT id, profile_id, name, name_key, note, linked_profile_id, created_at, updated_at FROM people WHERE id = ? AND profile_id = ?',
    personId,
    pid
  );
  return c.json({ ok: true, person: updated });
});

// ── DELETE /api/people/:id ────────────────────────────────────────────────────
peopleRoutes.delete('/api/people/:id', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const personId = parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(personId) || personId <= 0) throw new HttpError(404, NOT_FOUND.person);

  const existing = await db.first<{ id: number }>(
    c.env.DB,
    'SELECT id FROM people WHERE id = ? AND profile_id = ?',
    personId,
    pid
  );
  if (!existing) throw new HttpError(404, NOT_FOUND.person);

  // A forgive row names the person too: deleting them would leave it forgiving no one.
  const used = await db.first<{ c: number }>(
    c.env.DB,
    'SELECT COUNT(*) AS c FROM transactions WHERE profile_id = ? AND (person_id = ? OR forgives_person_id = ?)',
    pid,
    personId,
    personId
  );
  if ((used?.c ?? 0) > 0) {
    throw new HttpError(409, PERSON_MESSAGES.inUse);
  }

  await db.run(c.env.DB, 'DELETE FROM people WHERE id = ? AND profile_id = ?', personId, pid);
  return c.json({ ok: true });
});

// ── POST /api/people/:id/merge ────────────────────────────────────────────────
peopleRoutes.post('/api/people/:id/merge', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const sourceId = parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(sourceId) || sourceId <= 0) throw new HttpError(404, NOT_FOUND.person);

  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const rawTarget = body.into_person_id;
  const intoId =
    typeof rawTarget === 'number'
      ? rawTarget
      : typeof rawTarget === 'string' && rawTarget.trim()
        ? Number(rawTarget.trim())
        : NaN;

  const result = await mergePeopleRecords(c.env.DB, pid, sourceId, intoId);
  return c.json({
    ok: true,
    merged_rows: result.merged_rows,
    into_person_id: result.target.id,
  });
});

// ── POST /api/people/:id/forgive ──────────────────────────────────────────────
// "Forgive the rest": what the person owes you in one currency becomes spending in a category you
// pick, dated the day you forgive it (shared/peopleForgive.ts). Deleting the row opens it again.
peopleRoutes.post('/api/people/:id/forgive', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const personId = parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(personId) || personId <= 0) throw new HttpError(404, NOT_FOUND.person);
  const body: unknown = await c.req.json().catch(() => ({}));

  const ledger = await loadPersonLedger(c.env.DB, c.get('userId'), pid, personId);
  if (!ledger) throw new HttpError(404, NOT_FOUND.person);
  const categories = await db.all<{ id: number; type: string; holds_loans: number | null }>(
    c.env.DB,
    'SELECT id, type, holds_loans FROM categories WHERE profile_id = ?',
    pid
  );
  const byId = new Map(categories.map((cat) => [cat.id, cat]));
  const input = accept(
    checkForgive(body, {
      today: localToday(c),
      balances: ledger.balances,
      categoryOf: (id) => byId.get(id) ?? null,
    })
  );
  const row = planForgive({
    input,
    person: ledger.person,
    baseCurrency: (await configuredBaseCurrency(c.env.DB, pid)) ?? 'EUR',
  });

  // No account, so no balance moves: the money left an account when it was lent.
  const res = await db.run(
    c.env.DB,
    `INSERT INTO transactions (description, amount, date, beneficiary, payor, category_id, currency,
        amount_local, means_of_payment, exchange_rate, type, notes, profile_id, account_id,
        transfer_account_id, person_id, loan_role, forgives_person_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    row.description,
    row.amount,
    row.date,
    row.beneficiary,
    row.payor,
    row.category_id,
    row.currency,
    row.amount_local,
    row.means_of_payment,
    row.exchange_rate,
    row.type,
    row.notes,
    pid,
    row.account_id,
    row.transfer_account_id,
    row.person_id,
    row.loan_role,
    row.forgives_person_id
  );
  const created = await db.first<Record<string, unknown>>(
    c.env.DB,
    'SELECT * FROM transactions WHERE id = ? AND profile_id = ?',
    res.meta.last_row_id,
    pid
  );
  await recalcGoalsByCategory(c.env.DB, row.category_id, [pid]);

  const after = await loadPersonLedger(c.env.DB, c.get('userId'), pid, personId);
  return c.json(
    { transaction: created, person_id: personId, balances: after?.balances ?? [] },
    201
  );
});
