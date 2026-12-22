/* eslint-disable security/detect-non-literal-fs-filename -- reads this repo's own workflow, migration, and script files plus an isolated mkdtemp fixture */
/**
 * Guardrails for the production release pipeline, D1 migration numbering, and Cloudflare-internal
 * backup ordering. Each assertion here is meant to fail loudly if a future edit accidentally
 * drops a backup step, reverses Worker-before-Frontend release ordering, leaks a SQL dump into a
 * public workflow artifact, or reintroduces the `context.server_url` preview link bug.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const WORKFLOWS_DIR = join(ROOT, '.github', 'workflows')
const MIGRATIONS_DIR = join(ROOT, 'worker', 'migrations')
const CHECK_PROD_SECRETS_SCRIPT = join(ROOT, 'worker', 'scripts', 'check-prod-secrets.mjs')

function readWorkflow(filename: string): string {
  return readFileSync(join(WORKFLOWS_DIR, filename), 'utf8')
}

function sectionBetween(content: string, startMarker: string, endMarker: string): string {
  const start = content.indexOf(startMarker)
  expect(start, `Missing section start marker: ${startMarker}`).toBeGreaterThan(-1)
  const end = content.indexOf(endMarker, start)
  expect(end, `Missing section end marker: ${endMarker}`).toBeGreaterThan(start)
  return content.slice(start, end)
}

describe('worker D1 migration numbering', () => {
  it('uses unique, strictly increasing 4-digit numeric prefixes for every migration', () => {
    const files = readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith('.sql'))
      .sort()
    expect(files.length).toBeGreaterThan(0)

    const seen = new Map<string, string[]>()
    let previousNumber = 0
    for (const file of files) {
      const match = /^(\d{4})_/.exec(file)
      expect(match, `Migration ${file} must start with a 4-digit prefix (NNNN_)`).not.toBeNull()
      const prefix = match![1]
      const currentNumber = Number.parseInt(prefix, 10)
      expect(
        currentNumber,
        `Migration ${file} must be strictly greater than ${previousNumber}`
      ).toBeGreaterThan(previousNumber)
      previousNumber = currentNumber
      const group = seen.get(prefix) ?? []
      group.push(file)
      seen.set(prefix, group)
    }

    const duplicates = [...seen.entries()]
      .filter(([, group]) => group.length > 1)
      .map(([prefix, group]) => `${prefix}: ${group.join(', ')}`)
    expect(duplicates).toEqual([])
  })
})

describe('deploy-worker.yml hardening', () => {
  const workflow = readWorkflow('deploy-worker.yml')

  it('supports workflow_call, omits direct v* tag triggers, and sets concurrency and timeout', () => {
    expect(workflow).toMatch(/^\s{2}workflow_call:/m)
    expect(workflow).not.toMatch(/^\s{4}tags:\s*\[/m)
    expect(workflow).toMatch(/^\s{4}timeout-minutes:\s*\d+/m)
    expect(workflow).toMatch(/^\s{4}concurrency:/m)
    expect(workflow).toMatch(/cancel-in-progress:\s*false/)
    expect(workflow).toContain('git ls-remote origin refs/heads/main')
  })

  it('checks prod secrets, validates Time Travel, and runs verified standby backup before migrations', () => {
    const secretsIdx = workflow.indexOf('name: Verify required prod secrets')
    const restoreIdx = workflow.indexOf('name: Record and validate D1 restore point')
    const backupIdx = workflow.indexOf('name: Back up prod D1 database to verified standby clone')
    const migrateIdx = workflow.indexOf('name: Apply D1 migrations')
    const deployIdx = workflow.indexOf('name: Deploy worker')
    const healthIdx = workflow.indexOf('name: Verify live worker health')

    expect(secretsIdx).toBeGreaterThan(-1)
    expect(restoreIdx).toBeGreaterThan(secretsIdx)
    expect(backupIdx).toBeGreaterThan(restoreIdx)
    expect(migrateIdx).toBeGreaterThan(backupIdx)
    expect(deployIdx).toBeGreaterThan(migrateIdx)
    expect(healthIdx).toBeGreaterThan(deployIdx)

    // Never uploads SQL dumps or database exports as public workflow artifacts.
    expect(workflow).not.toContain('upload-artifact')

    // Time Travel bookmark is captured and fail-closed validated before migrations.
    const restoreBlock = sectionBetween(
      workflow,
      'name: Record and validate D1 restore point',
      'name: Back up prod D1 database to verified standby clone'
    )
    expect(restoreBlock).toContain('d1 time-travel info')
    expect(restoreBlock).toContain('--json')
    expect(restoreBlock).toContain('if [ -z "$bookmark" ]')

    // Prod standby clone stages, imports, and verifies before pruning older backups.
    const backupBlock = sectionBetween(
      workflow,
      'name: Back up prod D1 database to verified standby clone',
      'name: Apply D1 migrations'
    )
    // The dump lives in a private folder under RUNNER_TEMP that the EXIT trap removes, and
    // wrangler's output for the export and the import never reaches the public log
    // (standbyCloneStep.test.ts runs the step itself to prove all of this).
    expect(backupBlock).toContain('umask 077')
    expect(backupBlock).toContain(
      'private_dir="$(mktemp -d "${RUNNER_TEMP:-/tmp}/d1-standby.XXXXXX")"'
    )
    expect(backupBlock).toContain('trap cleanup EXIT')
    expect(backupBlock).toContain('rm -rf "$private_dir"')
    expect(backupBlock).toContain("WRANGLER_WRITE_LOGS: 'false'")
    expect(backupBlock).toContain(
      'quietly pnpm exec wrangler d1 export "${DB_NAME}" --remote --env prod -y --output "$dump"'
    )
    expect(backupBlock).toContain('if [ ! -s "$dump" ]')
    // It is put in an order D1 imports before D1 is asked to import it (d1ImportOrder.test.ts).
    const orderIdx = backupBlock.indexOf('if ! node ../scripts/d1-import-order.mjs "$dump"')
    expect(orderIdx).toBeGreaterThan(backupBlock.indexOf('if [ ! -s "$dump" ]'))
    expect(orderIdx).toBeLessThan(backupBlock.indexOf('wrangler d1 create'))
    expect(backupBlock).toContain(
      'wrangler d1 create "${backup_name}" --location eeur --no-update-config'
    )
    expect(backupBlock).toContain('if ! backup_id=')
    expect(backupBlock).toContain('if ! user_count=')
    // eslint-disable-next-line sonarjs/publicly-writable-directories -- asserting the old /tmp dump path is gone, not writing to /tmp
    expect(backupBlock).not.toContain('/tmp/prod-backup.sql')
    expect(workflow).toContain("WRANGLER_SEND_METRICS: 'false'")

    const importIdx = backupBlock.indexOf(
      'quietly pnpm exec wrangler d1 execute "${backup_name}" --remote --file="$dump"'
    )
    const verifyIdx = backupBlock.indexOf('SELECT COUNT(*) AS users FROM users')
    const pruneIdx = backupBlock.indexOf('old_backups=')
    expect(importIdx).toBeGreaterThan(-1)
    expect(verifyIdx).toBeGreaterThan(importIdx)
    expect(pruneIdx).toBeGreaterThan(verifyIdx)

    // Failure during import or verification removes only the broken staging DB, and the dump is
    // deleted as soon as the import returns, before anything else runs.
    const importToVerify = backupBlock.slice(importIdx, verifyIdx)
    expect(importToVerify).toContain('rm -f "$dump"')
    expect(importToVerify.indexOf('rm -f "$dump"')).toBeLessThan(
      importToVerify.indexOf('if [ "$import_status" -ne 0 ]')
    )
    expect(importToVerify).toContain('wrangler d1 delete "${backup_name}"')
    const verifyToPrune = backupBlock.slice(verifyIdx, pruneIdx)
    expect(verifyToPrune).toContain('wrangler d1 delete "${backup_name}"')

    // Pruning of superseded standby backups happens strictly after verification.
    const beforePrune = backupBlock.slice(0, pruneIdx)
    expect(beforePrune).not.toContain('wrangler d1 delete "${old}"')
    const afterPrune = backupBlock.slice(pruneIdx)
    expect(afterPrune).toContain('wrangler d1 delete "${old}"')
    // ...and never the database the prod binding points at, which after a restore from a standby
    // clone is itself a finance-manager-backup-*.
    expect(afterPrune).toContain('.uuid != $live')
    expect(backupBlock).toContain('LIVE_DB_ID: ${{ steps.d1_binding.outputs.database_id }}')

    // Live health check probes /api/health after deploy with bounded curl timeouts.
    const healthBlock = workflow.slice(healthIdx)
    expect(healthBlock).toContain('/api/health')
    expect(healthBlock).toContain('.ok == true')
    expect(healthBlock).toContain('--connect-timeout 10 --max-time 20')
  })

  it('stamps the build into the Worker and confirms the active version through the Cloudflare API', () => {
    const identityIdx = workflow.indexOf('name: Resolve build identity')
    const deployIdx = workflow.indexOf('name: Deploy worker')
    const confirmIdx = workflow.indexOf(
      'name: Confirm the active Worker version through the Cloudflare API'
    )
    const healthIdx = workflow.indexOf('name: Verify live worker health')
    expect(identityIdx).toBeGreaterThan(-1)
    expect(deployIdx).toBeGreaterThan(identityIdx)
    expect(confirmIdx).toBeGreaterThan(deployIdx)
    expect(healthIdx).toBeGreaterThan(confirmIdx)

    // A non-tag build names itself with git describe, which needs the history and tags.
    expect(
      sectionBetween(workflow, 'uses: actions/checkout@v7', 'name: Resolve environment')
    ).toContain('fetch-depth: 0')

    const deployBlock = sectionBetween(
      workflow,
      'name: Deploy worker',
      'name: Confirm the active Worker version'
    )
    expect(deployBlock).toContain('--define "__WORKER_VERSION__:\\"${BUILD_VERSION}\\""')
    expect(deployBlock).toContain('--define "__WORKER_GIT_SHA__:\\"${BUILD_SHA}\\""')
    expect(deployBlock).toContain('--tag "$BUILD_SHORT_SHA"')
    expect(deployBlock).toContain('--message "$message"')
    expect(deployBlock).toContain(
      'deploy-checks.mjs stamp --version "$BUILD_VERSION" --sha "$BUILD_SHA"'
    )

    const confirmBlock = sectionBetween(
      workflow,
      'name: Confirm the active Worker version',
      'name: Verify live worker health'
    )
    expect(confirmBlock).toContain('wrangler deployments status --env "$DEPLOY_ENV" --json')
    expect(confirmBlock).toContain('deploy-checks.mjs active-version-id')
    expect(confirmBlock).toContain(
      'wrangler versions view "$version_id" --env "$DEPLOY_ENV" --json'
    )
    expect(confirmBlock).toContain(
      'deploy-checks.mjs verify-active "$tmp/version.json" --sha "$BUILD_SHA" --version "$BUILD_VERSION"'
    )

    // The public probe must name this build too; only a WAF challenge excuses it.
    const healthBlock = workflow.slice(healthIdx)
    expect(healthBlock).toContain('.version == $version and .gitSha == $sha')
  })
})

describe('release-prod.yml coordination', () => {
  const releaseWorkflow = readWorkflow('release-prod.yml')
  const workerWorkflow = readWorkflow('deploy-worker.yml')
  const frontendWorkflow = readWorkflow('deploy-frontend.yml')

  it('is the sole v* tag deploy trigger and runs deploy-worker before deploy-frontend', () => {
    expect(releaseWorkflow).toMatch(/^\s{4}tags:\s*\['v\*'\]/m)
    expect(workerWorkflow).not.toMatch(/^\s{4}tags:/m)
    expect(frontendWorkflow).not.toMatch(/^\s{4}tags:/m)

    expect(releaseWorkflow).toMatch(/^concurrency:/m)
    expect(releaseWorkflow).toMatch(/cancel-in-progress:\s*false/)
    expect(releaseWorkflow).toContain('uses: ./.github/workflows/deploy-worker.yml')
    expect(releaseWorkflow).toContain('uses: ./.github/workflows/deploy-frontend.yml')

    const frontendJob = releaseWorkflow.slice(releaseWorkflow.indexOf('deploy-frontend:'))
    expect(frontendJob).toMatch(/^\s{4}needs:\s*deploy-worker\b/m)
  })
})

describe('deploy-frontend.yml hardening and PR preview link fix', () => {
  const workflow = readWorkflow('deploy-frontend.yml')

  it('keeps the PR check name, configures concurrency/timeout, and fixes context.serverUrl', () => {
    expect(workflow).toMatch(/^\s{2}workflow_call:/m)
    expect(workflow).toMatch(/^\s{2}pull_request:/m)
    expect(workflow).toContain('name: Build & Deploy Frontend')
    expect(workflow).toMatch(/^\s{4}timeout-minutes:\s*\d+/m)
    expect(workflow).toMatch(/^\s{4}concurrency:/m)
    expect(workflow).toContain('git ls-remote origin refs/heads/main')

    // Verifies build artifacts including version.json, tag version stamp, and assets before deploy.
    const verifyBlock = sectionBetween(
      workflow,
      'name: Verify build output',
      'name: Guard against stale dev deploy'
    )
    expect(verifyBlock).toContain('frontend/dist/index.html')
    expect(verifyBlock).toContain('frontend/dist/version.json')
    expect(verifyBlock).toContain('frontend/dist/assets/*.js')
    expect(verifyBlock).toContain('frontend/dist/assets/*.css')
    expect(verifyBlock).toContain('expected_tag_version="${GITHUB_REF_NAME#v}"')

    // Probes live /version.json (gitSha + version) and / after dev/prod deploys with bounded timeouts.
    const liveBlock = sectionBetween(
      workflow,
      'name: Verify live frontend',
      'name: Deploy PR Preview'
    )
    expect(liveBlock).toContain('/version.json')
    expect(liveBlock).toContain('.gitSha')
    expect(liveBlock).toContain('EXPECTED_VERSION:')
    expect(liveBlock).toContain('[ "$live_version" = "$EXPECTED_VERSION" ]')
    expect(liveBlock).toContain("jq -r '.gitSha // empty' 2>/dev/null || true")
    expect(liveBlock).toContain('--connect-timeout 10 --max-time 20')

    // Never regresses back to undefined `context.server_url`.
    expect(workflow).toContain('context.serverUrl')
    expect(workflow).not.toContain('context.server_url')
  })

  it('refuses a build below the live IndexedDB version, then confirms the active version through the Cloudflare API', () => {
    const verifyBlock = sectionBetween(
      workflow,
      'name: Verify build output',
      'name: Guard against stale dev deploy'
    )
    expect(verifyBlock).toContain(
      "built_db_version=$(jq -r '.dbVersion // empty' frontend/dist/version.json)"
    )
    expect(verifyBlock).toContain('echo "db_version=${built_db_version}" >> "$GITHUB_OUTPUT"')

    const guardIdx = workflow.indexOf('name: Refuse a build below the live IndexedDB version')
    const deployIdx = workflow.indexOf('name: Deploy (')
    const confirmIdx = workflow.indexOf(
      'name: Confirm the active frontend version through the Cloudflare API'
    )
    const liveIdx = workflow.indexOf('name: Verify live frontend')
    expect(guardIdx).toBeGreaterThan(workflow.indexOf('name: Verify build output'))
    expect(deployIdx).toBeGreaterThan(guardIdx)
    expect(confirmIdx).toBeGreaterThan(deployIdx)
    expect(liveIdx).toBeGreaterThan(confirmIdx)

    const guardBlock = sectionBetween(
      workflow,
      'name: Refuse a build below the live IndexedDB version',
      'name: Deploy ('
    )
    // Same conditions as the deploy it protects, so it can never be skipped while the deploy runs.
    expect(guardBlock).toContain(
      "if: env.DEPLOY_ENABLED == 'true' && steps.env.outputs.env != 'preview' && steps.dev_freshness.outputs.deploy != 'false'"
    )
    expect(guardBlock).toContain('${APP_URL}/version.json')
    expect(guardBlock).toContain('args+=(--live "$tmp/live.json")')
    expect(guardBlock).toContain('args+=(--live-version "$tmp/version.json")')
    expect(guardBlock).toContain('node scripts/deploy-checks.mjs "${args[@]}"')

    const deployBlock = sectionBetween(
      workflow,
      'name: Deploy (',
      'name: Confirm the active frontend'
    )
    expect(deployBlock).not.toContain('wrangler-action')
    expect(deployBlock).toContain('--db-version "$BUILD_DB_VERSION"')
    expect(deployBlock).toContain('--tag "$BUILD_SHORT_SHA" --message "$message"')

    const confirmBlock = sectionBetween(
      workflow,
      'name: Confirm the active frontend version',
      'name: Verify live frontend'
    )
    expect(confirmBlock).toContain('deploy-checks.mjs active-version-id')
    expect(confirmBlock).toContain(
      '--sha "$BUILD_SHA" --version "$BUILD_VERSION" --db-version "$BUILD_DB_VERSION"'
    )

    const liveBlock = sectionBetween(
      workflow,
      'name: Verify live frontend',
      'name: Deploy PR Preview'
    )
    expect(liveBlock).toContain('[ "$live_db_version" = "$EXPECTED_DB_VERSION" ]')
  })
})

describe('worker/scripts/check-prod-secrets.mjs', () => {
  it('passes when all required secrets are present despite leading and trailing bracketed warnings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tc-prod-secrets-ok-'))
    try {
      const fixture = join(dir, 'secrets.json')
      const payload = [
        '[WARNING] Proxy environment variables detected before JSON output',
        JSON.stringify([
          { name: 'JWT_SECRET', type: 'secret_text' },
          { name: 'GOOGLE_CLIENT_SECRET', type: 'secret_text' },
          { name: 'TURNSTILE_SECRET', type: 'secret_text' },
          { name: 'STRIPE_SECRET_KEY', type: 'secret_text' },
          { name: 'STRIPE_WEBHOOK_SECRET', type: 'secret_text' },
          { name: 'RESEND_API_KEY', type: 'secret_text' },
          { name: 'SUPPORT_EMAIL', type: 'secret_text' },
        ]),
        '[WARNING] Trailing diagnostic notice with [brackets] after JSON output',
      ].join('\n')
      writeFileSync(fixture, payload)

      const output = execFileSync(
        process.execPath,
        [CHECK_PROD_SECRETS_SCRIPT, '--secrets', fixture],
        { encoding: 'utf8' }
      )
      expect(output).toContain('Verified all 7 required production secrets')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('executes and fails closed even when invoked through a symlinked path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tc-prod-secrets-symlink-'))
    try {
      const fixture = join(dir, 'secrets.json')
      const linkPath = join(dir, 'check-secrets-link.mjs')
      writeFileSync(fixture, JSON.stringify([{ name: 'JWT_SECRET', type: 'secret_text' }]))
      symlinkSync(CHECK_PROD_SECRETS_SCRIPT, linkPath)

      let failed = false
      let stderr = ''
      try {
        execFileSync(process.execPath, [linkPath, '--secrets', fixture], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch (err) {
        failed = true
        const execErr = err as { stderr?: string }
        stderr = execErr.stderr ?? ''
      }
      expect(failed).toBe(true)
      expect(stderr).toContain('TURNSTILE_SECRET')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('fails closed and names missing secrets when any required secret is absent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tc-prod-secrets-missing-'))
    try {
      const fixture = join(dir, 'secrets.json')
      writeFileSync(
        fixture,
        JSON.stringify([
          { name: 'JWT_SECRET', type: 'secret_text' },
          { name: 'GOOGLE_CLIENT_SECRET', type: 'secret_text' },
        ])
      )

      let stderr = ''
      let failed = false
      try {
        execFileSync(process.execPath, [CHECK_PROD_SECRETS_SCRIPT, '--secrets', fixture], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch (err) {
        failed = true
        const execErr = err as { stderr?: string }
        stderr = execErr.stderr ?? ''
      }
      expect(failed).toBe(true)
      expect(stderr).toContain('TURNSTILE_SECRET')
      expect(stderr).toContain('STRIPE_SECRET_KEY')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
