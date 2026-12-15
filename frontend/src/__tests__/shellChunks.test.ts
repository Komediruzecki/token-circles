/**
 * Shell chunks plugin tests: names OrbitRail and OrbitAdd chunks in an inert `<template>` in
 * built HTML so the service worker's install fetches them (`firstPaintAssets`) while browsers
 * never fetch them before hydration.
 */
import { firstPaintAssets } from '@pwa-kit'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SHELL_CHUNKS, shellChunkFiles, shellChunksPlugin, withShellChunks } from '../shellChunks'
import type { BuiltFile } from '../shellChunks'

const ROOT = '/app/frontend'
const id = (path: string) => resolve(ROOT, path)

const BUNDLE: Record<string, BuiltFile> = {
  'assets/index-E1.js': {
    type: 'chunk',
    fileName: 'assets/index-E1.js',
    facadeModuleId: id('src/index.tsx'),
    imports: [],
    viteMetadata: { importedCss: new Set(['assets/index-E2.css']) },
  },
  'assets/shared-S1.js': {
    type: 'chunk',
    fileName: 'assets/shared-S1.js',
    facadeModuleId: null,
    imports: ['assets/index-E1.js'],
    viteMetadata: { importedCss: new Set(['assets/shared-S2.css']) },
  },
  'assets/OrbitRail-R1.js': {
    type: 'chunk',
    fileName: 'assets/OrbitRail-R1.js',
    facadeModuleId: id('src/components/OrbitRail/OrbitRail.tsx'),
    imports: ['assets/index-E1.js', 'assets/shared-S1.js'],
    viteMetadata: { importedCss: new Set(['assets/OrbitRail-R2.css']) },
  },
  'assets/OrbitAdd-A1.js': {
    type: 'chunk',
    fileName: 'assets/OrbitAdd-A1.js',
    facadeModuleId: id('src/components/OrbitAdd/OrbitAdd.tsx'),
    imports: ['assets/index-E1.js'],
    viteMetadata: { importedCss: new Set(['assets/OrbitAdd-A2.css']) },
  },
  'assets/Dashboard-D1.js': {
    type: 'chunk',
    fileName: 'assets/Dashboard-D1.js',
    facadeModuleId: id('src/features/dashboardRedesign/DashboardRedesign.tsx'),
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

    const built = plugin.transformIndexHtml.handler(HTML, {
      bundle: BUNDLE,
      chunk: { fileName: 'assets/index-E1.js' },
    })
    const files = shellChunkFiles(BUNDLE, SHELL_CHUNKS, ROOT, 'assets/index-E1.js')
    expect(built).toContain('<template data-shell-chunks>')
    for (const file of files) expect(built).toContain(`href="./${file}"`)

    expect(plugin.transformIndexHtml.handler(HTML, {})).toBe(HTML)
  })
})
