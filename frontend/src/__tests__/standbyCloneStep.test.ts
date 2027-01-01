/* eslint-disable security/detect-non-literal-fs-filename -- reads this repo's own workflow and fixture, writes only inside an isolated mkdtemp folder */
/**
 * Runs deploy-worker.yml's "Back up prod D1 database to verified standby clone" step for real, with
 * bash, against a fake `pnpm exec wrangler` (fixtures/standby-clone-fake-pnpm.sh). The step copies
 * the whole prod database, password and token hashes included, onto a runner whose log is public.
 * These tests hold it to what it promises:
 *
 * - wrangler's output never reaches the log: `d1 export` prints a download link to the dump, valid
 *   for an hour, and a failed import can quote the SQL it failed on;
 * - the export's tables are put ahead of its rows, and parents' rows ahead of the rows that point at
 *   them, or the import would refuse those (scripts/d1-import-order.mjs);
 * - the dump is deleted as soon as the import returns, before verification;
 * - nothing of it is left in RUNNER_TEMP on any way out, a cancelled job included, and a cancel
 *   stops the wrangler call that was running;
 * - the prune never deletes the database the prod binding points at.
 */
import { spawn } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const FAKE_PNPM = join(import.meta.dirname, 'fixtures', 'standby-clone-fake-pnpm.sh')
const STEP_NAME = 'Back up prod D1 database to verified standby clone'

// Invented values. The canaries stand for the two things that must never reach the public log.
const SIGNED_URL_CANARY = 'https://d1-export.example.invalid/download/SIGNED-LINK-CANARY'
const SQL_CANARY = "INSERT INTO users (id, password_hash) VALUES ('u-1', 'PASSWORD-HASH-CANARY');"
const IDS = {
  prod: '00000000-0000-4000-8000-000000000001',
  // A standby clone that a restore made the live database: its name matches the prune.
  restored: '00000000-0000-4000-8000-000000000002',
  old: '00000000-0000-4000-8000-000000000003',
  new: '00000000-0000-4000-8000-000000000004',
}
const NEW_BACKUP = 'finance-manager-backup-4242-1'

interface Step {
  name: string
  run: string
}

function standbyStep(): Step {
  const workflow = parse(
    readFileSync(join(ROOT, '.github', 'workflows', 'deploy-worker.yml'), 'utf8')
  )
  const steps = workflow.jobs['deploy-worker'].steps as Step[]
  const step = steps.find((s) => s.name === STEP_NAME)
  if (!step) throw new Error(`deploy-worker.yml has no step named "${STEP_NAME}"`)
  return step
}

interface Result {
  code: number | null
  output: string
  runnerTemp: string
  summary: string
  read: (name: string) => string
}

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

async function waitFor(condition: () => boolean, timeoutMs = 10_000): Promise<void> {
  const end = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > end) throw new Error('Timed out waiting for the step')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function runStep(options: {
  fail?: 'export' | 'order' | 'import' | 'verify'
  cancelWith?: NodeJS.Signals
  liveDbId?: string
}): Promise<Result> {
  const dir = mkdtempSync(join(tmpdir(), 'tc-standby-'))
  folders.push(dir)
  const bin = join(dir, 'bin')
  const state = join(dir, 'state')
  const runnerTemp = join(dir, 'runner-temp')
  // The step runs in worker/ and reaches the repository's scripts from there.
  const worker = join(dir, 'worker')
  for (const folder of [bin, state, runnerTemp, worker]) mkdirSync(folder)
  symlinkSync(join(ROOT, 'scripts'), join(dir, 'scripts'))
  copyFileSync(FAKE_PNPM, join(bin, 'pnpm'))
  chmodSync(join(bin, 'pnpm'), 0o755)
  const summary = join(dir, 'summary.md')
  writeFileSync(summary, '')
  const script = join(dir, 'step.sh')
  writeFileSync(script, standbyStep().run)

  const env: Record<string, string> = {
    PATH: `${bin}:${process.env.PATH ?? ''}`,
    HOME: dir,
    RUNNER_TEMP: runnerTemp,
    GITHUB_RUN_ID: '4242',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_STEP_SUMMARY: summary,
    DB_NAME: 'finance-manager',
    LIVE_DB_ID: options.liveDbId ?? IDS.restored,
    WRANGLER_WRITE_LOGS: 'false',
    CI: 'true',
    FAKE_STATE: state,
    SIGNED_URL_CANARY,
    SQL_CANARY,
    FAKE_PROD_ID: IDS.prod,
    FAKE_RESTORED_ID: IDS.restored,
    FAKE_OLD_ID: IDS.old,
    FAKE_NEW_ID: IDS.new,
  }
  if (options.fail) env.FAKE_FAIL = options.fail
  if (options.cancelWith) env.FAKE_HANG = 'import'

  // How GitHub runs a `shell: bash` step. PATH leads with the fake wrangler on purpose.
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the test controls PATH: a fake pnpm first, then the system's bash and tools
  const child = spawn('bash', ['--noprofile', '--norc', '-eo', 'pipefail', script], {
    env,
    cwd: worker,
  })
  let output = ''
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()))
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()))
  const closed = new Promise<number | null>((resolve) =>
    child.on('close', (code) => {
      resolve(code)
    })
  )

  if (options.cancelWith) {
    // There, and with the number in it: the shell makes the file before it writes to it, and a slow
    // machine was seen to cancel in between.
    const pidFile = join(state, 'hang.pid')
    await waitFor(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== '')
    child.kill(options.cancelWith)
  }
  const code = await closed

  const read = (name: string) => {
    const path = join(state, name)
    return existsSync(path) ? readFileSync(path, 'utf8') : ''
  }
  return { code, output, runnerTemp, summary: readFileSync(summary, 'utf8'), read }
}

