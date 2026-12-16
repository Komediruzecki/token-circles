/* eslint-disable security/detect-non-literal-fs-filename -- writes and reads only inside isolated mkdtemp folders */
/**
 * scripts/deploy-checks.mjs: what the deploy workflows use to prove, through the Cloudflare API,
 * which build went live, and to refuse a frontend build whose IndexedDB version is below the live
 * one. Browsers that opened the database at a higher version refuse a lower one with a VersionError,
 * and v5.17.6's crash modal then offers to delete local data. Runs as a subprocess, as CI runs it.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, '..', '..', '..', 'scripts', 'deploy-checks.mjs')
const SHA = '0123456789abcdef0123456789abcdef01234567'
const OTHER_SHA = 'fedcba9876543210fedcba9876543210fedcba98'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

/** Writes each value to a file (strings as they are, anything else as JSON); returns the paths. */
function files(contents: Record<string, unknown>): Record<string, string> {
  const folder = mkdtempSync(join(tmpdir(), 'tc-deploy-checks-'))
  folders.push(folder)
  const paths: Record<string, string> = {}
  for (const [name, value] of Object.entries(contents)) {
    paths[name] = join(folder, `${name}.json`)
    writeFileSync(paths[name], typeof value === 'string' ? value : JSON.stringify(value))
  }
  return paths
}

function check(...args: string[]) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

/** A `wrangler versions view --json` object for a version stamped with `message`. */
function version(message?: string) {
  return {
    id: '11111111-2222-4333-8444-555555555555',
    number: 42,
    annotations: {
      'workers/triggered_by': 'upload',
      ...(message === undefined
        ? {}
        : { 'workers/message': message, 'workers/tag': SHA.slice(0, 12) }),
    },
    metadata: { author_email: 'deploy@example.invalid', source: 'wrangler' },
  }
}

describe('scripts/deploy-checks.mjs stamp', () => {
  it('prints the version message both deploys put on the Worker version', () => {
    expect(check('stamp', '--version', '5.18.0', '--sha', SHA).stdout.trim()).toBe(
      `version=5.18.0 sha=${SHA}`
    )
    expect(
      check(
        'stamp',
        '--version',
        '5.17.6-12-gabc1234',
        '--sha',
        SHA,
        '--db-version',
        '19'
      ).stdout.trim()
    ).toBe(`version=5.17.6-12-gabc1234 sha=${SHA} db=19`)
  })

  it.each([
    ['a version with a space', ['--version', '5.18 beta', '--sha', SHA]],
    ['a short commit', ['--version', '5.18.0', '--sha', SHA.slice(0, 12)]],
    ['an IndexedDB version of zero', ['--version', '5.18.0', '--sha', SHA, '--db-version', '0']],
  ])('refuses %s', (_label, args) => {
    expect(check('stamp', ...args).status).toBe(2)
  })
})

describe('scripts/deploy-checks.mjs active-version-id', () => {
  it('prints the version that serves all traffic, even with warnings around the JSON', () => {
    const paths = files({
      deployment: [
        '[WARNING] Proxy environment variables detected',
        JSON.stringify({ id: 'dep-1', versions: [{ version_id: 'ver-1', percentage: 100 }] }),
        '[INFO] done',
      ].join('\n'),
    })
    const result = check('active-version-id', paths.deployment)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe('ver-1')
  })

  it('fails a split deployment: no single version is live', () => {
    const paths = files({
      deployment: {
        id: 'dep-2',
        versions: [
          { version_id: 'ver-1', percentage: 90 },
          { version_id: 'ver-2', percentage: 10 },
        ],
      },
    })
    const result = check('active-version-id', paths.deployment)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('ver-1 at 90%, ver-2 at 10%')
  })

  it('exits 2 on output that holds no JSON', () => {
    expect(
      check(
        'active-version-id',
        files({ deployment: 'Authentication error [code: 10000]' }).deployment
      ).status
    ).toBe(2)
  })
})

