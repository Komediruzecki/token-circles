/**
 * Worker-side helpers for category `exclude_from_totals` filtering and `dataScope` summaries.
 */
import type { Context } from 'hono';
import * as db from './db';
import {
  buildDataScopeSummary,
  parseIncludeExcluded,
  type DataScopeSummary,
} from '../../shared/dataScope';
import { tagFilterClause } from './tag-filter';
import { internalTransferNettingSql } from './cross-profile-netting';

export function includeExcludedFromRequest(c: Context): boolean {
  return parseIncludeExcluded(c.req.query('include_excluded'));
}

/**
 * SQL predicate that omits rows whose joined category has `exclude_from_totals = 1`.
 * Uncategorized rows (`category_id IS NULL`) yield `COALESCE(NULL, 0) = 0`, so they remain
 * included. When `includeExcluded` is true, returns an empty string.
 */
export function excludeCategorySql(includeExcluded: boolean, catAlias = 'c'): string {
  return includeExcluded ? '' : ` AND COALESCE(${catAlias}.exclude_from_totals, 0) = 0`;
}

export interface DataScopeQueryOptions {
  startDate: string;
  endDate: string;
  /** When true, compares `t.date < endDate` instead of `t.date <= endDate`. */
  exclusiveEnd?: boolean;
  /** Restrict excluded-sum aggregation to one transaction type (e.g. 'expense' or 'income'). */
  type?: 'income' | 'expense';
  /** Optional active tag filter so excluded sums reflect the same tag scope. */
  tagId?: number | null;
}

/**
 * Compute the `DataScopeSummary` for the selected profiles over `[startDate, endDate]`.
 * Returns `undefined` when no categories are marked excluded and `includeExcluded` is false,
 * keeping API payloads unchanged for profiles without category exclusions.
 */
export async function queryDataScopeSummary(
  d1: D1Database,
  pids: readonly number[],
  opts: DataScopeQueryOptions,
  includeExcluded: boolean
): Promise<DataScopeSummary | undefined> {
  if (pids.length === 0) return includeExcluded ? buildDataScopeSummary([], true) : undefined;
  const inClause = pids.map(() => '?').join(',');
  const excludedCats = await db.all<{ id: number; name: string; type: string }>(
    d1,
    `SELECT id, name, type FROM categories WHERE profile_id IN (${inClause}) AND COALESCE(exclude_from_totals, 0) = 1`,
    ...pids
  );

  if (excludedCats.length === 0) {
    return includeExcluded ? buildDataScopeSummary([], true) : undefined;
  }

  const endOp = opts.exclusiveEnd ? '<' : '<=';
  const typeClause = opts.type ? ' AND t.type = ?' : " AND t.type IN ('income', 'expense')";
  const tagFilter = tagFilterClause(opts.tagId ?? null, pids, 't');
  const netT = internalTransferNettingSql('t', pids);
  const params: unknown[] = [...pids, opts.startDate, opts.endDate];
  if (opts.type) params.push(opts.type);
  params.push(...tagFilter.params, ...netT.params);

  const sums = await db.all<{
    category_id: number;
    type: string;
    total: number | null;
    count: number | null;
  }>(
    d1,
    `SELECT t.category_id, t.type, SUM(COALESCE(t.amount_local, t.amount)) as total, COUNT(*) as count
       FROM transactions t
       JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
      WHERE t.profile_id IN (${inClause})
        AND COALESCE(c.exclude_from_totals, 0) = 1
        AND t.date >= ? AND t.date ${endOp} ?${typeClause}${tagFilter.sql}${netT.clause}
      GROUP BY t.category_id, t.type`,
    ...params
  );

  const byId = new Map<
    number,
    { id: number; name: string; type: string; income: number; expense: number; count: number }
  >();
  for (const cat of excludedCats) {
    byId.set(cat.id, {
      id: cat.id,
      name: cat.name,
      type: cat.type,
      income: 0,
      expense: 0,
      count: 0,
    });
  }
  for (const row of sums) {
    const entry = byId.get(row.category_id);
    if (!entry) continue;
    const total = row.total ?? 0;
    if (row.type === 'income') entry.income += total;
    else if (row.type === 'expense') entry.expense += total;
    entry.count += row.count ?? 0;
  }

  return buildDataScopeSummary([...byId.values()], includeExcluded);
}
