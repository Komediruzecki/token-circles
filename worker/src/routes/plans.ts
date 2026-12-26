import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { mailSenderOf, type MailSenderVars } from '../emailTemplates';
import { PLANS, BETA_NOTICE, FAIR_USE_NOTICE } from '../plans';
import { priceListFile, priceListLinks, seesDatedPrice } from '../priceList';

// Public plan catalogue — serves plans.ts (the single source of truth) to the frontend so the
// Plan & billing comparison (Settings, Account) stays in sync with worker enforcement. No auth:
// prices/features are public marketing info. No DB, so it's cheap.
export const plansRoutes = new Hono<AppEnv>();

/** The street and the city in a price list's file name, where the deployment names them. */
function sellerAddress(env: MailSenderVars): string | undefined {
  const seller = mailSenderOf(env);
  return seller && `${seller.street} ${seller.city}`;
}

plansRoutes.get('/api/plans', (c) => {
  return c.json({
    plans: Object.values(PLANS).map((plan) =>
      seesDatedPrice(c.req.raw.cf?.country) ? plan : { ...plan, reference: null }
    ),
    notices: { beta: BETA_NOTICE, fairUse: FAIR_USE_NOTICE },
    priceLists: priceListLinks(new Date(), sellerAddress(c.env)),
  });
});

// The price list as a file, open to anyone and any program: today's, and any earlier one by its name.
plansRoutes.get('/api/price-list.csv', (c) => {
  return priceListFile(undefined, sellerAddress(c.env)) ?? c.notFound();
});
plansRoutes.get('/api/price-lists/:name', (c) => {
  return priceListFile(c.req.param('name'), sellerAddress(c.env)) ?? c.notFound();
});