function expectNothingLeft(result: Result): void {
  expect(readdirSync(result.runnerTemp), 'RUNNER_TEMP must be empty').toEqual([])
  expect(result.output).not.toContain('SIGNED-LINK-CANARY')
  expect(result.output).not.toContain('PASSWORD-HASH-CANARY')
}

describe('deploy-worker.yml standby clone step', () => {
  it('keeps every GitHub expression out of its script, so this test runs what the runner runs', () => {
    expect(standbyStep().run).not.toContain('${{')
  })

  it('verifies the clone, deletes the dump before verifying, and prunes all but the new and the live database', async () => {
    const result = await runStep({})

    expect(result.code, result.output).toBe(0)
    expect(result.read('dump-present-at-import')).toBe('yes\n')
    expect(result.read('dump-present-at-verify')).toBe('')
    expect(result.read('deleted')).toBe('finance-manager-backup-3-1\n')
    expect(result.summary).toContain(NEW_BACKUP)
    expect(result.summary).toContain(IDS.new)
    expectNothingLeft(result)
  })

  it('prunes nothing when the prod binding could not be read', async () => {
    const result = await runStep({ liveDbId: '' })

    expect(result.code, result.output).toBe(0)
    expect(result.read('deleted')).toBe('')
    expect(result.output).toContain('Standby prune skipped')
    expectNothingLeft(result)
  })

  it('stops before creating anything when the export fails, and prints none of its output', async () => {
    const result = await runStep({ fail: 'export' })

    expect(result.code).toBe(1)
    expect(result.output).toContain('The export of finance-manager failed')
    expect(result.read('calls.log')).not.toContain('d1 create')
    expect(result.read('deleted')).toBe('')
    expectNothingLeft(result)
  })

  it('stops before creating anything when the export is cut off, and prints none of it', async () => {
    const result = await runStep({ fail: 'order' })

    expect(result.code).toBe(1)
    expect(result.output).toContain('Could not put the export in an order D1 imports')
    expect(result.read('calls.log')).not.toContain('d1 create')
    expectNothingLeft(result)
  })

  it('deletes the broken staging database when the import fails, and prints none of its output', async () => {
    const result = await runStep({ fail: 'import' })

    expect(result.code).toBe(1)
    expect(result.output).toContain(`Import into ${NEW_BACKUP} failed (exit 1)`)
    expect(result.read('deleted')).toBe(`${NEW_BACKUP}\n`)
    expectNothingLeft(result)
  })

  it('deletes the staging database when verification finds no users', async () => {
    const result = await runStep({ fail: 'verify' })

    expect(result.code).toBe(1)
    expect(result.read('deleted')).toBe(`${NEW_BACKUP}\n`)
    expectNothingLeft(result)
  })

  it.each([
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as const)(
    'removes the dump and stops wrangler when the job is cancelled mid-import (%s)',
    async (signal, expectedCode) => {
      const result = await runStep({ cancelWith: signal })

      expect(result.code, result.output).toBe(expectedCode)
      const pid = Number(result.read('hang.pid'))
      expect(pid).toBeGreaterThan(0)
      await waitFor(() => !alive(pid), 5_000)
      expect(result.read('deleted')).toBe('')
      expectNothingLeft(result)
    },
    20_000
  )
})
