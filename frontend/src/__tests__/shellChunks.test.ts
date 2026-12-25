/**
 * Shell chunks plugin tests: names SHELL_CHUNKS (the Orbit rail and add button, the API response
 * schemas, and the parts App draws on demand) in an inert `<template>` in built HTML so the
 * service worker's install fetches them (`firstPaintAssets`) while browsers never fetch them
 * before hydration. The woff2 fonts go in the same template, so the install fetches them too.
 */
import { firstPaintAssets } from '@pwa-kit'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  SHELL_CHUNKS,
  shellChunkFiles,
  shellChunksPlugin,
  shellFontFiles,
  shellWorkerFiles,
  withShellChunks,
} from '../shellChunks'
import type { BuiltFile } from '../shellChunks'

const ROOT = '/app/frontend'
const id = (path: string) => resolve(ROOT, path)

const BUNDLE: Record<string, BuiltFile> = {
  'assets/index-E1.js': {
    type: 'chunk',
    fileName: 'assets/index-E1.js',
    facadeModuleId: id('src/index.tsx'),
    moduleIds: [id('src/index.tsx')],
    imports: [],
    viteMetadata: { importedCss: new Set(['assets/index-E2.css']) },
  },
  'assets/shared-S1.js': {
    type: 'chunk',
    fileName: 'assets/shared-S1.js',
    facadeModuleId: null,
    moduleIds: [id('src/core/themeChoice.ts'), id('src/core/theme.ts')],
    imports: ['assets/index-E1.js'],
    viteMetadata: { importedCss: new Set(['assets/shared-S2.css']) },
  },
  'assets/OrbitRail-R1.js': {
    type: 'chunk',
    fileName: 'assets/OrbitRail-R1.js',
    facadeModuleId: id('src/components/OrbitRail/OrbitRail.tsx'),
    moduleIds: [id('src/components/OrbitRail/OrbitRail.tsx')],
    imports: ['assets/index-E1.js', 'assets/shared-S1.js'],
    viteMetadata: { importedCss: new Set(['assets/OrbitRail-R2.css']) },
  },
  'assets/OrbitAdd-A1.js': {
    type: 'chunk',
    fileName: 'assets/OrbitAdd-A1.js',
    facadeModuleId: id('src/components/OrbitAdd/OrbitAdd.tsx'),
    moduleIds: [id('src/components/OrbitAdd/OrbitAdd.tsx')],
    imports: ['assets/index-E1.js'],
    viteMetadata: { importedCss: new Set(['assets/OrbitAdd-A2.css']) },
  },
  'assets/Dashboard-D1.js': {
    type: 'chunk',
    fileName: 'assets/Dashboard-D1.js',
    facadeModuleId: id('src/features/dashboardRedesign/DashboardRedesign.tsx'),
    moduleIds: [id('src/features/dashboardRedesign/DashboardRedesign.tsx')],
    imports: ['assets/shared-S1.js'],
  },
}

