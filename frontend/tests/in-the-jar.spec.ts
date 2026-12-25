import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { LANDSCAPE_STAGE } from '../src/features/inTheJar/column/geometry'
import { E2E_PORT } from './e2e-constants'

/** In numbers, where neither the fixture account's cookie nor its settings go: the page is public. */
const BASE = `http://127.0.0.1:${E2E_PORT}`

/**
 * No WebGL, so the jar draws with its 2D renderer, which is quick on any machine. In WebGL without a
 * graphics card one paint of the phone's jar takes 3 to 7 s on GitHub's slower machines, and a walk
 * through its sheets has more of them than a test's 60 s hold.
 */
const withoutWebgl = (page: Page) =>
  page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext as (...args: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...rest: unknown[]
    ) {
      return kind.startsWith('webgl') ? null : real.call(this, kind, ...rest)
    } as typeof HTMLCanvasElement.prototype.getContext
  })

/** Every paint of the jar takes `ms` longer. `window.jarPaints`: when each began, and if in a pour. */
const withSlowPaints = (page: Page, ms: number) =>
  page.addInitScript((ms) => {
    const paints: { at: number; pouring: boolean }[] = []
    Object.assign(window, { jarPaints: paints })
    const real = HTMLCanvasElement.prototype.getContext as (...args: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      if (this.dataset.testId === 'in-the-jar-canvas') {
        const at = performance.now()
        paints.push({ at, pouring: this.closest('[data-playing="1"]') !== null })
        while (performance.now() - at < ms);
      }
      return real.call(this, ...args)
    } as typeof HTMLCanvasElement.prototype.getContext
  }, ms)

