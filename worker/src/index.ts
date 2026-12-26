import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { authRoutes } from './routes/auth';
import { twofaRoutes } from './routes/twofa';
import { emailCodeRoutes } from './routes/email-code';
import { passkeyRoutes } from './routes/passkeys';
import { reauthRoutes } from './routes/reauth';
import { profilesRoutes } from './routes/profiles';
import { householdsRoutes, sweepExpiredHouseholdInvites } from './routes/households';
import { transfersRoutes } from './routes/transfers';
import { accountRoutes } from './routes/account';
import { accountStateRoutes } from './routes/account-state';
import { accountsRoutes } from './routes/accounts';
import { anchorsRoutes } from './routes/anchors';
import { transactionsRoutes } from './routes/transactions';
import { categoriesRoutes } from './routes/categories';
import { rememberedRoutes } from './routes/remembered';
import { tagsRoutes } from './routes/tags';
import { budgetsRoutes } from './routes/budgets';
import { billsRoutes } from './routes/bills';
import { recurringRoutes } from './routes/recurring';
import { savingsGoalsRoutes } from './routes/savings-goals';
import { loansRoutes } from './routes/loans';
import { loanHistoryRoutes } from './routes/loanHistory';
import { portfolioRoutes } from './routes/portfolio';
import { housingRoutes } from './routes/housing';
import { retirementGoalsRoutes } from './routes/retirement-goals';
import { counterpartiesRoutes } from './routes/counterparties';
import { peopleRoutes } from './routes/people';
import { settingsRoutes } from './routes/settings';
import { turnstileConfigured } from './turnstile';
import { dashboardRoutes } from './routes/dashboard';
import { analyticsRoutes } from './routes/analytics';
import { calculatorsRoutes } from './routes/calculators';
import { carCostsRoutes } from './routes/car-costs';
import { reportsRoutes } from './routes/reports';
import { receiptsRoutes } from './routes/receipts';
import { importRoutes } from './routes/imports';
import { importLogsRoutes } from './routes/import-logs';
import { transactionSourcesRoutes } from './routes/transaction-sources';
import { transferReviewsRoutes } from './routes/transfer-reviews';
import { importChoicesRoutes } from './routes/import-choices';
import { importSourcesRoutes } from './routes/import-sources';
import { importRulesRoutes } from './routes/import-rules';
import { exportRoutes } from './routes/exports';
import { billingRoutes } from './routes/billing';
import { notificationsRoutes } from './routes/notifications';
import { supportRoutes } from './routes/support';
import { plansRoutes } from './routes/plans';
import { apiTokensRoutes } from './routes/api-tokens';
import { v1Routes } from './routes/v1';
import { mcpRoutes } from './mcp';
import { runScheduledReminders } from './reminders';
import { runWeekOneMails, WEEK_ONE_CRON } from './weekOne';
import { BILLS_CRON, BUDGET_CRON, DAILY_CRON, REPORT_CRON } from './mailHour';
import { runScheduledSheetSyncs } from './import-sync';
import { handleIngestEmail } from './import-email';
import { sweepRateLimits } from './ratelimit';
import { sweepOnceKeys } from './once';
import { sweepAbandonedRestores } from './backup';
import { NOT_FOUND } from '../../shared/notFound.messages';
import { REPLAYED_HEADER } from '../../shared/once';
import { sweepExpiredSessions } from './auth';
import { sweepAuthLogs } from './authlog';
import { errorResponse, rejectMalformedJson } from './error-response';
import { type TokenIdentity } from './apitoken';
import type { HeldSession } from './auth';
import { readTimeZone } from './local-date';
import { readLanguage } from './request-language';
import { requireAppRequest } from './request-origin';
import { WORKER_BUILD } from './build-stamp';

