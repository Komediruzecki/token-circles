/**
 * The entry chunk's gzip budget (scripts/lib/entryBudget.mjs), which CI checks on every build.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is under this test's own
   mkdtemp */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkEntry,
  ENTRY_GZIP_LIMIT,
  entryScript,
  measureEntry,
} from '../../scripts/lib/entryBudget.mjs'

// The built page's head as Vite writes it: the shell chunks sit in an inert template, as
// modulepreload links, ahead of the one module script that is the entry.
const HTML = `<!doctype html><html><head>
    <script src="./theme-init.js"></script>
    <template data-shell-chunks><link rel="modulepreload" href="./assets/OrbitRail-R1.js"></template>
    <script type="module" crossorigin src="./assets/index-E1.js"></script>
    <link rel="stylesheet" crossorigin href="./assets/index-E2.css">
  </head><body><div id="root"></div></body></html>`

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function build(entry: Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), 'entry-budget-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, 'index.html'), HTML)
  writeFileSync(join(dir, 'assets/index-E1.js'), entry)
  writeFileSync(join(dir, 'assets/OrbitRail-R1.js'), 'export {}')
  return dir
}

describe('entry chunk budget', () => {
  it('reads the entry from the module script, not from a preload in the shell template', () => {
    expect(entryScript(HTML)).toBe('assets/index-E1.js')
    expect(() => entryScript('<html><head></head></html>')).toThrow(/no module script/)
  })

  it('measures the raw and gzip bytes of the entry the page loads', () => {
    const entry = Buffer.from('export const answer = 42\n'.repeat(400))
    expect(measureEntry(build(entry))).toEqual({
      file: 'assets/index-E1.js',
      raw: entry.length,
      gzip: gzipSync(entry).length,
    })
  })

  it('passes an entry at the limit and fails one a byte over, saying by how much', () => {
    const at = { file: 'assets/index-E1.js', raw: 300_000, gzip: ENTRY_GZIP_LIMIT }
    expect(checkEntry(at).ok).toBe(true)

    const over = checkEntry({ ...at, gzip: ENTRY_GZIP_LIMIT + 1000 })
    expect(over.ok).toBe(false)
    expect(over.message).toContain('over the 100.00 kB gzip budget by 1.00 kB')
    expect(over.message).toContain('analyze-bundle')
  })
})
