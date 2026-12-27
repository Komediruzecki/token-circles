import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { mailSenderOf, type MailSenderVars } from '../emailTemplates';
import { PLANS, BETA_NOTICE, FAIR_USE_NOTICE } from '../plans';
import { priceListFile, priceListLinks, seesDatedPrice, type PriceListSeller } from '../priceList';

// Public plan catalogue — serves plans.ts (the single source of truth) to the frontend so the
// Plan & billing comparison (Settings, Account) stays in sync with worker enforcement. No auth:
// prices/features are public marketing info. No DB, so it's cheap.
export const plansRoutes = new Hono<AppEnv>();

/** The seller's address and registry number in a price list's file name, where the deployment names them. */
function priceListSeller(env: MailSenderVars): PriceListSeller {
  const seller = mailSenderOf(env);
  const registryNumber =
    typeof env.SELLER_REGISTRY_NUMBER === 'string'
      ? env.SELLER_REGISTRY_NUMBER.trim() || undefined
      : undefined;
  return {
    address: seller && `${seller.street} ${seller.city}`,
    registryNumber,
  };
}

plansRoutes.get('/api/plans', (c) => {
  return c.json({
    plans: Object.values(PLANS).map((plan) =>
      seesDatedPrice(c.req.raw.cf?.country) ? plan : { ...plan, reference: null }
    ),
    notices: { beta: BETA_NOTICE, fairUse: FAIR_USE_NOTICE },
    priceLists: priceListLinks(new Date(), priceListSeller(c.env)),
  });
});

// The price list as a file, open to anyone and any program: today's, and any earlier one by its name.
plansRoutes.get('/api/price-list.csv', (c) => {
  return priceListFile(undefined, priceListSeller(c.env)) ?? c.notFound();
});
plansRoutes.get('/api/price-lists/:name', (c) => {
  return priceListFile(c.req.param('name'), priceListSeller(c.env)) ?? c.notFound();
});