/** Bindings declared in wrangler.toml (env.*) plus secrets (wrangler secret put). */
export interface Env {
  DB: D1Database;
  JWT_SECRET?: string; // secret — signs JWTs and capabilities; derived-key.ts derives the rest
  GOOGLE_CLIENT_ID?: string; // var — OAuth client id (also checked as id_token aud)
  GOOGLE_CLIENT_SECRET?: string; // secret — for the server-side code exchange
  CORS_ORIGIN?: string; // the app origin (also auto-allowed as a returnTo)
  APP_ORIGINS?: string; // comma-separated extra allowed returnTo origins
  API_PUBLIC_ORIGIN?: string; // public origin of THIS worker — email links (unsubscribe) target it
  ABOUT_ORIGIN?: string; // var — the about site the mails link to (articles, legal pages); unset → https://about.tokencircles.com
  COOKIE_DOMAIN?: string; // e.g. ".yourdomain.com": the Domain of the 6.0.0 session cookie, read only to clear it (auth.ts)
  APP_ENV?: string; // 'development' drops the Secure cookie flag for local http dev
  RECEIPTS?: R2Bucket; // R2 bucket for premium receipt files (optional until the bucket exists)
  STRIPE_SECRET_KEY?: string; // secret — Stripe API key (sk_…); unset → billing endpoints 501
  STRIPE_WEBHOOK_SECRET?: string; // secret — Stripe webhook signing secret (whsec_…)
  STRIPE_PRICE_ID?: string; // var — legacy single Price id; treated as Advanced monthly
  STRIPE_PRICE_BASIC_MONTHLY?: string; // var — per-tier Price ids (set when created in Stripe)
  STRIPE_PRICE_BASIC_ANNUAL?: string;
  STRIPE_PRICE_ADVANCED_MONTHLY?: string;
  STRIPE_PRICE_ADVANCED_ANNUAL?: string;
  STRIPE_PRICE_ULTIMATE_MONTHLY?: string;
  STRIPE_PRICE_ULTIMATE_ANNUAL?: string;
  RESEND_API_KEY?: string; // secret — Resend API key for reminder emails (unset → emails skip)
  EMAIL_FROM?: string; // var — From address, e.g. "Token Circles <hello@tokencircles.com>" (repliable, not no-reply)
  // vars — the sender's legal name and postal address every mail's footer prints (emailTemplates.ts
  // mailSenderOf), and the trader's registry number in the price list file name (priceList.ts).
  // The deploy passes them from repository secrets; never put them in this repo.
  // The footer leaves the address out unless all four PUBLIC_COMPANY_* vars are set (local dev,
  // tests); without SELLER_REGISTRY_NUMBER the price list file name starts at webshop.
  PUBLIC_COMPANY_NAME?: string;
  PUBLIC_COMPANY_STREET?: string;
  PUBLIC_COMPANY_CITY?: string; // postcode and city
  PUBLIC_COMPANY_COUNTRY?: string;
  SELLER_REGISTRY_NUMBER?: string;
  DEV_MAIL_SINK?: string; // var — development only: a loopback mailbox URL mails go to without a Resend key (email.ts devMailSink)
  SUPPORT_EMAIL?: string; // secret — private inbox the contact form relays to (unset → disabled)
  TURNSTILE_SECRET?: string; // secret — Cloudflare Turnstile secret; unset → captcha gate disabled
  EMAIL_INGEST_SECRET?: string; // secret — token in the ingest address +tag (ingest+<secret>@…); unset → email-in disabled
  EMAIL_INGEST_PROFILE_ID?: string; // var — profile id that emailed statements import into
  EMAIL_INGEST_ALLOWED_SENDERS?: string; // var — optional comma-separated sender allowlist
}

/** Hono generics shared across route modules: bindings + per-request vars. */
export type AppEnv = {
  Bindings: Env;
  Variables: {
    userId: number;
    sessionId?: string;
    /** The session cookie requireAuth signed in with (auth.ts moveSessionCookie). */
    heldSession?: HeldSession;
    /** users.token_version as requireAuth read it; writes that add a way in are bound to it. */
    tokenVersion?: number;
    token?: TokenIdentity;
    /**
     * The IANA zone of the person's calendar: X-Time-Zone, else the zone their app last sent
     * (local-date.ts fallBackToStoredZone). Unset reads as UTC (requestTimeZone).
     */
    timeZone?: string;
  };
};

const app = new Hono<AppEnv>();

// CORS — origin comes from the env var. credentials:true is required so the browser sends the
// session cookie cross-origin; with credentials, `*` is invalid anyway, so fail CLOSED (allow
// nothing cross-origin) rather than reflect `*` when CORS_ORIGIN is unset/misconfigured.
//
// maxAge: the app sends X-Time-Zone and X-Language on every request (local-date.ts,
// request-language.ts), and a custom header makes the browser ask with a preflight first, including
// for the GETs that used to be simple requests. Two hours is the longest Chromium caches the answer
// for (Firefox allows a day, Safari less).
//
// exposeHeaders: the browser shows a cross-origin page only a few response headers unless told
// otherwise. The app reads Retry-After on a 429 (ratelimit.ts sets it) to say how long to wait and
// to try again by itself when the wait ends, and X-Backup-Skipped-Receipts on the full backup
// (routes/exports.ts) to say which receipt files it had to leave out. Idempotency-Replayed says that
// a create sent twice was counted once (once.ts).
app.use('*', (c, next) =>
  cors({
    origin: c.env.CORS_ORIGIN ?? '',
    credentials: true,
    maxAge: 7200,
    exposeHeaders: ['Retry-After', 'X-Backup-Skipped-Receipts', REPLAYED_HEADER],
  })(c, next)
);

