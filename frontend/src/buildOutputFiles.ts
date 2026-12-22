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

export interface CardDocumentMeta {
  title: string
  description: string
  url: string
  image: string
  imageAlt: string
}

export const WHERE_IT_WENT_META: CardDocumentMeta = {
  title: 'Where It Went | Token Circles',
  description:
    'Turn your monthly or yearly spending into a 100-token card you can share, made in your browser with Token Circles.',
  url: 'https://tokencircles.com/where-it-went',
  image: 'https://tokencircles.com/og-where-it-went.jpg',
  imageAlt: 'Where It Went 100-token spending card by Token Circles',
}

export const IN_THE_JAR_META: CardDocumentMeta = {
  title: 'In the Jar | Token Circles',
  description:
    'Stack what you kept, year by year, in a glass column and see how many loaves it buys. Made in your browser with Token Circles.',
  url: 'https://tokencircles.com/in-the-jar',
  image: 'https://tokencircles.com/og-in-the-jar.jpg',
  imageAlt: 'In the Jar Core Sample savings card by Token Circles',
}

function cardMetaReplacements(
  meta: CardDocumentMeta
): ReadonlyArray<readonly [string, RegExp, string]> {
  return [
    ['title', /<title>[^<]*<\/title>/, `<title>${meta.title}</title>`],
    [
      'description',
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
      `<meta name="description" content="${meta.description}" />`,
    ],
    [
      'canonical',
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/,
      `<link rel="canonical" href="${meta.url}" />`,
    ],
    [
      'og:title',
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/,
      `<meta property="og:title" content="${meta.title}" />`,
    ],
    [
      'og:description',
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/,
      `<meta property="og:description" content="${meta.description}" />`,
    ],
    [
      'og:url',
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/,
      `<meta property="og:url" content="${meta.url}" />`,
    ],
    [
      'og:image',
      /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/,
      `<meta property="og:image" content="${meta.image}" />`,
    ],
    [
      'og:image:alt',
      /<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/,
      `<meta property="og:image:alt" content="${meta.imageAlt}" />`,
    ],
    [
      'twitter:title',
      /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/,
      `<meta name="twitter:title" content="${meta.title}" />`,
    ],
    [
      'twitter:description',
      /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/,
      `<meta name="twitter:description" content="${meta.description}" />`,
    ],
    [
      'twitter:image',
      /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/,
      `<meta name="twitter:image" content="${meta.image}" />`,
    ],
  ]
}

/** Rewrite the built `index.html` metadata for a standalone public card document. */
export function cardDocument(html: string, meta: CardDocumentMeta = WHERE_IT_WENT_META): string {
  let out = html
  for (const [label, pattern, replacement] of cardMetaReplacements(meta)) {
    if (!pattern.test(out)) {
      throw new Error(`cardDocument: missing ${label} tag in built index.html`)
    }
    out = out.replace(pattern, replacement)
  }
  return out
}

function injectModulePreloads(html: string, hrefs: readonly string[]): string {
  if (hrefs.length === 0) return html
  const links = hrefs
    .map((href) => `    <link rel="modulepreload" crossorigin href="${href}" />`)
    .join('\n')
  return html.replace('</head>', `${links}\n  </head>`)
}

function findAssetHrefs(outDir: string, patterns: readonly RegExp[]): string[] {
  const assetsDir = path.join(outDir, 'assets')
  if (!fs.existsSync(assetsDir)) return []
  const files = fs.readdirSync(assetsDir)
  const hrefs: string[] = []
  for (const pat of patterns) {
    const hit = files.find((f) => pat.test(f))
    if (hit) hrefs.push(`/assets/${hit}`)
  }
  return hrefs
}

/**
 * Emit `where-it-went.html` and `in-the-jar.html` beside `index.html` from the built shell so
 * direct visits get their own Open Graph preview and preload their card view chunks immediately
 * while keeping a single Rollup entry.
 */
export function cardDocumentPlugin(): Plugin {
  let outDir = ''
  return {
    name: 'emit-public-card-html',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    writeBundle() {
      const indexPath = path.join(outDir, 'index.html')
      if (!fs.existsSync(indexPath)) return
      const html = fs.readFileSync(indexPath, 'utf8')
      const wiwPreloads = findAssetHrefs(outDir, [
        /^PublicCards-[^.]+\.js$/,
        /^WhereItWentPage-[^.]+\.js$/,
      ])
      const jarPreloads = findAssetHrefs(outDir, [/^PublicCards-[^.]+\.js$/, /^view-[^.]+\.js$/])
      fs.writeFileSync(
        path.join(outDir, 'where-it-went.html'),
        injectModulePreloads(cardDocument(html, WHERE_IT_WENT_META), wiwPreloads)
      )
      fs.writeFileSync(
        path.join(outDir, 'in-the-jar.html'),
        injectModulePreloads(cardDocument(html, IN_THE_JAR_META), jarPreloads)
      )
    },
  }
}
