/**
 * Plan B: category `exclude_from_totals` (migration 0042) across Worker REST, MCP, and backups.
 *
 * - Categories marked `exclude_from_totals = 1` are omitted from income/expense totals, charts,
 *   and reports by default unless `?include_excluded=1` is passed.
 * - Account balances, net worth, and `momBalanceDelta` remain untouched.
 * - Responses include `dataScope` disclosing exact excluded categories and period sums whenever
 *   exclusions are configured (and omit `dataScope` when none exist so existing payloads stay
 *   unchanged).
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { mintApiToken } from '../src/apitoken';
import { exportBackup, restoreBackup } from '../src/backup';
import { sessionCookie } from './helpers/session';

const USER = 9620;
const PROFILE = 96200;

let cookie = '';
let mcpToken = '';

const headers = () => ({
  Cookie: cookie,
  'Content-Type': 'application/json',
  'X-Profile-Id': String(PROFILE),
});

async function callMcp(name: string, args: Record<string, unknown>): Promise<any> {
  const res = await SELF.fetch('https://api.example.com/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${mcpToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  return ((await res.json()) as any).result;
}

beforeEach(async () => {
  for (const t of [
    'budgets',
    'transactions',
    'account_balance_history',
    'accounts',
    'categories',
    'api_tokens',
    'profiles',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'excl@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1, 'advanced')"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Personal')").bind(
      PROFILE,
      USER
    ),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
  mcpToken = (
    await mintApiToken(env.DB, USER, {
      name: 'excl-reader',
      scopes: ['read'],
      defaultProfileId: PROFILE,
    })
  ).secret;
});

describe('migration 0042 schema', () => {
  it('adds exclude_from_totals INTEGER NOT NULL DEFAULT 0 on categories', async () => {
    const { results } = await env.DB.prepare('PRAGMA table_info(categories)').all<{
      name: string;
      type: string;
      notnull: number;
      dflt_value: unknown;
    }>();
    const col = results.find((c) => c.name === 'exclude_from_totals');
    expect(col).toMatchObject({ type: 'INTEGER', notnull: 1, dflt_value: '0' });
  });
});

describe('category exclude_from_totals across Worker routes, MCP, and backups', () => {
  async function seedData() {
    const post = async (path: string, body: Record<string, unknown>) => {
      const res = await SELF.fetch(`https://example.com${path}`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify(body),
      });
      expect(res.status, `POST ${path}`).toBeLessThan(300);
      return (await res.json()) as any;
    };

    const acct = await post('/api/accounts', {
      name: 'Everyday',
      type: 'giro',
      currency: 'EUR',
      balance: 1000,
    });
    const groceries = await post('/api/categories', {
      name: 'Groceries',
      type: 'expense',
      color: '#22c55e',
    });
    const salary = await post('/api/categories', {
      name: 'Salary',
      type: 'income',
      color: '#3b82f6',
    });
    const borrowed = await post('/api/categories', {
      name: 'Borrowed',
      type: 'expense',
      color: '#f59e0b',
      exclude_from_totals: true,
    });
    const reimburse = await post('/api/categories', {
      name: 'Reimbursements',
      type: 'income',
      color: '#a855f7',
      exclude_from_totals: true,
    });

    await post('/api/transactions', {
      description: 'Paycheck',
      amount: 3000,
      date: '2026-03-01',
      type: 'income',
      category_id: salary.id,
      account_id: acct.id,
    });
    await post('/api/transactions', {
      description: 'Supermarket',
      amount: 200,
      date: '2026-03-05',
      type: 'expense',
      category_id: groceries.id,
      account_id: acct.id,
    });
    await post('/api/transactions', {
      description: 'Lent friend cash',
      amount: 600,
      date: '2026-03-10',
      type: 'expense',
      category_id: borrowed.id,
      account_id: acct.id,
    });
    await post('/api/transactions', {
      description: 'Friend paid back',
      amount: 400,
      date: '2026-03-15',
      type: 'income',
      category_id: reimburse.id,
      account_id: acct.id,
    });
    await post('/api/budgets', {
      category_id: borrowed.id,
      amount: 500,
      period: 'monthly',
      start_date: '2026-03-01',
    });
    await post('/api/budgets', {
      category_id: groceries.id,
      amount: 300,
      period: 'monthly',
      start_date: '2026-03-01',
    });

    return { acct, groceries, salary, borrowed, reimburse };
  }

  it('excludes flagged categories from dashboard, analytics, and reports while keeping balances intact', async () => {
    const { borrowed } = await seedData();
    const get = async (path: string) => {
      const res = await SELF.fetch(`https://example.com${path}`, { headers: headers() });
      expect(res.status, `GET ${path}`).toBe(200);
      return (await res.json()) as any;
    };

    // Account balance includes ALL transactions: 1000 + 3000 - 200 - 600 + 400 = 3600
    // Balance delta in March: +3000 - 200 - 600 + 400 = +2600
    const dash = await get('/api/dashboard?month=3&year=2026');
    expect(dash.totalIncome).toBe(3000);
    expect(dash.totalExpenses).toBe(200);
    expect(dash.balance).toBe(3600);
    expect(dash.momBalanceDelta).toBe(2600);
    expect(dash.expenseByCategory).toEqual([
      { category_name: 'Groceries', category_color: '#22c55e', total: 200 },
    ]);
    expect(dash.dataScope).toMatchObject({
      includeExcluded: false,
      excludedIncome: 400,
      excludedExpense: 600,
      excludedCount: 2,
    });
    expect(dash.dataScope.excludedCategories.map((c: any) => c.name)).toEqual([
      'Borrowed',
      'Reimbursements',
    ]);

    // With ?include_excluded=1, totals include Borrowed & Reimbursements; balance stays 3600.
    const dashAll = await get('/api/dashboard?month=3&year=2026&include_excluded=1');
    expect(dashAll.totalIncome).toBe(3400);
    expect(dashAll.totalExpenses).toBe(800);
    expect(dashAll.balance).toBe(3600);
    expect(dashAll.dataScope.includeExcluded).toBe(true);

    // Net worth timeline is always untouched by category exclusions.
    const nw = await get('/api/dashboard/net-worth');
    expect(nw.totalNetWorth).toBe(3600);

    // /api/stats/monthly excludes by default, includes with ?include_excluded=1.
    const stats = await get('/api/stats/monthly?months=24');
    expect(stats.find((r: any) => r.month === '2026-03')).toMatchObject({
      income: 3000,
      expense: 200,
    });
    const statsAll = await get('/api/stats/monthly?months=24&include_excluded=1');
    expect(statsAll.find((r: any) => r.month === '2026-03')).toMatchObject({
      income: 3400,
      expense: 800,
    });

    // Analytics endpoints exclude by default and honor ?include_excluded=1.
    const trends = await get('/api/analytics/category-trends?year=2026&type=expense');
    expect(trends.datasets.map((d: any) => d.category)).toEqual(['Groceries']);
    expect(trends.dataScope.excludedExpense).toBe(600);
    const trendsAll = await get(
      '/api/analytics/category-trends?year=2026&type=expense&include_excluded=1'
    );
    expect(trendsAll.datasets.map((d: any) => d.category)).toEqual(['Borrowed', 'Groceries']);

    const heatmap = await get('/api/analytics/daily-heatmap?year=2026&type=expense');
    expect(heatmap.dates).toEqual({ '2026-03-05': 200 });
    const heatmapAll = await get(
      '/api/analytics/daily-heatmap?year=2026&type=expense&include_excluded=1'
    );
    expect(heatmapAll.dates).toEqual({ '2026-03-05': 200, '2026-03-10': 600 });

    const sankey = await get('/api/analytics/sankey?year=2026&month=3');
    expect(sankey.nodes.map((n: any) => n.name)).not.toContain('Borrowed');
    const sankeyAll = await get('/api/analytics/sankey?year=2026&month=3&include_excluded=1');
    expect(sankeyAll.nodes.map((n: any) => n.name)).toContain('Borrowed');

    // Reports exclude by default and honor ?include_excluded=1.
    const pl = await get('/api/reports/pl-summary?year=2026');
    expect(pl.income.total).toBe(3000);
    expect(pl.expenses.total).toBe(200);
    expect(pl.dataScope.excludedExpense).toBe(600);
    const plAll = await get('/api/reports/pl-summary?year=2026&include_excluded=1');
    expect(plAll.income.total).toBe(3400);
    expect(plAll.expenses.total).toBe(800);

    // Toggling exclude_from_totals back to false via PUT includes Borrowed again.
    const putRes = await SELF.fetch(`https://example.com/api/categories/${borrowed.id}`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({ exclude_from_totals: false }),
    });
    expect(putRes.status).toBe(200);
    const afterToggle = await get('/api/dashboard?month=3&year=2026');
    expect(afterToggle.totalExpenses).toBe(800);
    expect(afterToggle.totalIncome).toBe(3000);
  });

  it('exposes exclude_from_totals in MCP read tools and preserves it across backup/restore', async () => {
    await seedData();

    const ref = await callMcp('list_reference_data', {});
    const borrowedCat = ref.structuredContent.categories.find((c: any) => c.name === 'Borrowed');
    expect(borrowedCat.exclude_from_totals).toBe(1);

    const sumDefault = await callMcp('summarize_spending', {
      type: 'expense',
      from: '2026-03-01',
      to: '2026-03-31',
    });
    expect(sumDefault.structuredContent.grandTotal).toBe(200);
    expect(sumDefault.structuredContent.dataScope.excludedExpense).toBe(600);

    const sumAll = await callMcp('summarize_spending', {
      type: 'expense',
      from: '2026-03-01',
      to: '2026-03-31',
      includeExcluded: true,
    });
    expect(sumAll.structuredContent.grandTotal).toBe(800);

    const overview = await callMcp('get_overview', { month: '2026-03' });
    expect(overview.structuredContent.month.income).toBe(3000);
    expect(overview.structuredContent.month.expense).toBe(200);
    expect(overview.structuredContent.netWorth).toBe(3600);

    // Backup export + restore preserves exclude_from_totals.
    const snapshot = await exportBackup(env, USER, [PROFILE]);
    const exportedBorrowed = snapshot.categories.find((c) => c.name === 'Borrowed');
    expect(exportedBorrowed?.exclude_from_totals).toBe(1);

    const restored = await restoreBackup(env, USER, snapshot);
    expect(restored.profiles_restored).toBe(1);
    const restoredRow = await env.DB.prepare(
      "SELECT exclude_from_totals FROM categories WHERE profile_id = ? AND name = 'Borrowed'"
    )
      .bind(restored.first_profile_id)
      .first<{ exclude_from_totals: number }>();
    expect(restoredRow?.exclude_from_totals).toBe(1);
  });
});