// Security headers on every response (audit S2). The API returns JSON plus a few inline-styled
// transactional HTML pages (password-reset landing, unsubscribe), so the CSP allows inline styles
// but no scripts, and forbids framing. HSTS pins HTTPS; nosniff blocks MIME sniffing on any
// file/receipt bytes proxied through the API. A receipt's file (routes/receipts.ts) also gets
// `sandbox`: opened on its own, it is a page of no origin that runs nothing. Not every answer
// gets it, as it would stop the form on the unsubscribe page.
const API_CSP = {
  defaultSrc: ["'none'"],
  styleSrc: ["'unsafe-inline'"],
  imgSrc: ['data:', 'https:'],
  baseUri: ["'none'"],
  frameAncestors: ["'none'"],
};
const API_HEADERS = {
  strictTransportSecurity: 'max-age=31536000; includeSubDomains',
  xFrameOptions: 'DENY',
  referrerPolicy: 'no-referrer',
} as const;
const apiHeaders = secureHeaders({ ...API_HEADERS, contentSecurityPolicy: API_CSP });
const receiptFileHeaders = secureHeaders({
  ...API_HEADERS,
  contentSecurityPolicy: { ...API_CSP, sandbox: [] },
});
/** GET /api/receipts/:id/file and GET /api/receipts/file/:filename. */
const RECEIPT_FILE_PATH = /^\/api\/receipts\/(?:[^/]+\/file|file\/[^/]+)\/?$/;
app.use('*', (c, next) =>
  (RECEIPT_FILE_PATH.test(c.req.path) ? receiptFileHeaders : apiHeaders)(c, next)
);

