/**
 * `vite build --outDir X` must put version.json, which the build writes itself, into X. It was
 * written to a hard-coded `dist/`: the build failed with ENOENT when there was no dist/, and when
 * there was one, X shipped without it.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is under a mkdtemp of this
   test's own making. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { versionJsonPlugin } from '../buildOutputFiles'

type Hooks = {
  apply: string
  configResolved: (c: unknown) => void
  writeBundle: () => void
}
const hooks = (p: unknown) => p as Hooks

describe('build output files', () => {
  let tmp: string
  let root: string
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'build-output-files-'))
    root = join(tmp, 'root')
    mkdirSync(join(root, 'custom-out'), { recursive: true })
  })
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true })
  })

  /** Run the plugin as `vite build --outDir <outDir>` would: configResolved, then writeBundle. */
  function build(outDir: string) {
    const plugin = hooks(versionJsonPlugin({ version: '9.9.9', gitSha: 'abc1234' }))
    plugin.configResolved({ root, build: { outDir } })
    plugin.writeBundle()
  }

  it('writes version.json into a custom outDir and nothing into dist/', () => {
    // The silent case: a dist/ left by an earlier build, which the old code wrote into instead.
    mkdirSync(join(root, 'dist'))
    build('custom-out')
    const version = JSON.parse(readFileSync(join(root, 'custom-out', 'version.json'), 'utf8'))
    expect(version).toMatchObject({ version: '9.9.9', gitSha: 'abc1234' })
    expect(Number.isNaN(Date.parse(version.builtAt))).toBe(false)
    expect(readdirSync(join(root, 'dist'))).toEqual([])
  })

  it('needs no dist/ to exist, and takes an absolute outDir as it is', () => {
    const absolute = join(tmp, 'elsewhere')
    mkdirSync(absolute)
    build(absolute)
    expect(existsSync(join(absolute, 'version.json'))).toBe(true)
    expect(existsSync(join(root, 'custom-out', 'version.json'))).toBe(false)
    expect(existsSync(join(root, 'dist'))).toBe(false)
  })

  it('only runs at build time', () => {
    expect(hooks(versionJsonPlugin({ version: '', gitSha: '' })).apply).toBe('build')
  })
})