describe('shellChunkFiles', () => {
  it("names each module's chunk, stylesheet and non-entry imports, never the entry", () => {
    expect(
      shellChunkFiles(
        BUNDLE,
        ['src/components/OrbitRail/OrbitRail.tsx'],
        ROOT,
        'assets/index-E1.js'
      )
    ).toEqual([
      'assets/OrbitRail-R1.js',
      'assets/OrbitRail-R2.css',
      'assets/shared-S1.js',
      'assets/shared-S2.css',
    ])
  })

  it('deduplicates files shared across multiple listed chunks', () => {
    expect(
      shellChunkFiles(
        BUNDLE,
        [
          'src/components/OrbitRail/OrbitRail.tsx',
          'src/features/dashboardRedesign/DashboardRedesign.tsx',
        ],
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

  it('finds a module that shares its chunk with others, which is named for none of them', () => {
    expect(
      shellChunkFiles(BUNDLE, ['src/core/themeChoice.ts'], ROOT, 'assets/index-E1.js')
    ).toEqual(['assets/shared-S1.js', 'assets/shared-S2.css'])
  })

  it('fails the build when a listed module has no chunk', () => {
    expect(() => shellChunkFiles(BUNDLE, ['src/Gone.tsx'], ROOT, 'assets/index-E1.js')).toThrow(
      /src\/Gone\.tsx/
    )
  })

  it('names them in an inert template after theme-init.js so the service worker precaches them', () => {
    const html = withShellChunks('<head>\n    <script src="./theme-init.js"></script>\n</head>', [
      'assets/OrbitRail-R1.js',
      'assets/OrbitRail-R2.css',
    ])
    expect(html).toBe(
      '<head>\n    <script src="./theme-init.js"></script>\n' +
        '    <template data-shell-chunks>' +
        '<link rel="modulepreload" href="./assets/OrbitRail-R1.js">' +
        '<link rel="stylesheet" href="./assets/OrbitRail-R2.css">' +
        '</template>\n</head>'
    )
    const shipped = new Set([
      '/theme-init.js',
      '/assets/OrbitRail-R1.js',
      '/assets/OrbitRail-R2.css',
      '/assets/Dashboard-D1.js',
    ])
    expect(firstPaintAssets(html, shipped)).toEqual([
      '/theme-init.js',
      '/assets/OrbitRail-R1.js',
      '/assets/OrbitRail-R2.css',
    ])
  })
})

describe('shellFontFiles', () => {
  it('names every woff2 file the build ships, sorted, and no woff copy', () => {
    const bundle: Record<string, BuiltFile> = {
      ...BUNDLE,
      'assets/jost-latin-600-normal-J1.woff2': {
        type: 'asset',
        fileName: 'assets/jost-latin-600-normal-J1.woff2',
      },
      'assets/jost-latin-600-normal-J2.woff': {
        type: 'asset',
        fileName: 'assets/jost-latin-600-normal-J2.woff',
      },
      'assets/ibm-plex-sans-latin-400-normal-P1.woff2': {
        type: 'asset',
        fileName: 'assets/ibm-plex-sans-latin-400-normal-P1.woff2',
      },
    }
    expect(shellFontFiles(bundle)).toEqual([
      'assets/ibm-plex-sans-latin-400-normal-P1.woff2',
      'assets/jost-latin-600-normal-J1.woff2',
    ])
  })

  it('names a font as an inert preload the service worker reads', () => {
    const html = withShellChunks('<head>\n    <script src="./theme-init.js"></script>\n</head>', [
      'assets/jost-latin-600-normal-J1.woff2',
    ])
    expect(html).toContain(
      '<template data-shell-chunks><link rel="preload" as="font" type="font/woff2" crossorigin ' +
        'href="./assets/jost-latin-600-normal-J1.woff2"></template>'
    )
    expect(firstPaintAssets(html, new Set(['/assets/jost-latin-600-normal-J1.woff2']))).toEqual([
      '/assets/jost-latin-600-normal-J1.woff2',
    ])
  })
})

describe('shellWorkerFiles', () => {
  const file = 'assets/groundWorker-W1.js'
  const bundle: Record<string, BuiltFile> = {
    ...BUNDLE,
    [file]: { type: 'asset', fileName: file },
  }

  it("names each worker's file, which the build writes beside its chunks", () => {
    expect(shellWorkerFiles(bundle, ['groundWorker'])).toEqual([file])
  })

  it('fails the build when a listed worker has no file', () => {
    expect(() => shellWorkerFiles(BUNDLE, ['groundWorker'])).toThrow('groundWorker')
  })
})

describe('shellChunksPlugin', () => {
  type Hooks = {
    configResolved: (config: { root: string }) => void
    transformIndexHtml: {
      order: string
      handler: (
        html: string,
        ctx?: { bundle?: typeof BUNDLE; chunk?: { fileName: string } }
      ) => string
    }
  }
  const HTML = '<head>\n    <script src="./theme-init.js"></script>\n</head>'

  it('names SHELL_CHUNKS in every built bundle and leaves dev server HTML untouched', () => {
    const plugin = shellChunksPlugin() as unknown as Hooks
    plugin.configResolved({ root: ROOT })
    expect(plugin.transformIndexHtml.order).toBe('post')

    // A build has a chunk for each listed module; the fixture above has only some of them.
    const worker = 'assets/groundWorker-W1.js'
    const bundle: Record<string, BuiltFile> = {
      ...BUNDLE,
      [worker]: { type: 'asset', fileName: worker },
    }
    SHELL_CHUNKS.forEach((module, i) => {
      if (Object.values(bundle).some((f) => f.type === 'chunk' && f.facadeModuleId === id(module)))
        return
      const fileName = `assets/part${i}-P${i}.js`
      bundle[fileName] = {
        type: 'chunk',
        fileName,
        facadeModuleId: id(module),
        moduleIds: [id(module)],
        imports: ['assets/index-E1.js'],
      }
    })
    const built = plugin.transformIndexHtml.handler(HTML, {
      bundle,
      chunk: { fileName: 'assets/index-E1.js' },
    })
    const files = shellChunkFiles(bundle, SHELL_CHUNKS, ROOT, 'assets/index-E1.js')
    expect(built).toContain('<template data-shell-chunks>')
    for (const file of [...files, worker]) expect(built).toContain(`href="./${file}"`)

    // And the fonts the build ships.
    const font = 'assets/ibm-plex-sans-latin-400-normal-P1.woff2'
    const withFont = plugin.transformIndexHtml.handler(HTML, {
      bundle: { ...bundle, [font]: { type: 'asset', fileName: font } },
      chunk: { fileName: 'assets/index-E1.js' },
    })
    expect(withFont).toContain(`href="./${font}"`)

    expect(plugin.transformIndexHtml.handler(HTML, {})).toBe(HTML)
  })
})

describe('SHELL_CHUNKS', () => {
  it('holds the response schemas, which every checked API answer waits for', () => {
    // Without them an offline start after an update loads no data at all (core/api.ts).
    expect(SHELL_CHUNKS).toContain('src/core/apiSchemas.ts')
  })

  it('holds every part App.tsx loads on demand, so each still opens offline', () => {
    // Parts that were never in the entry chunk, and so never came with an install.
    const notWarmed = new Set(['src/components/onboarding/OnboardingWizard.tsx'])
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- this repo's App.tsx
    const app = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8')
    const parts = [...app.matchAll(/lazy\(\(\) => import\('\.\/(components\/[^']+)'\)\)/g)].map(
      (match) => `src/${match[1]}.tsx`
    )
    expect(parts.length).toBeGreaterThan(0)
    expect(parts.filter((part) => !notWarmed.has(part) && !SHELL_CHUNKS.includes(part))).toEqual([])
  })

  it('holds the code App.tsx imports when it needs it, which an offline start runs', () => {
    // core/startAgain.ts runs after a start that got no answer: offline, from the worker's cache.
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- this repo's App.tsx
    const app = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8')
    const parts = [...app.matchAll(/import\('\.\/(core\/[^']+)'\)/g)].map(
      (match) => `src/${match[1]}.ts`
    )
    expect(parts.filter((part) => !SHELL_CHUNKS.includes(part))).toEqual([])
  })
})
