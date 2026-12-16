/**
 * A real `vite build --outDir X`: everything the build writes lands in X, the service worker in X
 * precaches X's own files, nothing is written to frontend/dist, and none of the retired export
 * files ships.
 *
 * buildOutputFiles.test.ts pins the version.json plugin this repo owns. This one covers what only a
 * whole build shows. The precache manifest is globbed by vite-plugin-pwa, and a hard-coded
 * `globDirectory: 'dist'` made X's sw.js list whatever dist/ held (nothing at all, or an older
 * build's hashed files) instead of X.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is this test's own mkdtemp
   or the frontend folder's dist/, joined with literal names or names read from the build output. */
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DB_VERSION } from '../core/storage/dbVersion'

const FRONTEND = resolve(import.meta.dirname, '../..')
const DIST = join(FRONTEND, 'dist')
// The `vite` script itself; its package exports do not include bin/.
const VITE_BIN = join(FRONTEND, 'node_modules', 'vite', 'bin', 'vite.js')

/**
 * The standalone export pages and the Chart.js copy they loaded. They were templates for the retired
 * Express backend, which opened them in Puppeteer and filled in `window.__DATA__`; nothing has done
 * that since. The committed Chart.js was a version Dependabot never saw, so it stayed on 4.5.1 while
 * the chart.js package moved on. The app draws its PDFs itself, with the package
 * (core/storage/clientPdfReports.ts).
 */
const RETIRED_EXPORT_FILES = ['export.html', 'export-monthly.html', 'chart.umd.min.js']

/** What frontend/dist looked like: absent, or its entries and their modification times. */
function snapshotDist(): string {
  if (!existsSync(DIST)) return 'absent'
  return readdirSync(DIST)
    .sort()
    .map((name) => `${name}@${statSync(join(DIST, name)).mtimeMs}`)
    .join('\n')
}

describe('vite build --outDir', () => {
  let out: string
  let distBefore: string
  beforeAll(async () => {
    out = join(mkdtempSync(join(tmpdir(), 'build-outdir-')), 'out')
    distBefore = snapshotDist()
    // NODE_ENV=test (vitest's) would turn on the dev-only plugins and sourcemaps; build as deploys do.
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production' }
    delete env.VITEST
    await promisify(execFile)(
      process.execPath,
      [VITE_BIN, 'build', '--outDir', out, '--logLevel', 'error'],
      { cwd: FRONTEND, env, maxBuffer: 64 * 1024 * 1024 }
    )
  }, 240_000)
  afterAll(() => {
    rmSync(resolve(out, '..'), { recursive: true, force: true })
  })

  it('writes version.json into the outDir', () => {
    expect(existsSync(join(out, 'version.json'))).toBe(true)
  })

  it('stamps version.json with the IndexedDB version the build opens', () => {
    // The number deploy-frontend.yml compares with the live build before going live. It has to be
    // the one idb.ts opens with, or the check guards a number nothing uses.
    const version = JSON.parse(readFileSync(join(out, 'version.json'), 'utf8'))
    expect(version.dbVersion).toBe(DB_VERSION)
  })

  it('ships none of the retired export files', () => {
    for (const file of RETIRED_EXPORT_FILES) expect(existsSync(join(out, file)), file).toBe(false)
  })

  it('writes nothing that points at a retired export file', () => {
    // A page, script or service worker still naming one would load a file that is no longer there.
    const pointers = readdirSync(out, { recursive: true, encoding: 'utf8' })
      .filter((path) => statSync(join(out, path)).isFile())
      .flatMap((path) => {
        const bytes = readFileSync(join(out, path))
        return RETIRED_EXPORT_FILES.filter((name) => bytes.includes(name)).map(
          (name) => `${path} names ${name}`
        )
      })
    expect(pointers).toEqual([])
  })

  it("precaches the outDir's own assets, every one of them and nothing else", () => {
    const sw = readFileSync(join(out, 'sw.js'), 'utf8')
    const precached = [...sw.matchAll(/"url":"([^"]+)"/g)].map((m) => m[1])
    const built = readdirSync(join(out, 'assets'))
      .filter((name) => /\.(?:js|css)$/.test(name))
      .map((name) => `assets/${name}`)
    expect(built.length).toBeGreaterThan(0)
    for (const url of built) expect(precached, url).toContain(url)
    for (const url of precached) expect(existsSync(join(out, url)), url).toBe(true)
  })

  it('leaves frontend/dist as it was', () => {
    expect(snapshotDist()).toBe(distBefore)
  })
})
