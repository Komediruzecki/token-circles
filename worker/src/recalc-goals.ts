import * as db from './db';
import { dayOfInstant } from './local-date';

// Category-linked savings goals: current_amount = sum of the linked category's
// transactions, in the user's BASE currency (amount_local), counting only rows dated
// on/after the goal's tracking_start_date (falling back to its creation day). This keeps
// pre-existing category history from instantly overfilling a freshly-linked goal. The creation
// day is the day created_at falls on in `timeZone`, the requester's: created_at is a UTC instant,
// and its first ten characters are UTC's date, a day early or late for most of the world.
//
// SCOPED to the active profile(s): without the profile predicate a forged/foreign
// category_id would let one user's write recompute (and corrupt) another user's goal.
export async function recalcGoalsByCategory(
  d1: D1Database,
  categoryId: number | null,
  pids: number[],
  timeZone: string
): Promise<void> {
  for (const [id, amount] of await goalAmountsByCategory(d1, categoryId, pids, timeZone)) {
    await db.update(d1, 'savings_goals', { current_amount: amount }, 'id = ?', id);
  }
}

/** What recalcGoalsByCategory would write, by goal id, without writing it. */
async function goalAmountsByCategory(
  d1: D1Database,
  categoryId: number | null,
  pids: number[],
  timeZone: string
): Promise<Map<number, number>> {
  const amounts = new Map<number, number>();
  if (!categoryId || pids.length === 0) return amounts;
  const inClause = db.inList(pids);
  const goals = await db.all<{
    id: number;
    category_id: number | null;
    tracking_start_date: string | null;
    created_at: string | null;
  }>(
    d1,
    `SELECT id, category_id, tracking_start_date, created_at
       FROM savings_goals WHERE category_id = ? AND profile_id ${inClause.sql}`,
    categoryId,
    inClause.param
  );
  for (const g of goals) {
    if (!g.category_id) continue;
    const start = g.tracking_start_date || dayOfInstant(g.created_at, timeZone) || '0000-01-01';
    const total = await db.first<{ total: number }>(
      d1,
      `SELECT COALESCE(SUM(ABS(COALESCE(amount_local, amount))), 0) AS total
         FROM transactions
         WHERE category_id = ? AND profile_id ${inClause.sql} AND date >= ?`,
      g.category_id,
      inClause.param,
      start
    );
    amounts.set(g.id, total?.total ?? 0);
  }
  return amounts;
}

// Recompute every category-linked goal for the given profile(s). Called when the Goals
// page loads so progress is always fresh — it doesn't rely on every transaction/category
// mutation having gone through a recalc path (imports, bulk edits, direct writes, or an
// older client could otherwise leave a stale current_amount until the next reload).
export async function recalcAllGoals(
  d1: D1Database,
  pids: number[],
  timeZone: string
): Promise<void> {
  if (pids.length === 0) return;
  const inClause = db.inList(pids);
  const cats = await db.all<{ category_id: number }>(
    d1,
    `SELECT DISTINCT category_id FROM savings_goals
       WHERE category_id IS NOT NULL AND profile_id ${inClause.sql}`,
    inClause.param
  );
  for (const { category_id } of cats) {
    await recalcGoalsByCategory(d1, category_id, pids, timeZone);
  }
}

/**
 * The amounts recalcAllGoals would write for the given profile(s), by goal id, without writing.
 * For a reader who may not change the goals: a member of a View only profile sees fresh progress,
 * and the owner's rows stay as they are.
 */
export async function freshGoalAmounts(
  d1: D1Database,
  pids: number[],
  timeZone: string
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
    for (const [id, amount] of await goalAmountsByCategory(d1, category_id, pids, timeZone)) {
      amounts.set(id, amount);
    }
  }
  return amounts;
}
