# Deploy-update pipeline: how an open tab crosses a release

How a running client detects a new deployment, gets onto it, and how many reloads that may
take. Written from the 2026-07 audit of the v5.6.0 -> v5.6.1 transition (multiple reloads in a
row, "Update needed" screen, version label reading v5.6.0 while the fixed 5.6.1 behavior
demonstrably worked). Covers the moving parts, the exact update sequence, the reload bounds,
the incident reconstruction, and the manual verification steps for the service-worker
lifecycle (which cannot be covered by unit tests).

## Components

| Piece                | Where                                                                                    | Role                                                                                                                                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build identity       | `frontend/vite.config.ts` (`APP_VERSION`, `GIT_SHA`)                                     | One constant pair shared by the `__APP_VERSION__` / `__GIT_SHA__` defines and `version.json`, so a single build can never disagree with its own stamp.                                                                                                     |
| `version.json`       | emit-version-json plugin; served `no-cache` (`public/_headers`), `NetworkOnly` in the SW | The freshness probe: `{version, gitSha, dbVersion, builtAt}` of whatever the server currently runs. `dbVersion` is the IndexedDB version the build opens; the deploy refuses a build below the live one (see "Rolling back a release").                    |
| Update watcher       | `frontend/src/core/appVersion.ts`                                                        | Polls `version.json` (5 min interval + tab focus + 15 s after boot). On sha mismatch: toast, then service-worker refresh + one reload at the next in-app navigation (hashchange). Owns the `displayVersion` / `serverVersion` / `updateAvailable` signals. |
| Stale-chunk recovery | `frontend/src/core/bootRecovery.ts`                                                      | `vite:preloadError` / chunk-shaped rejection after a deploy -> service-worker refresh + one guarded reload.                                                                                                                                                |
| Boot watchdog        | inline script in `frontend/index.html`                                                   | Pre-JS last resort: app asset fails before boot, or nothing mounts in 12 s -> clear SW + caches, reload (one attempt per 2-minute cooldown), else the "Update needed" panel.                                                                               |
| Service worker       | `vite-plugin-pwa` (generateSW), production builds only                                   | `skipWaiting` + `clientsClaim`; precaches only icons/fonts; navigations and js/css are NetworkFirst runtime caches. Registered by the plugin-emitted `registerSW.js` (plain registration, no reload-on-update wiring).                                     |
| Edge                 | `frontend/server/assets-worker.ts`, `public/_headers`                                    | Hashed assets immutable; `index.html`, `sw.js`, `version.json` no-cache; asset misses are real 404s (never the SPA fallback); navigations fall back to `index.html`.                                                                                       |
| Version display      | `LoginScreen` footer, Settings -> General (About Token Circles), crash modal             | All read `displayVersion()` from `appVersion.ts` — never raw `__APP_VERSION__`.                                                                                                                                                                            |

## The update sequence for an already-open tab

State: tab runs build A (sha `aaaa`), its service worker SW-A is active. Deploy B (sha
`bbbb`) replaces the assets; old hashed chunks are gone from the server.

1. Within 5 minutes (or on the next tab focus), `checkForUpdate()` reads `version.json`
   (no-cache, NetworkOnly — the SW never interferes). `gitSha bbbb != aaaa` -> `updateAvailable`
   flips, one toast is shown, About Token Circles (at the end of Settings -> General) renders
   "vB available", and a reload is armed.
2. On the user's next in-app navigation (hashchange), `reloadForUpdate()`:
   - checks the guards (below); if spent, does nothing — the toast remains as the manual path;
   - records the attempt, then calls `activateUpdatedServiceWorker()`: triggers
     `registration.update()`, and — because the generated SW ships `skipWaiting` +
     `clientsClaim` — the new SW-B installs, activates, claims the tab, and purges SW-A's
     precache. The wait is bounded (4 s per phase); failure or timeout just proceeds;
   - reloads once.
3. The reload's navigation is served NetworkFirst by whatever SW controls the page (or by the
   network directly if none): the edge serves `index.html` no-cache -> the response is build
   B's shell -> hashed entry/chunks load from the network (immutable, present) -> build B
   executes. `checkForUpdate` now sees matching shas and stands down.

That is the whole intended path: one reload, served fresh regardless of service-worker
timing, because **no service worker ever serves a precached `index.html` anymore**.

If the user never navigates, the tab simply keeps running build A until they do (or reload
manually via the toast/About hint) — deliberate: never yank an active view.

### The lazy-chunk race (user navigates before the watcher fires)

