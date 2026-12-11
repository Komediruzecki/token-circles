/**
 * The redesign gate's head script (src/redesignHead.ts): it marks `<html>` with `data-redesign`
 * before the stylesheet applies, and core/redesignGate.ts decides again in the entry. The two must
 * agree, or the page changes type and layout under the user once the entry runs; so the first test
 * runs both, in the page's order, over every mode, VITE_ENABLE_REDESIGN value, stored choice and
 * link. A production build carries none of the browser overrides, as the gate itself does not.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the paths are this repository's own
   source files, joined from GATE_CHUNKS. */
import { firstPaintAssets } from '@pwa-kit'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decideRedesign, REDESIGN_ATTRIBUTE, REDESIGN_STORAGE_KEY } from '../core/redesignGate'
import {
  GATE_CHUNKS,
  gateChunkFiles,
  redesignHeadFile,
  redesignHeadPlugin,
  redesignHeadScript,
  withRedesignHeadScript,
} from '../redesignHead'

const MODES = ['production', 'dev', 'development', 'test', 'preview']
// '' is the variable left unset.
const FLAGS = ['', 'true', 'false', '1', 'TRUE']
// null: nothing stored; 'blocked': storage throws on every read and write.
const STORED = [null, '1', '0', 'true', 'blocked'] as const
const LINKS = ['', '?redesign=1', '?redesign=0', '?redesign=yes', '?demo=mid&redesign=1']

const marked = () => document.documentElement.hasAttribute(REDESIGN_ATTRIBUTE)

