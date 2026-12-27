---
name: prod-update
description: Cut a production release of Token Circles — pre-flight checks (tests, guided-tour walk, migration dress rehearsal), then tag vX.Y.Z and push, then monitor the two prod deploys and verify the result live. Use whenever the user wants to release, ship, tag a version, or push to prod (e.g. "/prod-update", "release 5.9.1", "tag and deploy", "ship it").
---

# /prod-update — tag a release and watch it land

Prod deploys **only** from a `v*` tag. `push main` deploys to dev. Never deploy prod through
`workflow_dispatch`: a non-tag build stamps its version from `git describe --tags`, so it ships
as `5.9.0-3-gabc1234` instead of the release version. `docs/deploy-update-pipeline.md` records a
real incident from exactly that ("label says 5.6.0 but the 5.6.1 fix works").

## 1. Pre-flight

Run these before tagging. Everything here is cheap next to a bad prod deploy.

```sh
git checkout main && git pull --ff-only origin main
git status --porcelain            # must be empty
gh run list --branch main --limit 5   # the head commit must be green
```

- [ ] **Unit + worker tests green in CI** on the exact commit you are about to tag.
- [ ] **Guided tours walk clean.** Run the `tour-check` skill (`pnpm run test:tours`, and
      `MOBILE=1` too). Tours break silently when page layout changes, and nothing in CI
      catches it — this is the one manual gate that has to happen before a tag.
- [ ] **Changelogs updated.** Both of them, and to the rules in "Filling the changelogs"
      below — not to taste. Before tagging, check that `## [Unreleased]` actually accounts for
      every PR merged since the last tag:

      ```sh
      git log --oneline $(git describe --tags --abbrev=0)..HEAD
      ```

      An empty `## [Unreleased]` with ten commits behind it means ten PRs skipped their entry.
      Reconstructing them from commit messages afterwards is guesswork; do it anyway, but the
      fix is to stop it happening in the PR.

- [ ] **Version bumped** if the repo tracks it in `package.json` (the built app takes its
      version from the tag, so this is for tidiness, not correctness).
