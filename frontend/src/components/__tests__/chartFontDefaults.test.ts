/**
 * Main-thread charts draw in `Chart.defaults.font.family` set to the Plex text stack.
 * PDF reports stay in their own embedded font stack so each PDF remains one document.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is a source file named
   below or walked from its imports, not supplied from outside this file. */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { REDESIGN_CHART_FAMILY, setChartFontForGate } from '../chartFontDefaults'

const SRC = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(path, 'utf8')

interface Graph {
  modules: Set<string>
  specifiers: Set<string>
}

function reached(entries: string[], graph: Graph = { modules: new Set(), specifiers: new Set() }) {
  for (const entry of entries) {
    if (graph.modules.has(entry)) continue
    graph.modules.add(entry)
    const source = read(entry)
    const fromImports = source.matchAll(
      /^\s*(?:import|export)\s(?!type\s)[^'"]*?\bfrom\s*['"]([^'"]+)['"]/gm
    )
    const bareImports = source.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)
    for (const [, spec] of [...fromImports, ...bareImports]) {
      graph.specifiers.add(spec)
      if (!spec.startsWith('.')) continue
      const base = resolve(dirname(entry), spec.replace(/\?.*$/, ''))
      const file = [base, `${base}.ts`, `${base}.tsx`].find(
        (candidate) => existsSync(candidate) && /\.tsx?$/.test(candidate)
      )
      if (file) reached([file], graph)
    }
  }
  return graph
}

describe('charts on pages', () => {
  const fakeChart = () => ({ defaults: { font: { family: 'Chart.js default' } } })

  it('sets Chart.defaults.font.family to the Plex text stack', () => {
    const ChartJS = fakeChart()
    setChartFontForGate(ChartJS as never)
    expect(ChartJS.defaults.font.family).toBe(REDESIGN_CHART_FAMILY)
    expect(REDESIGN_CHART_FAMILY.startsWith("'IBM Plex Sans',")).toBe(true)
  })

  it('matches the --font-inter token declared in dawn-light.css', () => {
    const css = read(resolve(SRC, 'styles/themes/dawn-light.css'))
    const token = /--font-inter\s*:\s*([^;]+);/.exec(css)?.[1].trim()
    expect(token).toBe(REDESIGN_CHART_FAMILY)
  })

  it('is applied where Chart.tsx and ChartWrapper.tsx load Chart.js', () => {
    for (const file of ['components/Chart.tsx', 'components/ChartWrapper.tsx']) {
      expect(read(resolve(SRC, file))).toMatch(/setChartFontForGate\(\w+\)/)
    }
  })

  it('chartFontDefaults.ts has no runtime imports', () => {
    const { specifiers } = reached([resolve(SRC, 'components/chartFontDefaults.ts')])
    expect([...specifiers]).toEqual([])
  })

  it('reaches no font file from Chart.tsx or ChartWrapper.tsx', () => {
    const entries = ['components/Chart.tsx', 'components/ChartWrapper.tsx'].map((f) =>
      resolve(SRC, f)
    )
    const { modules, specifiers } = reached(entries)
    expect(modules).toContain(resolve(SRC, 'components/chartFontDefaults.ts'))
    expect([...modules].filter((m) => /core[\\/]reportFonts\.ts$/.test(m))).toEqual([])
    expect([...specifiers].filter((s) => /^@fontsource\/|\?url$/.test(s))).toEqual([])
  })
})