A navigation to a not-yet-loaded route can hit a deleted chunk before the next poll:
the import fails as an honest 404 (edge guarantees this), Vite raises `vite:preloadError`,
`bootRecovery` refreshes the SW the same way and reloads once (session-guarded; the guard
self-clears 10 s after a healthy boot so a later deploy can recover again). Same landing as
step 3.

### The pre-boot race (deploy lands between HTML and entry fetch)

A tab that (re)loads exactly across the deploy can get shell A and find A's entry deleted.
The app never boots, so in-bundle recovery cannot run; the inline watchdog catches the asset
error (or the 12 s no-mount backstop), clears SW + caches, reloads once per 2-minute
cooldown, and only then shows the manual "Update needed" panel (Reload / Reset app cache).

## Reload bounds (why a loop is now impossible)

| Trigger              | Guard                                                                                                                                        | Bound                                                                                               |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Version watcher      | one reload per server sha (`tc-version-reload`) AND max 3 reloads per rolling 10 min across shas (`tc-version-reload-times`), sessionStorage | back-to-back releases get one reload each; a flapping pipeline hits the cap and goes manual         |
| Stale-chunk recovery | one reload per session (`tc-chunk-reloaded`), cleared 10 s after healthy boot                                                                | one attempt per deploy transition                                                                   |
| Boot watchdog        | one clear+reload per 2 min (`tc-recovered` timestamp)                                                                                        | a second release later in the same session still auto-recovers; rapid repeats hand off to the panel |

Previously the watchdog guard was once per browser SESSION (never cleared on success), so the
second release of the day went straight to the "Update needed" panel — part of the observed
incident. The panel's plain Reload then looped against the old SW's precached `index.html`.

## What was wrong before (2026-07-16/17 incident reconstruction)

Symptoms: several auto-reloads in a row across the v5.6.0/v5.6.1 window, the "Update needed"
screen, then a settled tab whose label said v5.6.0 while the 5.6.1 fix demonstrably worked
and the network served 5.6.1.

1. **Reload-vs-SW race (the loop generator).** `index.html` was precached and served for all
   navigations via `navigateFallback`. A version-mismatch reload therefore asked the OLD
   service worker for the page and got the OLD shell back, whose hashed chunks were already
   deleted server-side -> boot failure -> watchdog clear+reload. Whether one reload round
   converged depended on whether the browser's own SW update check won the race. Fix:
   never precache/fallback `index.html`; navigations are NetworkFirst (fresh whenever online),
   and every recovery path refreshes the SW before its single reload.
2. **Watchdog once-per-session guard.** See table above — release two of the day escalated to
   the scary panel instead of quietly recovering. Fix: 2-minute cooldown.
3. **Per-release SW teardown.** The `sw-cleanup` inline script unregistered ALL service
   workers whenever `package.json`'s version changed, racing the fresh registration on every
   release's first load, and keyed on a THIRD version source (`package.json` vs tag /
   describe). Fix: keyed to an explicit `SW_CLEANUP_EPOCH` (bumped only on strategy
   migrations, e.g. this one), and re-registers after the unregisters settle.
4. **Mis-stamped builds (the lying label).** `APP_VERSION` fell back to
   `git describe --tags --abbrev=0`, so any prod build NOT made from a tag ref (a
   `workflow_dispatch` deploy from main, a Cloudflare Workers Builds auto-deploy) stamped the
   PREVIOUS release's version onto NEWER code: executing 5.6.1-fix code labeled "5.6.0".
   `version.json` from the later tag deploy then said 5.6.1 while the executing (previous,
   mis-stamped) bundle showed 5.6.0 — the exact reported contradiction. The changelog is
   bundled (`CHANGELOG.md?raw`), so "the entry contains the 5.6.1 literal" does not identify
   a build; only `gitSha` does. Fixes: `git describe --tags` (no `--abbrev=0`) makes a
   non-tag build stamp itself honestly (`5.6.0-2-gf6ba930`), and at runtime the label
   self-corrects: when `version.json` reports the SAME sha we are running under a different
   version string, the network string wins (`displayVersion`); when the sha differs, the
   label keeps the EXECUTING version and the UI announces the pending one (`serverVersion`).
5. **Offline shell was decorative.** js/css runtime cache expired after 5 minutes, so
   "offline" boots had a shell but no entry JS. Now 7 days (online behavior unchanged —
   NetworkFirst always prefers the network).

## Back-to-back releases (the 40-minute double)

Two deploys land while a tab is open: the first mismatch arms a reload for sha B1; the guards
allow it; if B2 lands before the reload happens, the poll simply re-arms for B2 (per-sha
guard is keyed by sha, and the rolling cap admits 3 per 10 min). Each transition converges in
one reload because the shell is never served stale. The watchdog cooldown (2 min) likewise
admits one clean recovery per release. A pipeline redeploying more than 3 times inside 10
minutes stops auto-reloading and leaves the toast — by design.

