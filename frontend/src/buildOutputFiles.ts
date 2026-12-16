/**
 * The file a build writes into its output folder itself, outside the bundle: `version.json`, which
 * the app polls to notice a new deployment (core/appVersion.ts).
 *
 * It goes to the build's resolved `outDir`, never to a hard-coded `dist/`: with
 * `vite build --outDir X` it used to land in `dist/` (or fail with ENOENT when there was none), and
 * X shipped without it.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the path is Vite's resolved outDir
   joined with a literal file name; nothing here comes from outside the build. */
import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

export interface BuildIdentity {
  version: string
  gitSha: string
  /**
   * The IndexedDB version this build opens (core/storage/dbVersion.ts). deploy-frontend.yml
   * refuses to deploy a build whose number is below the live build's, because browsers that
   * already opened the database at the higher version cannot open it at a lower one.
   */
  dbVersion: number
}

/**
 * Emit a tiny, never-cached version.json (served no-cache via _headers). The app polls it to
 * detect a new deployment and reload at a safe moment — see core/appVersion.ts. The deploy reads
 * its dbVersion before going live.
 */
export function versionJsonPlugin(identity: BuildIdentity): Plugin {
  let outDir = ''
  return {
    name: 'emit-version-json',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    writeBundle() {
      const payload = JSON.stringify({
        version: identity.version,
        gitSha: identity.gitSha,
        dbVersion: identity.dbVersion,
        builtAt: new Date().toISOString(),
      })
      fs.writeFileSync(path.join(outDir, 'version.json'), payload)
    },
  }
}