// Crawlers. This host is an API: nothing it returns is a page, and the dev host is a copy of prod
// besides. Search Console did try — api.dev.tokencircles.com/ came back as a 404 report — because
// nothing told it not to. The header is the signal that counts: it rides on every response, 404s
// and errors included, where a robots.txt only gates the crawl. The /robots.txt route allows
// automated programs to fetch the public price list (Narodne novine 132/2026, item 1584, art. 5)
// and disallows everything else; Cloudflare's managed robots.txt prepends its own "content
// signals" block to whatever the origin serves there, and these rules survive that.
app.use('*', async (c, next) => {
  try {
    await next();
  } finally {
    c.res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
});
app.get('/robots.txt', (c) =>
  c.text('User-agent: *\nAllow: /api/price-list.csv\nAllow: /api/price-lists/\nDisallow: /\n')
);

// The person's language: every text and number from here on is in it, a refusal's too
// (request-language.ts).
app.use('*', readLanguage);

// Requests that change data are taken from the app's own pages, with a JSON body, before any route
// runs; the routes called from elsewhere by design are listed there, each with why
// (request-origin.ts). After CORS and the headers above, so its 403 carries them.
app.use('*', requireAppRequest);

// A request body that is not JSON answers 400, not 500 (error-response.ts).
app.use('*', rejectMalformedJson);

// The person's calendar: "today" and "this month" are theirs, not the Worker's UTC (local-date.ts).
app.use('*', readTimeZone);

// Public health check (no auth) — handy for uptime checks and the deploy smoke test.
// `captcha` is here so a deploy can be checked without attempting a sign-in: "missing" means
// the gate has no secret and every password sign-in on this environment fails closed. It
// reports only whether a secret exists, which is not a fact worth hiding — in the "missing"
// state nobody can authenticate at all.
// `version` and `gitSha` name the build that answered, stamped by the deploy (build-stamp.ts), so
// a deploy can tell its own Worker from the one it replaced. The repository is public and the
// app's version.json already says the same of the frontend, so neither is worth hiding.
app.get('/api/health', (c) =>
  c.json({
    ok: true,
    env: c.env.APP_ENV ?? 'unknown',
    captcha: turnstileConfigured(c.env)
      ? 'configured'
      : c.env.APP_ENV === 'development'
        ? 'disabled'
        : 'missing',
    version: WORKER_BUILD.version,
    gitSha: WORKER_BUILD.gitSha,
  })
);

// Auth: Google Sign-In + session endpoints. start/callback are public; me/logout self-gate.
app.route('/', authRoutes);
app.route('/', twofaRoutes);
app.route('/', emailCodeRoutes);
app.route('/', passkeyRoutes);
app.route('/', reauthRoutes);

// ── Data route modules (each applies requireAuth + profile scoping) ───────────
// Ported from backend/routes/*.js. The remaining 501 stubs (see the modules) only
// cover things that need Workers infra not set up yet: PDF/xlsx generation, receipt
// file storage (needs an R2 bucket), and spreadsheet-file imports.
app.route('/', profilesRoutes);
app.route('/', householdsRoutes);
app.route('/', transfersRoutes);
app.route('/', accountRoutes);
app.route('/', accountStateRoutes);
app.route('/', anchorsRoutes);
app.route('/', accountsRoutes);
app.route('/', transactionsRoutes);
app.route('/', categoriesRoutes);
app.route('/', rememberedRoutes);
app.route('/', tagsRoutes);
app.route('/', budgetsRoutes);
app.route('/', billsRoutes);
app.route('/', recurringRoutes);
app.route('/', savingsGoalsRoutes);
app.route('/', loansRoutes);
app.route('/', loanHistoryRoutes);
app.route('/', portfolioRoutes);
app.route('/', housingRoutes);
app.route('/', retirementGoalsRoutes);
app.route('/', counterpartiesRoutes);
app.route('/', peopleRoutes);
app.route('/', settingsRoutes);
app.route('/', dashboardRoutes);
app.route('/', analyticsRoutes);
app.route('/', calculatorsRoutes);
app.route('/', carCostsRoutes);
app.route('/', reportsRoutes);
app.route('/', receiptsRoutes);
app.route('/', importRoutes);
app.route('/', importLogsRoutes);
app.route('/', transactionSourcesRoutes);
app.route('/', transferReviewsRoutes);
app.route('/', importSourcesRoutes);
app.route('/', importChoicesRoutes);
app.route('/', importRulesRoutes);
app.route('/', exportRoutes);
app.route('/', billingRoutes);
app.route('/', notificationsRoutes);
app.route('/', supportRoutes);
app.route('/', plansRoutes);
app.route('/', apiTokensRoutes);
app.route('/', v1Routes);
app.route('/', mcpRoutes);

app.notFound((c) => c.json({ error: NOT_FOUND.any }, 404));

app.onError(errorResponse);

// Object export: the Worker serves HTTP (app.fetch) AND runs cron reminders (scheduled).
// Cron schedules live in wrangler.jsonc → env.<env>.triggers.crons.
export default {
  fetch: app.fetch,
  scheduled: async (event: ScheduledController, env: Env, ctx: ExecutionContext) => {
    // Every person-facing mail goes in the person's 09:00 hour (mailHour.ts), each from an hourly
    // trigger of its own: the bills mail, the budget alert, the spending report and the week-one
    // mails. Each runs alone in its invocation: an invocation has a budget of D1 queries (1,000 on
    // Workers Paid), and no two of them spend from the same one or call Resend at the same time.
    //
    // A run picks its people, and counts each mail's day, from the time its event was scheduled
    // for, so a late invocation sends what the run on time would have, and a run fired locally for
    // a chosen instant (`/cdn-cgi/handler/scheduled?cron=...&time=<ms>` on `wrangler dev`) sees
    // that instant.
    const at = new Date(event.scheduledTime);
    if (event.cron === WEEK_ONE_CRON) {
      ctx.waitUntil(runWeekOneMails(event.cron, env, at));
      return;
    }
    if (event.cron === BILLS_CRON || event.cron === BUDGET_CRON || event.cron === REPORT_CRON) {
      ctx.waitUntil(runScheduledReminders(event.cron, env, at));
      return;
    }
    // The daily job, 08:00 UTC, and nothing hourly: the sweeps and the sheet syncs.
    if (event.cron !== DAILY_CRON) return;
    // Each is waited for on its own. In one Promise.all the first to fail settled the whole, and the
    // Worker could be stopped with the others, a sheet's sync among them, halfway.
    for (const job of [
      sweepRateLimits(env),
      sweepExpiredSessions(env),
      sweepAuthLogs(env),
      sweepExpiredHouseholdInvites(env),
      sweepOnceKeys(env),
      sweepAbandonedRestores(env),
      runScheduledSheetSyncs(event.cron, env),
    ]) {
      ctx.waitUntil(job);
    }
  },
  // Cloudflare Email Routing → email-in (Ask 3). Configured via EMAIL_INGEST_* (see import-email.ts);
  // a no-op reject when unset. Awaited directly so setReject lands before the runtime finalizes.
  email: async (message: ForwardableEmailMessage, env: Env, _ctx: ExecutionContext) => {
    await handleIngestEmail(message, env);
  },
};
