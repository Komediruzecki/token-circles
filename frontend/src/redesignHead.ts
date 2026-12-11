/**
 * The redesign gate's head script: it marks `<html>` with `data-redesign` from the page head,
 * before the stylesheet applies, so the first style pass already sees the gate.
 *
 * core/redesignGate.ts decides the gate in the entry script, and in a build that script runs after
 * the stylesheet has been applied. The first style pass then saw `<html>` unmarked, and the
 * browser asked for the closed gate's text face (Inter latin-ext 400, 35,000 bytes) on every load,
 * though nothing under the open gate uses it. This script decides first, by the gate's own rules,
 * and the entry still decides last (`applyRedesignGate`), so the two must agree:
 * src/__tests__/redesignHead.test.ts runs both over every mode, VITE_ENABLE_REDESIGN value,
 * stored choice and link.
 *
 * - A production build with the gate closed gets no script, so its page is what it was.
 * - A production build with VITE_ENABLE_REDESIGN=true gets one that only sets the mark: like the
 *   gate there, it reads nothing from the browser.
 * - Any other build gets the gate's overrides (a `?redesign=1|0` link, then
 *   `localStorage.tc_redesign` '1' or '0') over the build's default, written in here. It only
 *   reads: storing a link's choice stays the gate's job.
 *
 * Like public/theme-init.js, which it sits beside, it is a file on the app's own origin and not an
 * inline script, so a `script-src 'self'` policy allows it without 'unsafe-inline'. Its name
 * carries a hash of its contents, as the rest of the build output under assets/ does: cached for
 * good (public/_headers), and in the service worker's precache with the shell.
 *
 * A build whose gate is open by default also names, right after the script, the chunks the open
 * gate asks for as the app starts (GATE_CHUNKS), for the service worker: see gateChunkFiles.
 */
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
// The gate's names, not the gate: this runs in Node, where the gate's module cannot load.
import { REDESIGN_ATTRIBUTE, REDESIGN_STORAGE_KEY } from './core/redesignNames'
import type { Plugin } from 'vite'

/**
 * The chunks the open gate asks for as the app starts, by the source module each is built from,
 * relative to the frontend folder. A module loaded on demand at start, gate open, goes on this
 * list; its part of the page also needs a boundary of its own (components/ChunkBoundary.tsx).
 */
export const GATE_CHUNKS: readonly string[] = [
  'src/components/OrbitRail/OrbitRail.tsx',
  'src/components/OrbitAdd/OrbitAdd.tsx',
]

/** What gateChunkFiles reads of a build's output: Rollup's chunks, with Vite's CSS for each. */
interface BuiltChunk {
  readonly type: 'chunk'
  readonly fileName: string
  readonly facadeModuleId: string | null
  readonly imports: readonly string[]
  readonly viteMetadata?: { readonly importedCss: ReadonlySet<string> }
}
type BuiltFile = BuiltChunk | { readonly type: 'asset'; readonly fileName: string }

/**
 * The files to name in the page head for `modules`: each one's chunk and stylesheet, and every
 * chunk it imports but the entry, with theirs, each file once. The service worker's install
 * fetches every file the page names (firstPaintAssets in packages/pwa-kit/src/sw-runtime.ts) and
 * copies forward only files whose name did not change. These chunks change their names on every
 * deploy, since each imports the entry by its hashed name and the entry carries the commit id, so
 * unnamed, the first offline start after an update has none of them.
 *
 * A listed module with no chunk fails the build: named nothing, the worker would quietly go back
 * to missing it.
 */
export function gateChunkFiles(
  bundle: Readonly<Record<string, BuiltFile>>,
  modules: readonly string[],
  root: string,
  entry: string | undefined
): string[] {
  const chunks = Object.values(bundle).filter((file): file is BuiltChunk => file.type === 'chunk')
  const files: string[] = []
  const add = (built: BuiltChunk) => {
    if (built.fileName === entry || files.includes(built.fileName)) return
    files.push(built.fileName)
    for (const css of built.viteMetadata?.importedCss ?? [])
      if (!files.includes(css)) files.push(css)
    for (const name of built.imports) {
      const imported = chunks.find((c) => c.fileName === name)
      if (imported) add(imported)
    }
  }
  for (const module of modules) {
    const id = resolve(root, module)
    const built = chunks.find((c) => c.facadeModuleId === id)
    if (!built) throw new Error(`redesign-head: the build has no chunk made from ${module}`)
    add(built)
  }
  return files
}

