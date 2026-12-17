/**
 * Every chunk the first screen asks for is one the service worker fetches at install. The worker's
 * install fetches only what the built index.html names: the entry and its stylesheet, and the
 * chunks SHELL_CHUNKS puts in its `<template data-shell-chunks>` (src/shellChunks.ts). Each deploy
 * renames a chunk that imports the entry, so a chunk the first screen loads on demand and the page
 * does not name is missing from the new worker's cache, and the first offline start after an update
 * stalls on the boot screen waiting for it. That happened with the local API router, the dashboard
 * and the global utility host (rail-offline.spec.ts shows it with two builds and a real worker).
 *
 * Fonts keep their names across deploys, but the worker stores nothing outside its precache
 * manifest, and the install fetches only what the page names. With neither, no install ever held a
 * font, and every offline start drew in fallback faces.
 *
 * This needs one build and no worker: it loads the local-first demo's first screen, keeps every
 * script, stylesheet and font it fetched, and fails naming any the page does not name, or any the
 * page names that the worker's manifest (sw.js) leaves out. A new lazy part of the first screen
 * fails here until it is added to SHELL_CHUNKS.
 *
 * Skipped without a build:
 *
 *   pnpm exec vite build --mode dev --outDir <dir>
 *   REDESIGN_BUILD_DIR=<dir> pnpm exec playwright test tests/redesign/shell-chunks-build.spec.ts
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from
   REDESIGN_BUILD_DIR, the tester's own build */
import { expect, test } from '@playwright/test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { railBox } from './rail-loading-helpers'
import type { BrowserContext } from '@playwright/test'

const BUILD = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  ?.env?.REDESIGN_BUILD_DIR
const ORIGIN = 'http://127.0.0.1:3814'

// Skipped unless a build is given: the dev server has no chunks and no page that names them.
test.skip(!BUILD, 'set REDESIGN_BUILD_DIR to a build made with --mode dev')
test.use({ serviceWorkers: 'block' })

/** Serve the build to this context as a static host with an SPA fallback; record every path. */
async function serveBuild(context: BrowserContext, fetched: string[]): Promise<void> {
  const root = BUILD as string
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== ORIGIN) return route.abort()
    fetched.push(url.pathname)
    let file = join(root, decodeURIComponent(url.pathname))
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html')
    return route.fulfill({ path: file, headers: { 'Cache-Control': 'no-store' } })
  })
}

/** The scripts, stylesheets and fonts the built page names, which the worker's install fetches. */
function namedByPage(): Set<string> {
  const html = readFileSync(join(BUILD as string, 'index.html'), 'utf8')
  const named = new Set<string>()
  for (const match of html.matchAll(/(?:src|href)="\.?\/(assets\/[^"]+\.(?:js|css|woff2?))"/g))
    named.add(`/${match[1]}`)
  return named
}

/** The asset paths in the worker's precache manifest: all it will ever store. */
function inWorkerManifest(): Set<string> {
  const worker = readFileSync(join(BUILD as string, 'sw.js'), 'utf8')
  return new Set([...worker.matchAll(/"url":"(assets\/[^"]+)"/g)].map((match) => `/${match[1]}`))
}

for (const { name, width, height } of [
  { name: 'wide', width: 1280, height: 720 },
  // The phone draws the rail as a drawer, and pages lay out differently: its own fetches.
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`the first screen fetches only chunks the page names, ${name}`, async ({
    context,
    page,
  }) => {
    const fetched: string[] = []
    await serveBuild(context, fetched)
    await page.setViewportSize({ width, height })
    await page.addInitScript(() => {
      try {
        localStorage.setItem('finance_onboarding:local', 'skipped')
      } catch {
        /* a frame without storage */
      }
    })
    await page.goto(`${ORIGIN}/?demo=mid#dashboard`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60000 })
    await expect(railBox(page)).toBeAttached()
    await page.waitForLoadState('networkidle')
    // What the dashboard's widgets ask for once they are drawn, past the first idle network.
    // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- an observation window for late fetches
    await page.waitForTimeout(1500)
    await page.evaluate(() => document.fonts.ready)

    const named = namedByPage()
    const chunks = [...new Set(fetched.filter((path) => /^\/assets\/.+\.(?:js|css)$/.test(path)))]
    // A resolver that matched nothing would pass vacuously.
    expect(chunks.length).toBeGreaterThan(named.size / 2)
    expect(
      chunks.filter((path) => !named.has(path)),
      'chunks the first screen fetched that index.html does not name: add their module to SHELL_CHUNKS'
    ).toEqual([])

    const fonts = [...new Set(fetched.filter((path) => /^\/assets\/.+\.woff2?$/.test(path)))]
    // IBM Plex Sans is the body face: a first screen that fetched no font measured nothing.
    expect(fonts.some((path) => /\/ibm-plex-sans-latin-400-normal-[\w-]+\.woff2$/.test(path))).toBe(
      true
    )
    expect(
      fonts.filter((path) => !named.has(path)),
      'fonts the first screen fetched that index.html does not name: shellFontFiles must name them'
    ).toEqual([])
    const manifest = inWorkerManifest()
    expect(
      [...named].filter((path) => !manifest.has(path)),
      "files index.html names that the worker's manifest leaves out: the install skips them"
    ).toEqual([])
  })
}
