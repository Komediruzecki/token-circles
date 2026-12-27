# Token Circles — Cloudflare Worker + D1

The API. A Hono Worker on **D1** (SQLite) for data and **R2** for receipts, live in
production at `api.tokencircles.com` and on dev at `api.dev.tokencircles.com`. It is the
only backend: the original Node/Express + `better-sqlite3` server was retired in #428.

`worker/` is deliberately **not** a pnpm workspace member — it installs and deploys on its
own (`pnpm install --ignore-workspace`) so the API's dependency set is independent of the
frontend's. It has its own committed `pnpm-lock.yaml`, and CI installs it with
`--frozen-lockfile`, so the wrangler that runs the tests is the wrangler you have locally.

## Why D1

The app was already SQLite and D1 _is_ SQLite, so the schema transferred almost verbatim.
The real work was the runtime: `better-sqlite3` (sync, native) became D1's async
`prepare().bind().all()/first()/run()`, and Express became [Hono](https://hono.dev).

## Layout

```
worker/
  wrangler.jsonc            Worker config: top-level bindings = local dev; env.dev / env.prod deploys
  package.json              hono + wrangler deps and the d1:* / dev / deploy:{dev,prod} scripts
  migrations/*.sql          D1 schema, applied in order (0001_init.sql onward)
  src/index.ts              Hono entry: CORS, /api/health, mounts every route module, error handler
  src/http.ts               HttpError (mapped to JSON by app.onError)
  src/db.ts                 async D1 helpers (all/first/run/insert/update/del) — analog of baseRepo
  src/profile.ts            X-Profile-Id scoping, verified against the JWT user
  src/auth.ts               JWT (HS256) + Google Sign-In + httpOnly cookie session
  src/local-date.ts         the caller's calendar: X-Time-Zone in, "today" and "this month" out
  src/routes/*.ts           one module per resource (auth, transactions, accounts, …)
  .dev.vars.example         local secrets template
```

## Routes

Every module in `src/routes/` follows one pattern (requireAuth → `getProfileId`/
`getProfileIds` → async D1) and is mounted in `index.ts`. Data is scoped by the
`X-Profile-Id` header, verified to belong to the authenticated user.

- **Covered (all of the app):** auth (Google + email/password), billing (Stripe), profiles, transactions (list/filter/
  summary/CRUD + bulk + reconcile), accounts (+ balance history), categories (+ mappings,
  auto-map, apply-mappings), tags (+ transaction tagging), budgets (+ summary/history/
  alerts/forecast/zero-based/allocate/…), bills (+ upcoming/summary/calendar/mark-paid),
  recurring (+ upcoming/populate), savings-goals, loans (+ rates/prepayments/amortization),
  portfolio (+ live Yahoo prices), housing, retirement-goals (+ projection), counterparties,
  settings, dashboard, analytics, calculators, and the report DATA/JSON endpoints.
- **PDF reports** via `pdf-lib` (pure JS): monthly, tax-summary, pl-summary, annual.
- **Receipt files** in **R2** (`[[r2_buckets]]`): upload is a **premium** feature (gated
  by `users.plan`; free accounts get 402) with type/size + per-profile count limits;
  serving is owner-scoped. **Spreadsheet import** via SheetJS (xlsx + csv).
- Remaining gaps are edge-only: the Google-Sheets **xlsx fallback** (CSV export covers the
  common case) and the old stateful `/import/file-sheet` (replaced by re-uploading with a
  `sheetName` field).
- **Tests:** `pnpm run test` — vitest through `@cloudflare/vitest-pool-workers`, so every
  case runs in a real workerd against a real (local, per-run) D1.

## Today is the caller's date

workerd's clock is UTC whatever the host says, so `new Date()` is the UTC date and month. East
of UTC that is still yesterday for the first hours of every day (00:00 to 02:00 in Zagreb in
summer), and west of UTC it is already tomorrow every evening. The app dates what a person
enters with their own calendar, so the Worker has to answer "today", "this month" and "this
year" on that calendar too.

The app sends its IANA zone on every request as `X-Time-Zone: Europe/Zagreb`
(`frontend/src/core/apiFetch.ts`, cloud mode only). `src/local-date.ts` holds the rest:

- `readTimeZone`, mounted on every route in `index.ts`, keeps the header when this runtime knows
  the zone and leaves it out otherwise (see below for what a request without one reads). An
  offset such as `+02:00` is refused: it has no daylight-saving rules, so it would be the wrong
  date half the year.
- `localToday(c)` and `localMonth(c)` give `YYYY-MM-DD` and `YYYY-MM` on the caller's calendar.
- `localNow(c)` is the caller's wall clock as a `Date` whose fields hold it, a drop-in for the
  `new Date()` a route used to read its month from. It is not the current instant: never store
  it or compare it with a timestamp.

The zone arithmetic is `shared/calendarDate.ts`, which keeps one formatter per zone (case-blind,
at most 256 of them, because the header arrives before sign-in).

The zone is kept on the account too: `rememberZoneAndLanguage` writes `users.time_zone` on every
start of the app (`GET /api/auth/me`) and on bills reads. A signed-in request that sends no usable
header (an API token, an `/api/v1/import` upload, an MCP client, an app older than the header)
reads that stored zone, through the check that let it in (`fallBackToStoredZone`). The scheduled
jobs have no caller, so they read it per person: the reminder mails, the week-one mails, and the
sheet sync and email-in for the profile's owner (`ownersZone`). A mail a request sends goes on
its recipient's calendar: the zone stored with the account it goes to, and the request's when
there is none (`mailZone`, `mailZoneFor`). UTC's calendar is left only for someone whose app has
never sent a zone. Timestamps (`created_at`, expiries, rate-limit windows)
are instants and stay `new Date()`. The rules, for every change that touches a date, are in
`.claude/skills/calendar-dates/SKILL.md`.

Since `X-Time-Zone` is a custom header, every cross-origin request from the app is preflighted;
`cors()` sets `maxAge: 7200` so the browser asks once per two hours, not before each call.

## Local dev (worker + frontend interplay)

Two processes, both same-origin via the vite proxy — so the `SameSite=Lax` session cookie
works with no CORS and no domain:

```bash
cd worker
pnpm install --ignore-workspace    # worker is NOT in the pnpm workspace
cp .dev.vars.example .dev.vars     # fill JWT_SECRET + Google client id/secret (for sign-in)
pnpm run d1:migrate:local          # create + migrate the LOCAL D1 (.wrangler/state)
pnpm run dev                       # worker on http://127.0.0.1:8787 (local D1 + R2)
```

In a second terminal:

```bash
pnpm -C frontend run dev           # vite on http://127.0.0.1:3800, proxies /api -> :8787
```

Open http://127.0.0.1:3800 and switch **Settings → storage to "self-hosted"** (or put
`VITE_DEFAULT_STORAGE=sqlite` in `frontend/.env.local`) to drive the app off the worker
instead of client-only IndexedDB. Google sign-in works locally once the OAuth client lists
`http://localhost:8787/api/auth/google/callback` as an authorized redirect URI (see Auth).