## Deployment-side invariants (action items outside this repo)

- **Prod deploys only from `v*` tags** (`deploy-frontend.yml`). A `workflow_dispatch` prod
  deploy from main now stamps a describe-suffixed version rather than impersonating the last
  release, but it still creates an extra client transition — prefer tagging.
- **Cloudflare Workers Builds must stay disabled** for the `finance-manager` worker (see the
  warning in `deploy-frontend.yml`). If it is on, every push to main deploys prod again,
  multiplying transitions (and, before the stamp fix, each one was mis-labeled). Multiple
  prod deploys within an hour is exactly the storm the incident showed — verify this setting
  when investigating any repeat.
- `_headers` must keep `index.html`, `/sw.js`, and `/version.json` on `Cache-Control:
no-cache` and hashed `/assets/*` immutable. `server/assets-worker.ts` must keep asset
  misses as 404s.

## Manual verification (service-worker lifecycle)

Unit tests cover the decision logic (`src/core/__tests__/appVersion.test.ts`,
`bootRecovery.test.ts`); the SW handoff itself needs a browser. With two locally built
versions (bump a string, rebuild) served over `vite preview` or wrangler dev:

1. **Fresh install**: load the app (production build). DevTools -> Application -> Service
   Workers shows one active worker; Cache Storage has `finance-manager-pages-v1`,
   `finance-manager-js-css-v4`, and the workbox precache (icons/fonts only — confirm
   `index.html` is NOT in the precache list).
2. **Normal update**: with the tab open, deploy build B. Wait for the poll (or refocus the
   tab); expect the toast once and Settings -> General (About Token Circles) to show "vB available,
   loads on your next navigation". Navigate anywhere in-app: exactly ONE reload; About now shows vB
   and the same gitSha as `curl /version.json`; the SW panel shows the new worker active (no waiting
   worker); no errors in the console.
3. **Stale-chunk path**: open the app on build A, deploy B, then (before the poll fires,
   within 5 min) navigate to a route whose chunk was not yet loaded (e.g. a calculator).
   Expect a single automatic reload onto B — no crash modal, no "Unexpected token" error.
4. **Reload discipline**: in the tab from step 2, `sessionStorage` shows `tc-version-reload`
   = B's sha and one timestamp in `tc-version-reload-times`. Deploy C and repeat: it reloads
   again (new sha), timestamps now two. Force a third and fourth mismatch inside 10 minutes:
   the fourth transition must NOT auto-reload (cap), while the toast still shows.
5. **Watchdog cooldown**: on build B with the SW active, stop the server entirely and hard
   reload twice within 2 minutes. First: automatic clear+reload attempt. Second: the "Update
   needed" panel with Reload / "Reset app cache & reload" (this path also proves the offline
   NetworkFirst fallback: with the server up but network throttled to offline, the app shell
   still boots from `finance-manager-pages-v1`).
6. **Epoch migration** (only when `SW_CLEANUP_EPOCH` changes): seed
   `localStorage['fm-sw-ver']` with an old value, load once: the old registration is
   unregistered, the key becomes the new epoch, and a worker is registered again in the same
   load (SW panel never ends empty after a second load).
7. **Label truth**: build with a deliberately wrong `__APP_VERSION__` (e.g.
   `GITHUB_REF_NAME=` and an old local tag), deploy, load: footer/About initially show the
   wrong stamp, then correct themselves to `version.json`'s version within ~15 s (same sha ->
   network string wins) without any reload.

## Rolling back a release

Roll forward only: revert on main, then cut a new tag, which goes through `release-prod.yml`.
`.claude/skills/prod-update/SKILL.md` has the steps. Never tag, dispatch or deploy a commit
older than the live release:

- It runs its own old workflow files. Those from 1 July to 5 November 2026 upload a full export
  of the database as a public artifact, and print a one-hour download link to it in the log.
- Its frontend may open IndexedDB at a lower version than browsers already hold. The browser
  refuses with a VersionError, and v5.17.6's crash modal then offers to delete local data.

The build stamps the IndexedDB version it opens into `version.json` as `dbVersion`
(`frontend/src/core/storage/dbVersion.ts`). Before a dev or prod deploy, `deploy-frontend.yml`
reads the live number from the live `version.json` and from the active version's stamp on
Cloudflare, and refuses a build below the higher of the two (`scripts/deploy-checks.mjs
db-version-guard`). A live build from before the stamp, such as v5.17.6, cannot be compared, and
the deploy goes ahead. If neither source answers, a prod deploy stops.

