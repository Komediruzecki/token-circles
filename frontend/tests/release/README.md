# Release suite

The dev test scope of a release, run by Playwright instead of by hand. Each case is named after its number in
the scope document (`~/.dotfiles/personal/token-circles/releases/<version>/dev-test-scope-*.md`) and tagged
`@release`, so a failure points straight at the line a person would otherwise have walked through.

It is not part of the normal E2E run: the `release` project exists only when `E2E_RELEASE` is set.

```bash
pnpm run test:e2e:release
```

That starts the same local servers as the rest of the suite (the Vite dev server on :3800, `wrangler dev` with a
local D1 on :8787) and runs the `setup` project first. Nothing here talks to prod or to the dev domain.

## Both storage modes

Most cases run twice, through the `both` list in `release-fixtures.ts`:

- **cloud**: the local Worker and D1. Each test creates two profiles of its own, "Personal <tag>" and
  "Family <tag>", seeds them through the API, selects the first, and deletes them afterwards.
- **local**: a fresh browser context that goes through the sign-in screen's "Try without an account", as a
  deployed build does, and waits for the demo data. Everything lives in IndexedDB. The fixture fails the test
  if the console shows `Validation failed` or a `VersionError`, except for the known bugs listed in
  `KNOWN_LOCAL_CONSOLE`.

A case reads rows the same way in either mode (`m.rows(entity, profileId)`) and writes through the same app
calls (`m.api(path, init)`), so its body does not care which mode it is in.

## The two-tab upgrade (section 15)

`s15-two-tab-upgrade.spec.ts` needs production builds of four versions and is skipped without them:

```bash
# once per version, in a throwaway worktree at that commit: v5.15.1, the 5.16.0 release commit, the
# release before the candidate, the candidate
VITE_API_URL=http://127.0.0.1:9 pnpm exec vite build    # a dead port: these builds never reach an API
cp -r dist <builds>/v5151                               # likewise v5160, previous and rc

RELEASE_BUILDS_DIR=<builds> pnpm run test:e2e:release tests/release/s15-two-tab-upgrade.spec.ts
```

The upgrade is checked against the database version the candidate's own `version.json` names. The case of two
tabs that share a database runs when `previous` and `rc` have the same version, and is skipped otherwise.

Each tab is served from its own folder by a Playwright page route on a made-up origin, with service workers
blocked and every other request aborted. Per tab, not per context: an old tab that lazy-loads a chunk after the
new build went live would otherwise get the new `index.html`, reload onto the new build, and close the
connection whose blocking the case is about.

## An older build's data in the candidate (section 18)

`s18-v6-local-upgrade.spec.ts` writes a profile with the old build's own code, loads the candidate on it, and
compares every row. It covers two jumps, each skipped without its folder in `RELEASE_BUILDS_DIR`: `v5176`
(v5.17.6, for somebody who comes back after a long time) and `previous` (the last release, the jump everybody
makes). The builds are made as above. When a release raises the browser database's version, add what the new
version creates to `addedSince13`, and to `changes` of `previous` any field it may change on a row that exists.

## The benchmarks gate in production (circles part 2)

`s17-benchmarks-gate.spec.ts` reads the candidate's production build, `<builds>/rc` as above, and is skipped
without it:

```bash
RELEASE_BUILDS_DIR=<builds> pnpm run test:e2e:release tests/release/s17-benchmarks-gate.spec.ts
```

Dev and every local build open the gate, so only a production build shows it closed: the circles and their
questions show, How you compare and the free-money check do not, and the cards' chunk is never fetched. The
copy the gate holds back is compiled out of such a build (`__BENCHMARKS_SHOWN__` in `vite.config.ts`), so the
spec also greps the build's scripts for some of it and expects none. A build made with
`VITE_ENABLE_BENCHMARKS=true` fails both checks.

## Known bugs, pinned

A confirmed bug that the release does not fix is recorded with `test.fail(condition, reason)`, so the suite
stays green while the bug exists and turns red, "expected to fail, but passed", the day it is fixed. Remove the
line in the PR that fixes it.

| Case       | Mode  | Bug                                                                                                             |
| ---------- | ----- | --------------------------------------------------------------------------------------------------------------- |
| s02 2.7b   | both  | An open bill calendar keeps a paid bill's "upcoming" dot: its cells read each day once (`BillCalendar.tsx:255`) |
| s02b 2.17b | both  | The same stale cells keep a renamed category's old name and colour                                              |
| s02b 2.14b | cloud | Analytics fetches `stats/monthly` and `category-trends` twice per refresh                                       |
| s11 11.4b  | both  | The subscription catalog keeps the currency it was first drawn in (5.16.1's fix is incomplete)                  |

## Conventions

- Drive the UI by `data-test-id` and roles; never by CSS-module classes, which are hashed.
- Go between pages with `goPage` (a hash change, as the sidebar does), not `page.goto`: pages stay mounted, and
  "follows writes" cases are about exactly that.
- Count requests with `trackApi` (cloud only: local-first reads never touch the network).
- "Tab away for more than 60 s" is `awayAndBack`: the real blur and focus events, with the page's clock moved
  forward instead of a minute's sleep.
- Under load, a 5 s timeout in a full run is usually the machine, not the app. Re-run the file on its own
  before believing it.
