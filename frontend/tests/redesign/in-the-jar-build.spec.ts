/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from
   REDESIGN_BUILD_DIR, the tester's own build */
import { expect, test } from '@playwright/test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { BrowserContext } from '@playwright/test'

const BUILD = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  ?.env?.REDESIGN_BUILD_DIR
const ORIGIN = 'http://127.0.0.1:3821'

// Skipped unless a build directory is supplied via REDESIGN_BUILD_DIR.
test.skip(!BUILD, 'set REDESIGN_BUILD_DIR to a built frontend dist directory')
test.use({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })

async function serveJarBuild(context: BrowserContext, fetched: string[]): Promise<void> {
  const root = BUILD as string
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== ORIGIN) return route.abort()
    fetched.push(url.pathname)
    if (route.request().method() === 'HEAD') {
      return route.fulfill({ status: 200, body: '', headers: { 'Cache-Control': 'no-store' } })
    }
    const rel =
      url.pathname === '/in-the-jar' || url.pathname === '/in-the-jar/'
        ? 'in-the-jar.html'
        : url.pathname === '/where-it-went' || url.pathname === '/where-it-went/'
          ? 'where-it-went.html'
          : decodeURIComponent(url.pathname)
    let file = join(root, rel)
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html')
    return route.fulfill({ path: file, headers: { 'Cache-Control': 'no-store' } })
  })
}

test.describe('In the Jar in a real build', () => {
  test('emits dedicated metadata and requests no private app shell chunks', async ({
    context,
    page,
  }) => {
    const html = readFileSync(join(BUILD as string, 'in-the-jar.html'), 'utf8')
    expect(html).toContain('<title>In the Jar | Token Circles</title>')
    expect(html).toContain('href="https://tokencircles.com/in-the-jar"')
    expect(html).toContain('og-in-the-jar.jpg')

    const fetched: string[] = []
    await serveJarBuild(context, fetched)
    await page.goto(`${ORIGIN}/in-the-jar`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('in-the-jar-page')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('in-the-jar-canvas')).toBeVisible()
    await page.waitForLoadState('networkidle')

    const forbidden = fetched.filter((p) => /OrbitRail|OrbitAdd|GlobalUtility/.test(p))
    expect(forbidden).toEqual([])
  })
})
