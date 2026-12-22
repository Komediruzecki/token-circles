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

const CARD_META_REPLACEMENTS: ReadonlyArray<readonly [string, RegExp, string]> = [
  ['title', /<title>[^<]*<\/title>/, '<title>Where It Went | Token Circles</title>'],
  [
    'description',
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    '<meta name="description" content="Turn your monthly or yearly spending into a 100-token card you can share, made in your browser with Token Circles." />',
  ],
  [
    'canonical',
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/,
    '<link rel="canonical" href="https://tokencircles.com/where-it-went" />',
  ],
  [
    'og:title',
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/,
    '<meta property="og:title" content="Where It Went | Token Circles" />',
  ],
  [
    'og:description',
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/,
    '<meta property="og:description" content="Turn your monthly or yearly spending into a 100-token card you can share, made in your browser with Token Circles." />',
  ],
  [
    'og:url',
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/,
    '<meta property="og:url" content="https://tokencircles.com/where-it-went" />',
  ],
  [
    'og:image',
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/,
    '<meta property="og:image" content="https://tokencircles.com/og-where-it-went.jpg" />',
  ],
  [
    'og:image:alt',
    /<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/,
    '<meta property="og:image:alt" content="Where It Went 100-token spending card by Token Circles" />',
  ],
  [
    'twitter:title',
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/,
    '<meta name="twitter:title" content="Where It Went | Token Circles" />',
  ],
  [
    'twitter:description',
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/,
    '<meta name="twitter:description" content="Turn your monthly or yearly spending into a 100-token card you can share, made in your browser with Token Circles." />',
  ],
  [
    'twitter:image',
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/,
    '<meta name="twitter:image" content="https://tokencircles.com/og-where-it-went.jpg" />',
  ],
]

/** Rewrite the built `index.html` metadata for the standalone `/where-it-went` document. */
export function cardDocument(html: string): string {
  let out = html
  for (const [label, pattern, replacement] of CARD_META_REPLACEMENTS) {
    if (!pattern.test(out)) {
      throw new Error(`cardDocument: missing ${label} tag in built index.html`)
    }
    out = out.replace(pattern, replacement)
  }
  return out
}

/**
 * Emit `where-it-went.html` beside `index.html` from the built shell so direct visits to
 * `/where-it-went` get their own Open Graph preview while keeping a single Rollup entry.
 */
export function cardDocumentPlugin(): Plugin {
  let outDir = ''
  return {
    name: 'emit-where-it-went-html',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    writeBundle() {
      const indexPath = path.join(outDir, 'index.html')
      if (!fs.existsSync(indexPath)) return
      const html = fs.readFileSync(indexPath, 'utf8')
      fs.writeFileSync(path.join(outDir, 'where-it-went.html'), cardDocument(html))
    },
  }
}
