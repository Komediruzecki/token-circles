import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId } from '../profile';
import { emergencyFundAnswer } from '../../../shared/emergencyFund';
import type { FactsEntry } from '../../../shared/guidance/facts';
import * as db from '../db';
import { localToday } from '../local-date';

// Port of backend/routes/calculators.js. Every endpoint here is pure math except
// the emergency-fund calc, which reads transactions + accounts for the active
// profile. The Express version rate-limited these and left most unauthenticated;
// the Worker convention is requireAuth on every data route, so all of them gate.
export const calculatorsRoutes = new Hono<AppEnv>();

// Compound-interest projection (pure math). Mirrors the serverless handler
// (frontend/src/core/storage/handlers/calculators.ts) so server and client modes return the
// same shape. Path is singular '/api/calculator/...' to match what the client posts.
calculatorsRoutes.post('/api/calculator/compound-interest', requireAuth, async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, number>;
  const {
    principal = 0,
    monthlyContribution = 0,
    annualReturn = 7,
    years = 10,
    compoundsPerYear = 12,
  } = body;
  const rate = annualReturn / 100;
  const n = compoundsPerYear;

  const projection: { year: number; balance: number; contributions: number; interest: number }[] =
    [];
  let balance = principal;
  let totalContributions = principal;
  for (let y = 0; y <= years; y++) {
    projection.push({
      year: y,
      balance: Math.round(balance),
      contributions: Math.round(totalContributions),
      interest: Math.round(balance - totalContributions),
    });
    for (let p = 0; p < n; p++) balance = balance * (1 + rate / n) + monthlyContribution;
    totalContributions += monthlyContribution * 12;
  }

  const scenarios = [
    { name: 'Conservative', return: 4, color: '#6e9bff' },
    { name: 'Moderate', return: 6, color: '#59d2a2' },
    { name: 'Optimistic', return: 8, color: '#f0a860' },
  ].map((s) => {
    const r = s.return / 100;
    let bal = principal;
    let contrib = principal;
    for (let y = 0; y <= years; y++) {
      if (y > 0) {
        for (let p = 0; p < n; p++) bal = bal * (1 + r / n) + monthlyContribution;
        contrib += monthlyContribution * 12;
      }
    }
    return {
      name: s.name,
      return: s.return,
      color: s.color,
      finalBalance: Math.round(bal),
      totalContributions: Math.round(contrib),
      interest: Math.round(bal - contrib),
    };
  });

  const last = projection[projection.length - 1];
  return c.json({
    projection,
    principal,
    monthlyContribution,
    annualReturn,
    years,
    finalBalance: last.balance,
    totalContributions: last.contributions,
    totalInterest: last.interest,
    scenarios,
  });
});

// ── Emergency Fund Calculator ──────────────────────────────────────
// The profile's entries before this month, its categories and its accounts, read into the
// answer both runtimes give (shared/emergencyFund.ts): a month's spending over its full tracked
// months, as Progress averages it.
calculatorsRoutes.get('/api/calculator/emergency-fund', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const today = localToday(c);

  // The window is full months before this one (shared/guidance/facts.ts windowMonths).
  const transactions = await db.all<FactsEntry>(
    c.env.DB,
    `SELECT date, type, amount, amount_local, category_id FROM transactions
     WHERE profile_id = ? AND date < ?`,
    pid,
    `${today.slice(0, 7)}-01`
  );
  const categories = await db.all<Record<string, unknown>>(
    c.env.DB,
    'SELECT * FROM categories WHERE profile_id = ?',
    pid
  );
  const accounts = await db.all<{ type: string; balance: number }>(
    c.env.DB,
    'SELECT type, balance FROM accounts WHERE profile_id = ?',
    pid
  );

  return c.json(emergencyFundAnswer({ today, transactions, categories, accounts }));
});
