/**
 * Chart fonts under the redesign gate (type v2). Charts on pages draw in
 * `Chart.defaults.font.family`: with the gate open it is the Plex text stack, with it closed
 * Chart.js keeps its own default, as before type v2.
 *
 * The PDF reports stay as they are. Their charts are drawn in a worker (workers/chartWorker.ts)
 * in Inter, the face the reports embed for their own text (core/reportFonts.ts), and a report
 * keeps one type: it changes as a whole, text and charts, in the change that opens the gate for
 * everyone, once Plex and Jost TTFs are vendored for jsPDF. So neither the worker nor the report
 * builder asks the gate.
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
  /** Every local module reached, the entries included. */
  modules: Set<string>
  /** Every import specifier those modules name, package and asset imports included. */
  specifiers: Set<string>
}

/** Follows value imports (not `import type`) and re-exports from the entries, through local files. */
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

  it('closed: Chart.defaults.font.family is left alone', () => {
    const ChartJS = fakeChart()
    setChartFontForGate(ChartJS as never, false)
    expect(ChartJS.defaults.font.family).toBe('Chart.js default')
  })

  it('open: Chart.defaults.font.family is the Plex text stack', () => {
    const ChartJS = fakeChart()
    setChartFontForGate(ChartJS as never, true)
    expect(ChartJS.defaults.font.family).toBe(REDESIGN_CHART_FAMILY)
    expect(REDESIGN_CHART_FAMILY.startsWith("'IBM Plex Sans',")).toBe(true)
  })

  it('reads the gate by default, which is closed under vitest', () => {
    const ChartJS = fakeChart()
    setChartFontForGate(ChartJS as never)
    expect(ChartJS.defaults.font.family).toBe('Chart.js default')
  })

  it('open: the family is the text stack the page uses with the gate open', () => {
    const css = read(resolve(SRC, 'styles/themes/redesign-type.css'))
    const token = /--font-inter\s*:\s*([^;]+);/.exec(css)?.[1].trim()
    expect(token).toBe(REDESIGN_CHART_FAMILY)
  })

  it('is applied where Chart.tsx and ChartWrapper.tsx load Chart.js', () => {
    for (const file of ['components/Chart.tsx', 'components/ChartWrapper.tsx']) {
      expect(read(resolve(SRC, file))).toMatch(/setChartFontForGate\(\w+\)/)
    }
  })

  it('chartFontDefaults.ts imports nothing but the gate and its names (and Chart.js types)', () => {
    const { specifiers } = reached([resolve(SRC, 'components/chartFontDefaults.ts')])
    // The gate keeps its two names in a module of their own, which the build's head script reads.
    expect([...specifiers]).toEqual(['../core/redesignGate', './redesignNames'])
  })

  it('reach no font file from Chart.tsx or ChartWrapper.tsx', () => {
    const entries = ['components/Chart.tsx', 'components/ChartWrapper.tsx'].map((f) =>
      resolve(SRC, f)
    )
    const { modules, specifiers } = reached(entries)
    expect(modules).toContain(resolve(SRC, 'components/chartFontDefaults.ts'))
    expect([...modules].filter((m) => /core[\\/]reportFonts\.ts$/.test(m))).toEqual([])
    expect([...specifiers].filter((s) => /^@fontsource\/|\?url$/.test(s))).toEqual([])
  })
})

describe('PDF reports keep one type', () => {
  it.each(['workers/chartWorker.ts', 'core/storage/clientPdfReports.ts'])(
    '%s neither imports the gate nor mentions the redesign',
    (file) => {
      const source = read(resolve(SRC, file))
      expect(source).not.toMatch(/redesignGate|redesignShown|decideRedesign/)
      expect(source).not.toMatch(/redesign/i)
    }
  )
})
