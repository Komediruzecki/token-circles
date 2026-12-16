/* eslint-disable security/detect-non-literal-fs-filename -- reads this repo's own workflows and fixtures, writes only inside isolated mkdtemp folders */
/**
 * The two guards that keep a database dump out of this public repository's Actions artifacts. From
 * 1 July to 5 November 2026 deploy-worker.yml uploaded a plain `d1 export` of the database on every
 * deploy, where any signed-in GitHub account could download it.
 *
 * - scripts/check-workflow-artifacts.mjs, CI's "Workflow artifact guard": no workflow may upload one.
 * - scripts/artifact-guard.mjs, run by artifact-guard.yml and by hand: deletes one that got uploaded
 *   anyway, for example by an old workflow file run from an old tag.
 *
 * Both run here as subprocesses, the way CI and maff run them.
 */
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const WORKFLOWS_DIR = join(ROOT, '.github', 'workflows')
const CHECK_SCRIPT = join(ROOT, 'scripts', 'check-workflow-artifacts.mjs')
const GUARD_SCRIPT = join(ROOT, 'scripts', 'artifact-guard.mjs')
const FAKE_GH = join(import.meta.dirname, 'fixtures', 'artifact-guard-fake-gh.sh')

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

function tempFolder(prefix: string): string {
  const folder = mkdtempSync(join(tmpdir(), prefix))
  folders.push(folder)
  return folder
}

interface Run {
  status: number | null
  stdout: string
  stderr: string
}

function runNode(args: string[], env: Record<string, string> = {}): Run {
  const result = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env },
  })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

function checkWorkflow(yaml: string, env: Record<string, string> = {}): Run {
  const folder = tempFolder('tc-wf-check-')
  writeFileSync(join(folder, 'workflow.yml'), yaml)
  return runNode([CHECK_SCRIPT, folder], env)
}

/** A one-job workflow whose steps are the given YAML, indented under `steps:`. */
function workflowWith(steps: string): string {
  const indented = steps
    .trim()
    .split('\n')
    .map((line) => `      ${line}`)
    .join('\n')
  return `name: Sample\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n${indented}\n`
}

