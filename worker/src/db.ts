// Thin async data-access helpers over D1 — the Worker analog of
// backend/repositories/baseRepo.js. D1 is SQLite, so the SQL is identical; only
// the API is async (prepare().bind().all()/first()/run()).
//
// Identifier validation mirrors the backend's _validateTable/_validateColumns so
// the same SQL-injection guard applies to any interpolated table/column names.

const IDENT = /^[a-zA-Z0-9_]+$/;

function assertIdent(name: string): void {
  if (!IDENT.test(name)) throw new Error(`Invalid identifier: ${name}`);
}

/**
 * Transient D1 failures worth retrying on a READ: the `d1 export` backup lock (see the
 * pre-migration backup in .github/workflows/deploy-worker.yml — "D1_ERROR: Currently processing a
 * long-running export"), plus connection blips and the storage reset a Worker code update causes.
 * Reads are idempotent, so retrying any of these just re-runs the same query once the blip clears.
 */
export function isTransientD1Error(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!msg) return false;
  return (
    isExportLock(msg) ||
    /Network connection lost/i.test(msg) ||
    /storage caused object to be reset/i.test(msg) ||
    /reset because its code was updated/i.test(msg)
  );
}

/**
 * The export lock specifically rejects a statement BEFORE it runs, so retrying is exactly-once
 * safe even for a WRITE. The other transient errors can strike after a write has committed but
 * before its response arrives, so retrying those on a write risks a duplicate — writes retry only
 * this one.
 */
function isExportLock(msg: string): boolean {
  return /long-running export/i.test(msg);
}

// Bounded backoff (~2s total) — long enough to ride out a small DB's export, short enough not to
// hold a request open. A longer lock falls through to the 503 mapping in index.ts.
const D1_RETRY_DELAYS_MS = [150, 300, 600, 1000];

async function withD1Retry<T>(
  op: () => Promise<T>,
  retriable: (err: unknown) => boolean = isTransientD1Error
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= D1_RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await op();
    } catch (err) {
      lastErr = err;
      if (!retriable(err) || attempt === D1_RETRY_DELAYS_MS.length) break;
      await new Promise((resolve) => setTimeout(resolve, D1_RETRY_DELAYS_MS[attempt]));
    }
  }
  throw lastErr;
}

/** Retry predicate for writes — only the export lock (see isExportLock), never a mid-write blip. */
function isRetriableWriteError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return isExportLock(msg);
}

export async function all<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<T[]> {
  const { results } = await withD1Retry(() =>
    db
      .prepare(sql)
      .bind(...params)
      .all<T>()
  );
  return results ?? [];
}

export async function first<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<T | null> {
  return (
    (await withD1Retry(() =>
      db
        .prepare(sql)
        .bind(...params)
        .first<T>()
    )) ?? null
  );
}

/**
 * An IN list bound as ONE parameter: `WHERE profile_id ${list.sql}` with `list.param` in its place
 * among the binds. D1 refuses a statement with more than 100 bound parameters
 * (`D1_ERROR: too many SQL variables at offset ...: SQLITE_ERROR`), so a list built one `?` per id
 * broke every query once a person had about 100 profiles, categories or rows in it. The list goes
 * in as a JSON array and json_each reads it back as rows; an empty list matches nothing, as
 * `IN ()` did.
 */
export function inList(values: readonly unknown[]): { sql: string; param: string } {
  return { sql: 'IN (SELECT value FROM json_each(?))', param: JSON.stringify(values) };
}

/**
 * `inList` for a list that mostly holds one value, such as the profiles in view. One value is an
 * equality: SQLite then reads an index in its own order and stops at a LIMIT, where a list makes
 * it fetch and sort every match first. Not for `NOT IN`.
 */
export function inListOrOne(values: readonly unknown[]): { sql: string; param: unknown } {
  return values.length === 1 ? { sql: '= ?', param: values[0] } : inList(values);
}

/** At most this many statements go in one D1 batch. */
const STATEMENTS_PER_BATCH = 100;

/**
 * Statement groups in D1 batches, never splitting a group: a batch lands whole or not at all, so
 * a group does too. The results come back in the order of the statements, so a caller can read
 * the id each insert made, and whether a group landed.
 */
export async function batchInGroups(
  DB: D1Database,
  groups: ReadonlyArray<readonly D1PreparedStatement[]>
): Promise<D1Result[]> {
  const results: D1Result[] = [];
  let batch: D1PreparedStatement[] = [];
  for (const group of groups) {
    if (batch.length > 0 && batch.length + group.length > STATEMENTS_PER_BATCH) {
      results.push(...(await DB.batch(batch)));
      batch = [];
    }
    batch.push(...group);
  }
  if (batch.length > 0) results.push(...(await DB.batch(batch)));
  return results;
}

