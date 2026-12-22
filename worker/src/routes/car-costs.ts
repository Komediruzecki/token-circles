import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId, getProfileIds } from '../profile';
import { accept } from '../http';
import * as db from '../db';
import { localToday } from '../local-date';
import { configuredBaseCurrency } from '../base-currency';
import { carEntries, windowStart } from '../../../shared/carCosts/entries';
import { checkCarCosts, savedCarCosts } from '../../../shared/carCosts/plan';
import { loansWithTerms } from './loans';
import type { CarEntriesInput } from '../../../shared/carCosts/entries';

/**
 * What a person typed about their car, for the Car Costs calculator (shared/carCosts). The figures
 * themselves are worked out in the page, by the module local-first runs too.
 *
 * Kept as the profile's `car_costs` setting (shared/profileSettings.ts), so it goes into a backup
 * and is deleted with the profile like the retirement plan.
 */
export const carCostsRoutes = new Hono<AppEnv>();

const SETTINGS_KEY = 'car_costs';

carCostsRoutes.get('/api/calculator/car-costs', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const row = await db.first<{ value: string }>(
    c.env.DB,
    'SELECT value FROM settings WHERE key = ? AND profile_id = ?',
    SETTINGS_KEY,
    pid
  );
  return c.json(savedCarCosts(row?.value, localToday(c)));
});

// Checked by the rules the page and local-first run too: a value that does not fit is refused at its
// field, and nothing is stored.
carCostsRoutes.put('/api/calculator/car-costs', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const saved = accept(checkCarCosts(await c.req.json(), localToday(c)));
  await db.run(
    c.env.DB,
    'INSERT OR REPLACE INTO settings (key, value, profile_id) VALUES (?, ?, ?)',
    SETTINGS_KEY,
    JSON.stringify(saved),
    pid
  );
  return c.json(saved);
});

// What the entries, bills and loans say about a car (shared/carCosts/entries.ts), over every profile
// in view (X-Profile-Ids): a household's car can be paid for from two of them. Sums only: no entry
// leaves this route. A profile shared Totals only gives none.
carCostsRoutes.get('/api/calculator/car-costs/entries', requireAuth, async (c) => {
  const pids = await getProfileIds(c);
  const today = localToday(c);
  const { sql, param } = db.inList(pids);
  const [currency, entries, categories, bills, payments, loanPayments, loans] = await Promise.all([
    getProfileId(c).then((pid) => configuredBaseCurrency(c.env.DB, pid)),
    db.all<CarEntriesInput['entries'][number]>(
      c.env.DB,
      `SELECT id, date, type, amount, amount_local, category_id, beneficiary, description, payor
         FROM transactions
        WHERE profile_id ${sql} AND date >= ? AND date < ?`,
      param,
      windowStart(today),
      `${today.slice(0, 7)}-01`
    ),
    db.all<CarEntriesInput['categories'][number]>(
      c.env.DB,
      `SELECT id, name, type, parent_id, exclude_from_totals, profile_id
         FROM categories WHERE profile_id ${sql}`,
      param
    ),
    db.all<CarEntriesInput['bills'][number]>(
      c.env.DB,
      `SELECT id, name, amount, frequency, is_active, category_id, loan_id, profile_id
         FROM bills WHERE profile_id ${sql}`,
      param
    ),
    db.all<CarEntriesInput['payments'][number]>(
      c.env.DB,
      `SELECT bill_id, transaction_id FROM bill_payments
        WHERE profile_id ${sql} AND transaction_id IS NOT NULL`,
      param
    ),
    db.all<CarEntriesInput['loanPayments'][number]>(
      c.env.DB,
      `SELECT loan_id, transaction_id FROM loan_payments
        WHERE profile_id ${sql} AND transaction_id IS NOT NULL`,
      param
    ),
    loansWithTerms(c.env.DB, pids),
  ]);
  return c.json(
    carEntries({
      today,
      currency: currency ?? 'EUR',
      entries,
      categories,
      bills,
      payments,
      loanPayments,
      loans,
    })
  );
});
