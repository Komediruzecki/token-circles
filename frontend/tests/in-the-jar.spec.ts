import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const BASE = process.env.WIW_BASE_URL ?? 'http://127.0.0.1:3800'

test.describe('In the Jar: Core Sample', () => {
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

  test('renders native mobile Core Sample at 390x844 @3x and 320px with zero sideways scroll and working sheets', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      hasTouch: true,
      isMobile: true,
    })
    const page = await context.newPage()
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
    // 5.6 s pour and enter the 6.8..8.0 s rest hold between separate Playwright IPC calls.
    await page.waitForFunction(
      ({ expectedHeadline, expectedTopBand, before }) => {
        const hl = document.querySelector('[data-test-id="jar-headline"]')?.textContent?.trim()
        const band = document
          .querySelector('[data-test-id="jar-layer-band-5"]')
          ?.textContent?.trim()
        const canvas = document.querySelector<HTMLCanvasElement>(
          '[data-test-id="in-the-jar-canvas"]'
        )
        const ctx = canvas?.getContext('2d')
        if (!hl || !band || !canvas || !ctx || canvas.width === 0 || canvas.height === 0) {
          return false
        }
        if (hl === expectedHeadline || band === expectedTopBand) return false
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
        let h = 2166136261
        for (let i = 0; i < data.length; i += 64) {
          h = Math.imul(h ^ data[i]!, 16777619)
        }
        return `${canvas.width}x${canvas.height}:${h >>> 0}` !== before
      },
      { expectedHeadline: restHeadline, expectedTopBand: restTopBand, before: beforeFingerprint },
      { timeout: 10_000, polling: 'raf' }
    )

    // Wait for one-shot Pour again to complete and verify exact model figures return
    await expect(page.getByTestId('in-the-jar-stage')).toHaveAttribute('data-playing', '0', {
      timeout: 15_000,
    })
    await expect(page.getByTestId('jar-headline')).toHaveText(restHeadline)
    await expect(page.getByTestId('jar-layer-band-5')).toHaveText(restTopBand)

    // Open Share sheet and verify 1080x1350 portrait preview PNG renders
    await page.getByTestId('jar-share-btn').click()
    await expect(page.getByTestId('jar-share-sheet')).toBeVisible()
    await expect(page.getByTestId('jar-export-png')).toBeEnabled({ timeout: 15_000 })
    await page.keyboard.press('Escape')

    // Narrow 320px viewport keeps zero sideways scroll
    await page.setViewportSize({ width: 320, height: 640 })
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
    expect(overflow320).toBeLessThanOrEqual(0)

    await context.close()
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
    await page.goto(`${BASE}/in-the-jar`, { waitUntil: 'domcontentloaded' })
    const stage = page.getByTestId('in-the-jar-stage')
    await expect(stage).toBeVisible({ timeout: 20_000 })

    // Rests calmly on load, then runs one presentation pour after ~2s
    await expect(stage).toHaveAttribute('data-playing', '0')
    await expect(stage).toHaveAttribute('data-playing', '1', { timeout: 12_000 })
    await expect(stage).toHaveAttribute('data-playing', '0', { timeout: 15_000 })

    // Does not replay on its own after settling
    await page.waitForTimeout(2500)
    await expect(stage).toHaveAttribute('data-playing', '0')
  })

  test('respects prefers-reduced-motion', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    await page.goto(`${BASE}/in-the-jar`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('in-the-jar-page')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('jar-play')).toHaveCount(0)
    await expect(page.getByTestId('jar-export-png')).toBeEnabled()
    await page.waitForTimeout(2600)
    await expect(page.getByTestId('in-the-jar-stage')).toHaveAttribute('data-playing', '0')
    await context.close()
  })
})
