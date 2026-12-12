/**
 * Plan E: `?tagId=` filtering across Dashboard, Analytics, and MCP `summarize_spending`.
 *
 * - Supports one-click tag / Company P&L filtering across `/api/dashboard`,
 *   `/api/dashboard/summary`, `/api/dashboard/charts`, `/api/stats/monthly`, and
 *   `/api/analytics/{category-trends,daily-heatmap,distinct-years,sankey}`.
 * - Keeps account balances and `momBalanceDelta` untouched on `/api/dashboard`.
 * - Enforces profile isolation: passing another profile's `tagId` never leaks rows.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { mintApiToken } from '../src/apitoken';
import { sessionCookie } from './helpers/session';

const USER = 9630;
const PROFILE = 96300;
const OTHER_PROFILE = 96301;

let cookie = '';
let mcpToken = '';

const headers = (profileId = PROFILE) => ({
  Cookie: cookie,
  'Content-Type': 'application/json',
  'X-Profile-Id': String(profileId),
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
    'transaction_tags',
    'tags',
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
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'tagfilter@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1, 'advanced')"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Personal')").bind(
      PROFILE,
      USER
    ),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Side')").bind(
      OTHER_PROFILE,
      USER
    ),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
  mcpToken = (
    await mintApiToken(env.DB, USER, {
      name: 'tag-reader',
      scopes: ['read'],
      defaultProfileId: PROFILE,
    })
  ).secret;
});

describe('?tagId= filtering on Worker Dashboard, Analytics, and MCP', () => {
  it('filters KPIs, charts, and MCP summaries to one tag while keeping balances intact and enforcing profile isolation', async () => {
    const post = async (path: string, body: Record<string, unknown>, profileId = PROFILE) => {
      const res = await SELF.fetch(`https://example.com${path}`, {
        method: 'POST',
        headers: headers(profileId),
        body: JSON.stringify(body),
      });
      expect(res.status, `POST ${path}`).toBeLessThan(300);
      return (await res.json()) as any;
    };
    const get = async (path: string, profileId = PROFILE) => {
      const res = await SELF.fetch(`https://example.com${path}`, { headers: headers(profileId) });
      expect(res.status, `GET ${path}`).toBe(200);
      return (await res.json()) as any;
    };

    const acct = await post('/api/accounts', {
      name: 'Main Giro',
      type: 'giro',
      currency: 'EUR',
      balance: 500,
    });
    const software = await post('/api/categories', {
      name: 'Software',
      type: 'expense',
      color: '#6366f1',
    });
    const groceries = await post('/api/categories', {
      name: 'Groceries',
      type: 'expense',
      color: '#22c55e',
    });
    const revenue = await post('/api/categories', {
      name: 'Client Invoice',
      type: 'income',
      color: '#10b981',
    });

    const companyTag = await post('/api/tags', { name: 'Company', color: '#3b82f6' });
    const otherTag = await post('/api/tags', { name: 'Private', color: '#ef4444' }, OTHER_PROFILE);

    const txInvoice = await post('/api/transactions', {
      description: 'Client A invoice',
      amount: 1200,
      date: '2025-04-05',
      type: 'income',
      category_id: revenue.id,
      account_id: acct.id,
    });
    const txSoftware = await post('/api/transactions', {
      description: 'Cloud hosting',
      amount: 100,
      date: '2025-04-10',
      type: 'expense',
      category_id: software.id,
      account_id: acct.id,
    });
    await post('/api/transactions', {
      description: 'Weekly groceries',
      amount: 250,
      date: '2025-04-12',
      type: 'expense',
      category_id: groceries.id,
      account_id: acct.id,
    });

    await post(`/api/transactions/${txInvoice.id}/tags`, { tagIds: [companyTag.id] });
    await post(`/api/transactions/${txSoftware.id}/tags`, { tagIds: [companyTag.id] });

    // Unfiltered dashboard: income 1200, expenses 350, balance = 500 + 1200 - 100 - 250 = 1350.
    const unfiltered = await get('/api/dashboard?month=4&year=2025');
    expect(unfiltered.totalIncome).toBe(1200);
    expect(unfiltered.totalExpenses).toBe(350);
    expect(unfiltered.balance).toBe(1350);

    // Tag-filtered dashboard: income 1200, expenses 100 (groceries excluded), balance STILL 1350.
    const filtered = await get(`/api/dashboard?month=4&year=2025&tagId=${companyTag.id}`);
    expect(filtered.totalIncome).toBe(1200);
    expect(filtered.totalExpenses).toBe(100);
    expect(filtered.balance).toBe(1350);
    expect(filtered.momBalanceDelta).toBe(850);
    expect(filtered.expenseByCategory).toEqual([
      { category_name: 'Software', category_color: '#6366f1', total: 100 },
    ]);
    expect(filtered.recentTransactions.map((t: any) => t.description)).toEqual([
      'Cloud hosting',
      'Client A invoice',
    ]);

    // Summary, stats/monthly, category-trends, daily-heatmap, distinct-years, sankey.
    const summary = await get(`/api/dashboard/summary?year=2025&month=4&tagId=${companyTag.id}`);
    expect(summary.summary).toMatchObject({ income: 1200, expense: 100, balance: 1100 });

    const trends = await get(
      `/api/analytics/category-trends?year=2025&type=expense&tagId=${companyTag.id}`
    );
    expect(trends.datasets.map((d: any) => d.category)).toEqual(['Software']);

    const heatmap = await get(
      `/api/analytics/daily-heatmap?year=2025&type=expense&tagId=${companyTag.id}`
    );
    expect(heatmap.dates).toEqual({ '2025-04-10': 100 });

    const sankey = await get(`/api/analytics/sankey?year=2025&month=4&tagId=${companyTag.id}`);
    expect(sankey.nodes.map((n: any) => n.name)).toContain('Software');
    expect(sankey.nodes.map((n: any) => n.name)).not.toContain('Groceries');

    const years = await get(`/api/analytics/distinct-years?tagId=${companyTag.id}`);
    expect(years.years).toContain(2025);

    // Foreign profile's tagId yields 0 rows — never leaks across profiles.
    const foreign = await get(`/api/dashboard?month=4&year=2025&tagId=${otherTag.id}`);
    expect(foreign.totalIncome).toBe(0);
    expect(foreign.totalExpenses).toBe(0);

    // MCP summarize_spending respects tagId.
    const mcpRes = await callMcp('summarize_spending', {
      from: '2025-04-01',
      to: '2025-04-30',
      type: 'expense',
      tagId: companyTag.id,
    });
    expect(mcpRes.structuredContent.grandTotal).toBe(100);
    expect(mcpRes.structuredContent.groups).toHaveLength(1);
    expect(mcpRes.structuredContent.groups[0].key).toBe('Software');
  });

  it('composes ?tagId= cleanly with exclude_from_totals and scopes dataScope sums to the active tag', async () => {
    const post = async (path: string, body: Record<string, unknown>) => {
      const res = await SELF.fetch(`https://example.com${path}`, {
        method: 'POST',
        headers: headers(PROFILE),
        body: JSON.stringify(body),
      });
      expect(res.status, `POST ${path}`).toBeLessThan(300);
      return (await res.json()) as any;
    };
    const get = async (path: string) => {
      const res = await SELF.fetch(`https://example.com${path}`, { headers: headers(PROFILE) });
      expect(res.status, `GET ${path}`).toBe(200);
      return (await res.json()) as any;
    };

    const acct = await post('/api/accounts', {
      name: 'Main Giro',
      type: 'giro',
      currency: 'EUR',
      balance: 1000,
    });
    const software = await post('/api/categories', {
      name: 'Software',
      type: 'expense',
      color: '#6366f1',
    });
    const borrowed = await post('/api/categories', {
      name: 'Borrowed',
      type: 'expense',
      color: '#94a3b8',
      exclude_from_totals: true,
    });
    const companyTag = await post('/api/tags', { name: 'Company', color: '#3b82f6' });

    const txSoft = await post('/api/transactions', {
      description: 'Cloud SaaS',
      amount: 120,
      date: '2025-05-03',
      type: 'expense',
      category_id: software.id,
      account_id: acct.id,
    });
    const txBorrowedTagged = await post('/api/transactions', {
      description: 'Tagged pass-through',
      amount: 400,
      date: '2025-05-04',
      type: 'expense',
      category_id: borrowed.id,
      account_id: acct.id,
    });
    await post('/api/transactions', {
      description: 'Personal untagged borrowed',
      amount: 900,
      date: '2025-05-05',
      type: 'expense',
      category_id: borrowed.id,
      account_id: acct.id,
    });

    await post(`/api/transactions/${txSoft.id}/tags`, { tagIds: [companyTag.id] });
    await post(`/api/transactions/${txBorrowedTagged.id}/tags`, { tagIds: [companyTag.id] });

    // Tag-filtered default excludes Borrowed; dataScope reports ONLY the tagged Borrowed sum (400, not 1300).
    const dash = await get(`/api/dashboard?month=5&year=2025&tagId=${companyTag.id}`);
    expect(dash.totalExpenses).toBe(120);
    expect(dash.dataScope.includeExcluded).toBe(false);
    expect(dash.dataScope.excludedExpense).toBe(400);

    // With ?include_excluded=1 + ?tagId=, tagged Borrowed is included (520) while untagged 900 stays out.
    const dashInc = await get(
      `/api/dashboard?month=5&year=2025&tagId=${companyTag.id}&include_excluded=1`
    );
    expect(dashInc.totalExpenses).toBe(520);
    expect(dashInc.dataScope.includeExcluded).toBe(true);
    expect(dashInc.dataScope.excludedExpense).toBe(400);

    // MCP summarize_spending composes tagId + includeExcluded identically.
    const mcpDefault = await callMcp('summarize_spending', {
      from: '2025-05-01',
      to: '2025-05-31',
      type: 'expense',
      tagId: companyTag.id,
    });
    expect(mcpDefault.structuredContent.grandTotal).toBe(120);
    expect(mcpDefault.structuredContent.dataScope.excludedExpense).toBe(400);

    const mcpInc = await callMcp('summarize_spending', {
      from: '2025-05-01',
      to: '2025-05-31',
      type: 'expense',
      tagId: companyTag.id,
      includeExcluded: true,
    });
    expect(mcpInc.structuredContent.grandTotal).toBe(520);
  });
});