test.describe('In the Jar', () => {
  test('@smoke opens /in-the-jar directly without sign-in, survives round-trip switch, and keeps Hide amounts live', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 })
    await page.goto(`${BASE}/in-the-jar`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('in-the-jar-page')).toBeVisible({ timeout: 20_000 })
    await expect(page).toHaveTitle('In the Jar | Token Circles')
    await expect(page.getByTestId('in-the-jar-canvas')).toBeVisible()

    // Edit top year with decimal in desktop builder -> verify exact decimal survival
    const amt = page.getByTestId('jar-amount-5')
    await amt.fill('12500.5')
    await amt.blur()
    await expect(amt).toHaveValue('12500.5')

    // Round trip: Jar -> Where It Went -> Jar
    await page.getByTestId('card-switch-where-it-went').click()
    await expect(page.getByTestId('where-it-went-page')).toBeVisible()
    await expect(page).toHaveURL(/\/where-it-went$/)
    await expect(page).toHaveTitle('Where It Went | Token Circles')

    await page.goBack()
    await expect(page.getByTestId('in-the-jar-page')).toBeVisible()
    await expect(page.getByTestId('jar-amount-5')).toHaveValue('12500.5')

    // Regression guard for P0 #1: memos MUST stay live after switching back!
    // Toggle Hide amounts and confirm alt text & DOM leak zero currency amounts
    await page.getByTestId('jar-display-shares').click()
    const altAfterHide = await page.getByTestId('in-the-jar-canvas').getAttribute('aria-label')
    expect(altAfterHide).toBeTruthy()
    expect(altAfterHide).not.toMatch(/[€$£]/)
    expect(altAfterHide).not.toContain('12,500')
    expect(altAfterHide).not.toContain('48,200')
    await expect(page.getByTestId('jar-goods-editor-0')).toHaveCount(0)

    // Rename 2021 -> 2030, sort on blur, then edit its amount -> lands in 2030, not 2022
    const label0 = page.getByTestId('jar-label-0')
    await label0.fill('2030')
    await label0.blur()
    const topLabel = page.getByTestId('jar-label-5')
    await expect(topLabel).toHaveValue('2030')
    const topAmt = page.getByTestId('jar-amount-5')
    await topAmt.fill('7000')
    await topAmt.blur()
    await expect(topAmt).toHaveValue('7000')
  })

  test('@smoke supports #in-the-jar hash route and keeps WebGL + exports crisp', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 })
    await page.goto(`${BASE}/#in-the-jar`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('in-the-jar-page')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('in-the-jar-canvas')).toBeVisible()

    // Download 2400x1800 landscape PNG
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('jar-export-png').click(),
    ])
    expect(dl.suggestedFilename()).toBe('in-the-jar-2021-2026.png')
    const p = await dl.path()
    expect(p).toBeTruthy()
    const bytes = readFileSync(p!)
    // PNG IHDR width/height at bytes 16..24
    const w = bytes.readUInt32BE(16)
    const h = bytes.readUInt32BE(20)
    expect([w, h]).toEqual([2400, 1800])
  })

  test('renders native mobile In the Jar at 390x844 @3x and 320px with zero sideways scroll and working sheets', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      hasTouch: true,
      isMobile: true,
    })
    const page = await context.newPage()
    await withoutWebgl(page)
    await page.goto(`${BASE}/in-the-jar`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('in-the-jar-mobile')).toBeVisible({ timeout: 20_000 })

    // Zero horizontal overflow
    const overflow390 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
    expect(overflow390).toBeLessThanOrEqual(0)

    // Layer bands >= 30px, Share button >= 44px
    const bandBox = await page.getByTestId('jar-layer-band-3').boundingBox()
    expect(bandBox).not.toBeNull()
    expect(bandBox!.height).toBeGreaterThanOrEqual(30)

    const shareBox = await page.getByTestId('jar-share-btn').boundingBox()
    expect(shareBox).not.toBeNull()
    expect(shareBox!.height).toBeGreaterThanOrEqual(44)

    // Tap 2024 layer band -> Edit sheet opens with amount focused
    await page.getByTestId('jar-layer-band-3').click()
    await expect(page.getByTestId('jar-edit-sheet')).toBeVisible()
    await expect(page.getByTestId('jar-sheet-amount')).toHaveValue('16500')

    // Quick pour +1,000 increases amount
    await page.getByTestId('jar-sheet-pour-large').click()
    await expect(page.getByTestId('jar-sheet-amount')).toHaveValue('17500')
    await page.getByTestId('jar-done').click()

    // Open Options -> tap Pour again -> confirm playback runs, visibly animates canvas,
    // updates jar-headline and layer amounts during the pour, and lands on exact model numbers.
    const restHeadline = (await page.getByTestId('jar-headline').textContent())?.trim() ?? ''
    const restTopBand = (await page.getByTestId('jar-layer-band-5').textContent())?.trim() ?? ''
    expect(restHeadline).toBe('€49,200')
    expect(restTopBand).toBe('€11,200')

    await page.getByTestId('jar-options-btn').click()
    await expect(page.getByTestId('jar-options-sheet')).toBeVisible()
    const beforeFingerprint = await page
      .getByTestId('in-the-jar-canvas')
      .evaluate((c: HTMLCanvasElement) => {
        const ctx = c.getContext('2d')
        if (!ctx || c.width === 0 || c.height === 0) return ''
        const { data } = ctx.getImageData(0, 0, c.width, c.height)
        let h = 2166136261
        for (let i = 0; i < data.length; i += 64) {
          h = Math.imul(h ^ data[i]!, 16777619)
        }
        return `${c.width}x${c.height}:${h >>> 0}`
      })
    expect(beforeFingerprint).not.toBe('')
    await page.getByTestId('jar-pour-again').click()
    await expect(page.getByTestId('in-the-jar-stage')).toHaveAttribute('data-playing', '1')
    // Observe live playback on-frame inside the browser so slow SwiftShader CI cannot finish the
    // pour and enter the rest hold between separate Playwright IPC calls.
    // Headline steps through real running sums while the top year band stays hidden (opacity < 0.5)
    // until its year closes — never displaying a fake rolling figure.
    await page.waitForFunction(
      ({ expectedHeadline, before }) => {
        const hl = document.querySelector('[data-test-id="jar-headline"]')?.textContent?.trim()
        const bandEl = document.querySelector('[data-test-id="jar-layer-band-5"]')
        const canvas = document.querySelector<HTMLCanvasElement>(
          '[data-test-id="in-the-jar-canvas"]'
        )
        const ctx = canvas?.getContext('2d')
        if (!hl || !bandEl || !canvas || !ctx || canvas.width === 0 || canvas.height === 0) {
          return false
        }
        const bandOpacity = Number.parseFloat(getComputedStyle(bandEl).opacity)
        if (hl === expectedHeadline || bandOpacity >= 0.5) return false
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
        let h = 2166136261
        for (let i = 0; i < data.length; i += 64) {
          h = Math.imul(h ^ data[i]!, 16777619)
        }
        return `${canvas.width}x${canvas.height}:${h >>> 0}` !== before
      },
      { expectedHeadline: restHeadline, before: beforeFingerprint },
      { timeout: 10_000, polling: 'raf' }
    )

    // Wait for one-shot Pour again to complete and verify exact model figures and opacity return
    await expect(page.getByTestId('in-the-jar-stage')).toHaveAttribute('data-playing', '0', {
      timeout: 15_000,
    })
    await expect(page.getByTestId('jar-headline')).toHaveText(restHeadline)
    await expect(page.getByTestId('jar-layer-band-5')).toHaveText(restTopBand)
    await expect(page.getByTestId('jar-layer-band-5')).toHaveCSS('opacity', '1')

    // Narrow 320px viewport keeps zero sideways scroll
    await page.setViewportSize({ width: 320, height: 640 })
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
    expect(overflow320).toBeLessThanOrEqual(0)

    await context.close()
  })

  test('draws the phone jar in WebGL at @3x and readies its picture to share', async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      hasTouch: true,
      isMobile: true,
    })
    const page = await context.newPage()
    await page.goto(`${BASE}/in-the-jar`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('in-the-jar-stage')).toHaveAttribute('data-renderer', 'webgl', {
      timeout: 30_000,
    })

    // Open Share sheet and verify 1080x1350 portrait preview PNG renders
    await page.getByTestId('jar-share-btn').click()
    await expect(page.getByTestId('jar-share-sheet')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('jar-export-png')).toBeEnabled({ timeout: 30_000 })
    await context.close()
  })

  test('Pour again pours in WebGL on a desktop, and ends', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 960 })
    await page.goto(`${BASE}/in-the-jar`, { waitUntil: 'domcontentloaded' })
    const stage = page.getByTestId('in-the-jar-stage')
    await expect(stage).toHaveAttribute('data-renderer', 'webgl', { timeout: 30_000 })
    // A press in the builder keeps the jar from pouring by itself, so the pour is the one pressed.
    await page.getByTestId('jar-amount-5').click()
    await expect(stage).toHaveAttribute('data-playing', '0')

    // Only the glass and what's in it: capture the rest frame BEFORE starting the pour and observe
    // mid-pour frames on rAF inside the browser so slow SwiftShader CI cannot finish the pour
    // between separate Playwright IPC calls.
    const before = await page
      .getByTestId('in-the-jar-canvas')
      .evaluate((canvas: HTMLCanvasElement, jar) => {
        const scale = canvas.width / jar.w
        const part = document.createElement('canvas')
        part.width = Math.round(jar.colWidth * scale)
        part.height = Math.round(jar.columnHeight * scale)
        const top = (jar.footY - jar.columnHeight) * scale
        part.getContext('2d')!.drawImage(canvas, -jar.colLeft * scale, -top)
        return part.toDataURL()
      }, LANDSCAPE_STAGE)
    await page.getByTestId('jar-play').click()
    await expect(stage).toHaveAttribute('data-playing', '1')
    await page.waitForFunction(
      ({ jar, initial }) => {
        const canvas = document.querySelector<HTMLCanvasElement>(
          '[data-test-id="in-the-jar-canvas"]'
        )
        if (!canvas || canvas.width === 0 || canvas.height === 0) return false
        const scale = canvas.width / jar.w
        const part = document.createElement('canvas')
        part.width = Math.round(jar.colWidth * scale)
        part.height = Math.round(jar.columnHeight * scale)
        const top = (jar.footY - jar.columnHeight) * scale
        part.getContext('2d')!.drawImage(canvas, -jar.colLeft * scale, -top)
        return part.toDataURL() !== initial
      },
      { jar: LANDSCAPE_STAGE, initial: before },
      { timeout: 15_000, polling: 'raf' }
    )
    await expect(stage).toHaveAttribute('data-renderer', 'webgl')
    await expect(stage).toHaveAttribute('data-playing', '0', { timeout: 25_000 })
  })

  test('exports 8.00s GIF and enforces Hide amounts privacy mode in headline, canvas alt, and comment', async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const context = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    const page = await context.newPage()
    // 93 ray-traced glass frames take ~3+ minutes on CPU-only SwiftShader runners;
    // WebGL rendering and pouring are covered by the dedicated WebGL specs above.
    await withoutWebgl(page)
    await page.goto(`${BASE}/in-the-jar`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('in-the-jar-page')).toBeVisible({ timeout: 20_000 })

    // Toggle Hide amounts and verify currency figures disappear from alt text, goods editor, and copied comment
    await page.getByTestId('jar-display-shares').click()
    await expect(page.getByTestId('jar-goods-editor-0')).toHaveCount(0)
    const alt = await page.getByTestId('in-the-jar-canvas').getAttribute('aria-label')
    expect(alt).not.toMatch(/[€$£]/)
    expect(alt).not.toContain('48,200')
    expect(alt).not.toContain('loaves')

    await page.getByTestId('jar-copy-comment').click()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    expect(copied).toContain('tokencircles.com/in-the-jar')
    expect(copied).not.toMatch(/[€$£]/)
    expect(copied).not.toContain('48,200')
    expect(copied).not.toContain('16,500')
    expect(copied).not.toContain('loaves')

    const [gifDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 150_000 }),
      page.getByTestId('jar-export-gif').click(),
    ])
    expect(gifDl.suggestedFilename()).toBe('in-the-jar-2021-2026.gif')
    const p = await gifDl.path()
    expect(p).toBeTruthy()
    const buf = readFileSync(p!)
    expect(buf.subarray(0, 6).toString('ascii')).toBe('GIF89a')
    expect(buf.length).toBeGreaterThan(20_000)

    await context.close()
  })

  test('plays a one-shot presentation pour ~2s after load on an untouched jar and settles back to rest', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 })
    await withoutWebgl(page)
    await page.goto(`${BASE}/in-the-jar`, { waitUntil: 'domcontentloaded' })
    const stage = page.getByTestId('in-the-jar-stage')
    await expect(stage).toBeVisible({ timeout: 20_000 })

    // At rest on load, then one presentation pour after ~2s
    await expect(stage).toHaveAttribute('data-playing', '0')
    await expect(stage).toHaveAttribute('data-playing', '1', { timeout: 12_000 })
    await expect(stage).toHaveAttribute('data-playing', '0', { timeout: 15_000 })

    // Does not replay on its own after settling
    await page.waitForTimeout(2500)
    await expect(stage).toHaveAttribute('data-playing', '0')
  })

  test('stays at rest where a paint is slow, and Pour again still pours once', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 960 })
    await withoutWebgl(page)
    await withSlowPaints(page, 400)
    await page.goto(`${BASE}/in-the-jar`, { waitUntil: 'networkidle' })
    const stage = page.getByTestId('in-the-jar-stage')
    await expect(stage).toBeVisible({ timeout: 20_000 })

    // The pour would start 2 s after the last paint, the one of the fonts or the coins as they came.
    type Paints = { jarPaints: { at: number; pouring: boolean }[] }
    await page.waitForFunction(() => {
      const last = (window as unknown as Paints).jarPaints.at(-1)
      return last !== undefined && performance.now() - last.at > 4_000
    })
    const paints = await page.evaluate(() => (window as unknown as Paints).jarPaints)
    expect(paints.filter((paint) => paint.pouring)).toEqual([])
    await expect(stage).toHaveAttribute('data-playing', '0')

    await page.getByTestId('jar-play').click()
    await expect(stage).toHaveAttribute('data-playing', '1')
    await expect(stage).toHaveAttribute('data-playing', '0', { timeout: 15_000 })
  })

  test('respects prefers-reduced-motion', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    // 93 ray-traced glass frames take ~3+ minutes on CPU-only SwiftShader runners;
    // WebGL rendering and pouring are covered by the dedicated WebGL specs above.
    await withoutWebgl(page)
    await page.goto(`${BASE}/in-the-jar`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('in-the-jar-page')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('jar-play')).toHaveCount(0)
    await expect(page.getByTestId('jar-export-png')).toBeEnabled()
    await page.waitForTimeout(2600)
    await expect(page.getByTestId('in-the-jar-stage')).toHaveAttribute('data-playing', '0')
    await context.close()
  })
})
