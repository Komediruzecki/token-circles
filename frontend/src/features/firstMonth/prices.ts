/**
 * What Basic costs and holds, as the Plans page has it. The figures come with the app instead of from
 * GET /api/plans: without an account nothing is sent to us, which the privacy page promises, and
 * looking at an example is no reason to. prices.test.ts holds them to worker/src/plans.ts.
 *
 * The server shows the price of the named day to visitors from Croatia, and to everyone whose country
 * it doesn't know (worker/src/priceList.ts). Here nobody's is known, so everyone sees it.
 */
export const BASIC = {
  monthly: 3,
  annual: 30,
  reference: { date: '2026-09-10', monthly: 3, annual: 30 },
  reminders: 500,
  receipts: 500,
  connections: 2,
}
