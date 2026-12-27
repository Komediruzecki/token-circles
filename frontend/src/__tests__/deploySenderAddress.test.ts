/* eslint-disable security/detect-non-literal-fs-filename -- reads this repo's own workflow, writes only inside an isolated mkdtemp folder */
/**
 * The sender's legal name and postal address on their way into every mail's footer: deploy-worker.yml
 * checks the four repository secrets that hold them, then hands them to `wrangler deploy`. Both
 * steps run here for real, with bash, the deploy against a fake `pnpm` that records its arguments.
 *
 * A Worker without them still sends its mails, only with no name or address in the footer
 * (worker/src/emailTemplates.ts mailSenderOf), and no other step would notice. So a missing
 * secret has to stop the run, and each value has to reach the Worker as it was written. They are
 * secrets because GitHub prints a repository variable in the log of each step that reads it, and
 * this repository's logs are public.
 */
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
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
const CHECK = "Check the sender's name and address secrets"
const CHECK_REGISTRY = 'Check the seller registry number secret (prod)'
const DEPLOY = 'Deploy worker'
const REGISTRY_SECRET = 'SELLER_REGISTRY_NUMBER'
const FAKE_REGISTRY = '00000000'

// Invented values, with what a shell could trip over: spaces, quotes, a colon, a dollar sign.
const SENDER = {
  PUBLIC_COMPANY_NAME: `Primjer "Studio": obrt za testiranje, vl. Ana O'Primjer`,
  PUBLIC_COMPANY_STREET: 'Testna ulica 1 $HOME `id`',
  PUBLIC_COMPANY_CITY: '10000 Zagreb',
  PUBLIC_COMPANY_COUNTRY: 'Croatia',
}
type SenderName = keyof typeof SENDER
const NAMES = Object.keys(SENDER) as SenderName[]

interface Step {
  name?: string
  if?: string
  env?: Record<string, string>
  run?: string
}

const WORKFLOWS = join(ROOT, '.github', 'workflows')
const read = (file: string) => readFileSync(join(WORKFLOWS, file), 'utf8')
const deployWorker = parse(read('deploy-worker.yml')) as {
  on: { workflow_call: { secrets: Record<string, unknown> } }
  jobs: Record<string, { steps: Step[] }>
}
const releaseProd = parse(read('release-prod.yml')) as {
  jobs: Record<string, { uses?: string; secrets?: Record<string, string> }>
}
const steps = deployWorker.jobs['deploy-worker'].steps

function step(name: string): Step & { run: string } {
  const found = steps.find((s) => s.name?.startsWith(name))
  if (!found?.run) throw new Error(`deploy-worker.yml has no step to run named "${name}"`)
  return { ...found, run: found.run }
}

function stepIndex(name: string): number {
  const index = steps.findIndex((s) => s.name?.startsWith(name))
  expect(index, name).toBeGreaterThan(-1)
  return index
}

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

/** Run a step's script as GitHub does, in worker/, with a fake pnpm first on the PATH. */
function run(name: string, env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'tc-sender-'))
  folders.push(dir)
  const bin = join(dir, 'bin')
  const worker = join(dir, 'worker')
  for (const folder of [bin, worker]) mkdirSync(folder)
  // The deploy step reaches the repository's scripts from worker/.
  symlinkSync(join(ROOT, 'scripts'), join(dir, 'scripts'))
  const args = join(dir, 'args')
  writeFileSync(args, '')
  const pnpm = join(bin, 'pnpm')
  writeFileSync(pnpm, '#!/usr/bin/env bash\nprintf "%s\\0" "$@" > "$FAKE_ARGS"\n')
  chmodSync(pnpm, 0o755)
  const script = join(dir, 'step.sh')
  writeFileSync(script, step(name).run)
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the test controls PATH: a fake pnpm first, then the system's bash and node
  const done = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', script], {
    cwd: worker,
    encoding: 'utf8',
    env: { PATH: `${bin}:${process.env.PATH ?? ''}`, HOME: dir, FAKE_ARGS: args, ...env },
  })
  return {
    code: done.status,
    output: done.stdout + done.stderr,
    args: readFileSync(args, 'utf8').split('\0').slice(0, -1),
  }
}

const without = (name: SenderName, value?: string): Record<string, string> => {
  const { [name]: _, ...rest } = SENDER
  return value === undefined ? rest : { ...rest, [name]: value }
}

describe("the check of the sender's secrets", () => {
  it('passes, and prints nothing, when all four are set', () => {
    expect(run(CHECK, SENDER)).toMatchObject({ code: 0, output: '' })
  })

  it.each(NAMES)('stops the run and names %s when it is missing, empty or blank', (name) => {
    for (const value of [undefined, '', ' \n\t ']) {
      const { code, output } = run(CHECK, without(name, value))
      expect(code, JSON.stringify(value)).toBe(1)
      expect(output).toBe(`::error::Missing repository secret ${name}\n`)
    }
  })

  it('names all of the missing ones in one run', () => {
    const { code, output } = run(CHECK, {})
    expect(code).toBe(1)
    expect(output.trim().split('\n')).toEqual(
      NAMES.map((name) => `::error::Missing repository secret ${name}`)
    )
  })

  it('runs whenever the deploy does, before anything on Cloudflare changes', () => {
    expect(step(CHECK).if).toBe(step(DEPLOY).if)
    for (const later of [
      'Record and validate D1 restore point',
      'Back up prod D1 database',
      'Apply D1 migrations',
      DEPLOY,
    ]) {
      expect(stepIndex(CHECK), later).toBeLessThan(stepIndex(later))
    }
  })
})