describe('scripts/deploy-checks.mjs verify-active', () => {
  it('passes when the active version carries this build', () => {
    const paths = files({ version: version(`version=5.18.0 sha=${SHA} db=19`) })
    const result = check(
      'verify-active',
      paths.version,
      '--sha',
      SHA,
      '--version',
      '5.18.0',
      '--db-version',
      '19'
    )
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain(`built from ${SHA}`)
  })

  it.each([
    ['another commit', `version=5.18.0 sha=${OTHER_SHA}`, `built from ${OTHER_SHA}`],
    ['another version', `version=5.17.6 sha=${SHA}`, 'is version 5.17.6, not 5.18.0'],
    ['a version nobody stamped', undefined, 'an unstamped commit'],
  ])('fails when the active version is %s', (_label, message, expected) => {
    const paths = files({ version: version(message) })
    const result = check('verify-active', paths.version, '--sha', SHA, '--version', '5.18.0')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(expected)
  })

  it('fails when the active frontend opens another IndexedDB version', () => {
    const paths = files({ version: version(`version=5.18.0 sha=${SHA} db=18`) })
    const result = check('verify-active', paths.version, '--sha', SHA, '--db-version', '19')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('opens IndexedDB 18, not 19')
  })
})

describe('scripts/deploy-checks.mjs db-version-guard', () => {
  const build = (dbVersion?: number) => ({
    version: '5.18.0',
    gitSha: 'abc1234',
    ...(dbVersion === undefined ? {} : { dbVersion }),
    builtAt: '2026-12-16T10:00:00Z',
  })

  it('lets a build at or above the live IndexedDB version through', () => {
    for (const live of [13, 19]) {
      const paths = files({ build: build(19), live: build(live) })
      const result = check(
        'db-version-guard',
        '--env',
        'prod',
        '--build',
        paths.build,
        '--live',
        paths.live
      )
      expect(result.status, result.stderr).toBe(0)
    }
  })

  it('refuses a build below the live IndexedDB version', () => {
    const paths = files({ build: build(13), live: build(19) })
    const result = check(
      'db-version-guard',
      '--env',
      'prod',
      '--build',
      paths.build,
      '--live',
      paths.live
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("opens IndexedDB at version 13, below the live build's 19")
    expect(result.stderr).toContain('VersionError')
  })

  it('takes the higher of the live version.json and the active version on Cloudflare', () => {
    const paths = files({
      build: build(18),
      live: build(17),
      liveVersion: version(`version=5.18.1 sha=${SHA} db=19`),
    })
    const result = check(
      'db-version-guard',
      '--env',
      'prod',
      '--build',
      paths.build,
      '--live',
      paths.live,
      '--live-version',
      paths.liveVersion
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('the active version on Cloudflare')
  })

  it('uses the Cloudflare API alone when the WAF challenged the public probe', () => {
    const paths = files({
      build: build(13),
      liveVersion: version(`version=5.18.0 sha=${SHA} db=19`),
    })
    const result = check(
      'db-version-guard',
      '--env',
      'prod',
      '--build',
      paths.build,
      '--live-version',
      paths.liveVersion
    )
    expect(result.status).toBe(1)
  })

  it('lets the first stamped build replace one from before the stamp (v5.17.6)', () => {
    const paths = files({
      build: build(19),
      live: build(undefined),
      liveVersion: version(undefined),
    })
    const result = check(
      'db-version-guard',
      '--env',
      'prod',
      '--build',
      paths.build,
      '--live',
      paths.live,
      '--live-version',
      paths.liveVersion
    )
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('predates the dbVersion stamp')
  })

  it('refuses prod, and warns on dev, when neither the site nor the API answered', () => {
    const paths = files({ build: build(19) })
    const prod = check('db-version-guard', '--env', 'prod', '--build', paths.build)
    expect(prod.status).toBe(1)
    expect(prod.stderr).toContain('Refusing to deploy prod')

    const dev = check('db-version-guard', '--env', 'dev', '--build', paths.build)
    expect(dev.status).toBe(0)
    expect(dev.stdout).toContain('::warning title=IndexedDB version check::')
  })

  it('exits 2 on a build without an IndexedDB version', () => {
    const paths = files({ build: build(undefined), live: build(19) })
    expect(
      check('db-version-guard', '--env', 'prod', '--build', paths.build, '--live', paths.live)
        .status
    ).toBe(2)
  })
})