## Deploy (dev → prod)

`wrangler.jsonc` defines two environments — `env.dev` (`finance-manager-api-dev`,
`api.dev.<domain>`) and `env.prod` (`finance-manager-api`, `api.<domain>`) — each with its own
D1 database, R2 bucket, vars and route. Run once per environment (shown for `dev`; repeat the
`:prod` variants for production):

```bash
cd worker
npx wrangler login
pnpm run d1:create:dev     # prints a database_id -> paste into env.dev.d1_databases.database_id
pnpm run r2:create:dev     # premium receipt storage bucket
pnpm run d1:migrate:dev    # apply the schema to the remote dev D1
pnpm run secret:dev        # JWT_SECRET + GOOGLE_CLIENT_SECRET for the dev worker
# set env.dev.vars.GOOGLE_CLIENT_ID; once you own a domain also set CORS_ORIGIN / APP_ORIGINS
# and uncomment the api.dev.<domain> route, then:
pnpm run deploy:dev
```

The frontend deploys the same way (`pnpm -C frontend run deploy:dev` / `deploy:prod`); the dev
build (`--mode dev` → `frontend/.env.dev`) points `VITE_API_URL` at `api.dev.<domain>`. The
session cookie, `__Host-fm_session`, is host-only on the API's host; the app is the same site, so
its requests carry it. `COOKIE_DOMAIN` only clears the `fm_session` cookie of 6.0.0 and before,
which had that Domain. Full account/domain/D1 runbook:
`~/.dotfiles/personal/finance/cloudflare-d1-setup.md`.

### CI deploys (GitHub Actions)

`.github/workflows/deploy-worker.yml` (this worker) and `deploy-frontend.yml` (the app) deploy
**push to `main` -> dev** (`api.dev.tokencircles.com` and `dev.tokencircles.com`), with a stale-dev
guard so an out-of-order push never overwrites a newer `main` deploy. **Tag `v*` -> prod** runs
through `.github/workflows/release-prod.yml`, which calls `deploy-worker.yml` first and only
triggers `deploy-frontend.yml` after the Worker backup, migrations, deploy, and live `/api/health`
probe succeed. Both deploy workflows also support manual `workflow_dispatch` (pick `dev` or `prod`).
Prerequisites:

- Repo secrets **`CLOUDFLARE_API_TOKEN`** + **`CLOUDFLARE_ACCOUNT_ID`** (deploy steps skip if the
  token is absent). The token needs Workers Scripts / D1 / R2 / Workers Routes / SSL edit (the
  "Edit Cloudflare Workers" template + SSL); add Zone DNS:Edit if custom-domain attach fails.
