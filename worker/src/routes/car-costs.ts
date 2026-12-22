import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId } from '../profile';
import { accept } from '../http';
import * as db from '../db';
import { localToday } from '../local-date';
import { checkCarCosts, savedCarCosts } from '../../../shared/carCosts/plan';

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