The one quick fix that runs no workflow is for the API Worker alone:
`pnpm exec wrangler rollback --config worker/wrangler.jsonc --env prod -m "<why>"`. It does not
touch D1. Both deploy workflows stamp each Worker version they upload with
`version=<v> sha=<commit>` (plus `db=<n>` for the frontend) and read the active one back
through the Cloudflare API, so `wrangler deployments list` shows which build each version was.

## Restoring the database

Two copies exist before every prod release migrates anything: a D1 Time Travel bookmark, and a
verified standby clone inside Cloudflare. Both are in the deploy run's job summary. Neither ever
reaches GitHub: the repository is public, so `ci.yml` fails any workflow that would upload a
database export, and `artifact-guard.yml` deletes any artifact shaped like one
(`node scripts/artifact-guard.mjs` lists them from your machine, `--delete` deletes them).

**Worker first, then data.** A restore rewinds the whole database, `d1_migrations` included.
Restored under the Worker that is live after the release, the data would meet code that expects
the migrated schema. Put the Worker back first: an older Worker usually copes with the newer,
additive schema for the minute in between. Leave the frontend alone. It cannot go below the
IndexedDB version browsers already hold, so expect what needs the new API to fail until you
roll forward.

### From Time Travel (within 30 days)

```sh
cd worker
# 1. Where the database is now, so the restore itself can be undone. Keep the bookmark.
pnpm exec wrangler d1 time-travel info finance-manager --env prod --json

# 2. The Worker version from before the release. Versions deployed since the stamp carry
#    version=… sha=… in their message; older ones carry none.
pnpm exec wrangler deployments list --env prod
pnpm exec wrangler rollback <version-id> --env prod -m "Back to <version> before restoring D1"

# 3. The data, to the bookmark from the release's job summary (or --timestamp=<RFC 3339 time>).
pnpm exec wrangler d1 time-travel restore finance-manager --env prod --bookmark=<bookmark>

# 4. The release's migrations show as unapplied again.
pnpm exec wrangler d1 migrations list finance-manager --env prod --remote
```

Everything written after the bookmark is lost. The next release applies the listed migrations
again, before its Worker goes live. Time Travel reaches back 30 days on Workers Paid (7 on Free).

### From the standby clone

When the bookmark is out of reach, or the prod database itself is damaged, use the newest
standby: `finance-manager-backup-<run id>-<attempt>`, a copy of prod taken just before that
release's migrations, `d1_migrations` included. Its id is in the job summary ("Prod standby D1
backup") and in `pnpm exec wrangler d1 list --json`.

1. In `worker/wrangler.jsonc`, set `env.prod.d1_databases[0].database_id` to the standby's id.
   Keep `database_name` as `finance-manager`: wrangler then sends every `finance-manager --env
prod` command, Time Travel and exports included, to the standby.
2. Release that change through the pipeline: a PR to main, then a new tag. The deploy applies
   the migrations the standby lacks, then deploys a Worker bound to it. Its standby prune keeps
   the database the prod binding points at, so the restored standby is never deleted, although
   its name matches.
3. Everything written after the clone was taken is lost. The old database stays in Cloudflare
   under the name `finance-manager` until you delete it by hand, once you are sure.

### Loading an export by hand

`wrangler d1 export` writes each table followed by its rows, in the order the tables were made. A
column added later can point at a younger table (`transactions.person_id` at `people`), and D1 then
refuses the file with "no such table: main.people". With the tables first it still refuses it, with
"FOREIGN KEY constraint failed": a large file is imported in batches of a few thousand statements,
and a row whose parent comes in a later batch is an error at the end of its own. Put the file in
order first; the standby step of the deploy does the same:

```sh
node scripts/d1-import-order.mjs <dump.sql>
cd worker
pnpm exec wrangler d1 execute <empty database> --remote --file <dump.sql>
```

## Invariants to preserve when touching any of this

- One build = one identity: `define`s and `version.json` must come from the same constants.
- `version.json` and `sw.js` must never be cached (edge headers + SW NetworkOnly/denylist).
- No service worker may ever serve `index.html` from a precache: navigations stay
  NetworkFirst.
- Every automatic reload path must (a) refresh the SW first and (b) be bounded by a guard.
- The IndexedDB database name (`finance-manager`) is user data — never rename it, and no
  recovery path may delete IndexedDB or localStorage (SW registrations + Cache Storage only).
- The IndexedDB version only goes up, in `frontend/src/core/storage/dbVersion.ts`, and no deploy
  may put a lower one in front of browsers that opened a higher one.
