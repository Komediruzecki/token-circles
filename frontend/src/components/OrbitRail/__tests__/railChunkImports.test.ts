/**
 * The Orbit rail loads on demand, in a chunk and a stylesheet of its own (lazyOrbitRail.ts):
 * `assets/OrbitRail-<hash>.js` and `assets/OrbitRail-<hash>.css`, which the built page names for
 * the service worker's install (src/shellChunks.ts) and the build specs fetch by that name
 * (tests/redesign/rail-build.spec.ts, rail-offline.spec.ts).
 *
 * A module outside the rail that imports one of the rail's own modules shares it with the rail.
 * The bundler then moves that module, and the rail's stylesheet it imports, into a chunk named
 * after it: on 17 Dec 2026 the bill owner badge took `initialsOf` from RailHousehold.tsx, and the
 * rail's styles shipped as `RailHousehold-<hash>.css`, with no `OrbitRail-*.css` at all. What the
 * rail and the rest of the app both need lives outside the rail (utils/profileInitials.ts).
 *
 * Shared on purpose, and so allowed: the icons, the rail's state, the drawer, the failed-load
 * column and the lazy loader itself, none of which imports the rail's stylesheet.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/, not
   supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '../../..')
const RAIL_DIR = resolve(__dirname, '..')

/** The rail's own modules: each imports the rail's stylesheet, or is one. */
const RAIL_ONLY = [
  'OrbitRail',
  'RailHousehold',
  'RailGroup',
  'RailToken',
  'RailPin',
  'OrbitRail.module.css',
  'RailHousehold.module.css',
]

function sourceFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__' && entry !== 'node_modules') sourceFiles(full, found)
    } else if (/\.(ts|tsx)$/.test(entry)) found.push(full)
  }
  return found
}

/** Each module a file imports for its code (`import type` leaves nothing in the build). */
function importsOf(text: string): string[] {
  const found: string[] = []
  for (const [, what, spec] of text.matchAll(/^import([^;]*?)from '([^']+)'/gm)) {
    if (!what!.trim().startsWith('type ')) found.push(spec!)
  }
  for (const [, spec] of text.matchAll(/import\('([^']+)'\)/g)) found.push(spec!)
  return found
}

describe("the rail's own modules", () => {
  it('are imported only by the rail, so its chunk and stylesheet keep their names', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(SRC)) {
      if (file.startsWith(RAIL_DIR)) continue
      for (const spec of importsOf(readFileSync(file, 'utf8'))) {
        if (!spec.startsWith('.')) continue
        const target = resolve(join(file, '..'), spec)
        if (relative(RAIL_DIR, join(target, '..')) !== '') continue
        const name = target.slice(RAIL_DIR.length + 1).replace(/\.tsx?$/, '')
        if (RAIL_ONLY.includes(name)) offenders.push(`${relative(SRC, file)} imports ${spec}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
