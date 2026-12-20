import * as db from './db';
import { dayOfInstant, isTimeZone } from '../../shared/calendarDate';

// Category-linked savings goals: current_amount = sum of the linked category's
// transactions, in the user's BASE currency (amount_local), counting only rows dated
// on/after the goal's tracking_start_date. This keeps pre-existing category history from
// instantly overfilling a freshly-linked goal.
//
// A goal is stamped with its start day when it is made, in its maker's zone (routes/savings-goals.ts,
// shared/goalSchema.ts: today). One without a stamp (made before the column, restored from an old
// backup) starts on the day it was made on its owner's calendar: created_at is a UTC instant, its
// first ten characters are UTC's date, and the requester's zone would differ between household
// members and API clients, each overwriting the other's amount. The first write stamps that day, so
// every later read agrees.
//
// SCOPED to the active profile(s): without the profile predicate a forged/foreign
// category_id would let one user's write recompute (and corrupt) another user's goal.
export async function recalcGoalsByCategory(
  d1: D1Database,
  categoryId: number | null,
  pids: number[]
): Promise<void> {
  for (const [id, { amount, stamp }] of await goalAmountsByCategory(d1, categoryId, pids)) {
    await db.update(
      d1,
      'savings_goals',
      stamp === null
        ? { current_amount: amount }
        : { current_amount: amount, tracking_start_date: stamp },
      'id = ?',
      id
    );
  }
}

/**
 * What recalcGoalsByCategory would write, by goal id, without writing it: the amount, and the start
 * day to stamp on a goal that has none (null when it has one).
 */
async function goalAmountsByCategory(
  d1: D1Database,
  categoryId: number | null,
  pids: number[]
): Promise<Map<number, { amount: number; stamp: string | null }>> {
  const amounts = new Map<number, { amount: number; stamp: string | null }>();
  if (!categoryId || pids.length === 0) return amounts;
  const inClause = db.inList(pids);
  const goals = await db.all<{
    id: number;
    category_id: number | null;
    tracking_start_date: string | null;
    created_at: string | null;
    owner_zone: string | null;
  }>(
    d1,
    `SELECT g.id, g.category_id, g.tracking_start_date, g.created_at, u.time_zone AS owner_zone
       FROM savings_goals g
       JOIN profiles p ON p.id = g.profile_id
       LEFT JOIN users u ON u.id = p.user_id
      WHERE g.category_id = ? AND g.profile_id ${inClause.sql}`,
    categoryId,
    inClause.param
  );
  for (const g of goals) {
    if (!g.category_id) continue;
    const made = g.tracking_start_date
      ? ''
      : dayOfInstant(g.created_at, isTimeZone(g.owner_zone) ? g.owner_zone : 'UTC');
    const start = g.tracking_start_date || made || '0000-01-01';
    const total = await db.first<{ total: number }>(
      d1,
      `SELECT COALESCE(SUM(ABS(COALESCE(amount_local, amount))), 0) AS total
         FROM transactions
         WHERE category_id = ? AND profile_id ${inClause.sql} AND date >= ?`,
      g.category_id,
      inClause.param,
      start
    );
    amounts.set(g.id, { amount: total?.total ?? 0, stamp: made || null });
  }
  return amounts;
}

// Recompute every category-linked goal for the given profile(s). Called when the Goals
// page loads so progress is always fresh — it doesn't rely on every transaction/category
// mutation having gone through a recalc path (imports, bulk edits, direct writes, or an
// older client could otherwise leave a stale current_amount until the next reload).
export async function recalcAllGoals(d1: D1Database, pids: number[]): Promise<void> {
  if (pids.length === 0) return;
  const inClause = db.inList(pids);
  const cats = await db.all<{ category_id: number }>(
    d1,
    `SELECT DISTINCT category_id FROM savings_goals
       WHERE category_id IS NOT NULL AND profile_id ${inClause.sql}`,
    inClause.param
  );
  for (const { category_id } of cats) {
    await recalcGoalsByCategory(d1, category_id, pids);
  }
}

/**
 * The amounts recalcAllGoals would write for the given profile(s), by goal id, without writing.
 * For a reader who may not change the goals: a member of a View only profile sees fresh progress,
 * and the owner's rows stay as they are.
 */
export async function freshGoalAmounts(
  d1: D1Database,
  pids: number[]
): Promise<Map<number, number>> {
  const amounts = new Map<number, number>();
  if (pids.length === 0) return amounts;
  const inClause = db.inList(pids);
  const cats = await db.all<{ category_id: number }>(
    d1,
    `SELECT DISTINCT category_id FROM savings_goals
       WHERE category_id IS NOT NULL AND profile_id ${inClause.sql}`,
    inClause.param
  );
  for (const { category_id } of cats) {
    for (const [id, { amount }] of await goalAmountsByCategory(d1, category_id, pids)) {
      amounts.set(id, amount);
    }
  }
  return amounts;
}