- Repo secrets **`PUBLIC_COMPANY_NAME`**, **`PUBLIC_COMPANY_STREET`**, **`PUBLIC_COMPANY_CITY`**
  (postcode and city) and **`PUBLIC_COMPANY_COUNTRY`**: the sender's legal name and postal address,
  which every mail's footer prints. They are secrets and not variables because GitHub prints a
  variable in the log of each step that reads it, and this repository's logs are public. They live
  only in the repository's settings, never in a file; each deploy passes them to the Worker as plain vars (`wrangler deploy --var`), and the job stops
  before migrating when one is missing or blank. Without them (local dev, tests) the footer leaves
  both lines out. A deploy replaces every plain var the Worker had, so a deploy by hand
  (`pnpm run deploy:dev`) needs the same four `--var` flags, or the mails lose the address until the
  next CI deploy.
- Repo secret **`SELLER_REGISTRY_NUMBER`**: the trader's registry number (OIB or registry number)
  used at the start of the price list file name (Narodne novine 132/2026, item 1584). Passed to the
  Worker as `--var` when set; dev and local runs work without it (the file name starts at `webshop`),
  and a production deploy stops before migrating or uploading when it is missing or blank.
- The one-time `d1:create` / `r2:create` / `secret:` setup above must be done per env, and the
  printed `database_id` pasted into `wrangler.jsonc`, before the first CI deploy. On `prod`,
  `worker/scripts/check-prod-secrets.mjs` verifies all required Worker secrets are present before
  touching D1 or deploying.
- **Disable Cloudflare "Workers Builds"** for the frontend — its auto-deploy targets the same
  worker as the prod job and would race on a tag.
- Prod deploys **only** from a `v*` tag (via `release-prod.yml`). A `workflow_dispatch` build
  stamps its version from `git describe`, so it ships as `5.11.0-3-gabc1234`; see
  `docs/deploy-update-pipeline.md` for the incident that taught us.
- **Dual Cloudflare-internal prod D1 backups (never GitHub Actions artifacts):** this repository is
  public, so SQL dumps are never uploaded as workflow artifacts. Before `d1 migrations apply` runs
  on `prod`, `deploy-worker.yml` captures two independent restore paths strictly inside Cloudflare:
  1. A validated D1 Time Travel bookmark (30-day point-in-time restore, logged in the job summary):
     `wrangler d1 time-travel restore finance-manager --env prod --bookmark=<bookmark>`.
  2. A verified standby D1 clone (`finance-manager-backup-<run>-<attempt>`), exported to an
     ephemeral runner file scrubbed on `EXIT`, imported into the new standby DB, and verified with
     `SELECT COUNT(*) AS users FROM users` before any older standby backup is pruned (if export,
     import, or verification fails, the broken staging DB is deleted, the previous verified standby
     stays intact, and migrations abort).

## Auth

Implemented (adapted from mercurypitch's zero-dependency WebCrypto module): stateless
**JWT (HS256)** in a host-only **httpOnly, Secure, SameSite=Lax cookie** (`__Host-fm_session`) + **Google Sign-In**
(server-side code flow with a signed-state CSRF guard and a returnTo allowlist), in
`src/auth.ts` + `src/routes/auth.ts`. Routes: `/api/auth/google/start`, `/callback`,
`/me`, `/logout`. Logout bumps `users.token_version` to revoke all issued tokens.
Password login uses **PBKDF2-SHA256 at 100,000 iterations** — the ceiling Workers' WebCrypto
allows, which is why the number is not higher.

`src/auth.ts` depends only on WebCrypto + a `D1Database` handle (the Hono-specific part is
just the `requireAuth` wrapper), so it's designed to lift into a shared cross-app auth lib
later, alongside the wrangler/D1 setup.

## Billing

Stripe, in `src/routes/billing.ts` with the tier catalogue in `src/plans.ts` — which is the
single source of truth for what each tier gets, served to the frontend at `/api/plans` so the
comparison table cannot drift from what the Worker enforces.

- Checkout is a Stripe Checkout Session; a tier or interval **change** modifies the existing
  subscription rather than opening a second one (`users.stripe_subscription_id`, migration
  0026). Opening a second Session is how an account ends up paying twice.
- `POST /api/billing/webhook` is the only writer of plan state — signature-verified, and
  ordered by `users.stripe_event_at` so an out-of-order delivery cannot roll a plan backwards.
- Entitlement is `active` / `trialing` / `past_due` (`isEntitled`). `past_due` is a dunning
  grace window, not a lapse.
- A **comped** plan is granted directly and has no Stripe customer behind it, so the portal
  and every "manage" affordance must be hidden for it, not merely disabled.

## Setup notes

- **Zone** — the `tokencircles.com` zone must be active in Cloudflare for the `custom_domain`
  routes in `wrangler.jsonc` to provision DNS on deploy.
- **R2 bucket** — create the per-env buckets (`pnpm run r2:create:dev` / `:prod`) and keep
  their names in `wrangler.jsonc`; receipt endpoints return 501 until a bucket is bound.
- **Fresh fork** — fill the placeholders before the first deploy: D1 `database_id`s (from
  `d1:create:dev` / `:prod`), `GOOGLE_CLIENT_ID`, optional `account_id`, and the secrets from
  `pnpm run secret:dev` / `:prod`.