describe('scripts/check-workflow-artifacts.mjs', () => {
  it("passes this repository's workflows", () => {
    const result = runNode([CHECK_SCRIPT])
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toMatch(/Checked \d+ workflow file\(s\): none uploads a database dump\./)
  })

  it('fails the workflow that leaked the database from July to November 2026', () => {
    // The two steps deploy-worker.yml had before #696 (0b2cc13f).
    const result = checkWorkflow(
      workflowWith(`
- name: Back up remote D1 before migrations (\${{ steps.env.outputs.env }})
  uses: cloudflare/wrangler-action@v4
  with:
    apiToken: \${{ secrets.CLOUDFLARE_API_TOKEN }}
    workingDirectory: worker
    command: d1 export \${{ steps.env.outputs.db }} --remote --env \${{ steps.env.outputs.env }} --output d1-backup.sql
- name: Upload D1 backup artifact
  uses: actions/upload-artifact@v7
  with:
    name: d1-backup-\${{ steps.env.outputs.env }}-\${{ github.sha }}
    path: worker/d1-backup.sql
    retention-days: 30
`)
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(
      'uploads name "d1-backup-${{ steps.env.outputs.env }}-${{ github.sha }}"'
    )
    expect(result.stderr).toContain('uploads path "worker/d1-backup.sql"')
    expect(result.stderr).toContain('A job that exports a database must not upload anything.')
  })

  it('fails a job that exports a database and uploads anything, whatever the file is called', () => {
    const result = checkWorkflow(
      workflowWith(`
- name: Export
  run: |
    pnpm exec wrangler d1 \\
      export finance-manager --remote --output report.txt
- uses: actions/upload-artifact@v7
  with:
    name: report
    path: report.txt
`)
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('job "build" exports a database (step "Export")')
  })

  it.each([
    ['sqlite3 .dump', 'sqlite3 local.sqlite3 .dump > out.txt'],
    ['pg_dump', 'pg_dump "$DATABASE_URL" > out.txt'],
    [
      'd1 execute into a file',
      'wrangler d1 execute finance-manager --remote --command "SELECT * FROM users" --json > out.txt',
    ],
  ])('treats %s as a database export', (_label, command) => {
    const result = checkWorkflow(
      workflowWith(`
- run: ${command}
- uses: actions/upload-artifact@v7
  with:
    name: out
    path: out.txt
`)
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('exports a database')
  })

  it("fails an upload of wrangler's local state, where D1 keeps its SQLite files", () => {
    const result = checkWorkflow(
      workflowWith(`
- uses: actions/upload-artifact@v7
  with:
    name: worker-state
    path: worker/.wrangler/state/
`)
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("wrangler's local state")
  })

  it.each([
    ['gh release upload', '- run: gh release upload v5.18.0 prod.sql'],
    [
      'action-gh-release',
      '- uses: softprops/action-gh-release@v2\n  with:\n    files: |\n      dist/app.zip\n      nightly_backup.tar.gz',
    ],
    [
      'a .db file',
      '- uses: actions/upload-artifact@v7\n  with:\n    name: data\n    path: data/prod.db',
    ],
    [
      'a glob of .sqlite files',
      "- uses: actions/upload-artifact@v7\n  with:\n    name: data\n    path: '**/*.sqlite'",
    ],
  ])('fails a dump uploaded through %s', (_label, steps) => {
    const result = checkWorkflow(workflowWith(steps))
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('looks like a database dump or backup')
  })

  it.each([
    [
      "wrangler's logs",
      '- uses: actions/upload-artifact@v7\n  with:\n    name: wrangler-logs-1\n    path: ~/.config/.wrangler/logs/',
    ],
    [
      'an exclusion',
      '- uses: actions/upload-artifact@v7\n  with:\n    name: site\n    path: |\n      dist/\n      !**/*.sql',
    ],
    [
      'an expression whose words name a variable',
      '- uses: actions/upload-artifact@v7\n  with:\n    name: report\n    path: ${{ steps.db.outputs.report }}',
    ],
    [
      'Playwright traces',
      '- uses: actions/upload-artifact@v7\n  with:\n    name: playwright-traces-2\n    path: frontend/test-results/',
    ],
  ])('passes an upload of %s', (_label, steps) => {
    const result = checkWorkflow(workflowWith(steps))
    expect(result.status, result.stderr).toBe(0)
  })

  it('annotates the workflow file under GitHub Actions', () => {
    const result = checkWorkflow(
      workflowWith('- uses: actions/upload-artifact@v7\n  with:\n    name: prod-dump\n    path: x'),
      { GITHUB_ACTIONS: 'true' }
    )
    expect(result.status).toBe(1)
    expect(result.stdout).toMatch(/::error file=.*workflow\.yml,title=Database dump upload::/)
  })

  it('exits 2 on a workflow it cannot parse', () => {
    const result = checkWorkflow('jobs: [unclosed')
    expect(result.status).toBe(2)
  })
})

interface Artifact {
  id: number
  name: string
  expired?: boolean
}

function apiPage(artifacts: Artifact[]): string {
  return JSON.stringify({
    total_count: artifacts.length,
    artifacts: artifacts.map((artifact) => ({
      id: artifact.id,
      name: artifact.name,
      expired: artifact.expired ?? false,
      size_in_bytes: 2_048_000,
      created_at: '2026-12-01T10:00:00Z',
      workflow_run: { id: 9_000 + artifact.id, head_branch: 'main' },
    })),
  })
}

function runGuard(
  pages: Artifact[][],
  args: string[],
  options: { fail?: 'list' | 'delete'; env?: Record<string, string> } = {}
) {
  const folder = tempFolder('tc-artifact-guard-')
  const bin = join(folder, 'bin')
  const state = join(folder, 'state')
  mkdirSync(bin)
  mkdirSync(state)
  copyFileSync(FAKE_GH, join(bin, 'gh'))
  chmodSync(join(bin, 'gh'), 0o755)
  pages.forEach((page, index) => {
    writeFileSync(join(state, `page-${index + 1}.json`), apiPage(page))
  })
  const env: Record<string, string> = {
    PATH: `${bin}:${process.env.PATH ?? ''}`,
    FAKE_GH_STATE: state,
    ...options.env,
  }
  if (options.fail) env.FAKE_GH_FAIL = options.fail
  const result = runNode([GUARD_SCRIPT, ...args], env)
  const readState = (name: string) => {
    const path = join(state, name)
    return readdirSync(state).includes(name) ? readFileSync(path, 'utf8') : ''
  }
  return {
    ...result,
    deleted: readState('deleted').split('\n').filter(Boolean),
    calls: readState('calls.log'),
  }
}

// Invented artifact names: what a dump could be called, and what this repository really uploads.
const DUMPS: Artifact[] = [
  { id: 1, name: 'd1-backup-prod-0123456789abcdef0123456789abcdef01234567' },
  { id: 2, name: 'db-snapshot' },
  { id: 3, name: 'nightly_backup' },
  { id: 4, name: 'prod.sqlite' },
  { id: 5, name: 'heapdump-7' },
]
const INNOCENT: Artifact[] = [
  { id: 11, name: 'playwright-traces-1' },
  { id: 12, name: 'wrangler-logs-2' },
  { id: 13, name: 'dashboard-build' },
  { id: 14, name: 'feedback-report' },
]

describe('scripts/artifact-guard.mjs', () => {
  it("finds nothing among the artifacts this repository's workflows upload", () => {
    const result = runGuard([INNOCENT], ['--repo', 'example/app', '--delete'])
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('Checked 4 artifact(s) of the repository in example/app.')
    expect(result.stdout).toContain('None of them looks like a database dump.')
    expect(result.deleted).toEqual([])
  })

  it('lists every dump across pages and deletes nothing without --delete', () => {
    const result = runGuard(
      [[...INNOCENT, DUMPS[0], DUMPS[1]], DUMPS.slice(2)],
      ['--repo', 'example/app']
    )
    expect(result.status).toBe(1)
    for (const dump of DUMPS) expect(result.stdout).toContain(dump.name)
    for (const artifact of INNOCENT) expect(result.stdout).not.toContain(artifact.name)
    expect(result.stdout).toContain('Nothing was deleted. Run again with --delete to delete them.')
    expect(result.deleted).toEqual([])
    expect(result.calls).toContain(
      'api --paginate repos/example/app/actions/artifacts?per_page=100 --jq'
    )
  })

  it('deletes only the dumps with --delete, and still fails so the run goes red', () => {
    const result = runGuard([[...INNOCENT, ...DUMPS]], ['--repo', 'example/app', '--delete'])
    expect(result.status).toBe(1)
    expect(result.deleted).toEqual(DUMPS.map((dump) => String(dump.id)))
  })

  it('deletes an expired dump too, but does not fail for one whose files are already gone', () => {
    const result = runGuard(
      [[...INNOCENT, { id: 21, name: 'd1-backup-dev-abc', expired: true }]],
      ['--repo', 'example/app', '--delete']
    )
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('expired, its files already gone')
    expect(result.deleted).toEqual(['21'])
  })

  it('checks a single workflow run with --run', () => {
    const result = runGuard([[DUMPS[0]]], ['--repo', 'example/app', '--run', '123456', '--delete'])
    expect(result.status).toBe(1)
    expect(result.calls).toContain('repos/example/app/actions/runs/123456/artifacts?per_page=100')
    expect(result.deleted).toEqual(['1'])
  })

  it('annotates each dump and writes the job summary under GitHub Actions', () => {
    const folder = tempFolder('tc-artifact-guard-summary-')
    const summary = join(folder, 'summary.md')
    writeFileSync(summary, '')
    const result = runGuard([[DUMPS[0]]], ['--delete'], {
      env: {
        GITHUB_ACTIONS: 'true',
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_REPOSITORY: 'example/app',
      },
    })
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error title=Database dump artifact::')
    expect(result.stdout).toContain('It has been deleted.')
    expect(result.calls).toContain('repos/example/app/actions/artifacts')
    expect(readFileSync(summary, 'utf8')).toContain(`\`${DUMPS[0].name}\``)
  })

  it('exits 2 when GitHub refuses the listing or a deletion', () => {
    expect(runGuard([[DUMPS[0]]], ['--repo', 'example/app'], { fail: 'list' }).status).toBe(2)
    const refused = runGuard([[DUMPS[0]]], ['--repo', 'example/app', '--delete'], {
      fail: 'delete',
    })
    expect(refused.status).toBe(2)
    expect(refused.stderr).toContain('Could not delete')
  })

  it.each([['--run', 'abc'], ['--repo', 'not a repo'], ['--bogus']])(
    'exits 2 on bad arguments: %s',
    (...args) => {
      const result = runGuard([INNOCENT], args)
      expect(result.status).toBe(2)
      expect(result.calls).toBe('')
    }
  )
})

describe('.github/workflows/artifact-guard.yml', () => {
  const workflow = parse(readFileSync(join(WORKFLOWS_DIR, 'artifact-guard.yml'), 'utf8'))

  it('runs after every workflow that can upload an artifact, daily, and by hand', () => {
    const watched: string[] = workflow.on.workflow_run.workflows
    expect(workflow.on.workflow_run.types).toEqual(['completed'])
    expect(workflow.on.schedule).toHaveLength(1)
    expect(workflow.on).toHaveProperty('workflow_dispatch')

    // Every workflow in the repository today...
    const names = readdirSync(WORKFLOWS_DIR)
      .filter((file) => /\.ya?ml$/.test(file) && file !== 'artifact-guard.yml')
      .map((file) => parse(readFileSync(join(WORKFLOWS_DIR, file), 'utf8')).name as string)
    expect(names.length).toBeGreaterThan(0)
    for (const name of names)
      expect(watched, `artifact-guard.yml must watch "${name}"`).toContain(name)
    // ...and every name the repository's history has used (git log --all -- .github/workflows).
    for (const name of [
      'CI',
      'Deploy Frontend',
      'Deploy API Worker',
      'E2E Tests',
      'Release Production',
    ]) {
      expect(watched).toContain(name)
    }
  })

  it('deletes with the default branch script and never runs code from the run that triggered it', () => {
    expect(workflow.permissions).toEqual({ actions: 'write', contents: 'read' })
    const steps = workflow.jobs['delete-database-dumps'].steps as {
      uses?: string
      with?: Record<string, unknown>
      run?: string
      env?: Record<string, string>
    }[]
    const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@'))
    expect(checkout?.with).toEqual({ 'persist-credentials': false })
    const guard = steps.find((step) => step.run?.includes('scripts/artifact-guard.mjs'))
    expect(guard?.run).toContain('--delete')
    expect(guard?.run).toContain('--run "$RUN_ID"')
    expect(guard?.env?.RUN_ID).toBe('${{ github.event.workflow_run.id }}')
    expect(JSON.stringify(workflow)).not.toContain('head_sha')
  })

  it("is CI's gate too: ci.yml runs the workflow check", () => {
    const ci = parse(readFileSync(join(WORKFLOWS_DIR, 'ci.yml'), 'utf8'))
    const steps = ci.jobs['workflow-artifacts'].steps as { run?: string }[]
    expect(steps.some((step) => step.run === 'node scripts/check-workflow-artifacts.mjs')).toBe(
      true
    )
  })
})