- [ ] **Migrations rehearsed**, if `worker/migrations/` gained files since the last release:

      ```sh
      git diff --name-only $(git describe --tags --abbrev=0)..HEAD -- worker/migrations/
      ```

      Rehearse against a copy of REAL prod, not a fresh build — a fresh build cannot tell you
      what 20k existing rows will do. Export prod, load it into a throwaway local D1, and run
      the same `migrations apply` the deploy runs. Verified working 2026-08-25 on 0025+0026:

      ```sh
      SP=$(mktemp -d)
      pnpm exec wrangler d1 export finance-manager --remote \
        --config worker/wrangler.jsonc --env prod --output "$SP/prod.sql"
      node scripts/d1-import-order.mjs "$SP/prod.sql"   # or the load stops at "no such table"
      pnpm exec wrangler d1 execute finance-manager --local --persist-to "$SP/d1" \
        --config worker/wrangler.jsonc --env prod --file "$SP/prod.sql"
      pnpm exec wrangler d1 migrations apply finance-manager --local --persist-to "$SP/d1" \
        --config worker/wrangler.jsonc --env prod
      ```

      Six things that make this a real rehearsal rather than a ritual:

      - **`--persist-to` a throwaway dir.** Without it the dump lands in the repo's `.wrangler`
        state — real customer data inside your dev environment, and your local test data gone.
      - **`--env` is mandatory** on every one of these. The top-level d1 binding in
        `wrangler.jsonc` is `database_id: "local"` and shadows the real DB when it is omitted.
      - **The export carries `d1_migrations`**, which is the whole point: wrangler then applies
        exactly the migrations prod has not, in prod's order.
      - **Check that the copy loaded:** the `execute` exits 0 and `users` has rows. Migrations
        applied to an empty database always pass (23 December 2026: the load had failed, and every
        line after it still read as a success).
      - **A local load is one transaction, D1's own import is not.** It commits every few thousand
        statements, so a file that loads locally can still be refused at the standby step ("FOREIGN
        KEY constraint failed", v6.0.1). `d1ImportOrder.test.ts` holds every migration to an order
        D1 takes; to see it for yourself, import the ordered copy into an empty D1 database of your
        own (`d1 create`, `d1 execute --remote --file`) and delete that database at once.
      - **Count rows before and after.** `ALTER TABLE ADD COLUMN` should not move them; assert
        it rather than assume it. Then run the routes' actual SQL against the migrated copy —
        migrating cleanly and the code still working are two different claims.

      Re-run `migrations apply` afterwards; it must say `No migrations to apply!`, which is what
      makes a re-deploy safe. Then **delete `$SP`** — it is a full copy of production, password
      and token hashes included. Delete `$SP/prod.sql` as soon as the `execute` has loaded it:
      nothing after that step reads the file.

      The deploy records a D1 Time Travel restore point before migrating, but a rehearsal is
      what stops you needing it.

- [ ] **The deploy token can do what the deploy does.** The prod job checks the Worker's
      secrets, records a Time Travel bookmark, exports prod into a standby D1 database, migrates,
      deploys, and reads the active version back. In the Cloudflare dashboard (My Profile, API
      Tokens), the token behind the `CLOUDFLARE_API_TOKEN` repository secret needs **Account · D1 ·
      Edit** and **Account · Workers Scripts · Edit**; the second covers listing secrets,
      deploying, and reading deployments and versions. To prove it from your machine, run these
      with that token in the environment (for example `pass-cli run --env-file <template> -- …`,
      with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the template):

      ```sh
      pnpm exec wrangler secret list --config worker/wrangler.jsonc --env prod   # the secret names
      pnpm exec wrangler d1 time-travel info finance-manager --config worker/wrangler.jsonc --env prod
      pnpm exec wrangler d1 create finance-manager-preflight --location eeur --no-update-config \
        --config worker/wrangler.jsonc
      pnpm exec wrangler d1 delete finance-manager-preflight --skip-confirmation \
        --config worker/wrangler.jsonc
      ```

      The last two make and delete an empty database, which proves D1 edit rights without
      touching prod.

- [ ] **A quiet hour.** "A running export will block other database requests" (Cloudflare's
      D1 import and export docs), and the standby clone starts with one. The 1 November 2026
      prod export took 11 seconds, and it grows with the data. Tag when the database's Metrics
      tab in the Cloudflare dashboard shows the fewest queries.

- [ ] **No database dump among the repository's artifacts.** The repository is public, and
      artifacts are downloadable by anyone signed in to GitHub:

      ```sh
      node scripts/artifact-guard.mjs            # lists; exit 1 if it finds one
      node scripts/artifact-guard.mjs --delete   # deletes what it listed
      ```

      `.github/workflows/artifact-guard.yml` runs the same check after every workflow and once
      a day, and deletes what it finds; a red run there means a dump was uploaded and is now
      treated as published.

## Filling the changelogs

Two files, two audiences. They are not the same document written twice.

- **`CHANGELOG.md` is a product surface, not a document.**
  `frontend/src/components/ChangelogModal.tsx` imports it with `?raw` and renders it in the
  app, so what you write here is literally what a user reads in "What's new".
- **`dev-changelog.md` is the record.** File paths, mechanisms, migrations, why the obvious
  fix was wrong — all of it goes here, and nothing is too detailed for it.

**Write both entries in the PR that makes the change**, under `## [Unreleased]`. The
`chore(release)` commit does one thing to these files: insert the `## [X.Y.Z] — date` heading
directly beneath `## [Unreleased]`, turning whatever accumulated there into that release. It
is not where entries get written.

### CHANGELOG.md — what earns a line

Only what a user would notice and care about: a new feature, something visibly broken now
working, anything touching their money, their data, or their ability to sign in.

**One or two sentences. Lead with the outcome.** No mechanism, no archaeology, no account of
what was wrong under the hood — that is what `dev-changelog.md` is for. A bullet that runs to
four lines is a dev-changelog entry that got lost.

Leave out entirely:

- Visual and layout polish — spacing, alignment, a control that was the wrong colour, text
  that wrapped badly, a dialog whose buttons were reordered.
- Refactors, dead-code removal, dependency bumps, test and CI work.
- Anything a user could not have noticed, or would not think about twice.

Related fixes go in **one** bullet, not five. A patch release is usually three to six lines;
if yours is thirty, most of them do not belong there.

Two mechanical constraints from `parseChangelog()` in `ChangelogModal.tsx`:

- **Top-level `- ` bullets only.** An indented sub-bullet matches no rule and is dropped
  silently — it renders on GitHub and vanishes in the app. Nest in `dev-changelog.md`, never
  here.
- **`## [Unreleased]` is filtered out of the modal**, so entries staged there are invisible in
  the app until the release commit inserts the version heading. That is the intended flow, not
  a reason to write the version heading early.

Length is the thing that goes wrong. Compare — same fix, both real:

> **Too long.** A backup is always the whole account. The full backup exported whichever
> profiles happened to be selected, but restoring one replaces _every_ profile on the account
> — so a backup taken while looking at two of your three profiles quietly deleted the third
> when you restored it. The backup file now always covers everything a restore would replace.
> Per-resource CSV exports are unchanged: those follow your selection, and nothing restores
> from them.

> **Right.** **Backups now cover the whole account.** Restoring replaces every profile, so a
> backup taken while viewing only some of them could delete the rest.

### dev-changelog.md — what goes in

Everything, **including what you kept out of `CHANGELOG.md`**. A UI fix too small for the
user changelog still gets its developer entry; that is where it lives instead, not nowhere.
Name the files, state the mechanism, and record what a future reader would otherwise have to
rediscover.

## 2. Tag and push

```sh
git tag -a v5.9.1 -m "v5.9.1

<short summary of what is in it>"
git push origin refs/tags/v5.9.1
```

Annotated (`-a`), never lightweight. The tag push is what triggers prod.

## 3. Monitor

The tag starts one **Release Production** run. Its first job deploys the API Worker, and the
frontend job starts only after that one succeeds.

```sh
gh run list --workflow "Release Production" --limit 3
timeout 1800 gh run watch <run-id> --exit-status
```

**Deploy API Worker (prod)** must show these steps in this order:

1. `Resolve build identity`: the version (the tag without its `v`) and the commit it stamps
2. `Typecheck`
3. `Read the prod database binding`: the database the standby prune must never delete
4. `Verify required prod secrets`
5. `Check the sender's name and address secrets`: the four `PUBLIC_COMPANY_*` repository secrets
   the mail footers print; a missing one stops the run here and is named
6. `Check the seller registry number secret (prod)`: `SELLER_REGISTRY_NUMBER` for the price list
   file name; a missing one stops the prod release before anything on Cloudflare changes
7. `Record and validate D1 restore point before migrations (prod)`: the Time Travel bookmark a
   restore needs, also in the job summary
8. `Back up prod D1 database to verified standby clone`: a copy of prod inside Cloudflare, also
   named in the job summary
9. `Apply D1 migrations (prod)`: wrangler's table must show every migration as applied (its
   success mark) and none as failed. The list is every migration after the one prod was on, which
   the step's own output names; do not count from a number written down earlier