/** Rules 3 and 4 of the gate: what a build shows when the browser says nothing. */
export function redesignDefault(mode: string, flag: string | undefined): boolean {
  if (flag === 'true') return true
  if (flag === 'false') return false
  return mode === 'dev'
}

/** The head script for a build in `mode` with VITE_ENABLE_REDESIGN `flag`, or null for none. */
export function redesignHeadScript(mode: string, flag: string | undefined): string | null {
  const mark = `document.documentElement.setAttribute('${REDESIGN_ATTRIBUTE}', '')`
  // Rule 1: production reads nothing from the browser, so it ships no override at all.
  if (mode === 'production') return flag === 'true' ? `${mark}\n` : null
  // Rule 2, then the build's default (rules 3 and 4). Kept to what any browser parses.
  return [
    ';(function () {',
    `  var open = ${redesignDefault(mode, flag)}`,
    '  try {',
    "    var link = new URLSearchParams(location.search).get('redesign')",
    "    var choice = link === '1' || link === '0' ? link : localStorage.getItem(" +
      `'${REDESIGN_STORAGE_KEY}')`,
    "    if (choice === '1') open = true",
    "    else if (choice === '0') open = false",
    '  } catch (e) {}',
    `  if (open) ${mark}`,
    '})()',
    '',
  ].join('\n')
}

/** Where a build puts the script: under assets/, named by its contents. */
export function redesignHeadFile(source: string): string {
  const hash = createHash('sha256').update(source).digest('base64url').slice(0, 8)
  return `assets/redesign-gate-${hash}.js`
}

const THEME_SCRIPT = /<script src="(\.?\/)theme-init\.js"><\/script>/

/**
 * The page with a `<script src>` for `file` right after the theme script, which comes before the
 * stylesheet and the entry, written the way the theme script is (`./` in a build, `/` on the dev
 * server). A page without the theme script is refused: the gate would go unmarked unnoticed.
 *
 * `chunks` (gateChunkFiles) follow the script inside a `<template>`, whose contents the browser
 * parses but never fetches or runs. The service worker's install reads them all the same. A link
 * the browser fetched would be worse than none: one that failed before the app started (offline,
 * the file missing from the cache) would set off index.html's boot watchdog, which unregisters the
 * worker and clears every cache.
 */
export function withRedesignHeadScript(
  html: string,
  file: string,
  chunks: readonly string[] = []
): string {
  const theme = THEME_SCRIPT.exec(html)
  if (!theme) throw new Error('redesign-head: index.html has no <script src="/theme-init.js">')
  const at = theme.index + theme[0].length
  const links = chunks.map((chunk) =>
    chunk.endsWith('.css')
      ? `<link rel="stylesheet" href="${theme[1]}${chunk}">`
      : `<link rel="modulepreload" href="${theme[1]}${chunk}">`
  )
  const named =
    links.length > 0 ? `\n    <template data-gate-chunks>${links.join('')}</template>` : ''
  return `${html.slice(0, at)}\n    <script src="${theme[1]}${file}"></script>${named}${html.slice(at)}`
}

/**
 * Writes the head script into the build and the page, and serves it on the dev server. In a build
 * whose gate is open by default it names GATE_CHUNKS in the page too.
 */
export function redesignHeadPlugin(): Plugin {
  let source: string | null = null
  let file = ''
  let openByDefault = false
  let root = ''
  return {
    name: 'redesign-head',
    configResolved(config) {
      // The resolved env is what `import.meta.env` holds in the app, so both read one value.
      const flag = config.env.VITE_ENABLE_REDESIGN as string | undefined
      source = redesignHeadScript(config.mode, flag)
      file = source === null ? '' : redesignHeadFile(source)
      openByDefault = redesignDefault(config.mode, flag)
      root = config.root
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (source === null || req.url?.split('?')[0] !== `/${file}`) {
          next()
          return
        }
        res.setHeader('Content-Type', 'text/javascript')
        res.end(source)
      })
    },
    generateBundle() {
      if (source !== null) this.emitFile({ type: 'asset', fileName: file, source })
    },
    transformIndexHtml: {
      // After Vite's own pass over the page, which would otherwise try to resolve the new URLs.
      order: 'post',
      handler: (html, ctx) => {
        if (source === null) return html
        // A build has its chunks by now; the dev server has none, and no service worker either.
        const chunks =
          openByDefault && ctx?.bundle
            ? gateChunkFiles(
                ctx.bundle as Readonly<Record<string, BuiltFile>>,
                GATE_CHUNKS,
                root,
                ctx.chunk?.fileName
              )
            : []
        return withRedesignHeadScript(html, file, chunks)
      },
    },
  }
}