/**
 * True when the given account id exists and belongs to `profileId`. Used to
 * reject client-supplied account_id / transfer_account_id values that reference
 * another user's account (IDOR guard). Rejects non-integer / non-positive ids
 * before touching the DB.
 */
export async function accountBelongsToProfile(
  db: D1Database,
  accountId: number,
  profileId: number
): Promise<boolean> {
  if (!Number.isInteger(accountId) || accountId <= 0) return false;
  const row = await first<{ id: number }>(
    db,
    'SELECT id FROM accounts WHERE id = ? AND profile_id = ?',
    accountId,
    profileId
  );
  return row !== null;
}

export async function categoryBelongsToProfile(
  db: D1Database,
  categoryId: number,
  profileId: number
): Promise<boolean> {
  if (!Number.isInteger(categoryId) || categoryId <= 0) return false;
  const row = await first<{ id: number }>(
    db,
    'SELECT id FROM categories WHERE id = ? AND profile_id = ?',
    categoryId,
    profileId
  );
  return row !== null;
}

export async function personBelongsToProfile(
  db: D1Database,
  personId: number,
  profileId: number
): Promise<boolean> {
  if (!Number.isInteger(personId) || personId <= 0) return false;
  const row = await first<{ id: number }>(
    db,
    'SELECT id FROM people WHERE id = ? AND profile_id = ?',
    personId,
    profileId
  );
  return row !== null;
}

/** Whether the loan is the profile's: a bill pays only a loan of its own profile. */
export async function loanBelongsToProfile(
  db: D1Database,
  loanId: number,
  profileId: number
): Promise<boolean> {
  if (!Number.isInteger(loanId) || loanId <= 0) return false;
  const row = await first<{ id: number }>(
    db,
    'SELECT id FROM loans WHERE id = ? AND profile_id = ?',
    loanId,
    profileId
  );
  return row !== null;
}

/**
 * Whether another bill of the profile names the loan: a loan has one payment bill, the one the
 * Loans page reads its payments from. `exceptBillId` is the bill being saved.
 */
export async function loanHasAnotherBill(
  db: D1Database,
  loanId: number,
  profileId: number,
  exceptBillId: number | null
): Promise<boolean> {
  const row = await first<{ id: number }>(
    db,
    'SELECT id FROM bills WHERE loan_id = ? AND profile_id = ? AND id != ? LIMIT 1',
    loanId,
    profileId,
    exceptBillId ?? 0
  );
  return row !== null;
}

export async function run(db: D1Database, sql: string, ...params: unknown[]): Promise<D1Result> {
  // Writes retry ONLY the export lock (rejected before commit) — see isRetriableWriteError.
  return withD1Retry(
    () =>
      db
        .prepare(sql)
        .bind(...params)
        .run(),
    isRetriableWriteError
  );
}

/** A batch of writes, all or none, retried as `run` retries one: only on the export lock. */
export async function batch(
  db: D1Database,
  statements: D1PreparedStatement[]
): Promise<D1Result[]> {
  return withD1Retry(() => db.batch(statements), isRetriableWriteError);
}

/** INSERT helper — validates table + column identifiers, parameterizes values. */
export async function insert(
  db: D1Database,
  table: string,
  data: Record<string, unknown>
): Promise<D1Result> {
  assertIdent(table);
  const keys = Object.keys(data);
  keys.forEach(assertIdent);
  const placeholders = keys.map(() => '?').join(', ');
  const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`;
  return run(db, sql, ...Object.values(data));
}

/** UPDATE helper — `where` is a required SQL fragment with ? placeholders. */
export async function update(
  db: D1Database,
  table: string,
  data: Record<string, unknown>,
  where: string,
  ...params: unknown[]
): Promise<D1Result> {
  assertIdent(table);
  const cols = Object.keys(data);
  cols.forEach(assertIdent);
  const sets = cols.map((k) => `${k} = ?`).join(', ');
  return run(db, `UPDATE ${table} SET ${sets} WHERE ${where}`, ...Object.values(data), ...params);
}

/** The UPDATE `update` runs, as a statement to put in a batch. */
export function updateStatement(
  db: D1Database,
  table: string,
  data: Record<string, unknown>,
  where: string,
  ...params: unknown[]
): D1PreparedStatement {
  assertIdent(table);
  const cols = Object.keys(data);
  cols.forEach(assertIdent);
  const sets = cols.map((k) => `${k} = ?`).join(', ');
  return db
    .prepare(`UPDATE ${table} SET ${sets} WHERE ${where}`)
    .bind(...Object.values(data), ...params);
}

/** DELETE helper — `where` is required. */
export async function del(
  db: D1Database,
  table: string,
  where: string,
  ...params: unknown[]
): Promise<D1Result> {
  assertIdent(table);
  return run(db, `DELETE FROM ${table} WHERE ${where}`, ...params);
}