describe('the deploy', () => {
  it('hands wrangler each value under its own name, as it was written, and prints none', () => {
    const { code, output, args } = run(DEPLOY, {
      ...SENDER,
      DEPLOY_ENV: 'dev',
      BUILD_VERSION: '0.0.0-test',
      BUILD_SHA: 'a'.repeat(40),
      BUILD_SHORT_SHA: 'a'.repeat(12),
    })
    expect(output).toBe('')
    expect(code).toBe(0)
    expect(args.slice(0, 5)).toEqual(['exec', 'wrangler', 'deploy', '--env', 'dev'])
    const vars = args.filter((_, i) => args[i - 1] === '--var')
    expect(vars).toEqual(NAMES.map((name) => `${name}:${SENDER[name]}`))
  })

  it('reads each from the repository secret of that name, as the check does', () => {
    for (const name of [CHECK, DEPLOY]) {
      const env = step(name).env ?? {}
      for (const secret of NAMES) {
        expect(env[secret], `${name}: ${secret}`).toBe(`\${{ secrets.${secret} }}`)
      }
    }
  })

  it('gets each from a prod release too, which has to pass a secret on by name', () => {
    const release = Object.values(releaseProd.jobs).filter((job) =>
      job.uses?.endsWith('/deploy-worker.yml')
    )
    expect(release).toHaveLength(1)
    for (const secret of NAMES) {
      expect(deployWorker.on.workflow_call.secrets).toHaveProperty(secret)
      expect(release[0].secrets?.[secret], secret).toBe(`\${{ secrets.${secret} }}`)
    }
  })

  it('has none of them as a repository variable, which GitHub would print in a public log', () => {
    for (const file of readdirSync(WORKFLOWS)) {
      expect(read(file), file).not.toMatch(/\bvars\s*(\.|\[\s*['"])\s*PUBLIC_COMPANY_/)
      expect(read(file), file).not.toMatch(/\bvars\s*(\.|\[\s*['"])\s*SELLER_REGISTRY_NUMBER\b/)
    }
  })
})

describe('the seller registry number secret', () => {
  it('passes, and prints nothing, when SELLER_REGISTRY_NUMBER is set', () => {
    expect(run(CHECK_REGISTRY, { [REGISTRY_SECRET]: FAKE_REGISTRY })).toMatchObject({
      code: 0,
      output: '',
    })
  })

  it('stops a production deploy with a plain message when missing, empty or blank', () => {
    for (const value of [undefined, '', ' \n\t ']) {
      const env: Record<string, string> = value === undefined ? {} : { [REGISTRY_SECRET]: value }
      const { code, output } = run(CHECK_REGISTRY, env)
      expect(code, JSON.stringify(value)).toBe(1)
      expect(output).toBe(`::error::Missing repository secret ${REGISTRY_SECRET}\n`)
    }
  })

  it('runs only on prod, before anything on Cloudflare changes', () => {
    expect(step(CHECK_REGISTRY).if).toBe(
      "env.DEPLOY_ENABLED == 'true' && steps.env.outputs.env == 'prod'"
    )
    for (const later of [
      'Record and validate D1 restore point',
      'Back up prod D1 database',
      'Apply D1 migrations',
      DEPLOY,
    ]) {
      expect(stepIndex(CHECK_REGISTRY), later).toBeLessThan(stepIndex(later))
    }
  })

  it('hands wrangler SELLER_REGISTRY_NUMBER when set, and omits it when unset or blank', () => {
    const prod = run(DEPLOY, {
      ...SENDER,
      [REGISTRY_SECRET]: FAKE_REGISTRY,
      DEPLOY_ENV: 'prod',
      BUILD_VERSION: '0.0.0-test',
      BUILD_SHA: 'a'.repeat(40),
      BUILD_SHORT_SHA: 'a'.repeat(12),
    })
    expect(prod.output).toBe('')
    expect(prod.code).toBe(0)
    const prodVars = prod.args.filter((_, i) => prod.args[i - 1] === '--var')
    expect(prodVars).toEqual([
      ...NAMES.map((name) => `${name}:${SENDER[name]}`),
      `${REGISTRY_SECRET}:${FAKE_REGISTRY}`,
    ])

    const devBlank = run(DEPLOY, {
      ...SENDER,
      [REGISTRY_SECRET]: ' \t ',
      DEPLOY_ENV: 'dev',
      BUILD_VERSION: '0.0.0-test',
      BUILD_SHA: 'a'.repeat(40),
      BUILD_SHORT_SHA: 'a'.repeat(12),
    })
    expect(devBlank.output).toBe('')
    expect(devBlank.code).toBe(0)
    const devVars = devBlank.args.filter((_, i) => devBlank.args[i - 1] === '--var')
    expect(devVars).toEqual(NAMES.map((name) => `${name}:${SENDER[name]}`))
  })

  it('reads SELLER_REGISTRY_NUMBER from its repository secret and gets it from release-prod.yml', () => {
    for (const name of [CHECK_REGISTRY, DEPLOY]) {
      expect(step(name).env?.[REGISTRY_SECRET], name).toBe(`\${{ secrets.${REGISTRY_SECRET} }}`)
    }
    const release = Object.values(releaseProd.jobs).filter((job) =>
      job.uses?.endsWith('/deploy-worker.yml')
    )
    expect(release).toHaveLength(1)
    expect(deployWorker.on.workflow_call.secrets).toHaveProperty(REGISTRY_SECRET)
    expect(release[0].secrets?.[REGISTRY_SECRET]).toBe(`\${{ secrets.${REGISTRY_SECRET} }}`)
  })
})
