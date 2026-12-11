/**
 * The Orbit rail is loaded on demand (components/OrbitRail/lazyOrbitRail.ts): App draws it through
 * `LazyOrbitRail`, and index.tsx starts the load right after the gate is applied, only when the
 * gate is open and the window is wider than a phone. Whether the production entry holds any of the
 * rail is checked on the build itself (scripts/check-production-entry.mjs, run in CI).
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the paths are this repository's own
   source files, joined from literals. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OrbitRail } from '../OrbitRail'

const SRC = resolve(import.meta.dirname, '../../..')
const read = (file: string) => readFileSync(resolve(SRC, file), 'utf8')
/** Source without its comments, so a comment that names an import cannot pass for one. */
const code = (file: string) =>
  read(file)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')

describe('the rail on demand', () => {
  it('loads OrbitRail itself, once however often it is asked for', async () => {
    const { LazyOrbitRail, preloadOrbitRail } = await import('../lazyOrbitRail')
    preloadOrbitRail()
    const first = LazyOrbitRail.preload()
    preloadOrbitRail()
    expect(LazyOrbitRail.preload()).toBe(first)
    expect((await first).default).toBe(OrbitRail)
  })

  it('is the only way App reaches the rail: no static import of OrbitRail or its parts', () => {
    const app = code('App.tsx')
    expect(app).toMatch(/from '\.\/components\/OrbitRail\/lazyOrbitRail'/)
    // railState stays: App keys main's offset on railMode() before the rail is in. RailFailed is
    // what stands in the rail's column when its chunk fails to load, so it cannot be in the chunk.
    const imports = [...app.matchAll(/from '\.\/components\/OrbitRail\/(\w+)'/g)].map((m) => m[1])
    expect(imports.sort()).toEqual(['RailFailed', 'lazyOrbitRail', 'railState'])
  })

  it('is asked for in index.tsx right after the gate is applied, only when it is open', () => {
    const index = code('index.tsx')
    const apply = index.indexOf('applyRedesignGate()')
    const preload = index.indexOf('preloadOrbitRail()')
    const render = index.indexOf('render(() =>')
    expect(apply).toBeGreaterThan(-1)
    expect(preload).toBeGreaterThan(apply)
    expect(preload).toBeLessThan(render)
    // Nothing else runs between the two, and the call is guarded by the gate.
    const between = index.slice(apply + 'applyRedesignGate()'.length, preload).trim()
    expect(between).toBe("if (redesignShown() && railMode() !== 'drawer')")
  })
})