function visit(stored: (typeof STORED)[number], link: string) {
  vi.restoreAllMocks()
  localStorage.clear()
  document.documentElement.removeAttribute(REDESIGN_ATTRIBUTE)
  window.history.replaceState(null, '', `/${link}#dashboard`)
  if (stored === 'blocked') {
    const denied = () => {
      throw new DOMException('denied', 'SecurityError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(denied)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(denied)
  } else if (stored !== null) {
    localStorage.setItem(REDESIGN_STORAGE_KEY, stored)
  }
}

/** What the head script does to `<html>`, run as the browser runs it: a classic script. */
function runHead(mode: string, flag: string): boolean {
  const source = redesignHeadScript(mode, flag)
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, sonarjs/code-eval -- the generated head script, run as the page runs it
  if (source !== null) new Function(source)()
  return marked()
}

beforeEach(() => {
  vi.stubEnv('VITE_ENABLE_REDESIGN', '')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  localStorage.clear()
  document.documentElement.removeAttribute(REDESIGN_ATTRIBUTE)
  window.history.replaceState(null, '', '/')
})

describe('the head script and the gate', () => {
  it('agree on every mode, VITE_ENABLE_REDESIGN value, stored choice and link', () => {
    const disagree: string[] = []
    let cases = 0
    for (const mode of MODES) {
      for (const flag of FLAGS) {
        for (const stored of STORED) {
          for (const link of LINKS) {
            cases++
            visit(stored, link)
            // The page's order: the head script, then the entry's gate, in the same document.
            const head = runHead(mode, flag)
            vi.stubEnv('MODE', mode)
            vi.stubEnv('VITE_ENABLE_REDESIGN', flag)
            const gate = decideRedesign()
            if (head !== gate) {
              disagree.push(`${mode} ${JSON.stringify(flag)} ${stored} ${link}: ${head} ${gate}`)
            }
          }
        }
      }
    }
    expect(cases).toBe(625)
    expect(disagree).toEqual([])
  })

  it('opens and closes in each way the gate does, so the matrix above is not one-sided', () => {
    visit(null, '')
    expect(runHead('dev', '')).toBe(true)
    visit(null, '')
    expect(runHead('development', '')).toBe(false)
    visit(null, '')
    expect(runHead('development', 'true')).toBe(true)
    visit(null, '')
    expect(runHead('dev', 'false')).toBe(false)
    visit('1', '')
    expect(runHead('development', 'false')).toBe(true)
    visit('0', '?redesign=1')
    expect(runHead('development', '')).toBe(true)
    visit('1', '?redesign=0')
    expect(runHead('dev', 'true')).toBe(false)
    visit('blocked', '')
    expect(runHead('dev', '')).toBe(true)
    visit(null, '')
    expect(runHead('production', 'true')).toBe(true)
    visit('1', '?redesign=1')
    expect(runHead('production', '')).toBe(false)
  })

  it('leaves storage to the gate: the head script writes nothing', () => {
    visit(null, '?redesign=1')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    runHead('dev', '')
    expect(setItem).not.toHaveBeenCalled()
  })
})

describe('a production build', () => {
  it('gets no script while its gate is closed, and one that only sets the mark when open', () => {
    for (const flag of ['', 'false', '1', 'TRUE']) {
      expect(redesignHeadScript('production', flag), JSON.stringify(flag)).toBeNull()
    }
    const open = redesignHeadScript('production', 'true')
    expect(open).not.toBeNull()
    for (const override of [REDESIGN_STORAGE_KEY, 'localStorage', 'location', 'redesign=']) {
      expect(open).not.toContain(override)
    }
  })

  it('every other build gets the overrides, with the build default written in', () => {
    for (const mode of ['dev', 'development', 'test', 'preview']) {
      const source = redesignHeadScript(mode, '') ?? ''
      expect(source, mode).toContain(REDESIGN_STORAGE_KEY)
      expect(source, mode).toContain('location.search')
    }
    expect(redesignHeadScript('dev', '')).toContain('var open = true')
    expect(redesignHeadScript('development', '')).toContain('var open = false')
    expect(redesignHeadScript('development', 'true')).toContain('var open = true')
    expect(redesignHeadScript('dev', 'false')).toContain('var open = false')
  })
})

describe('the script file and its place in the page', () => {
  it('is named by its contents, under assets/, the way the service worker expects', () => {
    const a = redesignHeadFile('one')
    const b = redesignHeadFile('two')
    expect(a).toMatch(/^assets\/redesign-gate-[A-Za-z0-9_-]{8}\.js$/)
    expect(a).not.toBe(b)
    expect(redesignHeadFile('one')).toBe(a)
    // vite.config.ts dontCacheBustURLsMatching: a hashed name is its own revision.
    expect(a).toMatch(/-[A-Za-z0-9_-]{8}\.(?:js|css)$/)
  })

  const BUILT =
    '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n' +
    '    <script src="./theme-init.js"></script>\n    <title>Token Circles</title>\n' +
    '    <script type="module" crossorigin src="./assets/index-abc.js"></script>\n' +
    '    <link rel="stylesheet" crossorigin href="./assets/index-def.css">\n  </head>\n' +
    '  <body><div id="root"></div></body>\n</html>'

  it('sits right after the theme script, before the stylesheet and the entry', () => {
    const html = withRedesignHeadScript(BUILT, 'assets/redesign-gate-AbCd1234.js')
    const tag = '<script src="./assets/redesign-gate-AbCd1234.js"></script>'
    expect(html).toContain(`<script src="./theme-init.js"></script>\n    ${tag}`)
    expect(html.indexOf(tag)).toBeLessThan(html.indexOf('rel="stylesheet"'))
    expect(html.indexOf(tag)).toBeLessThan(html.indexOf('type="module"'))
    expect(html.replace(`\n    ${tag}`, '')).toBe(BUILT)
  })

  it('takes the path form the theme script has: relative in a build, rooted on the dev server', () => {
    const dev = BUILT.replace('./theme-init.js', '/theme-init.js')
    expect(withRedesignHeadScript(dev, 'assets/redesign-gate-AbCd1234.js')).toContain(
      '<script src="/theme-init.js"></script>\n    <script src="/assets/redesign-gate-AbCd1234.js">'
    )
  })

  it('refuses a page without the theme script, rather than leave the gate unmarked', () => {
    const bare = BUILT.replace('    <script src="./theme-init.js"></script>\n', '')
    expect(() => withRedesignHeadScript(bare, 'assets/redesign-gate-AbCd1234.js')).toThrow(
      /theme-init\.js/
    )
  })
})

/** A build's output as Vite hands it to the page's transform: chunks by file name. */
type Chunk = {
  type: 'chunk'
  fileName: string
  facadeModuleId: string | null
  isEntry?: boolean
  imports: string[]
  viteMetadata?: { importedCss: Set<string> }
}
const ROOT = '/repo/frontend'
const chunk = (fileName: string, module: string | null, imports: string[], css: string[] = []) =>
  ({
    type: 'chunk',
    fileName,
    facadeModuleId: module === null ? null : `${ROOT}/${module}`,
    imports,
    viteMetadata: { importedCss: new Set(css) },
  }) satisfies Chunk
const BUNDLE: Record<string, Chunk | { type: 'asset'; fileName: string }> = {
  'assets/index-E1.js': {
    ...chunk('assets/index-E1.js', 'index.html', [], ['assets/index-E2.css']),
    isEntry: true,
  },
  'assets/OrbitRail-R1.js': chunk(
    'assets/OrbitRail-R1.js',
    'src/components/OrbitRail/OrbitRail.tsx',
    ['assets/index-E1.js', 'assets/shared-S1.js'],
    ['assets/OrbitRail-R2.css']
  ),
  'assets/shared-S1.js': chunk(
    'assets/shared-S1.js',
    null,
    ['assets/index-E1.js'],
    ['assets/shared-S2.css']
  ),
  'assets/Dashboard-D1.js': chunk('assets/Dashboard-D1.js', 'src/features/Dashboard.tsx', [
    'assets/index-E1.js',
    'assets/shared-S1.js',
  ]),
  'assets/OrbitRail-R2.css': { type: 'asset', fileName: 'assets/OrbitRail-R2.css' },
  'assets/OrbitAdd-A1.js': chunk(
    'assets/OrbitAdd-A1.js',
    'src/components/OrbitAdd/OrbitAdd.tsx',
    ['assets/index-E1.js', 'assets/shared-S1.js'],
    ['assets/OrbitAdd-A2.css']
  ),
  'assets/OrbitAdd-A2.css': { type: 'asset', fileName: 'assets/OrbitAdd-A2.css' },
}

describe('the chunks the open gate asks for at start', () => {
  it('lists modules the build really has, the rail and the add fan among them', () => {
    expect(GATE_CHUNKS).toContain('src/components/OrbitRail/OrbitRail.tsx')
    expect(GATE_CHUNKS).toContain('src/components/OrbitAdd/OrbitAdd.tsx')
    for (const module of GATE_CHUNKS) {
      expect(existsSync(resolve(import.meta.dirname, '../..', module)), module).toBe(true)
    }
  })

  it("names each one's chunk, its stylesheet and what it alone imports, never the entry", () => {
    expect(
      gateChunkFiles(BUNDLE, ['src/components/OrbitRail/OrbitRail.tsx'], ROOT, 'assets/index-E1.js')
    ).toEqual([
      'assets/OrbitRail-R1.js',
      'assets/OrbitRail-R2.css',
      'assets/shared-S1.js',
      'assets/shared-S2.css',
    ])
  })

  it('names a file once when two chunks share it, one more module being one more entry', () => {
    expect(
      gateChunkFiles(
        BUNDLE,
        ['src/components/OrbitRail/OrbitRail.tsx', 'src/features/Dashboard.tsx'],
        ROOT,
        'assets/index-E1.js'
      )
    ).toEqual([
      'assets/OrbitRail-R1.js',
      'assets/OrbitRail-R2.css',
      'assets/shared-S1.js',
      'assets/shared-S2.css',
      'assets/Dashboard-D1.js',
    ])
  })

  it('fails the build when a listed module has no chunk, rather than name nothing', () => {
    expect(() => gateChunkFiles(BUNDLE, ['src/Gone.tsx'], ROOT, 'assets/index-E1.js')).toThrow(
      /src\/Gone\.tsx/
    )
  })

  it('names them in an inert template after the head script: the worker reads it, no browser fetches it', () => {
    const html = withRedesignHeadScript(
      '<head>\n    <script src="./theme-init.js"></script>\n</head>',
      'assets/redesign-gate-AbCd1234.js',
      ['assets/OrbitRail-R1.js', 'assets/OrbitRail-R2.css']
    )
    expect(html).toBe(
      '<head>\n    <script src="./theme-init.js"></script>\n' +
        '    <script src="./assets/redesign-gate-AbCd1234.js"></script>\n' +
        '    <template data-gate-chunks>' +
        '<link rel="modulepreload" href="./assets/OrbitRail-R1.js">' +
        '<link rel="stylesheet" href="./assets/OrbitRail-R2.css">' +
        '</template>\n</head>'
    )
    // What the service worker's install fetches from this page: what it names that the build
    // shipped, by pwa-kit's own reading of it.
    const shipped = new Set([
      '/theme-init.js',
      '/assets/redesign-gate-AbCd1234.js',
      '/assets/OrbitRail-R1.js',
      '/assets/OrbitRail-R2.css',
      '/assets/Dashboard-D1.js',
    ])
    expect(firstPaintAssets(html, shipped)).toEqual([
      '/theme-init.js',
      '/assets/redesign-gate-AbCd1234.js',
      '/assets/OrbitRail-R1.js',
      '/assets/OrbitRail-R2.css',
    ])
  })
})

describe('redesignHeadPlugin', () => {
  type Emitted = { type: string; fileName: string; source: string }
  type Hooks = {
    configResolved: (config: {
      mode: string
      root: string
      env: Record<string, string | undefined>
    }) => void
    generateBundle: (this: { emitFile: (file: Emitted) => string }) => void
    transformIndexHtml: {
      order: string
      handler: (
        html: string,
        ctx?: { bundle?: typeof BUNDLE; chunk?: { fileName: string } }
      ) => string
    }
    configureServer: (server: { middlewares: { use: (fn: Middleware) => void } }) => void
  }
  type Middleware = (
    req: { url?: string },
    res: { setHeader: (name: string, value: string) => void; end: (body: string) => void },
    next: () => void
  ) => void
  const HTML = '<head>\n    <script src="./theme-init.js"></script>\n</head>'

  function run(mode: string, env: Record<string, string | undefined>) {
    const plugin = redesignHeadPlugin() as unknown as Hooks
    plugin.configResolved({ mode, root: ROOT, env })
    const emitted: Emitted[] = []
    plugin.generateBundle.call({
      emitFile: (file) => {
        emitted.push(file)
        return 'ref'
      },
    })
    let middleware: Middleware | undefined
    plugin.configureServer({ middlewares: { use: (fn) => (middleware = fn) } })
    return { plugin, emitted, middleware }
  }

  it('production with the gate closed: no file, no tag, nothing served', () => {
    const { plugin, emitted, middleware } = run('production', {})
    expect(emitted).toEqual([])
    expect(plugin.transformIndexHtml.handler(HTML)).toBe(HTML)
    let passed = false
    middleware?.({ url: '/assets/redesign-gate-AbCd1234.js' }, { setHeader() {}, end() {} }, () => {
      passed = true
    })
    expect(passed).toBe(true)
  })

  it('emits the script, links it after the theme script, and serves it on the dev server', () => {
    const { plugin, emitted, middleware } = run('dev', { VITE_ENABLE_REDESIGN: undefined })
    expect(emitted).toHaveLength(1)
    expect(emitted[0].type).toBe('asset')
    expect(emitted[0].source).toBe(redesignHeadScript('dev', undefined))
    expect(emitted[0].fileName).toBe(redesignHeadFile(emitted[0].source))
    // After Vite's own processing, so its URL is left as written.
    expect(plugin.transformIndexHtml.order).toBe('post')
    expect(plugin.transformIndexHtml.handler(HTML)).toContain(
      `<script src="./${emitted[0].fileName}"></script>`
    )
    const headers: Record<string, string> = {}
    let body = ''
    middleware?.(
      { url: `/${emitted[0].fileName}?t=1` },
      { setHeader: (name, value) => (headers[name] = value), end: (text) => (body = text) },
      () => {
        throw new Error('passed on')
      }
    )
    expect(body).toBe(emitted[0].source)
    expect(headers['Content-Type']).toBe('text/javascript')
  })

  it('names the gate-open chunks in a build whose gate is open by default, and only there', () => {
    const build = { bundle: BUNDLE, chunk: { fileName: 'assets/index-E1.js' } }
    const files = gateChunkFiles(BUNDLE, GATE_CHUNKS, ROOT, 'assets/index-E1.js')
    expect(files.length).toBeGreaterThan(0)
    const named = (html: string) => html.includes('<template data-gate-chunks>')
    // Open by default: dev builds, and production with VITE_ENABLE_REDESIGN=true.
    for (const [mode, flag] of [
      ['dev', undefined],
      ['production', 'true'],
      ['preview', 'true'],
    ] as const) {
      const html = run(mode, { VITE_ENABLE_REDESIGN: flag }).plugin.transformIndexHtml.handler(
        HTML,
        build
      )
      expect(named(html), `${mode} ${flag}`).toBe(true)
      for (const file of files) expect(html).toContain(`href="./${file}"`)
    }
    // Closed by default, or the dev server, which builds no chunks: nothing named.
    for (const [mode, flag] of [
      ['dev', 'false'],
      ['preview', undefined],
      ['test', undefined],
    ] as const) {
      const html = run(mode, { VITE_ENABLE_REDESIGN: flag }).plugin.transformIndexHtml.handler(
        HTML,
        build
      )
      expect(named(html), `${mode} ${flag}`).toBe(false)
    }
    expect(named(run('dev', {}).plugin.transformIndexHtml.handler(HTML, {}))).toBe(false)
    // Production with the gate closed: the page as it was, bundle or not.
    expect(run('production', {}).plugin.transformIndexHtml.handler(HTML, build)).toBe(HTML)
  })

  it('reads the value the app is built with, VITE_ENABLE_REDESIGN from the resolved env', () => {
    expect(run('production', { VITE_ENABLE_REDESIGN: 'true' }).emitted[0].source).toBe(
      redesignHeadScript('production', 'true')
    )
    expect(run('development', { VITE_ENABLE_REDESIGN: 'true' }).emitted[0].source).toBe(
      redesignHeadScript('development', 'true')
    )
  })
})
