// entryBudget — the entry chunk's size limit, measured on a build's output.
//
// The entry chunk is the one script index.html loads before anything draws, so every byte in it
// delays the first screen. It doubled in one release (330 kB to 723 kB raw, 104 kB to 222 kB
// gzip) without anyone noticing, mostly through static imports of modules the first screen never
// uses. scripts/check-entry-size.mjs runs this in CI so the next such growth fails a check
// instead.
/* eslint-disable security/detect-non-literal-fs-filename -- reads the build directory it is given */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

/**
 * Gzip bytes the entry chunk may reach. At 87 kB when this was set (perf/entry-chunk), which
 * leaves room for ordinary work. Raising it is a decision: say in the PR what the first screen
 * gains for the bytes, and first look for a static import that could be a dynamic one.
 */
export const ENTRY_GZIP_LIMIT = 100_000

const MODULE_SCRIPT = /<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+)"[^>]*>/

/** The entry chunk's path inside the build, from the module script the built index.html loads. */
export function entryScript(html) {
  const found = MODULE_SCRIPT.exec(html)
  if (!found) throw new Error('entry-size: index.html loads no module script')
  return found[1].replace(/^\.?\//, '')
}

/** The entry chunk of the build in `distDir`: its path, raw bytes and gzip bytes (zlib default). */
export function measureEntry(distDir) {
  const file = entryScript(readFileSync(join(distDir, 'index.html'), 'utf8'))
  const bytes = readFileSync(join(distDir, file))
  return { file, raw: bytes.length, gzip: gzipSync(bytes).length }
}

const kB = (bytes) => `${(bytes / 1000).toFixed(2)} kB`

/** Whether `entry` is within `limit`, and the line to print either way. */
export function checkEntry(entry, limit = ENTRY_GZIP_LIMIT) {
  const sizes = `${entry.file}: ${kB(entry.raw)} raw, ${kB(entry.gzip)} gzip`
  if (entry.gzip <= limit) {
    return { ok: true, message: `${sizes}, within the ${kB(limit)} gzip budget` }
  }
  return {
    ok: false,
    message:
      `${sizes}, over the ${kB(limit)} gzip budget by ${kB(entry.gzip - limit)}.\n` +
      'Something the first screen does not need is probably reached by a static import from ' +
      'index.tsx, Root.tsx or App.tsx. Find it with `pnpm -C frontend run analyze-bundle` and load ' +
      'it on demand (components/OnDemand.tsx, or a dynamic import). ENTRY_GZIP_LIMIT in ' +
      'frontend/scripts/lib/entryBudget.mjs says when raising the limit is the right call.',
  }
}
