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
 */
import { createHash } from 'node:crypto'
import { REDESIGN_ATTRIBUTE, REDESIGN_STORAGE_KEY } from './core/redesignGate'
import type { Plugin } from 'vite'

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
 */
export function withRedesignHeadScript(html: string, file: string): string {
  const theme = THEME_SCRIPT.exec(html)
  if (!theme) throw new Error('redesign-head: index.html has no <script src="/theme-init.js">')
  const at = theme.index + theme[0].length
  return `${html.slice(0, at)}\n    <script src="${theme[1]}${file}"></script>${html.slice(at)}`
}

/** Writes the head script into the build and the page, and serves it on the dev server. */
export function redesignHeadPlugin(): Plugin {
  let source: string | null = null
  let file = ''
  return {
    name: 'redesign-head',
    configResolved(config) {
      // The resolved env is what `import.meta.env` holds in the app, so both read one value.
      source = redesignHeadScript(
        config.mode,
        config.env.VITE_ENABLE_REDESIGN as string | undefined
      )
      file = source === null ? '' : redesignHeadFile(source)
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
      // After Vite's own pass over the page, which would otherwise try to resolve the new URL.
      order: 'post',
      handler: (html) => (source === null ? html : withRedesignHeadScript(html, file)),
    },
  }
}
