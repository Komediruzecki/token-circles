/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from
   REDESIGN_BUILD_DIR, the tester's own build */
import { expect, test } from '@playwright/test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { BrowserContext } from '@playwright/test'

const BUILD = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  ?.env?.REDESIGN_BUILD_DIR
const ORIGIN = 'http://127.0.0.1:3819'

// Skipped unless a build directory is supplied via REDESIGN_BUILD_DIR.
test.skip(!BUILD, 'set REDESIGN_BUILD_DIR to a built frontend dist directory')
test.use({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })

async function serveCardBuild(context: BrowserContext, fetched: string[]): Promise<void> {
  const root = BUILD as string
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== ORIGIN) return route.abort()
    fetched.push(url.pathname)
    if (route.request().method() === 'HEAD') {
      return route.fulfill({ status: 200, body: '', headers: { 'Cache-Control': 'no-store' } })
    }
    const rel =
      url.pathname === '/where-it-went' ? 'where-it-went.html' : decodeURIComponent(url.pathname)
    let file = join(root, rel)
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html')
    return route.fulfill({ path: file, headers: { 'Cache-Control': 'no-store' } })
  })
}

test.describe('Where It Went in a real build', () => {
  test('emits dedicated metadata and requests no private app shell chunks', async ({
    context,
    page,
  }) => {
    const html = readFileSync(join(BUILD as string, 'where-it-went.html'), 'utf8')
    expect(html).toContain('<title>Where It Went | Token Circles</title>')
    expect(html).toContain('href="https://tokencircles.com/where-it-went"')
    expect(html).toContain('og-where-it-went.jpg')

    const fetched: string[] = []
    await serveCardBuild(context, fetched)
    await page.goto(`${ORIGIN}/where-it-went`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('where-it-went-page')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('where-it-went-canvas')).toBeVisible()
    await page.waitForLoadState('networkidle')

    // Private shell chunks must never be requested on the public card route.
    const forbidden = fetched.filter((p) => /OrbitRail|OrbitAdd|GlobalUtility/.test(p))
    expect(forbidden).toEqual([])
  })
})