10. `Deploy worker (prod)`
11. `Confirm the active Worker version through the Cloudflare API (prod)`
12. `Verify live worker health (prod)`

**Deploy Frontend (prod)** then runs `Build (prod)`, `Verify build output`,
`Refuse a build below the live IndexedDB version (prod)`, `Deploy (prod)`,
`Confirm the active frontend version through the Cloudflare API (prod)` and
`Verify live frontend (prod)`.

If the restore point or the standby clone is missing before the migration step, stop and
investigate before doing anything else. A WAF warning on a public probe is expected now and
then; the API confirmation before it is what proves the deploy.

## 4. Verify live

```sh
curl -s https://tokencircles.com/version.json
# {"version":"5.9.1","gitSha":"<7-char sha>","dbVersion":<n>,"builtAt":"…"}
curl -s https://api.tokencircles.com/api/health
# {"ok":true,"env":"production","captcha":"configured","version":"5.9.1","gitSha":"<full sha>"}
```

Both `version`s must equal the tag without its `v`, and both `gitSha`s must be the commit you
tagged. `dbVersion` must equal `DB_VERSION` in `frontend/src/core/storage/dbVersion.ts` at that
tag. Anything of the shape `5.9.0-3-g…` means a non-tag build reached prod — see the warning
at the top. If the WAF challenges `curl`, read the "Active API Worker version" and "Active
frontend version" sections of the run's job summary instead.

## Rollback

**Roll forward only.** Revert the bad change on main, let CI go green, and cut a new patch tag
(`v5.9.2`), which goes through `release-prod.yml` like any release:

```sh
git checkout main && git pull --ff-only origin main
git revert <bad-commit>
# open a PR, merge it once green, then tag as in step 2
```

**Never tag, dispatch or deploy a commit older than the live release.** That rules out a tag on
an old commit, a `workflow_dispatch` of Release Production, Deploy API Worker or Deploy Frontend
on an old ref, and `wrangler deploy` from an old checkout. Two reasons:

- An old commit runs its own old workflow files. The ones from 1 July to 5 November 2026 upload
  a full export of the database as a public artifact and print a one-hour download link to it
  in the public log.
- Its frontend may open IndexedDB at a lower version than browsers already hold. They refuse it
  with a VersionError, and v5.17.6's crash modal then offers to delete local data.
  `version.json` now carries `dbVersion`, and `deploy-frontend.yml` refuses to deploy a build
  whose `dbVersion` is below the live one, but old workflow files have no such check.

**Worker-only stopgap**, while the fix goes through: put the API Worker back on its previous
version in seconds, without running any workflow.

```sh
pnpm exec wrangler rollback --config worker/wrangler.jsonc --env prod -m "<why>"
```

It leaves D1 alone, so the migrations stay applied: check the release's migrations for dropped
or renamed columns before you rely on the older Worker. Never do the same to the frontend when
the release raised the IndexedDB version (`frontend/src/core/storage/dbVersion.ts`).

**Data**: restore the Worker first, then the database, as `docs/deploy-update-pipeline.md`
("Restoring the database") describes. A restore rewinds `d1_migrations` with everything else.
Never put a dump of the database in a workflow artifact: the repository is public, and any
signed-in GitHub account can download its artifacts.

Re-pointing an existing tag is never the answer either: it makes the version stamp lie about
which code is live.

GitHub cannot stop an old ref from deploying on its own. A required reviewer on a `production`
environment does that only once the prod-capable Cloudflare token lives in that environment's
secrets: old workflow files never name the environment, so they could no longer read the token.

## Notes

- Tag pushes are not test-gated in `ci.yml` (no `tags: ['v*']` trigger). The pre-flight list
  above is the gate; do not skip it on the assumption CI will catch something.
- Force-pushing an existing tag does **not** reliably re-trigger the deploy workflows. If a tag
  has to move, expect to trigger the deploy another way, and re-check `version.json`.
- A GitHub Release is optional and separate from the tag. The tag alone deploys.
